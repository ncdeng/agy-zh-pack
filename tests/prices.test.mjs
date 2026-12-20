// 单价匹配（statusbar.js 的 PRICES / setPrices / priceFor）：内置规则、在线价格表（data/prices.json）各自能不能给每种模型名找到价。
// 2026-12-20 agy 出了 Gemini Helium：价格页 ID gemini-helium，配置名 gemini-helium-xhigh，接口名 gemini-4-helium（带代号 4），
// 子代理用 gemini-helium-tiered-xhigh。以前内置规则和在线表都没有它，状态栏、每日面板按 0 美元算。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cut, readJson } from './_helpers.mjs';

const block = cut('statusbar.js', '  // ---------- 费用估算（2026-11-16 加） ----------', '  // 一次调用用来匹配单价的名字');
const make = (prices) => new Function('S', 'CFG', 'say', block + '\nreturn { priceFor, setPrices };')(
  {}, prices ? { remote: { on: true, prices } } : null, (en, zh) => zh);
const NOW = Date.parse('2026-12-20T12:00:00Z');
const HELIUM = { in: 1.5, cache: 0.075, out: 7.5 };

test('Gemini Helium：配置名、接口名、子代理名都按 Helium 计价（只用内置规则）', () => {
  const { priceFor } = make(null);
  for (const n of ['gemini-helium-xhigh', 'gemini-4-helium', 'gemini-helium-tiered-xhigh', 'gemini-4-helium gemini-helium-xhigh']) {
    const p = priceFor(n, NOW);
    assert.equal(p && p.name, 'Helium', n);
    assert.deepEqual(p.p, HELIUM, n);
  }
  assert.match(priceFor('gemini-helium-tiered-xhigh', NOW).note, /官方价格页没有/);
  assert.equal(priceFor('gemini-helium-xhigh', NOW).note, '');
  // 别的模型不受影响
  assert.equal(priceFor('gemini-4-hydrogen-tiered-high', NOW).name, 'Hydrogen');
  assert.equal(priceFor('gemini-4-neon', NOW).name, 'Neon');
});

test('仓库的在线价格表：Helium 的几种名字都有价（v2.0.36 的状态栏只靠在线表认 Helium）', () => {
  const prices = readJson('data/prices.json');
  assert.deepEqual(prices.models['gemini-helium'].t, [[null, HELIUM]]);
  assert.deepEqual(prices.models['gemini-4-helium'].t, [[null, HELIUM]]);
  const { priceFor } = make(prices);
  for (const n of ['gemini-helium-xhigh', 'gemini-4-helium', 'gemini-helium-tiered-xhigh']) {
    const p = priceFor(n, NOW);
    assert.equal(p && p.name, 'Helium', n);
    assert.deepEqual(p.p, HELIUM, n);
  }
});
