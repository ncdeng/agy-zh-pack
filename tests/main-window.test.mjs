// 认主窗口（2026-12-12）：Antigravity 2.40.0 起主窗口从 https 改成 http；内置浏览器里的本地开发页面也是 http://127.0.0.1，不能注入
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { cutInject, read } from './_helpers.mjs';

const code = cutInject('const DAEMON_DIR = ', '// ---------- 主循环');
// 造一个假的用户目录（里面有后台写的 hub_<端口>.json），再求值这段代码
function load(t, { env = {}, hubs = [], prefix = '', clock = { now: 1e12 }, port = { ok: true, since: 0 } } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agyhub-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.gemini', 'antigravity', 'daemon');
  fs.mkdirSync(dir, { recursive: true });
  for (const p of hubs) fs.writeFileSync(path.join(dir, `hub_${p}.json`), '{}');
  const logs = [], sessions = new Map();
  const api = new Function('fs', 'path', 'os', 'process', 'URL_PREFIX', 'sessions', 'portState', 'log', 'Date',
    code + '\nreturn { isMainWindow, windowsSeen, noWindowFound, noWindowMs };')(
    fs, path, { homedir: () => home }, { env }, prefix, sessions, port, (m) => logs.push(m), { now: () => clock.now });
  return { ...api, logs, sessions, clock };
}
const page = (url, type = 'page') => ({ type, url });

test('2.40.0 的 http 主窗口：端口是后台的才认', (t) => {
  const a = load(t, { env: { ANTIGRAVITY_LS_ADDRESS: 'localhost:59068' } });
  assert.ok(a.isMainWindow(page('http://127.0.0.1:59068/?project=x')), '和启动插件的后台同一个端口');
  assert.ok(a.isMainWindow(page('http://127.0.0.1:59068/#t=abc')));
  for (const u of ['http://127.0.0.1:3000/', 'http://127.0.0.1:5906/', 'http://127.0.0.1:590680/', 'http://localhost:59068/',
    'http://127.0.0.1.evil.com:59068/', 'http://example.com/http://127.0.0.1:59068/', 'data:text/html,x', 'about:blank']) {
    assert.ok(!a.isMainWindow(page(u)), u);
  }
  assert.ok(!a.isMainWindow(page('http://127.0.0.1:59068/', 'iframe')), '只认 page');
  const b = load(t, { hubs: ['61000'] });
  assert.ok(b.isMainWindow(page('http://127.0.0.1:61000/')), '没有环境变量时看 hub_<端口>.json');
  assert.ok(!b.isMainWindow(page('http://127.0.0.1:61001/')));
  const c = load(t, { env: { ANTIGRAVITY_LS_ADDRESS: 'localhost:59068' }, hubs: ['61000'] });
  assert.ok(c.isMainWindow(page('http://127.0.0.1:61000/')), '后台重启换了端口');
});

test('2.39 及以前、SSH 远程窗口：https 照旧认', (t) => {
  const a = load(t);
  assert.ok(a.isMainWindow(page('https://127.0.0.1:62832/c/abc')));
  assert.ok(!a.isMainWindow(page('https://example.com/')));
  const b = load(t, { prefix: 'http://127.0.0.1:9' });
  assert.ok(b.isMainWindow(page('http://127.0.0.1:9123/')), '测试用的前缀');
  assert.ok(!b.isMainWindow(page('https://127.0.0.1:62832/')), '设了前缀就只按前缀');
});

test('一直认不出主窗口：满 1 分钟才算，日志只记一次、不记别的网站的地址', (t) => {
  const clock = { now: 1e12 }, port = { ok: true, since: 1e12 };
  const a = load(t, { clock, port });
  const targets = [page('http://127.0.0.1:59068/?project=secret'), page('https://bank.example.com/acct?id=1'), page('plugin://x/', 'iframe')];
  a.windowsSeen(targets);
  assert.ok(!a.noWindowFound());
  assert.equal(a.logs.length, 0);
  clock.now += 61e3;
  a.windowsSeen(targets); a.windowsSeen(targets);
  assert.ok(a.noWindowFound());
  assert.equal(a.logs.length, 1);
  assert.match(a.logs[0], /pages: http:\/\/127\.0\.0\.1:59068, https:$/);
  a.sessions.set('1', {});
  a.windowsSeen(targets);
  assert.ok(!a.noWindowFound(), '连上以后清掉');
  a.sessions.clear();
  a.windowsSeen(targets);
  assert.ok(!a.noWindowFound(), '重新计时');
  // 端口刚连上：前面等了很久也不算
  const p2 = { ok: true, since: clock.now };
  const b = load(t, { clock, port: p2 });
  clock.now += 30e3;
  b.windowsSeen(targets);
  assert.equal(b.logs.length, 0);
});

