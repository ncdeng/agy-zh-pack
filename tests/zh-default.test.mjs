// 中文界面的默认值（2026-12-12）：新装的跟随系统语言，以前装过的不变，用户选过的照用户的
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { cutInject } from './_helpers.mjs';

const code = cutInject("const zhOn = () => {", '// 关汉化时先把译文换回原文') + cutInject('let lookCache;', '// ---------- 今天花费的账本');
function load(t, { files = {}, locale = 'en-US', langs = ['en-US', 'en'] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agyzh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, k), JSON.stringify(v));
  const f = (n) => path.join(dir, n);
  const logs = [], asks = [];
  const api = new Function('fs', 'LOOK_FILE', 'HISTORY_FILE', 'COST_FILE', 'writeFileSafe', 'readJsonKeep', 'log', 'Intl',
    code + '\nreturn { zhOn, initLook, readLook, saveLook, readPageLangs };')(fs, f('look.json'), f('usage-history.json'), f('cost-day.json'), fs.writeFileSync,
    (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null), (m) => logs.push(m),
    { DateTimeFormat: () => ({ resolvedOptions: () => ({ locale }) }) });
  const send = async (m, p) => { asks.push(p.expression); return { result: { value: JSON.stringify(langs) } }; };
  return { ...api, logs, asks, send, start: async () => { api.initLook(); await api.readPageLangs(send); return api.zhOn(); }, look: () => (fs.existsSync(f('look.json')) ? JSON.parse(fs.readFileSync(f('look.json'), 'utf8')) : null) };
}

test('新装：系统不是中文就不打开，是中文就打开', async (t) => {
  const en = load(t);
  assert.equal(await en.start(), false);
  assert.equal(en.look().zh, 'auto');
  assert.ok(en.logs.some((l) => /follows the system language: off \(en-US, en-US, en\)/.test(l)), en.logs.join('\n'));
  const zh = load(t, { locale: 'zh-CN' });
  assert.equal(await zh.start(), true);
  assert.equal(zh.asks.length, 0, '已经认出是中文，不用问页面');
  // Windows 上界面是英文、语言列表里有中文
  assert.equal(await load(t, { langs: ['en-US', 'zh-Hans-CN'] }).start(), true);
  assert.equal(await load(t, { langs: ['zh-TW', 'zh'] }).start(), true);
  for (const langs of [['ja-JP'], [], ['zha']]) assert.equal(await load(t, { langs }).start(), false, langs.join());
});

test('以前装过的不变：没选过的照旧是开，选过关的还是关', async (t) => {
  for (const files of [{ 'usage-history.json': { v: 3, days: {} } }, { 'cost-day.json': {} }, { 'look.json': { pal: 'nord', at: 1 } }]) {
    const a = load(t, { files });
    assert.equal(await a.start(), true, Object.keys(files)[0]);
    assert.equal(a.asks.length, 0);
  }
  assert.equal(await load(t, { files: { 'look.json': { zh: 'off', at: 1 } }, locale: 'zh-CN' }).start(), false);
  assert.equal(await load(t, { files: { 'look.json': { zh: 'on', at: 1 } } }).start(), true);
});

test('跟随系统语言时：换配色不会把它冲掉；手动开关以后就照手动的', async (t) => {
  const a = load(t);
  await a.start();
  a.saveLook({ pal: 'nord', skin: 'pill', at: Date.now() + 1 }); // 页面交来的外观里没有 zh
  assert.equal(a.look().zh, 'auto');
  assert.equal(a.zhOn(), false);
  a.saveLook({ ...a.readLook(), zh: 'on' });
  assert.equal(a.zhOn(), true);
  const flag = cutInject('function setLookFlag(', '// 把 look.json 推给所有窗口');
  assert.match(flag, /key === 'zh' \? zhOn\(\)/, '跟随系统、实际没开时，点开关要能打开');
});
