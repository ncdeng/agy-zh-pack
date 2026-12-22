// i18n/translator.js：用假的页面（一个元素 + 若干文字节点）跑真词典和规则，看译文和 takeMissing() 记下的文字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, readJson } from './_helpers.mjs';

const DICT = readJson('i18n/zh-CN.json');
const RULES = readJson('i18n/zh-CN.rules.json');

// 翻译一组文字，返回 { out: 每段的译文（没翻就是 null）, missing: takeMissing() 的结果, api: window.__agyI18n }
function run(texts) {
  const el = { nodeType: 1, closest: () => null, matches: () => false, hasAttribute: () => false, getAttribute: () => null,
    setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [] };
  const nodes = texts.map((s) => ({ nodeType: 3, nodeValue: s, parentElement: el }));
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.document = {
    documentElement: {}, body: el, addEventListener() {},
    createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] || null }; },
  };
  const agyI18n = new Function(read('i18n/translator.js') + '\nreturn agyI18n;')();
  agyI18n(DICT, RULES);
  const api = globalThis.window.__agyI18n;
  return { out: nodes.map((n, i) => (n.nodeValue === texts[i] ? null : n.nodeValue)), missing: api.takeMissing(), api, nodes };
}

test('临时切回英文：换回原文、暂停翻译和记录；切回中文时重新翻译', () => {
  const { api, nodes } = run(['Leaving Soon', 'Brand new button']);
  assert.equal(nodes[0].nodeValue, '即将下线');
  assert.equal(api.setPaused(true, true), true);
  assert.equal(api.paused, true);
  assert.equal(nodes[0].nodeValue, 'Leaving Soon', '译文换回原文');
  api.update(DICT, RULES); // 暂停时换词典：不翻译、不记录
  assert.equal(nodes[0].nodeValue, 'Leaving Soon');
  assert.deepEqual(api.takeMissing(), []);
  assert.equal(api.setPaused(false, true), false);
  assert.equal(nodes[0].nodeValue, '即将下线', '切回中文');
});

test('词典和规则：整段、日期规则、评论条数', () => {
  const { out } = run(['Leaving Soon', 'Leaving on Nov 30', 'Leaving on December 1', '1 Comment', '12 Comments', 'Comments']);
  assert.deepEqual(out, ['即将下线', '11 月 30 日下线', '12 月 1 日下线', '1 条评论', '12 条评论', DICT.Comments]);
});

// ---------- 改动通知（MutationObserver）：节点在回调执行前已经被移出页面（v13） ----------
// 状态栏、面板在同一轮里连续重画时，第一轮的节点到回调执行时已经离开页面，祖先里的 data-agy-no-i18n 标记找不到了，
// 过去会把我们自己面板里的 Daily usage、Date、Cost 当成没翻译的界面文字记下来。
function runMutations(build) {
  let cb = null;
  const mk = (extra) => ({ nodeType: 1, closest: () => null, matches: () => false, hasAttribute: () => false, getAttribute: () => null,
    setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [], ...extra });
  const body = mk({});
  let walkList = [];
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.MutationObserver = class { constructor(f) { cb = f; } observe() {} disconnect() {} };
  globalThis.document = {
    documentElement: {}, body, addEventListener() {},
    createTreeWalker: () => { let i = 0; return { nextNode: () => walkList[i++] || null }; },
  };
  const agyI18n = new Function(read('i18n/translator.js') + '\nreturn agyI18n;')();
  agyI18n(DICT, RULES);
  const api = globalThis.window.__agyI18n;
  api.takeMissing(); // 开始时的整页扫描不算
  const ctx = { mk, setWalk: (l) => { walkList = l; }, fire: (muts) => cb(muts), api };
  build(ctx);
  return api.takeMissing().map((x) => x[1] || x.t || x);
}
const LABEL = 'Brand new label here';

