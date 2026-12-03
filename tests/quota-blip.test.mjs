// issue #7：谷歌额度接口在重置的窗口期短暂返回兜底值（桶少了、已用 0%、重置时间 = 现在 + 7 天），几分钟后又变回原周期。
// 读数跳回旧周期、而且刚离开的那段几乎没用过额度时，撤销刚记的提前重置和周期记录，不留零用量分段，也删掉夹在中间的 0% 采样。
// 场景和读数照 issue 里 macOS 用户的 quota-samples.json（北京时间 2026-12-01 11:25 ～ 11:33）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, near, T, cutInject } from './_helpers.mjs';

const { noteQuota, recordReset, BLIP_USE } = await import(pathToFileURL(path.join(ROOT, 'lib/quota.mjs')).href);

const R_OLD = T('2026-12-04T09:35:22'); // 原周期的重置时间
const R_FAKE = T('2026-12-08T11:25:12'); // 兜底值：当时 + 7 天
const bk = (used, reset) => [{ id: 'gemini-weekly', name: 'G', w: 'weekly', used, reset }];

function run(readings, prev = () => null) {
  const qs = {}, lists = { resets: [], cycles: [] }, notes = [];
  for (const [at, used, reset] of readings) {
    noteQuota(qs, bk(used, reset), prev, T(at), (b, ev) => notes.push({ at, ev, r: recordReset(lists, 'k', b, T(at), ev) }));
  }
  return { qs, lists, notes, q: qs['gemini-weekly'] };
}

test('issue #7 的读数：假重置只在兜底期间存在，跳回原周期后撤销，不留记录和零用量分段', () => {
  const { q, lists, notes } = run([
    ['2026-12-01T11:25:10', 0.4620, R_OLD],
    ['2026-12-01T11:28:01', 0, R_FAKE], // 假重置
    ['2026-12-01T11:30:52', 0, R_FAKE],
    ['2026-12-01T11:33:43', 0.4756, R_OLD], // 恢复原周期
  ]);
  assert.equal(lists.resets.length, 0, '提前重置事件撤销了');
  assert.equal(lists.cycles.length, 0, '周期记录撤销了');
  assert.deepEqual(q.p, [], '没有留下 [重置时间, 0, 0] 的分段');
  assert.ok(near(q.u, 0.0136), `当天净增量 u = ${q.u}，应为 0.0136（46.20% → 47.56%）`);
  assert.equal(q.r, R_OLD);
  const undone = notes.filter((n) => n.r.undone);
  assert.equal(undone.length, 1, '恢复那一笔读数撤销一次');
  assert.ok(undone[0].r.event && undone[0].r.cycle, '事件和周期记录都被撤销');
  assert.equal(undone[0].ev.was, R_FAKE, 'ev.was 是被换下来的那段（兜底周期）');
});

test('撤销之前，假重置确实被记过一条（所以才需要撤销）', () => {
  const { lists } = run([
    ['2026-12-01T11:25:10', 0.4620, R_OLD],
    ['2026-12-01T11:28:01', 0, R_FAKE],
    ['2026-12-01T11:30:52', 0, R_FAKE],
  ]);
  assert.equal(lists.resets.length, 1);
  assert.equal(lists.cycles.length, 1);
  assert.equal(lists.resets[0].was, R_OLD);
});

test('兜底之后重置真的生效：按最后一次换周期重新记一条，只有一条', () => {
  const { lists, q } = run([
    ['2026-12-01T11:25:10', 0.4620, R_OLD],
    ['2026-12-01T11:28:01', 0, R_FAKE],
    ['2026-12-01T11:33:43', 0.4756, R_OLD], // 跳回，撤销
    ['2026-12-01T12:00:00', 0, T('2026-12-08T11:57:00')], // 又归零，这次生效
    ['2026-12-01T12:30:00', 0.01, T('2026-12-08T12:20:00')],
  ]);
  assert.equal(lists.resets.length, 1);
  assert.equal(lists.resets[0].at, T('2026-12-01T12:00:00'));
  assert.equal(lists.resets[0].after, T('2026-12-01T11:33:43'));
  assert.ok(near(lists.resets[0].from, 0.4756));
  assert.equal(lists.cycles.length, 1);
  assert.ok(near(q.u, 0.0136 + 0.01), `u = ${q.u}，旧周期净增 0.0136 + 新周期 0.01`);
});

test('刚离开的那段用过额度（≥ BLIP_USE）：不当误报，保持原来的算法（留分段、记来回跳次数）', () => {
  const used = BLIP_USE * 5;
  const { lists, q } = run([
    ['2026-12-01T11:25:10', 0.4620, R_OLD],
    ['2026-12-01T11:28:01', 0, R_FAKE],
    ['2026-12-01T11:30:52', used, R_FAKE], // 新周期里用了一点
    ['2026-12-01T11:33:43', 0.4756, R_OLD], // 跳回
    ['2026-12-01T11:36:00', used, R_FAKE], // 又跳到新周期
  ]);
  assert.equal(lists.resets.length, 1, '事件还在');
  assert.equal(lists.resets[0].flips, 1, '记了来回跳一次');
  assert.ok(q.p.length >= 1);
  assert.ok(near(q.u, 0.0136 + used, 1e-3), `u = ${q.u}，旧周期净增 + 新周期用量都算`);
});

