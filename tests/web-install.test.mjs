// 一行命令安装（package/install.sh、package/install.ps1、package/web-install.mjs）：入口脚本的写法约束、下载脚本的纯函数、
// README 里的命令和脚本一致。不联网。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, read, readJson } from './_helpers.mjs';

process.env.AGY_ZH_LANG = 'zh'; // 报错的语言在加载时就定了：固定用中文，英文系统上（例如 GitHub Actions）结果也一样
const W = await import(pathToFileURL(path.join(ROOT, 'package/web-install.mjs')).href);
const PS1 = read('package/install.ps1');
const SH = read('package/install.sh');
const codeOf = (src, comment) => src.split(/\r?\n/).filter((l) => !l.trim().startsWith(comment)).join('\n');

test('install.ps1：只有 ASCII 字符；没有 exit（iex 下会关掉用户的窗口）；每句提示都有英文，中文的 base64 能解出中文', () => {
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(PS1), 'install.ps1 里有非 ASCII 字符');
  assert.doesNotMatch(codeOf(PS1, '#'), /\bexit\b/i);
  const msgs = [...codeOf(PS1, '#').matchAll(/Msg '([^']+)' '([A-Za-z0-9+/=]+)'/g)];
  assert.equal(msgs.length, 5);
  assert.equal(msgs.length, (PS1.match(/\(Msg /g) || []).length);
  for (const [, en, b] of msgs) { assert.match(en, /^ {2}[A-Z]/); assert.match(Buffer.from(b, 'base64').toString('utf8'), /^ {2}[一-鿿]/); }
});

test('install.sh：LF 换行；整个脚本包在 main 里、最后一行才调用；回答从 /dev/tty 读', () => {
  assert.ok(!SH.includes('\r'), 'install.sh 里有 CR（.gitattributes 要求 LF）');
  const lines = SH.trim().split('\n');
  assert.equal(lines[0], '#!/bin/bash');
  assert.equal(lines[lines.length - 1], 'main "$@"');
  assert.match(SH, /<\/dev\/tty/);
});

test('两个入口脚本的镜像和顺序都和 web-install.mjs 的 MIRRORS 一样', () => {
  assert.deepEqual(W.MIRRORS, ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'raw.githubusercontent.com']);
  assert.ok(SH.includes('for host in ' + W.MIRRORS.join(' ') + '; do'));
  assert.ok(PS1.includes('foreach ($h in ' + W.MIRRORS.map((h) => `'${h}'`).join(', ') + ')'));
});

test('脚本头注释和 README（中英文）里的安装、卸载命令都和 web-install.mjs 生成的一样', () => {
  const cmds = { win32: [W.installCommand('win32'), W.uninstallCommand('win32')], darwin: [W.installCommand('darwin'), W.uninstallCommand('darwin')] };
  for (const c of cmds.win32) assert.ok(PS1.includes(c), 'install.ps1 头注释：' + c);
  for (const c of cmds.darwin) assert.ok(SH.includes(c), 'install.sh 头注释：' + c);
  for (const readme of ['README.md', 'README.en.md']) {
    const text = read(readme);
    for (const c of [...cmds.win32, ...cmds.darwin]) assert.ok(text.includes(c), `${readme} 里没有：${c}`);
  }
});

test('fileUrl / mirrorOrder：jsDelivr 用 @ref，GitHub raw 用 /ref/；入口脚本用过的镜像排最前', () => {
  assert.equal(W.fileUrl('cdn.jsdelivr.net', 'v2.0.27', 'lib/a.mjs'), 'https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@v2.0.27/lib/a.mjs');
  assert.equal(W.fileUrl('raw.githubusercontent.com', 'main', 'data/meta.json'), 'https://raw.githubusercontent.com/ncdeng/agy-zh-pack/main/data/meta.json');
  assert.deepEqual(W.mirrorOrder('gcore.jsdelivr.net'), ['gcore.jsdelivr.net', 'cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'raw.githubusercontent.com']);
  assert.deepEqual(W.mirrorOrder(undefined), W.MIRRORS);
});

test('newestMeta：发布日期新的优先，日期一样比版本号；取不到的跳过', () => {
  const m = (host, latest, date) => ({ host, meta: { latest, date } });
  assert.equal(W.newestMeta([m('a', '2.0.26', '2026-12-07'), null, m('b', '2.0.27', '2026-12-09')]).host, 'b');
  assert.equal(W.newestMeta([m('a', '2.0.10', '2026-12-09'), m('b', '2.0.9', '2026-12-09')]).host, 'a');
  assert.equal(W.newestMeta([null, null]), null);
  assert.throws(() => W.checkMeta('{"latest":"x"}'));
  assert.equal(W.checkMeta('\uFEFF{"latest":"2.0.27","date":"2026-12-09"}').latest, '2.0.27');
});

test('readManifest：认得仓库里的签名清单；版本不对、路径不安全都报错', () => {
  const version = readJson('plugin.json').version;
  const files = W.readManifest(read('plugin-manifest.json'), version);
  assert.ok(files.some(([rel]) => rel === 'lib/relaunch.mjs'));
  assert.throws(() => W.readManifest(read('plugin-manifest.json'), '0.0.1'), /签名清单内容不对/);
  const fake = (rel) => JSON.stringify({ payload: JSON.stringify({ version: '1.0.0', files: [[rel, 'a'.repeat(64), 1]] }), sig: 'x' });
  for (const bad of ['../x.mjs', '/etc/passwd', 'lib\\x.mjs', 'lib/../../x', '.hidden']) assert.throws(() => W.readManifest(fake(bad), '1.0.0'), bad);
  assert.equal(W.readManifest(fake('lib/ok.mjs'), '1.0.0').length, 1);
});

test('setup.mjs：一行命令安装时显示卸载命令，不再提示保留文件夹', () => {
  const src = read('package/app/setup.mjs');
  assert.match(src, /process\.env\.AGY_ZH_UNINSTALL_CMD/);
});