test('改动通知：加进来的元素已经离开页面（isConnected 为 false）就不处理，不记成没翻译；还连着页面的照常记（对照）', () => {
  for (const [connected, want] of [[false, []], [true, [LABEL]], [undefined, [LABEL]]]) {
    const miss = runMutations(({ mk, setWalk, fire }) => {
      const d = mk({ isConnected: connected });
      setWalk([{ nodeType: 3, nodeValue: LABEL, parentElement: d }]);
      fire([{ type: 'childList', target: d, addedNodes: [d], removedNodes: [] }]);
    });
    assert.deepEqual(miss, want, 'isConnected = ' + connected);
  }
});

test('改动通知：加进来的文字节点、文字内容变化、属性变化，离开页面了都不处理；还连着页面的照常处理（对照）', () => {
  for (const [connected, want] of [[false, []], [true, [LABEL]]]) {
    const parent = (extra) => ({ nodeType: 1, closest: () => null, matches: () => false, hasAttribute: () => false, getAttribute: () => null,
      setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [], isConnected: connected, ...extra });
    // 加进来的文字节点
    assert.deepEqual(runMutations(({ fire }) => {
      const t = { nodeType: 3, nodeValue: LABEL, parentElement: parent(), isConnected: connected };
      fire([{ type: 'childList', target: t.parentElement, addedNodes: [t], removedNodes: [] }]);
    }), want, '文字节点 ' + connected);
    // 文字内容变化
    assert.deepEqual(runMutations(({ fire }) => {
      const t = { nodeType: 3, nodeValue: LABEL, parentElement: parent(), isConnected: connected };
      fire([{ type: 'characterData', target: t }]);
    }), want, '文字变化 ' + connected);
    // 属性变化（title）
    assert.deepEqual(runMutations(({ fire }) => {
      const e = parent({ getAttribute: (a) => (a === 'title' ? LABEL : null) });
      fire([{ type: 'attributes', target: e, attributeName: 'title' }]);
    }), want, '属性 ' + connected);
  }
});

test('改动通知：同一批里先加进来、后来被移出、又挂回页面的元素，按挂回页面那次处理（不丢翻译）', () => {
  const miss = runMutations(({ mk, setWalk, fire }) => {
    const gone = mk({ isConnected: false });
    const back = mk({ isConnected: true });
    setWalk([{ nodeType: 3, nodeValue: LABEL, parentElement: back }]);
    fire([
      { type: 'childList', target: gone, addedNodes: [gone], removedNodes: [] }, // 第一次加进来：到回调时已离开页面，跳过
      { type: 'childList', target: back, addedNodes: [back], removedNodes: [] }, // 又挂回来：处理
    ]);
  });
  assert.deepEqual(miss, [LABEL]);
});

test('Antigravity 2.35.2 的新文字：换模型的提示、附带提问的来源、上下文用量条、排队消息里等后台任务', () => {
  const { out } = run([
    'Applies to messages sent after this turn', 'Copied to clipboard', 'Started from', 'Started during “Godot 4.7 Engineer”',
    'Skills: 91 tokens', 'Show 1 breakdown', 'Waiting on 1 background task: Re-run tests',
    'Waiting on 2 subagents and 3 background tasks: a, b, +1 more', 'Waiting on 2 subagents',
  ]);
  assert.deepEqual(out, [
    '从这一轮之后发出的消息开始生效', '已复制到剪贴板', '发起自', '运行中发起自“Godot 4.7 Engineer”',
    '技能：91 个 token', '显示 1 项明细', '正在等待 1 个后台任务：Re-run tests',
    '正在等待 2 个子智能体和 3 个后台任务：a, b, +1 more', '正在等待 2 个子智能体',
  ]);
});

test('Antigravity 2.37.0 的新文字：升级提示、额度弹窗、项目菜单、折叠行；重置倒计时和子智能体数量按规则翻', () => {
  const { out } = run([
    'Add & apply', 'Higher limits on AI Ultra', 'Upgrade for highest rate limits', 'Weekly limit', '5h limit', '% left',
    'Resets in 4d 18h', 'Resets in 3h 4m', 'Resets in 2d', 'Resets in 5h', 'Resets in 30m',
    '1 subagent running', '2 subagents running', 'Fold lines 7-14', 'Delete Project', 'Search Projects',
    'Resets in soon', 'Fold lines a-b',
  ]);
  assert.deepEqual(out, [
    '添加并应用', 'AI Ultra 享有更高限额', '升级以获得最高速率限制', '每周额度', '5 小时额度', '% 剩余',
    '4 天 18 小时后重置', '3 小时 4 分钟后重置', '2 天后重置', '5 小时后重置', '30 分钟后重置',
    '1 个子智能体运行中', '2 个子智能体运行中', '折叠第 7-14 行', '删除项目', '搜索项目',
    null, null, // 规则只认数字，别的写法不翻（也不乱翻）
  ]);
});

