// 一行命令安装：package/install.sh（macOS）和 package/install.ps1（Windows）下载这个文件，用 Antigravity 自带的 Node 运行它。
// 用法：web-install.mjs install|uninstall（入口脚本传进来）。
// 做的事（和安装包 zip 里的“一键安装”结果一样，只是不用下载、解压）：
//   1. 找最新版本：先问 GitHub main 分支最新的提交，按提交取 data/meta.json 和 package/app/setup.mjs。按提交下载的内容不会变，
//      不会碰到 jsDelivr 某个节点缓存着旧文件的情况（见 lib/remote-source.mjs 开头的说明）。问不到 GitHub 时，
//      同时向所有镜像取 @main 的 meta.json，用最新的那份，setup.mjs 也从那个镜像取。
//   2. 按版本标签 @v<版本> 取 plugin-manifest.json 和清单里的插件文件，逐个核对大小和 sha256，放进临时目录的 app/
//      （和 zip 里的 app/ 一样）。哪个镜像给的文件不对，就换下一个镜像。
//   3. 运行临时目录里的 setup.mjs（它会再核对作者签名和每个文件），等它结束，删掉临时目录。
// setup.mjs 用的是 main 上的（插件文件用的是最新的版本标签）：改 setup.mjs 时，要保证它还能装最新已发布的版本。
// 环境变量（入口脚本传进来）：AGY_ZH_MIRROR 下载本文件时用的镜像（排最前）；AGY_ZH_REF 入口脚本问到的 main 最新提交
// （这时不再问 GitHub，和本文件用同一个提交；测试时也可以填分支）；AGY_ZH_LANG 提示用的语言（zh / en，入口脚本按系统语言算好）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import dns from 'node:dns';

// 网络慢的时候，Node 的 fetch 一个域名有几个地址时每个只等 250 毫秒，全部换完就报 ETIMEDOUT（fetch failed），
// curl 等十几秒能取到的地址 Node 不到 1 秒就放弃（12-09 在校园网的 Mac 上实测）。改成每个地址等 5 秒，先试 IPv4（不少网络没有 IPv6）。
try { net.setDefaultAutoSelectFamilyAttemptTimeout(5000); } catch {}
try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const REPO = 'ncdeng/agy-zh-pack';
// 提示用中文还是英文：tr(英文, 中文)。按入口脚本给的 AGY_ZH_LANG；没给（jsDelivr 给了旧的入口脚本）就看系统区域。setup.mjs 自己另外判断
const ZH = /^(zh|en)$/i.test(process.env.AGY_ZH_LANG || '') ? /^zh$/i.test(process.env.AGY_ZH_LANG) : /^zh\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale);
const tr = (en, zh) => (ZH ? zh : en);
export const MIRRORS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'raw.githubusercontent.com'];
const UA = { 'user-agent': 'agy-zh-web-install' };

export const fileUrl = (host, ref, rel) => (host === 'raw.githubusercontent.com'
  ? `https://raw.githubusercontent.com/${REPO}/${ref}/${rel}`
  : `https://${host}/gh/${REPO}@${ref}/${rel}`);
// 安装、卸载用的那一行命令（README 里写的就是这两行，测试会核对；卸载这行在安装结束时显示给用户）
export const installCommand = (platform, host = MIRRORS[0]) => (platform === 'win32'
  ? `irm ${fileUrl(host, 'main', 'package/install.ps1')} | iex`
  : `curl -fsSL ${fileUrl(host, 'main', 'package/install.sh')} | bash`);
export const uninstallCommand = (platform, host = MIRRORS[0]) => (platform === 'win32'
  ? `$env:AGY_ZH_ACTION='uninstall'; irm ${fileUrl(host, 'main', 'package/install.ps1')} | iex`
  : `curl -fsSL ${fileUrl(host, 'main', 'package/install.sh')} | bash -s uninstall`);
// 镜像顺序：入口脚本用过的排最前
export const mirrorOrder = (preferred) => [...MIRRORS].sort((a, b) => (b === preferred) - (a === preferred));
// 清单里的路径：和 lib/update.mjs 的 SAFE_PATH 相同（没有 ..、不是绝对路径、没有反斜杠）。写文件之前先查
export const SAFE_PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

const cmpVer = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
// meta.json 的内容对不对：要有版本号 latest（1.2.3）
export const checkMeta = (text) => {
  const m = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  if (!m || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(m.latest)) throw Error(tr('meta.json is not valid', 'meta.json 内容不对'));
  return m;
};
// 几份 meta 里最新的一份：发布日期新的；日期一样比版本号（和 lib/remote-source.mjs 的 cmpMeta 一样）
export const newestMeta = (list) => list.filter(Boolean)
  .sort((a, b) => String(b.meta.date || '').localeCompare(String(a.meta.date || '')) || cmpVer(b.meta.latest, a.meta.latest))[0] || null;
// 签名清单：取出版本号和文件列表（签名由 setup.mjs 核对）
export const readManifest = (text, version) => {
  const m = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  const p = m && typeof m.payload === 'string' && typeof m.sig === 'string' ? JSON.parse(m.payload) : null;
  if (!p || p.version !== version || !Array.isArray(p.files) || !p.files.length) throw Error(tr('the signed manifest is not valid', '签名清单内容不对'));
  for (const f of p.files) {
    if (!Array.isArray(f) || f.length !== 3 || typeof f[0] !== 'string' || !SAFE_PATH.test(f[0])) throw Error(tr('the signed manifest contains a path that is not allowed', '签名清单里有不允许的路径'));
    if (!/^[0-9a-f]{64}$/.test(f[1]) || !Number.isInteger(f[2]) || f[2] < 0) throw Error(tr('the signed manifest has wrong file info: ', '签名清单里的文件信息不对：') + f[0]);
  }
  return p.files;
};

