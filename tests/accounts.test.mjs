// 换账号（2026-12-12，lib/accounts.mjs）：同一台电脑先后登录几个账号时，推 cap 只用这个账号在用的时段
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { ROOT, cut, cutInject, T, H, D, near } from './_helpers.mjs';

const { acctKey, parseLogins, cliOff, accountSpans } = await import(pathToFileURL(path.join(ROOT, 'lib/accounts.mjs')).href);
const A = acctKey('old@example.com'), B = acctKey('new@example.com');

test('账号键和状态栏算的一样', () => {
  const fnv = new Function(cut('statusbar.js', '  const fnv = ', '  const acctOf = ') + '\nreturn fnv;')();
  for (const e of ['old@example.com', 'New.User+1@Example.com ', '中文@例子.cn']) assert.equal(acctKey(e), fnv(e.trim().toLowerCase()), e);
});

test('CLI 日志里的登录记录：只认 applyAuthResult，年份按文件时间，跨年的日志算上一年', () => {
  const text = ['I1212 11:45:38.341238  442316 browser.go:170] consumerOAuth: authenticated successfully as new@example.com',
    'I1212 11:45:38.341238  442316 server_oauth.go:314] applyAuthResult: email=New@example.com, authMethod=consumer, quotaProject=',
    'some text applyAuthResult: email=x@y.z', 'I1212 12:00:00.000000  1 server_oauth.go:314] applyAuthResult: email=, authMethod=consumer'].join('\r\n');
  assert.deepEqual(parseLogins(text, T('2026-12-12T14:00:00')), [[T('2026-12-12T11:45:38'), B]]);
  assert.deepEqual(parseLogins('I1231 23:59:00.1 1 a.go:1] applyAuthResult: email=old@example.com, x', T('2027-01-01T08:00:00')), [[T('2026-12-31T23:59:00'), A]]);
});

test('cliOff：CLI 登录着别的账号的时段；连着几次登录别的账号合成一段；第一次登录以前不算', () => {
  const l = [[10, A], [20, A], [30, B], [50, A]];
  assert.deepEqual(cliOff(l, B, 0, 100), [[10, 30], [50, null]]);
  assert.deepEqual(cliOff(l, A, 0, 100), [[30, 50]]);
  assert.deepEqual(cliOff(l, B, 15, 40), [[15, 30]]);
  assert.deepEqual(cliOff(l, B, 30, 50), [], '周期里一直是自己');
  assert.deepEqual(cliOff([], B, 0, 100), []);
});

// 12-12 的真实时间线：旧账号用到 12-11 23:53，CLI 在 11:45:38 换成新账号，桌面版 14:37 第一次见到新账号，那时已经用了 62.9%
const reset = T('2026-12-13T11:10:22'), start = reset - 7 * D, now = T('2026-12-12T15:00:00');
const oldSeen = [T('2026-12-06T17:27:45'), T('2026-12-08T10:00:00'), T('2026-12-11T23:53:16')];
const logins = [[T('2026-12-11T22:37:16'), A], [T('2026-12-12T00:02:11'), A], [T('2026-12-12T11:45:38'), B], [T('2026-12-12T11:51:51'), B]];
const t0 = T('2026-12-12T14:37:41');
test('周期中间换过来的账号：从第一次见到它的时候算起，以前用掉的比例不算', () => {
  const r = accountSpans({ mine: [[t0, 0.6293, reset], [t0 + 11 * 60e3, 0.6361, reset]], others: oldSeen, logins, key: B, start, end: now, reset });
  assert.deepEqual(r.spans, [[t0, null, 0.6293, null]]);
  assert.deepEqual(r.off, [[logins[0][0], logins[2][0]]]);
  // 5 小时额度（11:18 开始）：桌面版这 5 小时没见过旧账号，整段都算；CLI 11:45:38 以前是旧账号的，不算
  const s5 = T('2026-12-12T11:18:54');
  assert.deepEqual(accountSpans({ mine: [], others: oldSeen, logins, key: B, start: s5, end: now, reset: s5 + 5 * H }),
    { spans: [[s5, null, 0, null]], off: [[s5, logins[2][0]]] });
});

test('换出去又换回来：中间那段不算给任何一个账号；只见过一个账号时返回 null', () => {
  const s = 0, r = 7 * D, m = [[1 * H, 0.1, r], [10 * H, 0.2, r], [50 * H, 0.5, r], [60 * H, 0.6, r]];
  const run = (others, mine = m, more = {}) => accountSpans({ mine, others, logins: [], key: A, start: s, end: 70 * H, reset: r, ...more });
  assert.equal(run([]), null);
  assert.equal(run([-5]), null, '周期开始以前见过的不算');
  assert.deepEqual(run([30 * H]).spans, [[0, 10 * H, 0, 0.2], [50 * H, null, 0.5, null]]);
  assert.deepEqual(run([30 * H, 65 * H]).spans, [[0, 10 * H, 0, 0.2], [50 * H, 60 * H, 0.5, 0.6]], '最后又换走了');
  assert.deepEqual(run([5 * H, 30 * H, 55 * H]).spans, [[0, 1 * H, 0, 0.1], [60 * H, null, 0.6, null]], '只有一笔读数的那几段没有长度，不要');
  assert.deepEqual(run([30 * H], m.map((x) => [x[0], x[1], r + D])).spans, [], '别的周期的读数不要');
  assert.deepEqual(run([], [], { dayOther: true }), { spans: [], off: [] }, '采样过期了，只知道那几天有别的账号');
});