test('Antigravity 2.38.0 的新文字：储备重置、API 密钥（被链接拆开的三段）、网站访问、节日装饰；次数和到期日按规则翻', () => {
  const { out } = run([
    'Banked Resets', 'Use 1 banked reset?', 'Gemini quota restored to 100%!', 'Hide snow', 'Seasonal touches',
    'Add ', 'your Google AI Studio key', ' to use Gemini models at API pricing for chats on this computer.',
    'Network secrets', '+ Add secret', 'Site Access', 'Ask', 'Always', 'Context Window', '% used', 'Submit (↵)',
    '1 banked reset', '3 banked resets', 'Expires Dec 20 (13d left)', '2 left', 'Using browser · Thinking (12s)…',
    'Expires soon', 'many left',
  ]);
  assert.deepEqual(out, [
    '储备重置', '要使用 1 次储备重置吗？', 'Gemini 额度已恢复到 100%！', '隐藏雪花', '节日装饰',
    '添加 ', '你的 Google AI Studio 密钥', ' 后，此电脑上的对话即可按 API 价格使用 Gemini 模型。',
    '网络密钥', '+ 添加密钥', '网站访问', '询问', '始终', '上下文窗口', '% 已用', '提交（↵）',
    '1 次储备重置', '3 次储备重置', 'Dec 20 到期（还剩 13 天）', '剩 2', '正在使用浏览器 · 思考中（12 秒）…',
    null, null, // 规则只认数字，别的写法不翻（也不乱翻）
  ]);
});

test('Antigravity 2.40.0 的新文字：推迟对话、引导式模型选择、按量付费；克隆来源和 Cookie 提示按规则翻', () => {
  const { out } = run([
    'Snooze conversation', 'In 3 hours', 'Waking in 1 hour.', 'Until Mon 9:00 AM.', 'Guided model selection', 'Pay-as-you-go usage is not enabled',
    'Clone from This Computer', 'Clone from build-server', 'No cookies found for example.com in Chrome.', 'No cookies found for the selected sites in Chrome.', '36% left',
  ]);
  assert.deepEqual(out, [
    '推迟对话', '3 小时后', '1 小时后恢复。', '推迟到周一 9:00。', '引导式模型选择', '未启用按量付费',
    '从这台电脑克隆', '从 build-server 克隆', 'Chrome 里没有找到 example.com 的 Cookie。', 'Chrome 里没有找到所选网站的 Cookie。', '剩余 36%',
  ]);
});

test('Antigravity 2.41.1 的新文字：Swarm 面板的“卡住了”；升级卡片的版本号按规则翻', () => {
  const { out } = run(['Stuck: no recent progress', 'Upgrade to Antigravity 2.41.1', 'Upgrade to Antigravity 3.0', 'Upgrade to Antigravity soon']);
  assert.deepEqual(out, ['卡住了：最近没有进展', '升级到 Antigravity 2.41.1', '升级到 Antigravity 3.0', null]);
});

test('按句翻译：每句都翻得出来才用，有一句翻不出来整段保持英文', () => {
  const { out } = run([
    'Use Hydrogen for better quality with lower quota usage. Leaving on Dec 15.',
    'Use Hydrogen for better quality with lower quota usage.',
    'Use Hydrogen for better quality with lower quota usage. Something totally new here.',
    'Loading...',
  ]);
  assert.equal(out[0], '建议改用 Hydrogen：质量更好，用的额度更少。12 月 15 日下线。');
  assert.equal(out[1], '建议改用 Hydrogen：质量更好，用的额度更少。');
  assert.equal(out[2], null);
  assert.equal(out[3], DICT['Loading...'] === undefined ? null : DICT['Loading...'], '省略号不拆');
});

