// 官方中文包当后备（v2.0.38）：lib/official-i18n.mjs 的 buildOfficial（文字包配成词典和规则）、
// i18n/translator.js 的官方规则（按单词找、智能体写的内容里不用）、inject.mjs 的 i18nData（我们的优先）。
// 文字包是合成的小样本，格式照 Antigravity 2.42.0 的 /i18n/en.json、/i18n/zh-CN.json。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, cut } from './_helpers.mjs';
import { buildOfficial } from '../lib/official-i18n.mjs';

let id = 0;
const pack = (pairs) => {
  const en = {}, zh = {};
  for (const [e, z] of pairs) { id++; en[id] = { message: e }; if (z !== undefined) zh[id] = { message: z }; }
  return [en, zh];
};
// 规则当场套一次：[正则, 替换] 对某段文字的结果，对不上返回 null
const apply = (rules, t) => { for (const [p, r] of rules) { const re = new RegExp(p); if (re.test(t)) return t.replace(re, r); } return null; };

test('普通文字进词典：“您”统一成“你”；中英相同、没有汉字的不要', () => {
  const { dict, stats } = buildOfficial(...pack([
    ['Allow access to this resource?', '允许访问此资源吗？'],
    ['Your quota for this model is running low.', '您使用此模型的配额即将用完。'],
    ['Skill', 'Skill'],
    ['MCP', 'MCP'],
    ['Untranslated in zh', undefined],
  ]));
  assert.deepEqual(dict, { 'Allow access to this resource?': '允许访问此资源吗？', 'Your quota for this model is running low.': '你使用此模型的配额即将用完。' });
  assert.equal(stats.plain, 2);
});

test('功能名保留英文、当年删掉的歧义词和图标名：官方有也不用', () => {
  const { dict } = buildOfficial(...pack([
    ['Export artifact', '导出产物'], ['Turbo mode', '极速模式'], ['New Coordinator', '新建协调者'], ['Swarm settings', '蜂群设置'],
    ['Plan', '计划'], ['System', '系统'], ['Robot', '机器人'],
    ['Export file', '导出文件'],
  ]));
  assert.deepEqual(Object.keys(dict), ['Export file']);
});

test('同一句英文官方有两种译法（不同地方不同意思）：分不清，不用', () => {
  const { dict, stats } = buildOfficial(...pack([['Now', '现在'], ['Now', '当前'], ['Later', '稍后'], ['Later', '稍后']]));
  assert.deepEqual(dict, { Later: '稍后' });
  assert.equal(stats.ambiguous, 1);
});

test('带 $占位符$ 的转成规则：按名字对上中文里的位置（顺序可以不同），索引词是最长的单词', () => {
  const { rules } = buildOfficial(...pack([
    ['Moved queued message to position $POSITION$ of $TOTAL$', '已将排队消息移至第 $POSITION$ 位（共 $TOTAL$ 条）'],
    ['Couldn\'t load older messages, showing $CURRENT$ of $TOTAL$', '无法加载较早的消息，已显示 $CURRENT$ 条，共 $TOTAL$ 条'],
    ['$TOTAL$ files changed in $NAME$', '$NAME$ 中有 $TOTAL$ 个文件已更改'],
    ['Price is $5 per month', '每月 $5'], // 带 $ 但不是占位符：当普通文字
  ]));
  assert.equal(apply(rules, 'Moved queued message to position 2 of 7'), '已将排队消息移至第 2 位（共 7 条）');
  assert.equal(apply(rules, 'Couldn\'t load older messages, showing 40 of 120'), '无法加载较早的消息，已显示 40 条，共 120 条');
  assert.equal(apply(rules, '3 files changed in my-app'), 'my-app 中有 3 个文件已更改');
  assert.equal(rules[0][2], 'position');
  assert.equal(apply(rules, 'Moved queued message somewhere else'), null);
  const { dict } = buildOfficial(...pack([['Price is $5 per month', '每月 $5']]));
  assert.equal(dict['Price is $5 per month'], '每月 $5');
});