// 状态栏：按时段算花费、推 cap
// 时间固定在时间线里的 now：cap5 会看重置时间过没过，用真实时间的话过了那一刻测试就挂
const mkCap = (S, cost) => new Function('S', 'cycleCost', 'WEEK_MS', 'mdhm', 'pctTx', 'Date',
  cut('statusbar.js', '  const mixOf = ', '  // 离某个时刻还有多久') + '\nreturn { weekCap, cap5, mixCost, mixOf };')(
  S, cost, 7 * D, (ms) => new Date(ms).toISOString(), (f) => (f * 100).toFixed(1) + '%', { now: () => now });
test('weekCap / cap5：换过账号时 = 时段里的花费 ÷ 增加的已用；没换过时和原来一样', () => {
  const asks = [];
  const cost = (grp, a, b, off) => { asks.push([a, b, off]); return a === start ? { usd: 481, tok: 1e9, exact: true, failed: 0 } : { usd: 20, tok: 1e8, exact: true, failed: 0 }; };
  const base = { account: { key: B }, history: { acct: { key: B }, mix: null } };
  const plain = mkCap(base, cost).weekCap('gemini', { used: 0.64, reset });
  assert.deepEqual(plain, { usd: 481, tok: 1e9, failed: 0, cap: 481 / 0.64, capTok: 1e9 / 0.64, rough: false, exact: true });
  const off = [[1, 2]];
  const S = { account: { key: B }, history: { acct: { key: B }, mix: { 'gemini-weekly': { reset, spans: [[t0, null, 0.6293, null]], off }, 'gemini-5h': { reset: now + H, spans: [[now - 4 * H, null, 0, null]], off } } } };
  const f = mkCap(S, cost);
  asks.length = 0;
  const r = f.weekCap('gemini', { used: 0.7093, reset });
  assert.deepEqual(asks, [[t0, Infinity, off]]);
  assert.ok(near(r.cap, 250) && r.usd === 20 && r.rough && near(r.mixUsed, 0.08), JSON.stringify(r));
  assert.match(r.mix, /^换过账号：只算这个号 .* 起的，已用 \+8\.0%$/);
  const few = f.weekCap('gemini', { used: 0.6693, reset });
  assert.equal(few.cap, 0, '新增不到 5% 不推：读数会上下浮动，推出来差得远');
  assert.match(few.mix, /\+4\.0%，满 5% 再推上限$/);
  assert.equal(f.weekCap('gemini', { used: 0.62, reset }).mixUsed, 0, '读数比开始时还低：当成没有新增');
  assert.ok(near(f.cap5('gemini', 0.2, now + H).cap, 100), '5 小时从 0 开始，除以全部已用');
  assert.equal(f.weekCap('3p', { used: 0.5, reset }).mix, undefined, '别的桶照原来的');
  assert.equal(f.weekCap('gemini', { used: 0.01, reset: reset + 7 * D }).mix, undefined, '已经是下一个周期');
  // 花费还在按整天算：不推
  const g = mkCap(S, () => ({ usd: 72, tok: 1, exact: false, failed: 0 }));
  assert.equal(g.weekCap('gemini', { used: 0.7093, reset }).cap, 0);
  // 刚换账号，历史还是上一个账号的
  S.account = { key: A };
  const w = f.weekCap('gemini', { used: 0.8, reset });
  assert.ok(w.cap === 0 && w.usd === 0 && /刚换账号/.test(w.mix));
});

