import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { cut, cutInject } from './_helpers.mjs';

const bar = (from, to) => cut('statusbar.js', from, to);
const cleanLook = new Function('ICON_ITEMS', bar('  const LOOK_DEFAULT =', '  { // 注入时带来的 look.json') + '\nreturn cleanLook;')({});
const groups = bar('  const GROUPS = ', '; // 额度分组') + ';';
const selection = bar('  const displayQuotas =', '  // ---------- 费用：最近一次调用');
const pieces = bar('  const quotaPieces =', '  // 按 0 宽排的项');
const snapshot = bar('    out.quota = [];', '    out.week = lastDays');

// 同一份合成数据喂给状态栏和侧边栏。故意把周额度放在 5h 前面。
function fixture(source) {
  const models = new Map([['api', { label: 'External API' }], ['gem', { label: 'Gemini Pro' }],
    ['orch', { label: 'Orchestrator', modelId: 'gemini-pro-orchestrator' }]]);
  const buckets = ['3p-weekly', 'gemini-weekly', '3p-5h', 'gemini-5h'].map((bucketId) => ({
    bucketId, window: bucketId.endsWith('weekly') ? 'weekly' : '5h', remainingFraction: bucketId === 'gemini-weekly' ? 0.743 : 1,
  }));
  const S = { look: cleanLook({ quotaSource: source }), models, quota: { groups: [{ buckets }] } };
  const run = new Function('S', 'key', `
    const WEEK_MS = 7 * 86400e3, tms = () => 0, meter = () => '', ICON = () => '';
    const weekEst = () => null, weekCap = () => null, cap5 = () => null, est5h = () => null;
    const tag = (id, data) => [id, ...data], seg = (kind, icon, parts) => parts.filter(Boolean);
    const familyQuota = () => ({ remainingFraction: 0.42 }), out = {};
    ${groups}\n${selection}\n${pieces}\n${snapshot}
    return { hud: quotaPieces(key), panel: out.quota.map(q => [q.group, Math.round(100 * q.used)]) };
  `);
  return { S, buckets, show: (key) => run(S, key) };
}

test('默认跟随模型，识别 Orchestrator，未知设置按自动处理', () => {
  for (const source of [undefined, 'auto', 'bad']) {
    const { show } = fixture(source);
    assert.equal(show('api').hud[1][1], '0%');
    for (const key of ['gem', 'orch', 'unknown']) assert.deepEqual(show(key).hud[1], ['qw', '26%']);
  }
});

test('外部 API 下固定 Gemini：状态栏和侧边栏仍然显示 Gemini 26%，反向固定也生效', () => {
  const { show } = fixture('gemini');
  assert.deepEqual(show('api'), {
    hud: [['q5', 'Gemini', '0%'], ['qw', 'Gemini', '26%']], panel: [['Gemini', 0], ['Gemini', 26]],
  });
  assert.deepEqual(show('api'), show('gem'));
  assert.deepEqual(fixture('3p').show('gem').hud[1], ['qw', 'Claude/GPT', '0%']);
});

test('两组模式分开渲染，每组 5h 在前，只有一组时不补零', () => {
  const { show, buckets } = fixture('both');
  const { panel, hud } = show('api');
  assert.deepEqual(panel, [['Gemini', 0], ['Gemini', 26], ['Claude/GPT', 0], ['Claude/GPT', 0]]);
  assert.deepEqual(hud.map(([id, name, pct]) => [name, parseInt(pct)]), panel);
  const tiles = new Function('snap', 'quotaTile', 'const tiles = [];\n' + cut('lib/panel.mjs', '    const quotas = Map.groupBy', '    // 生成速度：最近 1 小时') + 'return tiles;');
  assert.deepEqual(tiles({ quota: panel.map(([group]) => ({ group })) }, qs => qs.map(q => q.group)), [['Gemini', 'Gemini'], ['Claude/GPT', 'Claude/GPT']]);
  buckets[0].disabled = true;
  buckets[2].remainingFraction = null;
  assert.deepEqual(show('api').panel, panel.slice(0, 2));
});

test('没有目标额度时不显示别组或单模型的值，自动模式保留旧的回退', () => {
  const { S, show } = fixture('gemini');
  S.quota = null;
  assert.deepEqual(show('api'), { hud: [], panel: [] });
  S.look = cleanLook({ quotaSource: 'auto' });
  assert.deepEqual(show('api').hud, [['q5', '42%']]);
});

test('选择跟随外观保存，旧窗口提交外观不清掉额度来源', () => {
  const src = cutInject('const LOOK_FILE =', '// ---------- 今天花费的账本');
  let file = { zh: 'on' };
  const save = new Function('path', 'DATA', 'readJsonKeep', 'writeFileSafe', 'log', src + '\nreturn saveLook;')(
    path, '.', () => file, (_, json) => { file = JSON.parse(json); }, () => {});
  for (const quotaSource of ['gemini', '3p', 'both', 'auto']) {
    save({ quotaSource });
    save({ pal: 'nord' });
    assert.equal(cleanLook(file).quotaSource, quotaSource);
    assert.equal(file.zh, 'on');
  }
});