// 没有窗口时 checkRemote 用 Node 下载，有窗口时照旧走页面
test('没有窗口时在线检查用 Node 下载', async () => {
  const src = cutInject('async function nodeFetch(', '// 把在线数据交给已打开的窗口');
  const run = async (sess, mk = {}) => {
    const calls = [], logs = [], remote = { state: {}, meta: null };
    const sessions = new Map(sess);
    const meta = JSON.stringify({ schema: 1, latest: '9.9.9', date: '2026-12-12' });
    const checkRemote = new Function('sessions', 'remote', 'REMOTE_BASES', 'REMOTE_REF_URL', 'REMOTE_FILES', 'REMOTE_CHECK', 'REMOTE_DIR', 'WITH_SCHEMA',
      'PACK_VERSION', 'REMOTE_EVERY_MS', 'REMOTE_RETRY_MS', 'process', 'chooseSource', 'checkMeta', 'pageFetch', 'fetch', 'fs', 'remoteFile', 'log', 'saveRemoteState', 'pushRemote', 'remoteBusy', 'remoteNextAt', 'marketOn',
      src + '\nreturn checkRemote;')(sessions, remote, ['https://m/@main/'], '', mk.files || [['meta', 'data/meta.json']], { meta: (o) => o, market: (o) => o }, 'x', new Set(['meta']),
      '2.0.0', 1, 1, { env: {} }, async (o) => ({ base: 'https://m/@main/', fileBase: 'https://m/@main/', metaText: await o.fetchText('https://m/meta.json'), notes: [] }), (o) => o,
      async (s, u) => { calls.push('page ' + u); return meta; }, async (u) => { calls.push('node ' + u); return { ok: true, text: async () => meta }; },
      { mkdirSync() {}, writeFileSync() {} }, (x) => x, (m) => logs.push(m), () => {}, async () => {}, false, 0, () => !!mk.on);
    await checkRemote();
    return { calls, logs, remote };
  };
  const none = await run([]);
  assert.deepEqual(none.calls, ['node https://m/meta.json']);
  assert.equal(none.remote.meta.latest, '9.9.9');
  assert.match(none.logs[0], /no window, fetched by node/);
  const one = await run([['1', { ws: { readyState: 1 }, scriptId: 'a' }]]);
  assert.deepEqual(one.calls, ['page https://m/meta.json']);
  const connecting = await run([['1', { ws: { readyState: 0 } }]]);
  assert.deepEqual(connecting.calls, [], '窗口正在连：这一轮不查');
  // 插件市场的译文（v2.0.39）：开关打开才下载，关掉就不下载
  const files = [['meta', 'data/meta.json'], ['market', 'i18n/zh-CN.market.json']];
  assert.deepEqual((await run([], { files, on: false })).calls, ['node https://m/meta.json']);
  const on = await run([], { files, on: true });
  assert.deepEqual(on.calls, ['node https://m/meta.json', 'node https://m/@main/i18n/zh-CN.market.json']);
  assert.ok(on.remote.market);
});

test('认不出窗口时：轮询会查新版本，面板不再显示“一切正常”', () => {
  const tick = cutInject('async function tick() {', '// ---------- 插件面板停在');
  assert.match(tick, /PLUGIN && noWindowMs\(\) >= NO_WINDOW_MS/);
  assert.match(tick, /!isMainWindow\(t\)\) continue;/);
  const panel = read('lib/panel.mjs');
  assert.match(panel, /st\.noWindow \? \['bad', say\('[^']+', '没认出窗口'\)\]/);
  assert.match(panel, /没认出 Antigravity 的主窗口/);
});
