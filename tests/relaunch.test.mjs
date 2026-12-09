// 重开检测（lib/relaunch.mjs）和 macOS 轻量启动器（package/app/setup.mjs）的单元测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './_helpers.mjs';

const { checkWaitMs, setMode, startRelaunchWatch } = await import(pathToFileURL(path.join(ROOT, 'lib/relaunch.mjs')).href);
const { createMacLauncher, removeMacLauncher, MAC_LAUNCHER_NAME } = await import(pathToFileURL(path.join(ROOT, 'package/app/setup.mjs')).href);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zh-relaunch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('checkWaitMs：冷启动从未连上端口（okAt === 0）等 3 秒；连上过再断开保持 20 秒缓冲', () => {
  assert.equal(checkWaitMs({ ok: false, since: 1000, okAt: 0 }), 3000);
  assert.equal(checkWaitMs({ ok: false, since: 5000, okAt: 4000 }), 20000);
  assert.equal(checkWaitMs(null), 20000);
});

test('startRelaunchWatch：冷启动明确 noflag 时，3 秒后立刻触发自动重开，不必等 20 秒', async (t) => {
  const dataDir = makeTempDir(t);
  let clock = 10000;
  const logs = [];
  const ctx = {
    dataDir,
    zh: {
      status: () => ({ lockHeld: true, port: { ok: false, since: 10000, okAt: 0 } }),
      log: (m) => logs.push(m),
    },
  };
  setMode(ctx, 'auto');

  let checks = 0;
  let relaunches = 0;
  let prompts = 0;
  const timer = startRelaunchWatch(ctx, {
    platform: 'darwin',
    key: 'ls-cold-1',
    intervalMs: 10,
    now: () => clock,
    getTarget: () => '/Applications/Antigravity.app',
    checkFlag: async () => { checks++; return 'noflag'; },
    relaunch: () => { relaunches++; },
    prompt: () => { prompts++; },
  });
  t.after(() => clearInterval(timer));

  // 不足 3 秒不触发
  clock = 12500;
  await sleep(30);
  assert.equal(checks, 0);
  assert.equal(relaunches, 0);

  // 满 3 秒即触发检查并自动重开
  clock = 13000;
  await sleep(35);
  assert.equal(checks, 1);
  assert.equal(relaunches, 1);
  assert.equal(prompts, 0);
  assert.ok(logs.some((l) => l.includes('no debug port for 3s, relaunch mode auto')));
});

test('startRelaunchWatch：冷启动带了参数（flag）只是端口慢，不重开且 1 分钟内不重复查', async (t) => {
  const dataDir = makeTempDir(t);
  let clock = 20000;
  const logs = [];
  const ctx = {
    dataDir,
    zh: {
      status: () => ({ lockHeld: true, port: { ok: false, since: 16000, okAt: 0 } }),
      log: (m) => logs.push(m),
    },
  };
  setMode(ctx, 'auto');

  let checks = 0;
  let relaunches = 0;
  const timer = startRelaunchWatch(ctx, {
    platform: 'darwin',
    key: 'ls-flag-1',
    intervalMs: 10,
    now: () => clock,
    getTarget: () => '/Applications/Antigravity.app',
    checkFlag: async () => { checks++; return 'flag'; },
    relaunch: () => { relaunches++; },
    prompt: () => { relaunches++; },
  });
  t.after(() => clearInterval(timer));

  await sleep(45);
  assert.equal(checks, 1);
  assert.equal(relaunches, 0);
  assert.ok(logs.some((l) => l.includes('started with --remote-debugging-port')));

  // 过了 60 秒后才会再查一次
  clock = 81000;
  await sleep(30);
  assert.equal(checks, 2);
  assert.equal(relaunches, 0);
});

