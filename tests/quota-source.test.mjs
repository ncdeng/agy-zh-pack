// 额度来源（PR #10）和额度数字（issue #12）：状态栏显示哪一组、写已用还是剩余；另一组只在插件面板写一行小字；选择存进 look.json
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { cut, cutInject, read } from './_helpers.mjs';

const bar = (from, to) => cut('statusbar.js', from, to);
const cleanLook = new Function('ICON_ITEMS', bar('  const LOOK_DEFAULT =', '  { // 注入时带来的 look.json') + '\nreturn cleanLook;')({});
const groups = bar('  const GROUPS = ', '; // 额度分组') + ';';
const selection = bar('  // 这个模型用哪一组额度', '  // ---------- 费用：最近一次调用');
const pieces = bar('  const quotaPieces =', '  // 按 0 宽排的项');
const snapshot = bar('    const fam = shownFam(key);', '    out.week = lastDays');

// 同一份合成数据喂给状态栏和插件面板。故意把周额度放在 5h 前面
function fixture(look) {
  const models = new Map([['api', { label: 'External API' }], ['gem', { label: 'Gemini Pro' }],
    ['orch', { label: 'Orchestrator', modelId: 'gemini-pro-orchestrator' }]]);
  const buckets = ['3p-weekly', 'gemini-weekly', '3p-5h', 'gemini-5h'].map((bucketId) => ({
    bucketId, window: bucketId.endsWith('weekly') ? 'weekly' : '5h', remainingFraction: { 'gemini-weekly': 0.743, 'gemini-5h': 0.185 }[bucketId] ?? 1,
  }));
  const S = { look: cleanLook(look), models, quota: { groups: [{ displayName: 'Q', buckets }] } };
  const run = new Function('S', 'key', `
    const WEEK_MS = 7 * 86400e3, tms = () => 0, ICON = () => '', say = (en, zh) => zh;
    const meter = (f) => ({ bar: Math.round(f * 1000) / 10 });
    const weekEst = () => null, weekCap = () => null, cap5 = () => null, est5h = () => null;
    const tag = (id, data) => ({ id, ...data });
    const seg = (kind, icon, parts, tip, color) => ({ text: parts.filter((x) => typeof x === 'string' && x).join(' '), bar: (parts.find((x) => x && x.bar != null) || {}).bar, tip, color });
    const familyQuota = () => ({ remainingFraction: 0.42 }), out = {};
    ${groups}\n${selection}\n${pieces}\n${snapshot}
    return { hud: quotaPieces(key), panel: out.quota.map((q) => [q.group, q.weekly ? 'w' : '5h', Math.round(100 * q.used)]), other: out.quotaOther.map((q) => [q.group, q.weekly ? 'w' : '5h', Math.round(100 * q.used)]) };
  `);
  return { S, buckets, show: (key) => run(S, key) };
}
const texts = (r) => r.hud.map((x) => x.text);

test('默认跟随模型；认得 Orchestrator；不认识的设置（包括没发布过的 3p / both）按跟随模型处理', () => {
  for (const quotaSource of [undefined, 'auto', 'bad', '3p', 'both']) {
    const { show } = fixture({ quotaSource });
    assert.deepEqual(texts(show('api')), ['0%', '0%']);
    for (const key of ['gem', 'orch', 'unknown']) assert.deepEqual(texts(show(key)), ['82%', '26%']);
  }
});

test('固定 Gemini：用外部 API 的模型时也显示 Gemini 的额度，只在第一项写一次组名；当前就是 Gemini 模型时不写', () => {
  const { show } = fixture({ quotaSource: 'gemini' });
  assert.deepEqual(texts(show('api')), ['Gemini 82%', '26%']);
  assert.deepEqual(show('api').panel, [['Gemini', '5h', 82], ['Gemini', 'w', 26]]);
  assert.deepEqual(texts(show('gem')), ['82%', '26%']);
});

test('另一组额度只交给插件面板，状态栏上没有；另一组没有数据时不写', () => {
  const { show, buckets } = fixture({});
  const r = show('gem');
  assert.equal(r.hud.length, 2);
  assert.deepEqual(r.other, [['Claude/GPT', '5h', 0], ['Claude/GPT', 'w', 0]]);
  assert.deepEqual(show('api').other, [['Gemini', '5h', 82], ['Gemini', 'w', 26]]);
  assert.equal(show('api').panel[0][0], 'Claude/GPT');
  for (const b of buckets) if (b.bucketId.startsWith('3p-')) b.disabled = true;
  assert.deepEqual(show('gem').other, []);
});

