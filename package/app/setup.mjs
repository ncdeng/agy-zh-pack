// agy-zh：Antigravity 中文插件（v2.0 起是 Antigravity 插件）：安装 / 卸载。
// Windows 由“一键安装.cmd / 一键卸载.cmd”调用，macOS 由同名的 .command 调用；一行命令安装时由 package/web-install.mjs 调用
// （它用的是 main 上的本文件，插件文件是最新的版本标签：改这里时要保证还能装最新已发布的版本）。都用 Antigravity 自带的 Node 运行
// （Antigravity.exe / Antigravity 设 ELECTRON_RUN_AS_NODE=1），不用另装 Node.js：
//   setup.mjs install | uninstall
//
// 安装做的事（缩放、字体、对比度、配色一律不改）：
//   1. 核对安装包：按 plugin-manifest.json 校验作者签名和每个文件的 sha256。
//   2. Antigravity 开着但这次没带调试端口参数：问过用户后先关掉，装完再带参数打开。
//   3. 从 v1.x 迁移：停掉旧的注入程序，删掉开机自启（Windows 计划任务 AgyZhPack / “启动”文件夹，macOS LaunchAgent），
//      把账本、用量历史、外观、额度读数、配色原值、style.css 搬到新的数据目录，删掉旧的安装目录（Windows）。
//   4. 把插件文件复制到 ~/.gemini/config/plugins/agy-zh-pack/。Antigravity 几秒内会自动发现并启动它（不用重启）。
//   5. Windows：给 Antigravity 的快捷方式加上 --remote-debugging-port=0（debug-port.ps1）。
//      macOS：可选在 ~/Applications 生成带参数的轻量启动器（Antigravity (agy-zh).app），并问没带参数启动时要不要自动重开。
//   v2.0.16 以前还有第 6 步“问要不要用作者的配色”和单独的“配色开关”脚本，v2.0.17 按用户要求去掉了。
// 数据目录：~/.gemini/antigravity/plugin_data/agy-zh-pack（插件更新时插件目录会被换掉，数据放在外面）。
// 卸载：删插件目录（Antigravity 一秒内停掉插件）、去掉快捷方式参数、问要不要删数据目录。
//   以前用过作者的配色（或 v1.0.0 改过缩放等）的，原来的样子记在 originals.json 里，卸载时会问要不要恢复。
//
// 测试用：AGY_SETUP_TEST=1 跳过所有进程操作（不关、不开 Antigravity，不停注入程序，不动计划任务和 LaunchAgent）；
// 再设 AGY_SETUP_TEST_RUNNING=1 就假装 Antigravity 正开着。配合临时的 USERPROFILE / HOME / LOCALAPPDATA / APPDATA 在隔离目录里测。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import tty from 'node:tty';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