test('保留首尾空白；原文和译文相同的条目不改', () => {
  const { out } = run(['  Leaving Soon  ', 'Swarm']);
  assert.equal(out[0], '  即将下线  ');
  assert.equal(out[1], null);
});

test('记下没翻译的界面文字：过滤路径、网址、邮箱、文件名、模型名、代号，数字换成 # 去重，词典里有的不记', () => {
  const { missing, api } = run([
    'Something totally new here.', 'Brand new button', 'Brand new button', 'Retry in 5 seconds', 'Retry in 12 seconds',
    'Settings2', 'src/app/main.ts', 'C:\\Users\\x', 'someone@example.com', 'https://example.com/x', 'README.md', 'claude-opus',
    'Gemini 3.8 Flash', 'Claude Opus 5.5 (Thinking)', '12:30', 'Reviewer', '设置 Foo', 'x', 'Swarm', 'Antigravity',
  ]);
  assert.deepEqual(missing, [
    ['Something totally new here.', 'Something totally new here.'],
    ['Brand new button', 'Brand new button'],
    ['Retry in # seconds', 'Retry in 5 seconds'],
    ['Reviewer', 'Reviewer'],
  ]);
  assert.deepEqual(api.takeMissing(), [], '取走以后清空');
  assert.equal(api.version, 16);
});

// v14：智能体或用户写的内容（后台任务摘要、运行状态行、子代理步骤……）出现在对话正文以外的地方，照常翻译，查不到译文时不记；
// 记下的带上最近的 data-testid。假元素的 closest 按选择器里有没有某个 testid 来回答
function runIn(items) {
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
  agyI18n(DICT, RULES);
  return { out: nodes.map((n, i) => (n.nodeValue === items[i][1] ? null : n.nodeValue)), missing: globalThis.window.__agyI18n.takeMissing() };
}

test('智能体写的内容所在的地方：照常翻译，查不到译文时不记；别处记下的带上所在的 data-testid', () => {
  const { out, missing } = runIn([
    ['background-task-row', 'Wake Tailscale and inspect all Basalt log warnings on lab5080'],
    ['idle-status-text', 'Running GPU parity tests on lab5080'],
    ['idle-status-text', 'Leaving Soon'], // 状态行里的界面文字照常翻译
    ['browser-subagent-steps', 'Advance to slide 2 and take screenshots'],
    ['overview-decorator-row-detail', 'serve: accept UTF-8 BOM in config files'],
    ['sidebar-agent-hover-card', 'Inspect lab5080 GPU and processes'],
    ['branch-pill-trigger', 'get-offer · master (Ctrl+.)'],
    ['settings-panel', 'Brand new setting label'], // 别处的照常记，带位置
    [null, 'Another brand new label'], // 找不到 data-testid 的照常记，不带位置
  ]);
  assert.deepEqual(out, [null, null, '即将下线', null, null, null, null, null, null]);
  assert.deepEqual(missing, [
    ['Brand new setting label', 'Brand new setting label', 'settings-panel'],
    ['Another brand new label', 'Another brand new label'],
  ]);
});

// 排除区域只在“改动通知”这条路径上判断（假页面的整页扫描不过滤元素），所以用文字变化来测
test('侧边栏悬停卡上的对话名不翻译（和词典里的词撞上也不翻）；别处照常翻（对照）', () => {
  for (const [tid, want] of [['sidebar-agent-hover-card-title', 'Leaving Soon'], ['hover-card-title', 'Leaving Soon'], ['settings-panel', '即将下线']]) {
    let node;
    runMutations(({ mk, fire }) => {
      const p = mk({ isConnected: true, closest: (sel) => (sel.includes(`[data-testid="${tid}"]`) ? p : null) });
      node = { nodeType: 3, nodeValue: 'Leaving Soon', parentElement: p, isConnected: true };
      fire([{ type: 'characterData', target: node }]);
    });
    assert.equal(node.nodeValue, want, tid);
  }
});
