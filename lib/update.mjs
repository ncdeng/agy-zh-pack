// 代码更新（v2.0，插件模式）：侧边栏面板上点了“更新”才装；装之前用作者的公钥校验签名，签名不对就不装。
//
// 发版时（tools/release.mjs sign）在作者电脑上生成 plugin-manifest.json：
//   { payload: "<JSON 字符串>", sig: "<Ed25519 签名，base64>" }，payload = { name, version, date, files: [[路径, sha256, 字节数], …] }。
//   私钥只在作者电脑上（Windows DPAPI 加密保存），GitHub 上没有；下面的公钥随插件一起安装。
//   所以 GitHub 账号或仓库被人改了，也装不进没签过名的代码。
// 更新步骤：
//   1. 最新版本号来自在线更新取到的 data/meta.json（在线更新关着就不查新版本）；只装比现在新的版本。
//   2. 取那个版本标签下的 plugin-manifest.json（jsDelivr 的 @v<版本>，备用 raw.githubusercontent.com），校验签名和内容格式。
//   3. 按清单取每个文件，逐个核对 sha256 和大小；全部对上才继续。文件经 Antigravity 页面下载（走它的网络和代理），没有窗口时用 Node 直接下载。
//   4. 先存到数据目录的 update/v<版本>/，把现在的文件备份到 backup/v<现在的版本>/，再逐个替换插件目录里的文件，删掉新版本不再有的文件。
//      替换中途出错就用备份恢复。
//   5. 写 update-state.json，1.5 秒后退出进程，Antigravity 自动用新代码重新拉起 sidecar；已打开的窗口会被重新注入。
// 启动时还会核对插件目录里的文件和 plugin-manifest.json 是否一致（integrity），结果显示在面板上。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { say } from './lang.mjs';

