// inject.mjs 的“没翻译的界面文字”记录（i18n-missing.json）：翻译器交来的条目怎么存、交给插件面板时带什么。
// 翻译器 v14 起条目可以带第三项“位置”（最近的 data-testid），要存下来、交给面板；旧翻译器交来的两项照常收。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cutInject } from './_helpers.mjs';

const code = cutInject('const MISSING_FILE = ', 'function clearMissing(');
function load(dict = {}, market = {}) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'agymiss-'));
  const logs = [];
  const fns = new Function('marketDict', 'MARKET_AT', 'fs', 'path', 'DATA', 'UNREAD', 'readJsonKeep', 'writeFileSafe', 'i18nData', 'log',
    code + '\nreturn { noteMissing, missingInfo, file: MISSING_FILE };')(
    () => market, /^(customization-card|plugin-detail)/, fs, path, DATA, Symbol('unread'),
    (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } },
    (f, s) => fs.writeFileSync(f, s),
    () => ({ dict, rules: [] }),
    (m) => logs.push(m));
  return { ...fns, logs, done: () => fs.rmSync(DATA, { recursive: true, force: true }) };
}

test('翻译器交来的位置存进文件、交给面板；旧翻译器的两项照常收；后来带了位置就补上', (t) => {
  const m = load();
  t.after(m.done);
  m.noteMissing([
    ['Brand new setting label', 'Brand new setting label', 'settings-panel'],
    ['Retry in # seconds', 'Retry in 5 seconds'], // 旧翻译器（v13 及以前）只交两项
    ['Bad where', 'Bad where', 42], // 位置不是字符串：不存位置
  ]);
  const items = JSON.parse(fs.readFileSync(m.file, 'utf8')).items;
  assert.equal(items['Brand new setting label'].w, 'settings-panel');
  assert.equal('w' in items['Retry in # seconds'], false);
  assert.equal('w' in items['Bad where'], false);
  m.noteMissing([['Retry in # seconds', 'Retry in 7 seconds', 'toast-notification']]);
  const info = m.missingInfo(10);
  assert.equal(info.count, 3);
  const byT = Object.fromEntries(info.items.map((e) => [e.t, e]));
  assert.equal(byT['Retry in 7 seconds'].w, 'toast-notification', '后来带了位置就补上');
  assert.equal(byT['Retry in 7 seconds'].n, 2);
  assert.equal(byT['Brand new setting label'].w, 'settings-panel');
  assert.equal('w' in byT['Bad where'], false);
});

test('插件市场的译文关着或还没下载时：市场页、插件详情页里的英文不记；开着时照常记', (t) => {
  const list = [['Some plugin text', 'Some plugin text', 'plugin-detail'], ['Some setting', 'Some setting', 'settings-panel']];
  for (const [market, want] of [[null, ['Some setting']], [{}, ['Some plugin text', 'Some setting']]]) {
    const m = load({}, market);
    t.after(m.done);
    m.noteMissing(list);
    assert.deepEqual(m.missingInfo().items.map((x) => x.t).sort(), want);
  }
});