test('太泛的规则不要：只有一个单词、没有数字和标记符号；带冒号、引号、数字的照用', () => {
  const { rules } = buildOfficial(...pack([
    ['Open $NAME$', '打开“$NAME$”'],
    ['$SKILL_NAME$ added', '已添加“$SKILL_NAME$”'],
    ['Error: $DETAILS$', '错误：$DETAILS$'],
    ['Deleted "$NAME$".', '已删除“$NAME$”。'],
    ['{COUNT, plural, =1 {# comment} other {# comments}}', '{COUNT, plural, other {# 条评论}}'],
    ['$A$$B$ joined', '$A$$B$ 已加入'], // 两个占位符挨着：分不开
    ['$SIZE$ MB', '$SIZE$ MB'], // 文字太少
  ]));
  assert.equal(apply(rules, 'Open Settings'), null);
  assert.equal(apply(rules, 'Update the docs added'), null);
  assert.equal(apply(rules, 'Error: disk full'), '错误：disk full');
  assert.equal(apply(rules, 'Deleted "nightly".'), '已删除“nightly”。');
  assert.equal(apply(rules, '1 comment'), '1 条评论');
  assert.equal(apply(rules, '1,234 comments'), '1,234 条评论');
  assert.equal(apply(rules, 'ab joined'), null);
});

test('ICU 复数：每个分支一条规则，# 是数字，{参数} 按名字对上；中文按同名分支，没有就用 other', () => {
  const { rules } = buildOfficial(...pack([
    ['{COUNT, plural, =1 {Show {batchCount} more (# remaining)} other {Show {batchCount} more (# remaining)}}', '{COUNT, plural, =1 {再显示 {batchCount} 项（还剩 # 项）} other {再显示 {batchCount} 项（还剩 # 项）}}'],
    ['{COUNT, plural, =1 {Message pending. Waiting for agent to stop.} other {Message pending. # messages pending. Waiting for agent to stop.}}', '{COUNT, plural, =1 {消息待发送。正在等待智能体停止。} other {消息待发送。共有 # 条待发送消息。正在等待智能体停止。}}'],
    ['{COUNT, plural, one {# hidden host} other {# hidden hosts}}', '{COUNT, plural, other {# 台已隐藏的主机}}'],
    ['{MODE, select, on {Sync is on for $NAME$} other {Sync is off for $NAME$}}', '{MODE, select, on {$NAME$ 已开启同步} other {$NAME$ 已关闭同步}}'],
    ["{COUNT, plural, other {It''s # items}}", '{COUNT, plural, other {共 # 项}}'], // ICU 单引号转义：看不懂，跳过
  ]));
  assert.equal(apply(rules, 'Show 20 more (35 remaining)'), '再显示 20 项（还剩 35 项）');
  assert.equal(apply(rules, 'Message pending. Waiting for agent to stop.'), '消息待发送。正在等待智能体停止。');
  assert.equal(apply(rules, 'Message pending. 3 messages pending. Waiting for agent to stop.'), '消息待发送。共有 3 条待发送消息。正在等待智能体停止。');
  assert.equal(apply(rules, '1 hidden host'), '1 台已隐藏的主机');
  assert.equal(apply(rules, '4 hidden hosts'), '4 台已隐藏的主机');
  assert.equal(apply(rules, 'Sync is on for laptop'), 'laptop 已开启同步');
  assert.equal(apply(rules, 'Sync is off for laptop'), 'laptop 已关闭同步');
  assert.equal(apply(rules, "It's 3 items"), null);
});

test('同一种英文写法两条消息译法不同：规则不用；中文多出英文没有的参数：跳过', () => {
  const { rules, stats } = buildOfficial(...pack([
    ['Waiting for $NAME$ to finish', '正在等待 $NAME$ 完成'],
    ['Waiting for $NAME$ to finish', '等待 $NAME$ 结束'],
    ['Connecting to the $HOST$ server', '正在连接 $HOST$ 服务器（$PORT$）'],
  ]));
  assert.deepEqual(rules, []);
  assert.equal(stats.ambiguous, 1);
});