// 作者的发版公钥（Ed25519）。换钥匙要发一个用旧钥匙签名的新版本。
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEApWl/GdB5iX9JPE2sf6cE+ByeWagdYkE/RZoiIOJgDdg=
-----END PUBLIC KEY-----
`;
const MANIFEST = 'plugin-manifest.json';
const SAFE_PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const ALLOWED_TOP = new Set(['plugin.json', 'inject.mjs', 'statusbar.js', 'debug-port.ps1', 'LICENSE', 'i18n', 'lib', 'sidecars', 'assets']);
const REQUIRED = ['plugin.json', 'inject.mjs', 'sidecars/core/main.mjs', 'sidecars/core/sidecar.json', 'lib/update.mjs'];
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TOTAL = 20 * 1024 * 1024;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const cmpVer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
};

// 校验签名和内容格式，返回 payload；不对就抛错
export function verifyManifest(text, publicKey = PUBLIC_KEY) {
  let m;
  try { m = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw Error(say('The manifest is not JSON', '清单不是 JSON')); }
  if (!m || typeof m.payload !== 'string' || typeof m.sig !== 'string') throw Error(say('The manifest format is wrong', '清单格式不对'));
  let ok = false;
  try { ok = crypto.verify(null, Buffer.from(m.payload, 'utf8'), publicKey, Buffer.from(m.sig, 'base64')); } catch (e) { throw Error(say('Signature verification error: ' + e.message, '签名校验出错：' + e.message)); }
  if (!ok) throw Error(say('The signature is wrong: this is not a version released by the author', '签名不对，不是作者发布的版本'));
  const p = JSON.parse(m.payload);
  if (p.name !== 'agy-zh-pack' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p.version) || !Array.isArray(p.files) || !p.files.length) throw Error(say('The manifest content is wrong', '清单内容不对'));
  let total = 0;
  const seen = new Set();
  for (const f of p.files) {
    if (!Array.isArray(f) || f.length !== 3) throw Error(say('A file entry in the manifest has the wrong format', '清单里的文件格式不对'));
    const [rel, hash, size] = f;
    if (typeof rel !== 'string' || !SAFE_PATH.test(rel) || !ALLOWED_TOP.has(rel.split('/')[0]) || seen.has(rel)) throw Error(say('The manifest contains a path that is not allowed: ' + rel, '清单里有不允许的路径：' + rel));
    if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isInteger(size) || size < 0 || size > MAX_FILE) throw Error(say('The file info in the manifest is wrong: ' + rel, '清单里的文件信息不对：' + rel));
    seen.add(rel);
    total += size;
  }
  if (total > MAX_TOTAL) throw Error(say('The files in the manifest are too large', '清单里的文件太大'));
  for (const r of REQUIRED) if (!seen.has(r)) throw Error(say('The manifest is missing ' + r, '清单缺少 ' + r));
  return p;
}

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const stateFile = (ctx) => path.join(ctx.dataDir, 'update-state.json');
const settingsFile = (ctx) => path.join(ctx.dataDir, 'settings.json'); // 和 lib/relaunch.mjs 共用，写的时候保留别的项
const autoFile = (ctx) => path.join(ctx.dataDir, 'auto-update.json'); // 上次自动装的是哪个版本、什么时候：{ version, at }
const setState = (ctx, o) => { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(stateFile(ctx), JSON.stringify({ ...o, at: Date.now() })); };

// 插件目录里的文件和已安装的清单是否一致（启动时算一次）
let integrity = null;
let busy = false; // 正在装
export function checkIntegrity(ctx) {
  const file = path.join(ctx.root, MANIFEST);
  if (!fs.existsSync(file)) return (integrity = { status: 'no-manifest' });
  let p;
  try { p = verifyManifest(fs.readFileSync(file, 'utf8')); } catch (e) { return (integrity = { status: 'bad-manifest', error: e.message }); }
  const changed = [];
  for (const [rel, hash] of p.files) {
    let buf;
    try { buf = fs.readFileSync(path.join(ctx.root, rel)); } catch { changed.push(rel); continue; }
    if (sha256(buf) !== hash) changed.push(rel);
  }
  return (integrity = { status: changed.length ? 'modified' : 'ok', version: p.version, changed });
}

export function status(ctx) {
  const st = ctx.zh.status();
  const meta = st.remote && st.remote.meta;
  const latest = meta && meta.latest;
  const state = readJson(stateFile(ctx), { status: 'idle' });
  // 下载时每个文件记一次进度；2 分钟没动静就是中途被关掉了，面板上重新给出“更新”按钮
  if (['downloading', 'verifying', 'installing'].includes(state.status) && Date.now() - state.at > 2 * 60e3) state.status = 'failed';
  return {
    current: ctx.zh.version, latest: latest || '', date: (meta && meta.date) || '', online: st.online,
    available: !!latest && cmpVer(latest, ctx.zh.version) > 0, state, integrity: integrity || checkIntegrity(ctx),
    auto: getAuto(ctx), autoAt: autoAt(ctx, meta),
  };
}

// ---------- 自动更新（2026-12-14） ----------
// 默认关，在插件面板里打开（settings.json 的 autoUpdate）。打开后每分钟看一次，新版本发布满 1 天才装：
// 一版要是有问题，这一天里可以发新版本，或者把 data/meta.json 的 latest 改回去，自动更新的人就不会装到它。
// 装的过程和点“更新”完全一样（验签名、核对每个文件、备份、替换、插件自己重启）。同一个版本 6 小时内只自动试一次。
const AUTO_AGE_MS = 24 * 3600e3;
const AUTO_RETRY_MS = 6 * 3600e3;
const AUTO_FRESH_MS = 12 * 3600e3; // 版本信息要是 12 小时内查到的：电脑睡了几天再醒，先等在线检查拿到最新的，免得装到已经撤回的版本
export const getAuto = (ctx) => readJson(settingsFile(ctx), {}).autoUpdate === true;
export function setAuto(ctx, on) {
  fs.mkdirSync(ctx.dataDir, { recursive: true });
  fs.writeFileSync(settingsFile(ctx), JSON.stringify({ ...readJson(settingsFile(ctx), {}), autoUpdate: !!on }, null, 2));
  ctx.zh.log(`auto update: ${on ? 'on' : 'off'}`);
}
// 最早什么时候自动装这个版本（毫秒；0 = 不知道发布时间，不自动装）。meta.at 是发布时刻；只有日期时按那一天（北京时间）结束算发布
export function autoAt(ctx, meta) {
  if (!meta || !meta.latest) return 0;
  const at = Date.parse(meta.at || ''), day = Date.parse((meta.date || '') + 'T00:00:00+08:00');
  const out = at > 0 ? at : day > 0 ? day + 24 * 3600e3 : 0;
  if (!out) return 0;
  const last = readJson(autoFile(ctx), {});
  return Math.max(out + AUTO_AGE_MS, last.version === meta.latest && last.at > 0 ? last.at + AUTO_RETRY_MS : 0);
}
// 现在该自动装的版本，不该装时是 ''
export function autoDue(ctx, now = Date.now()) {
  if (busy || !getAuto(ctx)) return '';
  const st = ctx.zh.status();
  const meta = st.remote && st.remote.meta, okAt = (st.remote && st.remote.st && st.remote.st.okAt) || 0;
  if (!st.online || !st.lockHeld || !meta || cmpVer(meta.latest, ctx.zh.version) <= 0 || now - okAt > AUTO_FRESH_MS) return '';
  const at = autoAt(ctx, meta);
  return at && now >= at ? meta.latest : '';
}
export async function autoTick(ctx) {
  const v = autoDue(ctx);
  if (v) {
    fs.writeFileSync(autoFile(ctx), JSON.stringify({ version: v, at: Date.now() }));
    ctx.zh.log(`auto update: v${v}`);
    await install(ctx, v, true).catch(() => {}); // 失败原因 install 已经记下，面板上会显示
    return;
  }
  // 自动装好、插件重启以后，在看得见的窗口里提示一次
  const s = readJson(stateFile(ctx), {});
  if (s.status !== 'installed' || !s.auto || s.told || s.version !== ctx.zh.version) return;
  if (await ctx.zh.toast(say('agy-zh was updated to v' + s.version, 'agy-zh 已自动更新到 v' + s.version))) fs.writeFileSync(stateFile(ctx), JSON.stringify({ ...s, told: true }));
}
export function startAutoUpdate(ctx) {
  const tick = () => autoTick(ctx).catch((e) => ctx.zh.log(`auto update check failed: ${e.message}`));
  setTimeout(tick, 10e3); // 重启后 10 秒：窗口一般已经连上，给出“已自动更新”的提示
  setInterval(tick, 60e3);
}

// 版本标签下的下载地址：jsDelivr 的 @main 换成 @v<版本>，raw.githubusercontent.com 的 /main/ 换成 /v<版本>/；
// 测试用的地址（AGY_REMOTE_BASE）后面接 v<版本>/
const tagBases = (ctx, ver) => {
  const good = ctx.zh.lastGoodBase();
  const bases = ctx.zh.remoteBases().sort((a, b) => (b === good) - (a === good));
  return bases.map((b) => (/@main\/$/.test(b) ? b.replace(/@main\/$/, `@v${ver}/`) : /\/main\/$/.test(b) ? b.replace(/\/main\/$/, `/v${ver}/`) : `${b}v${ver}/`));
};
async function getText(ctx, url) {
  try { return await ctx.zh.fetchText(url); } catch (e) {
    if (!/no Antigravity window/.test(e.message)) throw e;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); // 没有连上的窗口：Node 直接下载（会用 HTTP(S)_PROXY）
    if (!r.ok) throw Error(`HTTP ${r.status}`);
    return r.text();
  }
}

const host = (u) => new URL(u).host;
// 按清单逐个下载、核对（2026-12-14）。一个地址取不到、或者内容和清单对不上，就换下一个地址；换到能用的以后，后面的文件先用它，
// 不再一个个在坏地址上等满 20 秒。原来整次更新只用取到清单的那个地址，一个文件失败就整次失败。
// get(网址) 返回文字；save(路径, 内容) 存文件；progress(第几个, 一共几个) 在开始下载每个文件时调用。返回最后用的地址
export async function downloadFiles(files, bases, get, save, progress = () => {}) {
  let order = bases.slice();
  for (let i = 0; i < files.length; i++) {
    const [rel, hash, size] = files[i];
    progress(i + 1, files.length);
    const errs = [];
    let buf = null;
    for (const b of order) {
      try {
        // 插件文件只能是 UTF-8 文本（签名时 tools/plugin-files.mjs 会拦下二进制），按文字下载再编回字节不会变
        const x = Buffer.from(await get(b + rel), 'utf8');
        if (x.length !== size || sha256(x) !== hash) throw Error(say('file verification failed', '文件校验不对'));
        buf = x;
        if (b !== order[0]) order = [b, ...order.filter((o) => o !== b)];
        break;
      } catch (e) { errs.push(`${host(b)}: ${e.message}`); }
    }
    if (!buf) throw Error(say('Could not download ' + rel + ' (' + errs.join('; ') + ')', '没下载到 ' + rel + '（' + errs.join('；') + '）'));
    save(rel, buf);
  }
  return order[0];
}

// auto：是不是自动更新装的（装好后要提示）
export async function install(ctx, expected, auto = false) {
  if (busy) throw Error(say('An update is in progress', '更新正在进行'));
  const s = status(ctx);
  if (!s.available || (expected && s.latest !== expected)) throw Error(say('No new version to install (check for updates first)', '没有可以装的新版本（请先检查更新）'));
  const ver = s.latest;
  const stage = path.join(ctx.dataDir, 'update', 'v' + ver); // 下载的文件先放这里，全部核对通过才替换
  busy = true;
  const log = ctx.zh.log;
  try {
    setState(ctx, { status: 'downloading', version: ver });
    log(`update: installing v${ver}`);
    // 1. 清单：哪个地址能取到、签名对，就用哪个
    let manifestText = '', p = null, base = '';
    const errs = [];
    const bases = tagBases(ctx, ver);
    for (const b of bases) {
      try {
        const t = await getText(ctx, b + MANIFEST);
        p = verifyManifest(t);
        manifestText = t; base = b;
        break;
      } catch (e) { errs.push(`${host(b)}: ${e.message}`); }
    }
    if (!p) throw Error(say('Could not get a valid signed manifest (' + errs.join('; ') + ')', '没取到有效的签名清单（' + errs.join('；') + '）'));
    if (p.version !== ver || cmpVer(ver, ctx.zh.version) <= 0) throw Error(say(`The version in the manifest is ${p.version}, not the ${ver} to install`, `清单里的版本是 ${p.version}，不是要装的 ${ver}`));
    // 2. 文件：逐个下载、核对，进度写进状态文件，面板上显示“正在下载 3/18”
    fs.rmSync(stage, { recursive: true, force: true });
    base = await downloadFiles(p.files, [base, ...bases.filter((b) => b !== base)], (u) => getText(ctx, u), (rel, buf) => {
      fs.mkdirSync(path.dirname(path.join(stage, rel)), { recursive: true });
      fs.writeFileSync(path.join(stage, rel), buf);
    }, (done, total) => setState(ctx, { status: 'downloading', version: ver, done, total }));
    // 3. 备份现在的文件，再替换
    setState(ctx, { status: 'installing', version: ver });
    const oldList = (() => { try { return verifyManifest(fs.readFileSync(path.join(ctx.root, MANIFEST), 'utf8')).files.map((f) => f[0]); } catch { return p.files.map((f) => f[0]); } })();
    const backup = path.join(ctx.dataDir, 'backup', 'v' + ctx.zh.version);
    fs.rmSync(backup, { recursive: true, force: true });
    for (const rel of new Set([...oldList, MANIFEST])) {
      const src = path.join(ctx.root, rel);
      if (!fs.existsSync(src)) continue;
      fs.mkdirSync(path.dirname(path.join(backup, rel)), { recursive: true });
      fs.copyFileSync(src, path.join(backup, rel));
    }
    const done = [];
    try {
      for (const [rel] of p.files) {
        const dst = path.join(ctx.root, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(path.join(stage, rel), dst + '.agy-new');
        fs.renameSync(dst + '.agy-new', dst);
        done.push(rel);
      }
      const keep = new Set(p.files.map((f) => f[0]));
      for (const rel of oldList) if (!keep.has(rel)) fs.rmSync(path.join(ctx.root, rel), { force: true });
      fs.writeFileSync(path.join(ctx.root, MANIFEST), manifestText);
    } catch (e) {
      log(`update: replacing files failed (${e.message}), restoring v${ctx.zh.version}`);
      for (const rel of new Set([...oldList, ...done, MANIFEST])) {
        const b = path.join(backup, rel);
        try { if (fs.existsSync(b)) fs.copyFileSync(b, path.join(ctx.root, rel)); else if (done.includes(rel)) fs.rmSync(path.join(ctx.root, rel), { force: true }); } catch {}
      }
      throw Error(say('Error while replacing files; the original version was restored: ' + e.message, '替换文件时出错，已恢复原来的版本：' + e.message));
    }
    fs.rmSync(stage, { recursive: true, force: true });
    setState(ctx, { status: 'installed', version: ver, from: ctx.zh.version, ...(auto ? { auto: true } : {}) });
    log(`update: v${ctx.zh.version} -> v${ver} installed via ${host(base)}, restarting the sidecar`);
    setTimeout(() => process.exit(0), 1500); // Antigravity 会用新代码重新拉起 sidecar
    return { status: 'installed', version: ver };
  } catch (e) {
    try { fs.rmSync(stage, { recursive: true, force: true }); } catch {} // 下了一半的文件不留
    setState(ctx, { status: 'failed', version: ver, error: String(e.message).slice(0, 300) });
    log(`update failed: ${e.message}`);
    throw e;
  } finally {
    busy = false;
  }
}
