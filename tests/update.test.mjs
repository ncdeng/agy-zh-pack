// 在线更新（lib/update.mjs）：下载时换地址、记进度；面板上点“更新”以后照常刷新、显示进度和失败原因（2026-12-14）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, cut } from './_helpers.mjs';

const { downloadFiles, status } = await import(pathToFileURL(path.join(ROOT, 'lib/update.mjs')).href);
const A = 'https://a.example/', B = 'https://b.example/', C = 'https://c.example/';
const text = { 'plugin.json': '{}', 'inject.mjs': '// 注入', 'lib/x.mjs': 'x' };
const files = Object.entries(text).map(([f, t]) => [f, crypto.createHash('sha256').update(t).digest('hex'), Buffer.byteLength(t)]);
// 假的下载：bad 里的地址按函数出错或给错内容
const net = (bad = {}) => {
  const asked = [];
  return { asked, get: async (u) => {
    const b = [A, B, C].find((x) => u.startsWith(x)), rel = u.slice(b.length);
    asked.push(b[8] + ':' + rel);
    const r = bad[b] && bad[b](rel);
    if (r instanceof Error) throw r;
    return typeof r === 'string' ? r : text[rel];
  } };
};

test('下载：都正常时只用第一个地址，每个文件报一次进度，内容原样存下', async () => {
  const n = net(), saved = {}, prog = [];
  const last = await downloadFiles(files, [A, B], n.get, (rel, buf) => { saved[rel] = buf.toString('utf8'); }, (i, all) => prog.push(i + '/' + all));
  assert.equal(last, A);
  assert.deepEqual(saved, text);
  assert.deepEqual(prog, ['1/3', '2/3', '3/3']);
  assert.ok(n.asked.every((x) => x.startsWith('a:')));
});

test('下载：一个地址中途坏了就换下一个，后面的文件先用换到的那个；内容和清单对不上也换', async () => {
  let k = 0;
  const n = net({ [A]: () => (k++ ? Error('timeout') : undefined) }), saved = {};
  assert.equal(await downloadFiles(files, [A, B], n.get, (rel, buf) => { saved[rel] = buf.toString('utf8'); }), B);
  assert.deepEqual(saved, text);
  assert.deepEqual(n.asked, ['a:plugin.json', 'a:inject.mjs', 'b:inject.mjs', 'b:lib/x.mjs']);
  const m = net({ [A]: () => '被改过的内容' });
  assert.equal(await downloadFiles(files, [A, B], m.get, () => {}), B);
});

test('下载：所有地址都不行时报出哪个文件、每个地址的原因，不存这个文件', async () => {
  const saved = [];
  const n = net({ [A]: (f) => (f === 'inject.mjs' ? Error('HTTP 404') : undefined), [B]: () => 'x' });
  await assert.rejects(downloadFiles(files, [A, B], n.get, (rel) => saved.push(rel)), /没下载到 inject\.mjs（a\.example: HTTP 404；b\.example: 文件校验不对）/);
  assert.deepEqual(saved, ['plugin.json']);
});

test('存文件出错（磁盘满、没权限）不当成下载问题，不换地址重试', async () => {
  const n = net();
  await assert.rejects(downloadFiles(files, [A, B], n.get, () => { throw Error('ENOSPC'); }), /ENOSPC/);
  assert.deepEqual(n.asked, ['a:plugin.json']);
});

test('进度 2 分钟没动静（更新到一半 Antigravity 被关掉）算没装上，面板重新给出按钮', (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-upd-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const ctx = { root: dataDir, dataDir, zh: { version: '2.0.0', status: () => ({ online: true, remote: { meta: { latest: '2.0.1' } } }) } };
  const at = (ms) => fs.writeFileSync(path.join(dataDir, 'update-state.json'), JSON.stringify({ status: 'downloading', done: 3, total: 18, at: Date.now() - ms }));
  at(60e3);
  assert.equal(status(ctx).state.status, 'downloading');
  at(130e3);
  assert.equal(status(ctx).state.status, 'failed');
});

// 面板网页里的 install：取原代码，装上假的页面和接口
function page(o) {
  const src = cut('lib/panel.mjs', 'let updating = false;', '// 图标字体');
  const el = {};
  const $ = (id) => (id === 'b-upd' && o.noButton ? null : (el[id] = el[id] || { textContent: '', innerHTML: '' }));
  const log = { refresh: 0 };
  const f = new Function('$', 'api', 'refresh', 'say', 'esc', 'busy', src + '\nreturn { install, set: (v) => { inProg = v; } };')(
    $, o.api, async () => { log.refresh++; if (o.onRefresh) o.onRefresh($, f); }, (en, zh) => zh, String, false);
  return { ...f, el, log };
}

test('点“更新”：按钮马上变灰、写“准备中…”，请求没回来时就刷新；再点不重复发请求', async () => {
  let done, sent = 0;
  const p = page({ api: () => { sent++; return new Promise((r) => { done = r; }); } });
  const a = p.install('2.0.1'); p.install('2.0.1');
  assert.deepEqual([p.el['b-upd'].disabled, p.el['b-upd'].textContent, sent], [true, '准备中…', 1]);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(p.log.refresh, 1); // 请求还没回来
  done({}); await a;
  assert.equal(p.log.refresh, 2);
  assert.equal(p.el['b-upd'].disabled, false);
});

test('更新出错：横幅里已经写了原因就不重复；横幅里没有的写在顶上；插件还在接着装时不报错', async () => {
  const fail = (m) => async () => { throw Error(m); };
  const a = page({ api: fail('没有可以装的新版本') }); await a.install('2.0.1');
  assert.match(a.el.msg.innerHTML, /没有可以装的新版本/);
  const b = page({ api: fail('没下载到 x'), onRefresh: ($) => { $('s-banner').textContent = '上次没装上没下载到 x'; } }); await b.install('2.0.1');
  assert.equal(b.el.msg.innerHTML, '');
  const c = page({ api: fail('HTTP 502'), onRefresh: ($, f) => f.set(true) }); await c.install('2.0.1');
  assert.equal(c.el.msg.innerHTML, '');
});

test('接线：“更新”按钮走 install；更新期间约每秒刷新一次；进度写第几个 / 一共几个', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib/panel.mjs'), 'utf8');
  assert.match(src, /on\('b-upd', \(\) => install\(u\.latest\)\);/);
  assert.match(src, /updating \|\| inProg \|\| connecting \? 900 :/);
  assert.match(src, /'正在下载 ' \+ stt\.done \+ '\/' \+ stt\.total/);
});

test('插件刚启动还没连过调试端口：写“正在连接…”，不出“没带调试端口参数”的横幅；确实没开才出', () => {
  const src = cut('lib/panel.mjs', '  connecting = st.port.ok === null;', '  if (st.port.ok && st.lockHeld && st.noWindow) {').replace(/\\`/g, '`');
  const run = (ok) => {
    const seen = {};
    const h = new Function('st', 'rl', 'u', 'modified', 'say', 'put', 'dot', 'let connecting;\n' + src + '\nreturn h;')(
      { port: { ok }, lockHeld: true, noWindow: false }, { supported: true }, { available: false }, false, (en, zh) => zh, (id, v) => { seen[id] = v; }, () => '');
    return [seen.pill, /没带调试端口参数/.test(h)];
  };
  assert.deepEqual(run(null), ['正在连接…', false]);
  assert.deepEqual(run(false), ['没连上', true]);
  assert.deepEqual(run(true), ['一切正常', false]);
});