test('额度数字选剩余：数字和进度条都反过来，颜色照样按已用算，悬停两个数都写', () => {
  const used = fixture({}).show('gem').hud, left = fixture({ quotaNum: 'left' }).show('gem').hud;
  assert.deepEqual(used.map((x) => [x.text, x.bar]), [['82%', 81.5], ['26%', 25.7]]);
  assert.deepEqual(left.map((x) => [x.text, x.bar]), [['18%', 18.5], ['74%', 74.3]]);
  assert.deepEqual(left.map((x) => x.color), used.map((x) => x.color));
  assert.match(used[0].tip, /5h 额度 · 已用 82%/);
  assert.match(left[0].tip, /5h 额度 · 剩余 18%（已用 82%）/);
});

test('箭头跟着数字：用得比匀速快时，写已用是 ↑，写剩余是 ↓，颜色都是偏快', () => {
  const src = bar("          pieces.push(el('span', 'tx ' + (d < 0", '          paceText = say(');
  const run = (d, left) => new Function('d', 'left', `const pieces = []; const el = (t, c, x) => [c, x];\n${src}\nreturn pieces[0];`)(d, left);
  assert.deepEqual(run(4, false), ['tx pace-hi', '↑4%']);
  assert.deepEqual(run(4, true), ['tx pace-hi', '↓4%']);
  assert.deepEqual(run(-4, false), ['tx pace-ok', '↓4%']);
  assert.deepEqual(run(-4, true), ['tx pace-ok', '↑4%']);
});

test('没有目标额度时：固定 Gemini 不拿当前模型的额度顶替；跟随模型退回单模型额度，也分已用和剩余', () => {
  const { S, show } = fixture({ quotaSource: 'gemini' });
  S.quota = null;
  assert.deepEqual(show('api'), { hud: [], panel: [], other: [] });
  S.look = cleanLook({});
  assert.deepEqual(texts(show('api')), ['58%']);
  S.look = cleanLook({ quotaNum: 'left' });
  assert.deepEqual(texts(show('api')), ['42%']);
});

test('每日面板底部：已用 → 预计，剩余 → 预计剩；会提前用完时都写什么时候用完', () => {
  const src = bar('    const projTx = (e) =>', '    // 花了多少、用满大约多少');
  const f = (left) => new Function('numLeft', 'zs', 'fmtWhen', src + '\nreturn nowEst;')(() => left, (en, zh) => zh, () => '周五 09:00');
  assert.equal(f(false)(0.13, { proj: 0.48 }), '13% → 预计 48%');
  assert.equal(f(true)(0.13, { proj: 0.48 }), '剩 87% → 预计剩 52%');
  assert.equal(f(false)(0.13, null), '13% 已用');
  assert.equal(f(true)(0.13, null), '剩 87%');
  assert.equal(f(false)(0.6, { proj: 1.4, fullAt: 1 }), '60% → 预计 周五 09:00 用完');
  assert.equal(f(true)(0.6, { proj: 1.4, fullAt: 1 }), '剩 40% → 预计 周五 09:00 用完');
});

function lookFile(file) {
  const src = cutInject('const LOOK_FILE =', '// ---------- 今天花费的账本');
  const box = { file };
  box.save = new Function('path', 'DATA', 'readJsonKeep', 'writeFileSafe', 'log', src + '\nreturn saveLook;')(
    path, '.', () => box.file, (_, json) => { box.file = JSON.parse(json); }, () => {});
  return box;
}
test('选择存进 look.json，旧窗口交来的外观里没有这两项时不清掉', () => {
  const box = lookFile({ zh: 'on' });
  for (const [quotaSource, quotaNum] of [['gemini', 'left'], ['auto', 'used'], ['gemini', 'used']]) {
    box.save({ quotaSource, quotaNum });
    box.save({ pal: 'nord' });
    const l = cleanLook(box.file);
    assert.deepEqual([l.quotaSource, l.quotaNum, box.file.zh], [quotaSource, quotaNum, 'on']);
  }
});

test('外观改完马上存盘：页面发 look 信号，注入程序从页面读回来；时间不比文件新的不存', async () => {
  assert.match(read('statusbar.js'), /S\.lookPick = l;[\s\S]{0,300}__agyZhAsk\(JSON\.stringify\(\{ t: 'look' \}\)\)/);
  const src = cutInject('async function takeLook(pick) {', '// ---------- 没翻译的界面文字');
  const ask = cutInject('async function onPageAsk(sess, payload) {', '// 压缩查看器（v2.0.8）');
  const saved = [];
  const onPageAsk = new Function('readLook', 'saveLook', 'onlineOn', 'pushLook', src + '\n' + ask + '\nreturn onPageAsk;')(
    () => saved.at(-1) || { at: 100 }, (p) => saved.push(p), () => true, async () => {});
  const page = (pick) => ({ send: async () => ({ result: { value: JSON.stringify(pick) } }) });
  await onPageAsk(page({ pal: 'nord', at: 200 }), '{"t":"look"}');
  await onPageAsk(page({ pal: 'old', at: 150 }), '{"t":"look"}');
  await onPageAsk(page(null), '{"t":"look"}');
  assert.deepEqual(saved, [{ pal: 'nord', at: 200 }]);
});