test('startRelaunchWatch：之前连上过端口（okAt > 0）后短暂断开，必须等满 20 秒才查', async (t) => {
  const dataDir = makeTempDir(t);
  let clock = 50000;
  const ctx = {
    dataDir,
    zh: {
      status: () => ({ lockHeld: true, port: { ok: false, since: 45000, okAt: 40000 } }),
      log: () => {},
    },
  };
  setMode(ctx, 'auto');

  let checks = 0;
  const timer = startRelaunchWatch(ctx, {
    platform: 'win32',
    key: 'ls-mid-1',
    intervalMs: 10,
    now: () => clock,
    getTarget: () => 'C:\\Antigravity.exe',
    checkFlag: async () => { checks++; return 'flag'; },
    relaunch: () => {},
    prompt: () => {},
  });
  t.after(() => clearInterval(timer));

  // 断开 5 秒、19 秒都不查
  await sleep(30);
  assert.equal(checks, 0);
  clock = 64999;
  await sleep(30);
  assert.equal(checks, 0);

  // 满 20 秒才查
  clock = 65000;
  await sleep(30);
  assert.equal(checks, 1);
});

test('startRelaunchWatch：2 分钟内刚重开过时，auto 退回成弹框询问（防循环）', async (t) => {
  const dataDir = makeTempDir(t);
  const clock = 200000;
  fs.writeFileSync(path.join(dataDir, 'relaunch-state.json'), JSON.stringify({ lastRelaunchAt: clock - 30000 }));
  const ctx = {
    dataDir,
    zh: {
      status: () => ({ lockHeld: true, port: { ok: false, since: clock - 4000, okAt: 0 } }),
      log: () => {},
    },
  };
  setMode(ctx, 'auto');

  let relaunches = 0;
  let prompts = 0;
  const timer = startRelaunchWatch(ctx, {
    platform: 'darwin',
    key: 'ls-recent-1',
    intervalMs: 10,
    now: () => clock,
    getTarget: () => '/Applications/Antigravity.app',
    checkFlag: async () => 'noflag',
    relaunch: () => { relaunches++; },
    prompt: () => { prompts++; },
  });
  t.after(() => clearInterval(timer));

  await sleep(35);
  assert.equal(relaunches, 0);
  assert.equal(prompts, 1);
});

test('createMacLauncher / removeMacLauncher：生成完整 .app 结构、复制图标、卸载干净', (t) => {
  const tmp = makeTempDir(t);
  const fakeApp = path.join(tmp, 'Antigravity.app');
  const fakeIcon = path.join(fakeApp, 'Contents', 'Resources', 'icon.icns');
  fs.mkdirSync(path.dirname(fakeIcon), { recursive: true });
  fs.writeFileSync(fakeIcon, 'fake-icns-bytes');

  const launcherPath = path.join(tmp, 'Applications', MAC_LAUNCHER_NAME);
  const res = createMacLauncher({ appPath: fakeApp, launcherPath, register: false });
  assert.equal(res.hasIcon, true);

  const plist = fs.readFileSync(path.join(launcherPath, 'Contents', 'Info.plist'), 'utf8');
  assert.match(plist, /<string>agy-zh-launcher<\/string>/);
  assert.match(plist, /<string>com\.ncdeng\.agy-zh-pack\.launcher<\/string>/);
  assert.match(plist, /<key>CFBundleIconFile<\/key>\s*<string>icon<\/string>/);
  assert.match(plist, /<key>LSUIElement<\/key>\s*<true\/>/);

  const script = fs.readFileSync(res.binPath, 'utf8');
  assert.match(script, /^#!\/bin\/sh\n/);
  assert.match(script, /unset ELECTRON_RUN_AS_NODE/);
  assert.match(script, /exec \/usr\/bin\/open -a "\$APP" --args --remote-debugging-port=0/);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(res.binPath).mode & 0o111, 0o111);
  }
  assert.equal(fs.readFileSync(path.join(launcherPath, 'Contents', 'Resources', 'icon.icns'), 'utf8'), 'fake-icns-bytes');

  // 原图标不存在时：删掉旧图标且 Info.plist 不写 CFBundleIconFile
  const res2 = createMacLauncher({ appPath: path.join(tmp, 'missing.app'), launcherPath, register: false });
  assert.equal(res2.hasIcon, false);
  assert.equal(fs.existsSync(path.join(launcherPath, 'Contents', 'Resources', 'icon.icns')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(launcherPath, 'Contents', 'Info.plist'), 'utf8'), /CFBundleIconFile/);

  // 卸载清理
  assert.equal(removeMacLauncher(launcherPath, { unregister: false }), true);
  assert.equal(fs.existsSync(launcherPath), false);
  assert.equal(removeMacLauncher(launcherPath, { unregister: false }), false);
});