const say = (s) => console.log(s);
const ok = (s) => say(tr('  [Done] ', '  [完成] ') + s);
const warn = (s) => say(tr('  [Note] ', '  [注意] ') + s);

async function get(url, ms = 30000) {
  let res;
  try { res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) }); } catch (e) {
    const c = e && e.cause;
    throw Error((e && e.name === 'TimeoutError') ? tr(`no answer in ${ms / 1000} s`, `${ms / 1000} 秒没取到`) : `${e.message}${c && (c.code || c.message) ? tr(': ', '：') + (c.code || c.message) : ''}`);
  }
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
// 按顺序试镜像，第一个取到、而且 check 不报错的为准；一轮都不行再试一轮（网络慢时常有一时连不上）。返回 { buf, host }
async function fromMirrors(order, ref, rel, check = () => {}) {
  const errs = [];
  for (let round = 0; round < 2; round++) {
    for (const host of order) {
      try {
        const buf = await get(fileUrl(host, ref, rel));
        check(buf);
        return { buf, host };
      } catch (e) { if (round === 1) errs.push(`${host}: ${e.message}`); }
    }
  }
  throw Error(tr(`could not download ${rel} (${errs.join('; ')})`, `下载 ${rel} 失败（${errs.join('；')}）`));
}
const first = (order, host) => [host, ...order.filter((h) => h !== host)];

export async function main(action) {
  if (action !== 'install' && action !== 'uninstall') { say(tr('  usage: web-install.mjs install|uninstall', '  用法：web-install.mjs install|uninstall')); return 2; }
  let order = mirrorOrder(process.env.AGY_ZH_MIRROR);
  say('');
  say(tr('  Downloading the agy-zh ' + (action === 'install' ? 'installer' : 'uninstaller') + '...', '  正在下载 agy-zh 的' + (action === 'install' ? '安装' : '卸载') + '程序……'));

  // 1. 最新版本号和 setup.mjs
  let ref = process.env.AGY_ZH_REF || '';
  if (!ref) {
    try {
      const j = JSON.parse((await get(`https://api.github.com/repos/${REPO}/git/ref/heads/main`, 8000)).toString('utf8'));
      if (/^[0-9a-f]{40}$/.test(String(j && j.object && j.object.sha))) ref = j.object.sha;
    } catch {} // 问不到就按分支
  }
  let meta;
  if (ref) {
    const r = await fromMirrors(order, ref, 'data/meta.json', (b) => checkMeta(b));
    meta = checkMeta(r.buf);
    order = first(order, r.host);
  } else {
    ref = 'main';
    const got = await Promise.all(order.map(async (host) => {
      try { return { host, meta: checkMeta(await get(fileUrl(host, ref, 'data/meta.json'), 15000)) }; } catch { return null; }
    }));
    const best = newestMeta(got);
    if (!best) throw Error(tr('no mirror returned the latest version number (data/meta.json)', '哪个镜像都取不到最新版本号（data/meta.json）'));
    meta = best.meta;
    order = first(order, best.host);
  }
  const version = meta.latest;
  const setup = await fromMirrors(order, ref, 'package/app/setup.mjs', (b) => { if (!/install\(\)/.test(b.toString('utf8'))) throw Error(tr('setup.mjs is not valid', 'setup.mjs 内容不对')); });

  // 2. 这个版本的签名清单和插件文件
  const tag = 'v' + version;
  let files;
  const man = await fromMirrors(order, tag, 'plugin-manifest.json', (b) => { files = readManifest(b.toString('utf8'), version); });
  order = first(order, man.host);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zh-'));
  try {
    const app = path.join(tmp, 'app');
    for (const [rel, hash, size] of files) {
      const r = await fromMirrors(order, tag, rel, (b) => {
        if (b.length !== size || crypto.createHash('sha256').update(b).digest('hex') !== hash) throw Error(tr('the file does not match the signed manifest', '文件和签名清单对不上'));
      });
      const dst = path.join(app, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, r.buf);
    }
    fs.writeFileSync(path.join(app, 'plugin-manifest.json'), man.buf);
    fs.writeFileSync(path.join(app, 'setup.mjs'), setup.buf);
    ok(tr(`Downloaded v${version} (${files.length} plugin files from ${man.host})`, `已下载 v${version}（${files.length} 个插件文件，来自 ${man.host}）`));

    // 3. 运行安装程序（它会核对作者签名），等它结束
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', AGY_ZH_UNINSTALL_CMD: uninstallCommand(process.platform, order[0]) };
    return await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(app, 'setup.mjs'), action], { stdio: 'inherit', env });
      child.on('error', (e) => { warn(tr('The installer could not be started: ', '没能运行安装程序：') + e.message); resolve(1); });
      child.on('exit', (code) => resolve(code == null ? 1 : code));
    });
  } finally {
    for (let i = 0; i < 5; i++) { try { fs.rmSync(tmp, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  }
}

// 被直接运行时才开始（测试会 import 这个文件，只用上面的函数）。按实际路径比较，和 setup.mjs 的 isDirectRun 一样
const isDirectRun = () => {
  if (!process.argv[1]) return false;
  const me = fileURLToPath(import.meta.url);
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(me); } catch { return path.resolve(process.argv[1]) === path.resolve(me); }
};
if (isDirectRun()) {
  main(process.argv[2] || 'install')
    .then((code) => { process.exitCode = code; })
    .catch((e) => {
      say('');
      warn(tr('Error: ', '出错了：') + (e && e.message));
      say(tr('  Check the network and try again, or download the package from https://github.com/' + REPO + '/releases/latest', '  请检查网络后再试一次；也可以从 https://github.com/' + REPO + '/releases/latest 下载安装包安装。'));
      process.exitCode = 1;
    });
}
