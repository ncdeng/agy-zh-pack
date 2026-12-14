// 自动更新插件（lib/update.mjs，2026-12-14）：默认关；新版本发布满 1 天才装；失败后 6 小时内不再试；装好后提示一次
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, cut, cutInject, read } from './_helpers.mjs';

const U = await import(pathToFileURL(path.join(ROOT, 'lib/update.mjs')).href);
const R = await import(pathToFileURL(path.join(ROOT, 'lib/relaunch.mjs')).href);
const H = 3600e3, NOW = Date.parse('2026-12-20T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

function fake(t, o = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-auto-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const s = { online: true, lockHeld: true, okAt: NOW - H, meta: { latest: '2.0.1', date: '2026-12-18', at: iso(NOW - 30 * H) }, ...o };
  const log = [], toasts = [];
  const ctx = { root: dataDir, dataDir, zh: {
    version: '2.0.0', log: (m) => log.push(m), status: () => ({ online: s.online, lockHeld: s.lockHeld, remote: { meta: s.meta, st: { okAt: s.okAt } } }),
    fetchText: async () => { s.fetched = (s.fetched || 0) + 1; throw Error('HTTP 503'); }, lastGoodBase: () => '', remoteBases: () => ['https://a.example/@main/'],
    toast: async (x) => { if (s.hidden) return false; toasts.push(x); return true; },
  } };
  const file = (f) => path.join(dataDir, f);
  return { ctx, s, log, toasts, json: (f) => JSON.parse(fs.readFileSync(file(f), 'utf8')), put: (f, v) => fs.writeFileSync(file(f), JSON.stringify(v)) };
}

test('默认关；打开以后才装。开关和“没带调试端口时”的设置存在同一个文件，互不冲掉', (t) => {
  const f = fake(t);
  assert.equal(U.getAuto(f.ctx), false);
  assert.equal(U.autoDue(f.ctx, NOW), '');
  R.setMode(f.ctx, 'auto');
  U.setAuto(f.ctx, true);
  assert.deepEqual(f.json('settings.json'), { relaunch: 'auto', autoUpdate: true });
  assert.equal(U.autoDue(f.ctx, NOW), '2.0.1');
  R.setMode(f.ctx, 'never');
  assert.equal(U.getAuto(f.ctx), true);
  U.setAuto(f.ctx, false);
  assert.equal(U.autoDue(f.ctx, NOW), '');
  assert.equal(R.getMode(f.ctx), 'never');
});

test('发布满 1 天才装：有发布时刻按时刻算；只有日期按那天（北京时间）结束算；都没有就不自动装', (t) => {
  const f = fake(t);
  const at = (m) => U.autoAt(f.ctx, { latest: '2.0.1', ...m });
  assert.equal(at({ at: '2026-12-19T05:00:00.000Z', date: '2026-12-19' }), Date.parse('2026-12-20T05:00:00Z'));
  assert.equal(at({ date: '2026-12-19' }), Date.parse('2026-12-21T00:00:00+08:00'));
  assert.equal(at({}), 0);
  assert.equal(at({ date: '', at: 'x' }), 0);
  U.setAuto(f.ctx, true);
  f.s.meta = { latest: '2.0.1', at: iso(NOW - 24 * H + 60e3) };
  assert.equal(U.autoDue(f.ctx, NOW), '');
  assert.equal(U.autoDue(f.ctx, NOW + 2 * 60e3), '2.0.1');
  f.s.meta = { latest: '2.0.1' };
  assert.equal(U.autoDue(f.ctx, NOW), '');
});

test('这些情况不自动装：没有新版本、版本撤回了、在线更新关着、待命的进程、版本信息是 12 小时以前查的', (t) => {
  const f = fake(t);
  U.setAuto(f.ctx, true);
  for (const o of [{ meta: { ...f.s.meta, latest: '2.0.0' } }, { meta: { ...f.s.meta, latest: '1.9.9' } }, { meta: null }, { online: false }, { lockHeld: false }, { okAt: NOW - 13 * H }, { okAt: 0 }]) {
    const keep = { ...f.s };
    Object.assign(f.s, o);
    assert.equal(U.autoDue(f.ctx, NOW), '', JSON.stringify(o));
    Object.assign(f.s, keep);
  }
  assert.equal(U.autoDue(f.ctx, NOW), '2.0.1');
});

test('自动装失败：原因留给面板显示；6 小时内不再试这个版本，出了更新的版本照样按它自己的时间装', async (t) => {
  const now = Date.now();
  const f = fake(t, { okAt: now, meta: { latest: '2.0.1', at: iso(now - 30 * H) } });
  U.setAuto(f.ctx, true);
  await U.autoTick(f.ctx);
  assert.equal(f.json('update-state.json').status, 'failed');
  assert.match(f.json('update-state.json').error, /HTTP 503/);
  const n = f.s.fetched;
  await U.autoTick(f.ctx);
  assert.equal(f.s.fetched, n);
  f.s.okAt = now + 6 * H;
  assert.equal(U.autoDue(f.ctx, now + 5.9 * H), '');
  assert.equal(U.autoDue(f.ctx, now + 6.1 * H), '2.0.1');
  f.s.meta = { latest: '2.0.2', at: iso(now - 25 * H) };
  assert.equal(U.autoDue(f.ctx, now), '2.0.2');
});

test('自动装好后在看得见的窗口里提示一次；窗口看不见就下次再提示；自己点“更新”装的不提示', async (t) => {
  const f = fake(t, { meta: { latest: '2.0.0' }, hidden: true });
  const st = { status: 'installed', version: '2.0.0', from: '1.9.9', auto: true, at: 123 };
  f.put('update-state.json', st);
  await U.autoTick(f.ctx);
  assert.deepEqual(f.toasts, []);
  f.s.hidden = false;
  await U.autoTick(f.ctx); await U.autoTick(f.ctx);
  assert.deepEqual(f.toasts, ['agy-zh 已自动更新到 v2.0.0']);
  assert.deepEqual(f.json('update-state.json'), { ...st, told: true });
  f.put('update-state.json', { ...st, auto: undefined });
  await U.autoTick(f.ctx);
  f.put('update-state.json', { ...st, version: '2.0.5' }); // 装好了但现在跑的不是它（被换回旧版本）
  await U.autoTick(f.ctx);
  assert.equal(f.toasts.length, 1);
});

test('面板拿到的状态：开关和最早自动装的时间', (t) => {
  const f = fake(t);
  const s = U.status(f.ctx);
  assert.equal(s.auto, false);
  assert.equal(s.autoAt, NOW - 6 * H);
});

test('meta.json 的发布时刻：格式对才收，旧的没有这一项也能用；发版脚本会写上', () => {
  const src = cutInject('function checkMeta(o) {', 'const REMOTE_CHECK');
  const check = new Function('isObj', 'DAY_RE', src + '\nreturn checkMeta;')((o) => !!o && typeof o === 'object', /^\d{4}-\d{2}-\d{2}$/);
  const m = { schema: 1, latest: '2.0.35', date: '2026-12-15' };
  assert.deepEqual(check(m), { latest: '2.0.35', date: '2026-12-15' });
  assert.equal(check({ ...m, at: '2026-12-15T05:11:01.123Z' }).at, '2026-12-15T05:11:01.123Z');
  for (const at of ['2026-12-15', 'x', 5, '2026-99-99T00:00:00Z']) assert.equal('at' in check({ ...m, at }), false, String(at));
  assert.match(read('tools/publish.mjs'), /j\.at = new Date\(\)\.toISOString\(\)/);
});

test('提示条：窗口看不见时返回 false、不加元素；看得见时写上文字，文字里的引号和标签原样显示', async () => {
  const src = cutInject('  toast: async (text) => {', '  // 在线更新：马上查一次');
  const run = async (hidden, text) => {
    const added = [];
    const document = { hidden, body: { append: (e) => added.push(e) }, createElement: () => ({ setAttribute() {}, style: {}, remove() {} }) };
    const send = async (m, p) => ({ result: { value: new Function('document', 'setTimeout', 'return ' + p.expression)(document, () => {}) } });
    const o = new Function('sessions', 'return {' + src + '};')(new Map([['a', { send }]]));
    return [await o.toast(text), added.map((e) => e.textContent)];
  };
  assert.deepEqual(await run(true, 'x'), [false, []]);
  assert.deepEqual(await run(false, '更新到 "v1" `${x}` <b>'), [true, ['更新到 "v1" `${x}` <b>']]);
});

test('接线：sidecar 启动自动更新；面板的开关和“以后自动更新”都走 auto-update', () => {
  assert.match(read('sidecars/core/main.mjs'), /^update\.startAutoUpdate\(ctx\);/m);
  const p = read('lib/panel.mjs');
  assert.match(p, /case 'auto-update': ctx\.update\.setAuto\(ctx, !!a\.on\)/);
  assert.match(p, /on\('b-auto', \(\) => act\(\{ action: 'auto-update', on: true \}/);
  assert.match(p, /on\('t-auto', \(\) => act\(\{ action: 'auto-update', on: !u\.auto \}/);
  assert.ok(cut('lib/panel.mjs', "  if (u.available || prog) {", "  if (stt.status === 'failed'").includes('id="b-auto"'));
});