// ---------- 翻译器：官方规则按单词找；智能体写的内容里不用 ----------
// 假元素的 closest 按选择器里有没有某个 testid 来回答（和 translator.test.mjs 的 runIn 一样）
function runIn(items, dict, rules) {
  const mk = (tid) => {
    const el = { nodeType: 1, matches: () => false, hasAttribute: () => false, getAttribute: (a) => (a === 'data-testid' ? tid : null),
      setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [] };
    el.closest = (sel) => (tid && (sel === '[data-testid]' || sel.includes(`[data-testid="${tid}"]`)) ? el : null);
    return el;
  };
  const nodes = items.map(([tid, s]) => ({ nodeType: 3, nodeValue: s, parentElement: mk(tid) }));
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.document = { documentElement: {}, body: mk(null), addEventListener() {},
    createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] || null }; } };
  const agyI18n = new Function(read('i18n/translator.js') + '\nreturn agyI18n;')();
  agyI18n(dict, rules);
  return { out: nodes.map((n, i) => (n.nodeValue === items[i][1] ? null : n.nodeValue)), missing: globalThis.window.__agyI18n.takeMissing() };
}

test('翻译器：官方规则排在我们的规则后面、按单词找；用到官方规则的文字在智能体写的内容里不翻，精确词条照翻', () => {
  const off = buildOfficial(...pack([
    ['Deleted "$NAME$".', '已删除“$NAME$”。'],
    ['{COUNT, plural, =1 {# comment} other {# comments}}', '{COUNT, plural, other {# 条评论（官方）}}'],
    ['Allow access to this resource?', '允许访问此资源吗？'],
  ]));
  const dict = { ...off.dict, Settings: '设置' };
  const rules = [['^(\\d+) comments?$', '$1 条评论'], ...off.rules];
  const { out, missing } = runIn([
    ['settings-panel', 'Deleted "nightly".'],
    ['settings-panel', '12 comments'], // 我们的规则先试
    ['idle-status-text', 'Deleted "draft".'], // 智能体写的内容：官方规则不用
    ['idle-status-text', 'Allow access to this resource?'], // 精确词条照翻
    ['settings-panel', 'Deleted something else'],
  ], dict, rules);
  assert.deepEqual(out, ['已删除“nightly”。', '12 条评论', null, '允许访问此资源吗？', null]);
  assert.deepEqual(missing, [['Deleted something else', 'Deleted something else', 'settings-panel']]);
});

// ---------- inject.mjs 的 i18nData：自带 < 在线 < 我们的都优先于官方；关掉官方、框架里不用 ----------
const block = cut('inject.mjs', '// 交给翻译器的词典和规则：', '// ---------- 官方中文包当后备（v2.0.38）');
const mkData = (env) => new Function('assets', 'remote', 'onlineOn', 'officialOn', 'official', 'marketDict', 'let mergedCache = null;\n' + block + '\nreturn i18nData;')(
  env.assets, env.remote, () => env.online, () => env.officialOn, env.official, () => null);

test('i18nData：我们的词典和规则优先，官方的排在最后；关掉官方或框架里（withOfficial = false）不带官方的', () => {
  const official = { dict: { Settings: '设定（官方）', 'New text': '新文字' }, rules: [['^x$', 'y', 'xx']] };
  const env = {
    assets: { dict: { Settings: '设置', Old: '旧' }, rules: [['^a$', 'b']] },
    remote: { dict: { Old: '旧的（在线）' }, rules: null },
    online: true, officialOn: true, official,
  };
  let d = mkData(env)();
  assert.deepEqual(d.dict, { Settings: '设置', 'New text': '新文字', Old: '旧的（在线）' });
  assert.deepEqual(d.rules, [['^a$', 'b'], ['^x$', 'y', 'xx']]);
  d = mkData(env)(false);
  assert.deepEqual(d.dict, { Settings: '设置', Old: '旧的（在线）' });
  assert.deepEqual(d.rules, [['^a$', 'b']]);
  d = mkData({ ...env, officialOn: false })();
  assert.equal(d.dict['New text'], undefined);
});