test('跨天：前一天最后停在几乎没用过的兜底周期，今天第一笔读数跳回旧周期 → 通知撤销', () => {
  const prev = { r: R_FAKE, s: 0, l: 0, t: T('2026-12-01T23:58:00'), w: 'weekly', n: 'G', p: [[R_OLD, 0.4620, 0.4700]] };
  const qs = {}, lists = { resets: [{ k: 'k', id: 'gemini-weekly', n: 'G', w: 'weekly', at: T('2026-12-01T23:50:00'), after: 0, from: 0.47, was: R_OLD }],
    cycles: [{ k: 'k', id: 'gemini-weekly', n: 'G', start: R_OLD - 7 * 86400e3, end: T('2026-12-01T23:50:00'), used: 0.47, early: true }] };
  let undone = null;
  noteQuota(qs, bk(0.4705, R_OLD), () => prev, T('2026-12-02T00:03:00'), (b, ev) => { undone = recordReset(lists, 'k', b, T('2026-12-02T00:03:00'), ev); });
  assert.ok(undone && undone.undone, '撤销了');
  assert.equal(lists.resets.length, 0);
  assert.equal(lists.cycles.length, 0);
  assert.ok(near(qs['gemini-weekly'].s, 0.47), '从前一天停在旧周期的值接着算');
});

test('跨天：前一天最后停在用过额度的新周期，跳回旧周期 → 保持原来的行为（不通知）', () => {
  const prev = { r: R_FAKE, s: 0, l: 0.02, t: T('2026-12-01T23:58:00'), w: 'weekly', n: 'G', p: [[R_OLD, 0.4620, 0.4700]] };
  const qs = {};
  let called = 0;
  noteQuota(qs, bk(0.4705, R_OLD), () => prev, T('2026-12-02T00:03:00'), () => { called++; });
  assert.equal(called, 0);
});

test('撤销只动同一个周期的记录：别的周期的事件和周期记录不受影响', () => {
  const other = { k: 'k', id: 'gemini-weekly', n: 'G', w: 'weekly', at: T('2026-11-24T04:19:00'), after: 0, from: 0.08, was: T('2026-11-29T09:41:21') };
  const otherCyc = { k: 'k', id: 'gemini-weekly', n: 'G', start: T('2026-11-22T09:41:21'), end: T('2026-11-24T04:19:00'), used: 0.08, early: true };
  const lists = { resets: [other], cycles: [otherCyc] };
  const qs = {};
  const prev = () => null;
  for (const [at, used, reset] of [
    ['2026-12-01T11:25:10', 0.4620, R_OLD], ['2026-12-01T11:28:01', 0, R_FAKE], ['2026-12-01T11:33:43', 0.4756, R_OLD],
  ]) noteQuota(qs, bk(used, reset), prev, T(at), (b, ev) => recordReset(lists, 'k', b, T(at), ev));
  assert.deepEqual(lists.resets, [other]);
  assert.deepEqual(lists.cycles, [otherCyc]);
});

// inject.mjs 的 dropBlipSamples：删掉误报期间的 0% 采样，别的周期、别的桶、有用量的读数都不动
test('dropBlipSamples：只删兜底周期里已用几乎是 0 的读数', () => {
  const code = cutInject('function dropBlipSamples(', '// ---------- 每周额度预估');
  const env = { sm: null, logs: [], written: 0 };
  const UNREAD = Symbol('unread');
  const { dropBlipSamples } = new Function('readSamples', 'UNREAD', 'BLIP_USE', 'samePeriod', 'log', 'writeFileSafe', 'SAMPLES_FILE',
    code + '\nreturn { dropBlipSamples };')(() => env.sm, UNREAD, BLIP_USE, (a, b) => Math.abs(a - b) < 3600e3, (m) => env.logs.push(m), () => { env.written++; }, 'x.json');
  const good = [T('2026-12-01T11:25:10'), 'gemini-weekly', 0.462, R_OLD];
  env.sm = { v: 1, a: { k: [
    good,
    [T('2026-12-01T11:28:01'), 'gemini-weekly', 0, R_FAKE],
    [T('2026-12-01T11:30:52'), 'gemini-weekly', 0, R_FAKE],
    [T('2026-12-01T11:30:52'), '3p-weekly', 0, R_FAKE], // 别的桶：不动
    [T('2026-12-01T11:31:00'), 'gemini-weekly', 0.02, R_FAKE], // 有用量：不动
    [T('2026-12-01T11:33:43'), 'gemini-weekly', 0.4756, R_OLD],
  ] } };
  dropBlipSamples('k', 'gemini-weekly', R_FAKE);
  assert.equal(env.sm.a.k.length, 4);
  assert.equal(env.sm.a.k[0], good);
  assert.ok(env.sm.a.k.every((x) => !(x[1] === 'gemini-weekly' && x[2] === 0)), '兜底读数都删了');
  assert.equal(env.written, 1);
  dropBlipSamples('k', 'gemini-weekly', R_FAKE);
  assert.equal(env.written, 1, '没有可删的就不写文件');
  env.sm = { v: 1, a: {}, [UNREAD]: true };
  dropBlipSamples('k', 'gemini-weekly', R_FAKE); // 读不出来：不动
  assert.equal(env.written, 1);
});