test('cycleCost / callsPart：CLI 登录着别的账号的时段，CLI 的调用不算', async () => {
  const days = { '2026-12-10': { models: { Neon: [30, 5, 1, 1, 0, 1] }, cli: { models: { Neon: [20, 3, 1, 0, 0, 1] } } }, '2026-12-11': { models: { Neon: [7, 1, 0, 0, 0, 0] } } };
  const parts = [];
  const cycleCost = new Function('S', 'dayName', 'pad', 'dayRecord', 'modelGroup', 'callsPart',
    cut('statusbar.js', '  const cycleCost = ', '  // 以前的周期（注入程序记的 cycles') + '\nreturn cycleCost;')(
    {}, () => '2026-12-11', (n) => String(n).padStart(2, '0'), (n) => days[n], () => 'gemini', (...a) => { parts.push(a); return { usd: 1, tok: 1, failed: 0, wait: false }; });
  const s = T('2026-12-10T00:00:00');
  assert.equal(cycleCost('gemini', s, Infinity).usd, 37);
  assert.equal(parts.length, 0);
  assert.equal(cycleCost('gemini', s, Infinity, [[s - H, s + D]]).usd, 17, '一整天都是别的账号：减掉 CLI 的');
  assert.equal(parts.length, 0);
  assert.equal(cycleCost('gemini', s, Infinity, [[s + H, s + 2 * H]]).usd, 8, '有一段是别的账号：那天按调用时间算');
  assert.equal(parts[0][1], '2026-12-10');
  // callsPart
  const S = { lsHeaders: {}, cliAsk() {}, loadCalls: async () => ({ rows: [{ at: s + H, usage: { usd: 5, tok: 5 } }], convs: 1, failed: 0 }), cliCalls: { '2026-12-10': { ready: true } } };
  const callsPart = new Function('S', 'dayName', 'dayRecord', 'callCost', 'callNames', 'modelGroup', 'cliRows', 'P', 'refreshPanel', 'document',
    cut('statusbar.js', '  S.capPart = S.capPart || {};', '  // 一段时间（start～end') + '\nreturn callsPart;')(
    S, () => '2026-12-11', () => days['2026-12-10'], (u) => ({ usd: u.usd, pr: { name: 'Neon' }, inp: u.tok, cr: 0, cw: 0, out: 0 }), () => '', () => 'gemini',
    () => [{ at: s + H, usage: { usd: 10, tok: 1 } }, { at: s + 3 * H, usage: { usd: 100, tok: 1 } }], '.p', () => {}, { querySelector: () => null });
  callsPart('gemini', '2026-12-10', s, Infinity);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(callsPart('gemini', '2026-12-10', s, Infinity).usd, 115);
  assert.equal(callsPart('gemini', '2026-12-10', s, Infinity, [[s, s + 2 * H]]).usd, 105, '桌面版的照算，CLI 只去掉那一段');
  assert.equal(callsPart('gemini', '2026-12-10', s, Infinity, [[s + 2 * H, null]]).usd, 15);
});

// 注入程序：读日志、拼出交给页面的 mix；邮箱不进任何输出
test('accountMix：从采样和 CLI 日志算出每个桶的时段；日志只读新增的部分', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agymix-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.gemini', 'antigravity-cli', 'log');
  fs.mkdirSync(dir, { recursive: true });
  const clock = { now };
  const line = (ts, e) => `I${ts} 1 server_oauth.go:314] applyAuthResult: email=${e}, authMethod=consumer\n`;
  const log = path.join(dir, 'cli-20261212_000211.log');
  const put = (text) => { fs.appendFileSync(log, text); fs.utimesSync(log, clock.now / 1000, clock.now / 1000); };
  put(line('1212 00:02:11.802272', 'old@example.com'));
  const samples = { v: 1, a: { [A]: oldSeen.map((x) => [x, 'gemini-weekly', 0.5, T('2026-12-13T05:55:38')]), [B]: [[t0, 'gemini-weekly', 0.6293, reset], [t0, '3p-weekly', 0, 0]] },
    f: { [B]: [[t0, 'gemini-5h', 0.1719, T('2026-12-12T16:18:54')]] } };
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } }
  const { accountMix } = new Function('fs', 'path', 'os', 'SAMPLES_KEEP_MS', 'parseLogins', 'accountSpans', 'readSamples', 'isObj', 'dayMs', 'Date',
    cutInject('const CLI_LOG_DIR = ', '// ---------- 每周额度预估（') + '\nreturn { accountMix };')(
    fs, path, { homedir: () => home }, 8 * D, parseLogins, accountSpans, () => samples, (o) => !!o && typeof o === 'object' && !Array.isArray(o),
    (d) => T(d + 'T00:00:00'), FakeDate);
  const h = { days: {} };
  let m = accountMix(h, B);
  assert.deepEqual(Object.keys(m).sort(), ['gemini-5h', 'gemini-weekly'], '没开始的桶（重置时间 0）不列');
  assert.deepEqual(m['gemini-weekly'], { reset, spans: [[t0, null, 0.6293, null]], off: [[T('2026-12-12T00:02:11'), null]] });
  clock.now += 31e3;
  put('x'.repeat(5000) + '\n' + line('1212 11:45:38.341238', 'new@example.com'));
  m = accountMix(h, B);
  assert.deepEqual(m['gemini-weekly'].off, [[T('2026-12-12T00:02:11'), T('2026-12-12T11:45:38')]]);
  assert.deepEqual(m['gemini-5h'].off, [[T('2026-12-12T11:18:54'), T('2026-12-12T11:45:38')]]);
  assert.ok(!/example/.test(JSON.stringify(m)), '不带邮箱');
  // 只有一个账号：null
  delete samples.a[A]; clock.now += 31e3;
  fs.rmSync(log);
  assert.equal(accountMix(h, B), null);
});