function isDirectRun() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)); }
}
// 本程序靠 ELECTRON_RUN_AS_NODE=1 以 Node 模式运行；这个变量会被子进程继承，带着它打开的 Antigravity.exe 也会变成 Node、不出窗口。
// 启动后马上去掉（连同 NODE_OPTIONS 等），后面开的 PowerShell、Antigravity 都用干净的环境。
if (isDirectRun()) {
  for (const k of Object.keys(process.env)) if (/^(ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE|NODE_OPTIONS|NODE_PATH)$/i.test(k)) delete process.env[k];
}

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const PKG = path.dirname(fileURLToPath(import.meta.url)); // 安装包的 app 文件夹（插件文件和 plugin-manifest.json 在这里）
const TEST = process.env.AGY_SETUP_TEST === '1';
const HOME = os.homedir();
const GEMINI = path.join(HOME, '.gemini');
const PLUGIN_DIR = path.join(GEMINI, 'config', 'plugins', 'agy-zh-pack');
const DATA = path.join(GEMINI, 'antigravity', 'plugin_data', 'agy-zh-pack');
const SIDECAR_DATA = path.join(GEMINI, 'antigravity', 'sidecar_data', 'agy-zh-pack');
const CONFIG = path.join(GEMINI, 'config', 'config.json');
const ORIGINALS = path.join(DATA, 'originals.json');
const DEBUG_ARG = '--remote-debugging-port=0';
const LOCAL = process.env.LOCALAPPDATA || '';
const ROAMING = process.env.APPDATA || '';
const AGY_EXE = IS_WIN ? path.join(LOCAL, 'Programs', 'antigravity', 'Antigravity.exe') : '';
const AGY_APP = IS_MAC ? ['/Applications/Antigravity.app', path.join(HOME, 'Applications', 'Antigravity.app')].find((p) => fs.existsSync(p)) || '/Applications/Antigravity.app' : '';
export const MAC_LAUNCHER_NAME = 'Antigravity (agy-zh).app';
const MAC_LAUNCHER_APP = path.join(HOME, 'Applications', MAC_LAUNCHER_NAME);
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const PORT_FILE = IS_WIN ? path.join(ROAMING, 'Antigravity', 'DevToolsActivePort') : path.join(HOME, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
const APP_STORAGE = path.join(ROAMING, 'Antigravity', 'app_storage.json'); // 只有 Windows 上装过 v1.0.0 才用到
// v1.x 的位置
const LEGACY_WIN = path.join(LOCAL, 'AgyZhPack');
const LEGACY_TASK = 'AgyZhPack';
const LEGACY_STARTUP = path.join(ROAMING, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'agy-zh-pack.vbs');
const LEGACY_PLIST = path.join(HOME, 'Library', 'LaunchAgents', 'com.ncdeng.agy-zh-pack.plist');
const DATA_FILES = ['cost-day.json', 'usage-history.json', 'look.json', 'quota-samples.json', 'originals.json', 'style.css'];

// ---------- 提示用中文还是英文（v2.0.33） ----------
// tr(英文, 中文)：两种写法都写在原处。AGY_ZH_LANG（zh / en）指定了就照它（一行命令的入口脚本会传进来，用户也可以自己设）；
// 没指定时：系统语言里有中文，或者装过、在设置里选过中文，就用中文，其余用英文（和插件的 tipZh 是同一个意思，见 inject.mjs）。
// 系统语言看三处：Node 的系统区域；Windows 的界面语言、区域和语言列表；macOS 的首选语言列表
export const pickZh = ({ lang = '', system = [], look = null } = {}) => (/^(zh|en)$/i.test(lang) ? /^zh$/i.test(lang)
  : system.some((l) => /^zh\b/i.test(String(l).trim())) || !!look && (look.zh === 'on' || look.plang === 'zh'));
const systemLangs = () => {
  const out = [Intl.DateTimeFormat().resolvedOptions().locale];
  if (/^zh\b/i.test(out[0])) return out;
  try {
    if (IS_WIN) out.push(...ps("(Get-UICulture).Name; (Get-Culture).Name; (Get-ItemProperty 'HKCU:\\Control Panel\\International\\User Profile' -ErrorAction SilentlyContinue).Languages").split(/\r?\n/));
    else if (IS_MAC) out.push(...(run('defaults', ['read', '-g', 'AppleLanguages']) || '').split('\n').map((l) => l.replace(/["(),\s]/g, '')));
  } catch {}
  return out;
};
let zhCache = null;
const isZh = () => {
  if (zhCache === null) {
    let look = null;
    try { look = readJson(path.join(DATA, 'look.json')); } catch {}
    const lang = process.env.AGY_ZH_LANG || '';
    zhCache = pickZh({ lang, look, system: /^(zh|en)$/i.test(lang) ? [] : systemLangs() });
  }
  return zhCache;
};
const tr = (en, zh) => (isZh() ? zh : en);
globalThis.__agyTipZh = isZh; // 安装包里 lib/update.mjs 的报错也跟着换（它的 say() 从这里取，见 lib/lang.mjs）

// ---------- 小工具 ----------
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; return 0; };
const say = (s = '') => console.log(s);
const ok = (s) => say(tr('  [Done] ', '  [完成] ') + s);
const warn = (s) => say(tr('  [Note] ', '  [注意] ') + s);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2), 'utf8'); };
// 读回答用的输入。Windows 上 Antigravity.exe 是窗口程序，以 Node 模式运行时拿不到控制台的标准输入：fd 0 是空设备
// （字符设备、不是终端），readline 一开始就读到结尾，每个问题都直接按默认回答——Antigravity 开着时不等确认就关掉它，
// 卸载时不问就删数据目录。12-09 实测终端面板和双击 .cmd 开的新窗口都这样（v2.0 改用 Antigravity 自带的 Node 起就是这样）；
// macOS 的 Antigravity Helper 没有这个问题。这时直接打开控制台输入 CONIN$ 来读（两种窗口里实测都能等到回答）。
// 标准输入是管道或文件（测试、脚本喂回答）时照旧读它。AGY_SETUP_CONIN=1 / 0 强制用 / 不用 CONIN$；
// 测试模式（AGY_SETUP_TEST=1）默认不用，免得在没人看的隐藏控制台里一直等。
let answerStream = null;
let inputIsConsole = !!process.stdin.isTTY;
const answerInput = () => {
  const want = process.env.AGY_SETUP_CONIN ? process.env.AGY_SETUP_CONIN === '1' : !TEST;
  if (IS_WIN && want && !process.stdin.isTTY) {
    let nul;
    try { nul = fs.fstatSync(0).isCharacterDevice(); } catch { nul = true; } // 根本没有标准输入也算
    if (nul) {
      try {
        const fd = fs.openSync('\\\\.\\CONIN$', 'r+');
        if (tty.isatty(fd)) { inputIsConsole = true; return new tty.ReadStream(fd); }
        fs.closeSync(fd);
      } catch {}
    }
  }
  return process.stdin;
};
let rl = null;
let inputClosed = false;
const pendingLines = [];
const waiters = [];
const ask = (q) => new Promise((resolve) => {
  process.stdout.write(q);
  if (!rl) {
    answerStream = answerInput();
    rl = readline.createInterface({ input: answerStream });
    rl.on('line', (l) => { const w = waiters.shift(); if (w) w(l.trim()); else pendingLines.push(l.trim()); });
    rl.on('close', () => { inputClosed = true; while (waiters.length) waiters.shift()(''); });
  }
  if (pendingLines.length) resolve(pendingLines.shift());
  else if (inputClosed) resolve('');
  else waiters.push(resolve);
}).then((a) => { if (!inputIsConsole) say(a); return a; });
// CONIN$ 的流要关掉，不然它一直挂着，进程退不出去
const closeInput = () => { if (rl) rl.close(); if (answerStream && answerStream !== process.stdin) answerStream.destroy(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (cmd) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', windowsHide: true }).trim();
const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

// ---------- Antigravity 进程 ----------
const agyInstalled = () => (IS_WIN ? fs.existsSync(AGY_EXE) : IS_MAC ? fs.existsSync(AGY_APP) : false);
// Windows 上本安装程序自己就是 Node 模式的 Antigravity.exe，插件的 sidecar 也是（命令行里带 .mjs），都不能算成 Antigravity。
// 11-22 实测：原来按进程名 + 路径数，把安装程序自己也算进去了——Antigravity 关着也说“正开着”，
// 要关 Antigravity 时还会连自己一起强制结束。现在只认不带 --type=、不带 .mjs、不是本进程的那个主进程。
const WIN_AGY_QUERY = () => `@(Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" | Where-Object { $_.ExecutablePath -eq ${psq(AGY_EXE)} -and $_.ProcessId -ne ${process.pid} -and $_.CommandLine -notmatch '\\.mjs' })`;
const agyRunning = () => {
  if (TEST) return process.env.AGY_SETUP_TEST_RUNNING === '1';
  if (IS_WIN) { try { return ps(`@(${WIN_AGY_QUERY()} | Where-Object { $_.CommandLine -notmatch '--type=' }).Count`) !== '0'; } catch { return false; } }
  return run('pgrep', ['-f', `${AGY_APP}/Contents/MacOS/Antigravity`]) !== null;
};
const closeAgy = async () => {
  if (TEST) return true;
  if (IS_WIN) ps(`${WIN_AGY_QUERY()} | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { [void]$p.CloseMainWindow() } }`);
  else run('osascript', ['-e', `quit app "${AGY_APP}"`]);
  for (let i = 0; i < 16 && agyRunning(); i++) await sleep(500);
  if (agyRunning()) {
    if (IS_WIN) ps(`${WIN_AGY_QUERY()} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
    else run('pkill', ['-f', `${AGY_APP}/Contents/MacOS/Antigravity`]);
    for (let i = 0; i < 10 && agyRunning(); i++) await sleep(500);
  }
  return !agyRunning();
};
const startAgy = (withDebugPort = true) => {
  if (TEST || !agyInstalled()) return;
  // 工作目录设成 Antigravity 自己的目录：不然它继承安装包文件夹，Antigravity 开着时这个文件夹删不掉（11-22 实测）
  if (IS_WIN) spawn(AGY_EXE, withDebugPort ? [DEBUG_ARG] : [], { cwd: path.dirname(AGY_EXE), detached: true, stdio: 'ignore' }).unref();
  else spawn('open', ['-a', AGY_APP, ...(withDebugPort ? ['--args', DEBUG_ARG] : [])], { detached: true, stdio: 'ignore' }).unref();
};
// 调试端口开着没有：只看文件不够（Antigravity 被强制结束时文件会留下来），要真的连一下
const debugPortOpen = () => new Promise((resolve) => {
  let port = 0;
  try { port = Number(fs.readFileSync(PORT_FILE, 'utf8').split(/\r?\n/)[0]); } catch {}
  if (!port) return resolve(false);
  const sock = net.connect({ host: '127.0.0.1', port, timeout: 1500 });
  sock.once('connect', () => { sock.destroy(); resolve(true); });
  sock.once('timeout', () => { sock.destroy(); resolve(false); });
  sock.once('error', () => resolve(false));
});
// what：要做的事，接在“要……，需要先关闭它”里，例如 tr('restore the colors', '恢复配色')
const ensureAgyClosed = async (what) => {
  if (!agyRunning()) return false;
  say('');
  say(tr(`  Antigravity is running. It must be closed to ${what}.`, `  Antigravity 正在运行。要${what}，需要先关闭它。`));
  say(tr('  If it is working on a task for you, wait until the task is done.', '  如果它正在帮你做事，请等它做完再继续。'));
  await ask(tr('  Press Enter when you are ready. The script closes Antigravity, makes the change and opens it again: ', '  准备好了就按回车，我会自动关闭 Antigravity，改好后再帮你打开……'));
  if (await closeAgy()) { ok(tr('Antigravity is closed', '已关闭 Antigravity')); return true; }
  warn(tr('Antigravity could not be closed. Close it yourself' + (IS_WIN ? ' (also the icon in the notification area)' : '') + ', then run this again.', '没能关闭 Antigravity，请手动关掉它' + (IS_WIN ? '（包括右下角托盘里的图标）' : '') + '，再重新运行。'));
  process.exit(1);
};

// ---------- 安装包核对：签名 + 每个文件的 sha256 ----------
async function checkPackage() {
  const { verifyManifest } = await import(pathToFileURL(path.join(PKG, 'lib', 'update.mjs')).href);
  const p = verifyManifest(fs.readFileSync(path.join(PKG, 'plugin-manifest.json'), 'utf8'));
  for (const [rel, hash, size] of p.files) {
    const buf = fs.readFileSync(path.join(PKG, rel));
    if (buf.length !== size || crypto.createHash('sha256').update(buf).digest('hex') !== hash) throw Error(tr('A file in the package does not match the signed manifest: ' + rel + ' (download the package again)', '安装包里的文件和签名清单对不上：' + rel + '（请重新下载安装包）'));
  }
  return p;
}
const installedManifest = () => { try { return JSON.parse(readJson(path.join(PLUGIN_DIR, 'plugin-manifest.json')).payload); } catch { return null; } };

// ---------- 从 v1.x 迁移 ----------
function legacyDataDir() {
  if (IS_WIN) return fs.existsSync(path.join(LEGACY_WIN, 'inject.mjs')) || fs.existsSync(path.join(LEGACY_WIN, 'usage-history.json')) ? LEGACY_WIN : '';
  if (IS_MAC && fs.existsSync(LEGACY_PLIST)) { // 从源码运行的：LaunchAgent 里写着 inject.mjs 的位置
    const m = /<string>([^<]*inject\.mjs)<\/string>/.exec(fs.readFileSync(LEGACY_PLIST, 'utf8'));
    if (m) return path.dirname(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  }
  return '';
}
function stopLegacy() {
  let did = false;
  if (IS_WIN) {
    if (!TEST) {
      try { ps(`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like ${psq('*' + LEGACY_WIN + '*inject.mjs*')} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`); } catch {}
      try { if (/removed/.test(ps(`if (Get-ScheduledTask -TaskName ${psq(LEGACY_TASK)} -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName ${psq(LEGACY_TASK)} -Confirm:$false; 'removed' }`))) did = true; } catch {}
    }
    if (fs.existsSync(LEGACY_STARTUP)) { fs.rmSync(LEGACY_STARTUP, { force: true }); did = true; }
  } else if (IS_MAC && fs.existsSync(LEGACY_PLIST)) {
    if (!TEST) {
      const domain = `gui/${process.getuid()}`;
      run('launchctl', ['bootout', domain, LEGACY_PLIST]);
      run('launchctl', ['unload', '-w', LEGACY_PLIST]);
    }
    fs.rmSync(LEGACY_PLIST, { force: true });
    did = true;
  }
  return did;
}
function migrateData(from) {
  const moved = [];
  fs.mkdirSync(DATA, { recursive: true });
  for (const f of DATA_FILES) {
    const src = path.join(from, f), dst = path.join(DATA, f);
    if (!fs.existsSync(src)) continue;
    // 数据目录里可能已经有同名文件（装过 v2、卸载时留了数据、又退回 v1.x 用过一阵）：用修改时间较新的那份，
    // 较旧的那份改名留在数据目录里（例如 usage-history.v1-202611231005.json）。不能只留新的：
    // 退回 v1.x 后重新记的用量记录虽然新，却只有最近几天，更早的天在旧的那份里。
    if (fs.existsSync(dst)) {
      const d = new Date(), p2 = (n) => String(n).padStart(2, '0'); // 本地时间，年月日时分
      const stamp = '' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + p2(d.getHours()) + p2(d.getMinutes());
      const keepAs = (file, tag) => { try { fs.copyFileSync(file, path.join(DATA, f.replace(/(\.\w+)?$/, `.${tag}-${stamp}$1`))); } catch {} };
      if (fs.statSync(dst).mtimeMs > fs.statSync(src).mtimeMs) { keepAs(src, 'v1'); continue; }
      keepAs(dst, 'v2');
    }
    fs.copyFileSync(src, dst);
    moved.push(f);
  }
  return moved;
}

// ---------- 快捷方式参数（Windows） / 启动器 App（macOS） ----------
const shortcuts = (mode, dir = PLUGIN_DIR) => {
  if (!IS_WIN) return null;
  const script = path.join(dir, 'debug-port.ps1');
  if (!fs.existsSync(script)) return null;
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Mode', mode], { encoding: 'utf8', windowsHide: true });
    const m = /found=(\d+) changed=(\d+)/.exec(out);
    return m ? { found: +m[1], changed: +m[2] } : null;
  } catch { return null; }
};

// macOS 轻量启动器：纯 shell 脚本 .app 包，不改原版 Antigravity.app（不破签名、不影响自动更新），
// 套用原版图标，LSUIElement=true 不占菜单栏，点它第一次就能带 --remote-debugging-port=0 直接启动。
export function createMacLauncher({ appPath = AGY_APP, launcherPath = MAC_LAUNCHER_APP, register = !TEST } = {}) {
  const contents = path.join(launcherPath, 'Contents');
  const macosDir = path.join(contents, 'MacOS');
  const resDir = path.join(contents, 'Resources');
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });

  const iconSrc = appPath ? path.join(appPath, 'Contents', 'Resources', 'icon.icns') : '';
  const hasIcon = !!(iconSrc && fs.existsSync(iconSrc));
  if (hasIcon) fs.copyFileSync(iconSrc, path.join(resDir, 'icon.icns'));
  else fs.rmSync(path.join(resDir, 'icon.icns'), { force: true });

  const plist = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>CFBundleExecutable</key>',
    '  <string>agy-zh-launcher</string>',
    '  <key>CFBundleIdentifier</key>',
    '  <string>com.ncdeng.agy-zh-pack.launcher</string>',
    '  <key>CFBundleName</key>',
    '  <string>Antigravity (agy-zh)</string>',
    '  <key>CFBundleDisplayName</key>',
    '  <string>Antigravity (agy-zh)</string>',
    ...(hasIcon ? ['  <key>CFBundleIconFile</key>', '  <string>icon</string>'] : []),
    '  <key>CFBundlePackageType</key>',
    '  <string>APPL</string>',
    '  <key>CFBundleShortVersionString</key>',
    '  <string>1.0</string>',
    '  <key>CFBundleVersion</key>',
    '  <string>1</string>',
    '  <key>LSMinimumSystemVersion</key>',
    '  <string>13.0</string>',
    '  <key>LSUIElement</key>',
    '  <true/>',
    '  <key>NSHighResolutionCapable</key>',
    '  <true/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(contents, 'Info.plist'), plist, 'utf8');

  const script = [
    '#!/bin/sh',
    'unset ELECTRON_RUN_AS_NODE ELECTRON_NO_ATTACH_CONSOLE NODE_OPTIONS NODE_PATH',
    'APP="/Applications/Antigravity.app"',
    '[ -d "$APP" ] || APP="$HOME/Applications/Antigravity.app"',
    '[ -d "$APP" ] || APP="Antigravity"',
    `exec /usr/bin/open -a "$APP" --args ${DEBUG_ARG}`,
    '',
  ].join('\n');
  const binPath = path.join(macosDir, 'agy-zh-launcher');
  fs.writeFileSync(binPath, script, { encoding: 'utf8', mode: 0o755 });
  try { fs.chmodSync(binPath, 0o755); } catch {}
  try { const t = new Date(); fs.utimesSync(launcherPath, t, t); } catch {}
  if (register && IS_MAC && fs.existsSync(LSREGISTER)) run(LSREGISTER, ['-f', launcherPath]);
  return { launcherPath, binPath, hasIcon };
}

// 删之前先从 LaunchServices 注销：只删文件会在 LaunchServices 里留下注册记录（12-09 在 macOS 15.7.9 上实测留 3 条）
export function removeMacLauncher(launcherPath = MAC_LAUNCHER_APP, { unregister = !TEST } = {}) {
  if (!fs.existsSync(launcherPath)) return false;
  if (unregister && IS_MAC && fs.existsSync(LSREGISTER)) run(LSREGISTER, ['-u', launcherPath]);
  fs.rmSync(launcherPath, { recursive: true, force: true });
  return true;
}

// ---------- Antigravity 的设置文件、记下的外观原值 ----------
// v2.0.17 起不再提供“作者的配色”（用户要求去掉）。以前选过的人，原来的颜色还记在 originals.json 里，卸载时可以恢复（见 uninstall）
const readAgyConfig = () => { try { return readJson(CONFIG); } catch { return null; } };
const readOriginals = () => { const o = fs.existsSync(ORIGINALS) ? readJson(ORIGINALS) : {}; return { appStorage: o.appStorage || {}, userSettings: o.userSettings || {} }; };

// 插件在 Antigravity 设置里被关掉了：Antigravity 关着时打开它（运行中改设置文件会被它写回）
function pluginDisabled() { const c = readAgyConfig(); return !!(c && c.plugins && c.plugins['agy-zh-pack'] && c.plugins['agy-zh-pack'].enabled === false); }

// ---------- 安装 ----------
async function install() {
  say('');
  say(tr('  ===== agy-zh (usage HUD for Antigravity): install =====', '  ===== agy-zh（Antigravity 中文插件）：安装 ====='));
  say('');
  if (!agyInstalled()) {
    warn(tr('Antigravity was not found: ', '没找到 Antigravity：') + (IS_WIN ? AGY_EXE : AGY_APP));
    warn(tr('Install Antigravity and sign in once, then run this installer again.', '请先安装 Antigravity 并登录一次，再运行本安装程序。'));
    process.exit(1);
  }
  const p = await checkPackage();
  ok(tr(`Package verified: v${p.version}, the author's signature is valid, all ${p.files.length} files are complete`, `安装包核对通过：v${p.version}，作者签名正确，${p.files.length} 个文件完整`));

  // 1. Antigravity 开着但没带调试端口：先关掉，装完带参数打开
  let reopen = false;
  if (agyRunning() && !(await debugPortOpen())) {
    say('');
    say(tr('  Antigravity is open, but it was started without the debug port flag (required since Antigravity 2.33.0). The plugin works only after a restart.', '  Antigravity 正开着，但这次启动时没带调试端口参数（Antigravity 2.33.0 起需要），要重新打开一次插件才生效。'));
    say(tr('  If it is working on a task for you, wait until the task is done.', '  如果它正在帮你做事，请等它做完再继续。'));
    const a = await ask(tr('  Enter = close it now and open it with the flag after the install, n = skip (a dialog asks you later): ', '  直接回车=我来关闭、装完再带参数打开，输入 n=跳过（装完会弹框问你要不要重开）：'));
    if (!/^n/i.test(a)) {
      if (await closeAgy()) { ok(tr('Antigravity is closed', '已关闭 Antigravity')); reopen = true; }
      else warn(tr('Antigravity could not be closed. Restart it yourself after the install.', '没能关闭 Antigravity，装完后请手动重新打开。'));
    }
  }

  // 2. 从 v1.x 迁移
  const legacy = legacyDataDir();
  if (stopLegacy() || legacy) ok(tr('Stopped the old version and removed its auto-start entry', '已停掉旧版的注入程序和开机自启'));
  if (legacy) {
    const moved = migrateData(legacy);
    if (moved.length) ok(tr('Moved the data of the old version to ' + DATA + ': ' + moved.join(', '), '旧版的数据已搬到 ' + DATA + '：' + moved.join('、')));
    if (IS_WIN && legacy === LEGACY_WIN) {
      for (let i = 0; fs.existsSync(LEGACY_WIN); i++) {
        try { fs.rmSync(LEGACY_WIN, { recursive: true, force: true }); } catch { if (i >= 10) { warn(tr('Some files of the old version could not be deleted: ', '旧版的安装目录没删干净：') + LEGACY_WIN); break; } await sleep(500); }
      }
      if (!fs.existsSync(LEGACY_WIN)) ok(tr('Deleted the folder of the old version: ', '已删除旧版的安装目录 ') + LEGACY_WIN);
    }
    if (IS_MAC) say(tr('  The source folder of the old version was not changed: ' + legacy + '. You can delete it when the plugin works.', '  旧版的源码文件夹 ' + legacy + ' 没动，确认插件正常后可以自己删掉。'));
  }

  // 3. 复制插件文件（Antigravity 几秒内会自动发现并启动它）
  const old = installedManifest();
  fs.mkdirSync(PLUGIN_DIR, { recursive: true });
  for (const [rel] of p.files) {
    const dst = path.join(PLUGIN_DIR, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(PKG, rel), dst + '.agy-new');
    fs.renameSync(dst + '.agy-new', dst);
  }
  if (old) { const keep = new Set(p.files.map((f) => f[0])); for (const [rel] of old.files) if (!keep.has(rel)) fs.rmSync(path.join(PLUGIN_DIR, rel), { force: true }); }
  fs.copyFileSync(path.join(PKG, 'plugin-manifest.json'), path.join(PLUGIN_DIR, 'plugin-manifest.json'));
  fs.mkdirSync(DATA, { recursive: true });
  ok(tr(
    (!old ? 'Plugin installed' : old.version === p.version ? `Reinstalled v${p.version}` : cmpVer(old.version, p.version) > 0 ? `Changed from v${old.version} back to v${p.version}` : `Upgraded from v${old.version} to v${p.version}`) + ': ' + PLUGIN_DIR,
    (!old ? '插件已安装' : old.version === p.version ? `已重新安装 v${p.version}` : cmpVer(old.version, p.version) > 0 ? `已从 v${old.version} 换回 v${p.version}` : `已从 v${old.version} 升级到 v${p.version}`) + '：' + PLUGIN_DIR));
  if (pluginDisabled()) {
    if (!agyRunning()) { const c = readAgyConfig(); c.plugins['agy-zh-pack'].enabled = true; writeJson(CONFIG, c); ok(tr('The plugin was turned off in Antigravity. It is on again', '插件之前在 Antigravity 里被关掉了，已重新打开')); }
    else warn(tr('The plugin is turned off in Antigravity. Turn on "agy-zh" under Plugins in the Antigravity settings.', '插件之前在 Antigravity 里被关掉了：请到 Antigravity 设置的“插件”里把“agy-zh”打开。'));
  }

  // 4. 调试端口参数
  if (IS_WIN) {
    const sc = shortcuts('add');
    if (!sc) warn(tr('The start flag could not be added to the shortcuts. Add ' + DEBUG_ARG + ' to your Antigravity shortcut yourself.', '没能给快捷方式加启动参数。请手动给 Antigravity 的快捷方式加上参数 ' + DEBUG_ARG + '。'));
    else if (!sc.found) warn(tr('No Antigravity shortcut was found in the Start menu or on the desktop. The plugin works only if Antigravity is started with ' + DEBUG_ARG + '.', '没找到 Antigravity 的开始菜单或桌面快捷方式。Antigravity 要带参数 ' + DEBUG_ARG + ' 启动，插件才生效。'));
    else if (sc.changed === 0) ok(tr(`${sc.found === 1 ? '1 Antigravity shortcut already has' : sc.found + ' Antigravity shortcuts already have'} the start flag ${DEBUG_ARG}. Nothing was changed`, `${sc.found} 个 Antigravity 快捷方式原来就带启动参数 ${DEBUG_ARG}，没有改动`));
    else ok(tr(`Added the start flag ${DEBUG_ARG} to ${sc.changed} Antigravity shortcut${sc.changed === 1 ? '' : 's'}` + (sc.changed < sc.found ? ` (${sc.found - sc.changed} already had it)` : ''), `已给 ${sc.changed} 个 Antigravity 快捷方式加上启动参数 ${DEBUG_ARG}` + (sc.changed < sc.found ? `（另外 ${sc.found - sc.changed} 个原来就有）` : '')));
  } else if (IS_MAC) {
    say('');
    say(tr('  On macOS, Antigravity opened from the Dock or Launchpad does not get the debug port flag, and the plugin does not work.', '  macOS 从程序坞或启动台直接打开 Antigravity 时不带调试端口参数，插件不生效。'));
    const makeLauncher = await ask(tr(`  Enter = create the launcher "${MAC_LAUNCHER_NAME}" in ~/Applications (recommended; drag it to the Dock to always open with the flag), n = skip: `, `  直接回车=在 ~/Applications 创建启动器“${MAC_LAUNCHER_NAME}”（推荐，拖到程序坞即可首次直接带参数打开），输入 n=跳过：`));
    if (!/^n/i.test(makeLauncher)) {
      try {
        createMacLauncher();
        ok(tr(`Created the launcher: ${MAC_LAUNCHER_APP} (drag it to the Dock in place of the original icon)`, `已创建启动器：${MAC_LAUNCHER_APP}（把它拖到程序坞代替原图标，之后打开直接生效）`));
      } catch (e) {
        warn(tr(`The launcher could not be created (${e.message}). You can still use the automatic relaunch below.`, `没能创建启动器（${e.message}），仍可依赖下面的自动重开。`));
      }
    }
    say(tr('  If Antigravity is opened from the original icon, from a link or after an automatic update, the plugin can close it and open it again with the flag.', '  如果从原版图标、外部链接或自动更新后重启打开，插件发现后还可以帮你关掉再带参数重开。'));
    const a = await ask(tr('  Enter = relaunch automatically when the flag is missing (recommended), n = ask me every time: ', '  直接回车=没带参数时自动重开（推荐），输入 n=每次先问我：'));
    const file = path.join(DATA, 'settings.json');
    const s = fs.existsSync(file) ? readJson(file) : {};
    s.relaunch = /^n/i.test(a) ? 'ask' : 'auto';
    writeJson(file, s);
    ok(s.relaunch === 'auto' ? tr('Set to relaunch automatically (you can change this in the plugin panel)', '已设为自动重开（侧边栏面板里可以改）') : tr('Set to ask every time (you can change this in the plugin panel)', '已设为每次先问（侧边栏面板里可以改）'));
  }

  // 5. 打开 Antigravity
  const running = agyRunning();
  if (!running) { startAgy(); ok(tr('Opening Antigravity with the debug port flag', '正在打开 Antigravity（带调试端口参数）')); }
  say('');
  say(tr('  The install is complete.', '  安装完成！'));
  if (running && (await debugPortOpen())) {
    say(tr('  Antigravity is open: the plugin starts in a few seconds. Refresh the window (' + (IS_MAC ? 'Cmd' : 'Ctrl') + '+R) to see the usage HUD above the input box.', '  Antigravity 正开着：几秒内插件会启动；输入框上方的用量信息在刷新窗口（' + (IS_MAC ? 'Cmd' : 'Ctrl') + '+R）后出现。'));
  } else if (running) {
    say(tr('  Antigravity is still open without the debug port flag: the plugin will ask you to restart it.', '  Antigravity 还开着、没带调试端口参数：插件启动后会弹框问你要不要重开。'));
  } else {
    say(tr('  A few seconds after Antigravity opens, the usage HUD appears above the input box.', '  Antigravity 打开后几秒内，输入框上方会出现用量信息。'));
  }
  say(tr('  Plugin panel: Plugins menu at the top right of Antigravity → agy-zh (usage, settings, updates).', '  插件的面板：Antigravity 右上角的“插件”菜单 → agy-zh（运行状态、在线更新、版本更新）。'));
  say(tr('  Chinese UI: it turns on only if the system language is Chinese. You can change it under "Display → Chinese UI" in the plugin panel.', '  中文界面：第一次安装时跟随系统语言，系统是中文就自动打开。随时可以在插件面板的“显示 → 中文界面”里开关。'));
  say(tr('  New versions: click "Update" in the plugin panel. The plugin checks the author\'s signature before it installs.', '  以后有新版本，在面板里点“更新”就行（装之前校验作者签名），不用再下载安装包。'));
  // 用一行命令装的（package/web-install.mjs 运行本程序，安装包放在临时目录、装完就删）：告诉用户卸载用哪一行命令
  if (process.env.AGY_ZH_UNINSTALL_CMD) {
    say(tr(`  To uninstall, run this line in ${IS_WIN ? 'PowerShell' : 'Terminal'}:`, `  以后要卸载，在${IS_WIN ? ' PowerShell ' : '“终端”'}里运行这一行：`));
    say('  ' + process.env.AGY_ZH_UNINSTALL_CMD);
  } else say(tr('  Keep this folder: it contains the uninstall script.', '  请保留这个文件夹：以后卸载要用里面的脚本。'));
  say('');
}

// ---------- 卸载 ----------
async function uninstall() {
  say('');
  say(tr('  ===== agy-zh (usage HUD for Antigravity): uninstall =====', '  ===== agy-zh（Antigravity 中文插件）：卸载 ====='));
  say('');
  // 快捷方式参数要在删插件目录之前去掉（脚本在里面；装包里也有一份）
  const sc = shortcuts('remove', fs.existsSync(path.join(PLUGIN_DIR, 'debug-port.ps1')) ? PLUGIN_DIR : PKG);
  if (sc && sc.changed) ok(tr(`Removed the start flag ${DEBUG_ARG} from ${sc.changed} shortcut${sc.changed === 1 ? '' : 's'}`, `已去掉 ${sc.changed} 个快捷方式上的启动参数 ${DEBUG_ARG}`));
  if (IS_MAC && removeMacLauncher()) ok(tr('Deleted the launcher: ', '已删除启动器：') + MAC_LAUNCHER_APP);
  if (fs.existsSync(PLUGIN_DIR)) {
    for (let i = 0; fs.existsSync(PLUGIN_DIR); i++) {
      try { fs.rmSync(PLUGIN_DIR, { recursive: true, force: true }); } catch { if (i >= 10) { warn(tr('The plugin folder could not be deleted completely (a program still uses it): ', '插件目录没删干净（有程序还占着它）：') + PLUGIN_DIR); warn(tr('The plugin is already off. Close Antigravity, then delete this folder yourself.', '插件已经停用。请关掉 Antigravity 后手动删掉这个文件夹。')); break; } await sleep(500); }
    }
    if (!fs.existsSync(PLUGIN_DIR)) ok(tr('Deleted the plugin (Antigravity stops it within a second)', '已删除插件（Antigravity 会在一秒内停掉它）'));
  }
  if (stopLegacy()) ok(tr('Removed the auto-start entry of the old version', '已删掉旧版的开机自启'));
  if (fs.existsSync(path.join(LEGACY_WIN, 'inject.mjs'))) { try { fs.rmSync(LEGACY_WIN, { recursive: true, force: true }); ok(tr('Deleted the folder of the old version', '已删除旧版的安装目录')); } catch {} }

  let reopen = false;
  if (fs.existsSync(ORIGINALS)) {
    const o = readOriginals();
    const what = [Object.keys(o.appStorage).length && tr('zoom, contrast, fonts', '缩放、对比度、字体'), Object.keys(o.userSettings).length && tr('colors', '配色')].filter(Boolean).join(tr(', ', '和'));
    say(tr(`  An earlier version of this plugin changed these Antigravity settings: ${what}. The original values were saved.`, `  本插件改过 Antigravity 的${what}，原来的样子记下来了。`));
    const a = await ask(tr('  Restore the original values? Enter = restore, n = keep the current ones: ', '  要恢复成原来的样子吗？直接回车=恢复，输入 n=保留现在的样子：'));
    if (!/^n/i.test(a)) {
      reopen = await ensureAgyClosed(tr('restore ' + what, '恢复' + what));
      if (fs.existsSync(APP_STORAGE)) {
        const store = readJson(APP_STORAGE);
        for (const [k, v] of Object.entries(o.appStorage)) { if (v === null) delete store[k]; else store[k] = v; }
        writeJson(APP_STORAGE, store);
      }
      const cfg = readAgyConfig();
      if (cfg) {
        cfg.userSettings = cfg.userSettings || {};
        for (const [k, v] of Object.entries(o.userSettings)) { if (v === null) delete cfg.userSettings[k]; else cfg.userSettings[k] = v; }
        writeJson(CONFIG, cfg);
      }
      fs.rmSync(ORIGINALS, { force: true });
      ok(tr('Restored: ' + what, what + '已恢复'));
    }
  }
  // Antigravity 在设置文件里给插件记的条目（关着时才删，运行中改会被它写回）
  if (!agyRunning()) {
    const cfg = readAgyConfig();
    if (cfg && ((cfg.sidecars && cfg.sidecars['agy-zh-pack/core']) || (cfg.plugins && cfg.plugins['agy-zh-pack']))) {
      if (cfg.sidecars) delete cfg.sidecars['agy-zh-pack/core'];
      if (cfg.plugins) delete cfg.plugins['agy-zh-pack'];
      writeJson(CONFIG, cfg);
    }
  }
  if (fs.existsSync(DATA)) {
    // 选了“不恢复原来的样子”时 originals.json 还在里面：删掉就找不回用户原来的配色了，单独点明
    const hasOrig = fs.existsSync(ORIGINALS);
    const a = await ask(tr('  Also delete the daily usage records and the settings? ' +
      (hasOrig ? 'They include the saved original Antigravity look (colors and so on), which cannot be recovered after that. ' : '') +
      'Enter = delete, n = keep (a later install uses them again): ', '  要连每天的用量记录和设置一起删掉吗？' +
      (hasOrig ? '里面还有记下来的 Antigravity 外观原值（配色等），删掉就找不回来了。' : '') +
      '直接回车=删掉，输入 n=保留（以后重装还能接着用）：'));
    if (!/^n/i.test(a)) { fs.rmSync(DATA, { recursive: true, force: true }); ok(tr('Deleted the data folder: ', '已删除数据目录 ') + DATA); }
    else ok(tr('Kept the data folder: ', '数据目录保留：') + DATA);
  }
  fs.rmSync(SIDECAR_DATA, { recursive: true, force: true });
  if (reopen) { startAgy(false); ok(tr('Opening Antigravity again', '正在重新打开 Antigravity')); }
  say('');
  say(tr('  The uninstall is complete. If Antigravity is still open, refresh the window (' + (IS_MAC ? 'Cmd' : 'Ctrl') + '+R) to remove the HUD.', '  卸载完成。如果 Antigravity 还开着，刷新一下窗口（' + (IS_MAC ? 'Cmd' : 'Ctrl') + '+R）就会变回英文界面。'));
  say('');
}

if (isDirectRun()) {
  const cmd = process.argv[2];
  const actions = { install, uninstall };
  (actions[cmd] ? actions[cmd]() : Promise.reject(new Error(tr('usage: setup.mjs install|uninstall', '用法：setup.mjs install|uninstall'))))
    .catch((e) => { say(''); warn(tr('Error: ', '出错了：') + (e && e.message)); say(tr('  Take a screenshot of this window and attach it when you report the problem.', '  请截图保存这个窗口，反馈问题时附上。')); process.exitCode = 1; })
    .finally(closeInput);
}
