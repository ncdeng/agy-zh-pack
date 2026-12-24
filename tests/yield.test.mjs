// 跟着界面语言走（v2.0.40 起；v2.0.41 改成补空缺，翻译器 v18）：主窗口按 <html lang> 决定怎么翻；插件框架不受影响
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutInject, read } from './_helpers.mjs';

const DICT = { Settings: '设置', Skill: '技能', Both: '主词典' };
const RULES = [['^(\\d+)h$', '$1小时'], ['^(\\d+) comments$', '$1 条评论']];
const MARKET = { 'Build with Google': '借助 Google 进行构建', Both: '市场' };

// 假页面：几段文字 + 可以改的 <html lang>、地址
function page(lang, texts, { opts = null, pathname = '/c/1', dict = DICT } = {}) {
  let cb, onKey;
  const el = { nodeType: 1, closest: () => null, matches: () => false, hasAttribute: () => false, getAttribute: () => null,
    setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [] };
  const nodes = texts.map((s) => ({ nodeType: 3, nodeValue: s, parentElement: el, isConnected: true }));
  const asked = [];
  globalThis.window = { addEventListener(t, fn) { if (t === 'keydown') onKey = fn; }, removeEventListener() {}, __agyZhAsk: (x) => asked.push(x) };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  let filter;
  globalThis.MutationObserver = class { constructor(f) { cb = f; } observe(_, o) { filter = o.attributeFilter; } disconnect() {} };
  const html = { lang };
  globalThis.document = { documentElement: html, body: el, addEventListener() {},
    createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] || null }; } };
  const loc = { pathname };
  const fn = new Function('location', read('i18n/translator.js') + '\nreturn agyI18n;')(loc);
  fn(dict, RULES, opts, MARKET);
  const setLang = (l) => { html.lang = l; cb([{ type: 'attributes', attributeName: 'lang', target: html }]); };
  const press = () => { let stopped = false; onKey({ code: 'KeyE', ctrlKey: true, altKey: true, preventDefault() { stopped = true; }, stopPropagation() {} }); return stopped; };
  return { nodes, out: () => nodes.map((n) => n.nodeValue), api: globalThis.window.__agyI18n, setLang, press, asked, fn, loc, filter: () => filter };
}
const TEXTS = ['Settings', 'Skill', '13h', 'Build with Google', 'Both', '3 comments'];

test('英文界面：和以前一样，主词典、规则、市场译文都用；同名时主词典优先', () => {
  for (const l of ['en', 'en-US', '', undefined]) {
    const p = page(l, TEXTS);
    assert.equal(p.api.mode, 'full');
    assert.deepEqual(p.out(), ['设置', '技能', '13小时', '借助 Google 进行构建', '主词典', '3 条评论']);
  }
});

const FILL = ['设置', 'Skill', '13小时', '借助 Google 进行构建', '主词典', '3 条评论'];
test('官方中文界面：还是英文的都用词典补，官方特意留英文的术语不翻；别的语言什么都不翻', () => {
  const p = page('zh-CN', TEXTS);
  assert.equal(p.api.mode, 'fill');
  assert.deepEqual(p.out(), FILL);
  assert.equal(page('zh-TW', TEXTS).api.mode, 'fill');
  const ja = page('ja', TEXTS);
  assert.equal(ja.api.mode, 'none');
  assert.deepEqual(ja.out(), TEXTS);
});

test('斜杠命令的说明在官方中文界面里也有译文（v2.0.40 变回英文的那几条）', () => {
  const dict = JSON.parse(read('i18n/zh-CN.json'));
  for (const t of ['Invoke a team of agents to autonomously tackle large projects.', 'Plan carefully before executing a task.', 'Run until the specified goal is completely finished.']) {
    const p = page('zh-CN', [t], { dict });
    assert.equal(p.out()[0], dict[t]);
  }
});

test('在设置里换语言：不刷新页面，当场换；换回英文又全部翻译', () => {
  const p = page('en', TEXTS);
  assert.ok(p.filter().includes('lang'));
  p.setLang('zh-CN');
  assert.deepEqual(p.out(), FILL);
  p.setLang('ja');
  assert.deepEqual(p.out(), TEXTS, '换回原文');
  p.setLang('en');
  assert.deepEqual(p.out(), ['设置', '技能', '13小时', '借助 Google 进行构建', '主词典', '3 条评论']);
});

test('官方中文界面里关掉、打开市场译文：别的译文不受影响', () => {
  const p = page('zh-CN', TEXTS);
  p.fn(DICT, RULES, null, {});
  assert.deepEqual(p.out(), ['设置', 'Skill', '13小时', 'Build with Google', '主词典', '3 条评论']);
  p.fn(DICT, RULES, null, MARKET);
  assert.deepEqual(p.out(), FILL);
});

test('切回英文的快捷键：官方中文界面里不起作用、按键留给应用；临时英文时换成官方中文会取消暂停', () => {
  const p = page('zh-CN', TEXTS);
  assert.equal(p.press(), false);
  assert.equal(p.api.setPaused(true, true), false);
  assert.deepEqual(p.asked, []);
  assert.equal(p.out()[3], '借助 Google 进行构建');
  const q = page('en', TEXTS);
  assert.equal(q.api.setPaused(true, true), true);
  assert.deepEqual(q.out(), TEXTS);
  q.setLang('zh-CN');
  assert.equal(q.api.paused, false);
  assert.equal(q.out()[3], '借助 Google 进行构建');
});

test('漏翻记录：官方中文界面照记，官方留英文的术语不记；别的语言不记', () => {
  const t = ['Brand new button', 'Skills'];
  assert.deepEqual(page('zh-CN', t).api.takeMissing().map((x) => x[1]), ['Brand new button']);
  assert.equal(page('ja', t).api.takeMissing().length, 0);
});

test('Swarm 面板（带选项的插件框架）：官方没翻，一直用主词典', () => {
  const p = page('zh-CN', TEXTS, { opts: { noMissing: true } });
  assert.equal(p.api.mode, 'full');
  assert.equal(p.out()[0], '设置');
});

test('注入程序：市场译文单独交给翻译器，不重复带；官方包里和市场重复的去掉', () => {
  const src = cutInject('const marketOn =', 'const isObj =') + cutInject('function i18nData(', '// Antigravity 2.42.0 起自带官方文字包');
  const { i18nData } = new Function('readLook', 'remote', 'onlineOn', 'officialOn', 'assets', 'official',
    'let mergedCache = null;\n' + src + '\nreturn { i18nData };')(
    () => ({}), { dict: null, rules: null, market: { Desc: '说明', Same: '市场' } }, () => true, () => true,
    { dict: { Same: '主词典' }, rules: [] }, { dict: { Same: '官方', Desc: '官方', Only: '只有官方有' }, rules: [] });
  const d = i18nData();
  assert.deepEqual(d.page, { Same: '主词典', Only: '只有官方有' });
  assert.deepEqual({ ...d.mk, ...d.page }, d.dict, '翻译器合起来和以前一样');
  assert.match(read('inject.mjs'), /i18\.page\)[^\n]*null, \$\{JSON\.stringify\(i18\.mk \|\| \{\}\)\}/);
});

// ---------- 菜单说明（v18）：搜索时应用把说明截断、把匹配的字母单独高亮 ----------
function menu(parts, { lang = 'zh-CN', dict } = {}) {
  let cb;
  const attrs = {};
  const desc = { nodeType: 1, isConnected: true, matches: () => false, querySelectorAll: () => [], hasAttribute: (k) => k in attrs, getAttribute: (k) => attrs[k] ?? null,
    setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; }, closest: (q) => (q === '[data-testid="menu-option-description"]' ? desc : null) };
  let writes = [];
  const mk = (t) => { let v = t; return { nodeType: 3, parentElement: desc, isConnected: true, get nodeValue() { return v; }, set nodeValue(x) { v = x; writes.push(this); } }; };
  desc.nodes = parts.map(mk);
  Object.defineProperty(desc, 'textContent', { get: () => desc.nodes.map((n) => n.nodeValue).join('') });
  const body = { nodeType: 1, closest: () => null, matches: () => false, hasAttribute: () => false, getAttribute: () => null, querySelectorAll: (q) => (/menu-option|data-agy-desc/.test(q) ? [desc] : []) };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.MutationObserver = class { constructor(fn) { cb = fn; } observe() {} disconnect() {} };
  const styles = [];
  globalThis.document = { documentElement: { lang }, body, head: { appendChild: (x) => styles.push(x) }, addEventListener() {}, createElement: () => ({}), getElementById: (id) => styles.find((x) => x.id === id) || null,
    createTreeWalker: (root) => { let i = 0; return { nextNode: () => (root === desc ? desc.nodes[i++] : null) || null }; } };
  new Function('location', read('i18n/translator.js') + '\nreturn agyI18n;')({ pathname: '/' })(dict, [], null, {});
  const change = (p) => { desc.nodes = p.map(mk); cb([{ type: 'childList', target: desc, addedNodes: desc.nodes, removedNodes: [] }]); };
  change(parts);
  return { zh: () => attrs['data-agy-desc'] ?? null, texts: () => desc.nodes.map((n) => n.nodeValue), change, api: globalThis.window.__agyI18n, styles,
    settle: () => { const w = writes; writes = []; if (w.length) cb(w.map((n) => ({ type: 'characterData', target: n }))); return w.length; } };
}
const LONG = 'Scans for existing workflows, creates target SKILL.md files, and safely archives old workflow files.';
const MENU = { 'Invoke a team of agents to tackle large projects.': '调用一组智能体。', [LONG]: '扫描现有工作流。' };

test('菜单说明：高亮拆成几段、截断成后半句，都能找回整句；不动应用的文字节点', () => {
  const a = ['Invoke a team of agents to tackle large proje', 'c', 'ts.'];
  const p = menu(a, { dict: MENU });
  assert.equal(p.zh(), '调用一组智能体。');
  assert.deepEqual(p.texts(), a);
  assert.equal(p.styles.length, 1);
  p.change(['\u2026' + LONG.slice(20, 30), LONG[30], LONG.slice(31)]);
  assert.equal(p.zh(), '扫描现有工作流。');
  p.change(['\u2026' + 'no such sentence in the dictionary at all.']);
  assert.equal(p.zh(), null, '查不到就去掉，不留上一条的译文');
  p.change(['\u2026files.']);
  assert.equal(p.zh(), null, '太短不猜');
});

test('菜单说明：没拆开的由普通翻译处理；搜索词删掉后盖上去的译文去掉', () => {
  const p = menu(['Invoke a team of agents to tackle large proje', 'c', 'ts.'], { dict: MENU });
  p.change(['Invoke a team of agents to tackle large projects.']);
  assert.equal(p.zh(), null);
  assert.deepEqual(p.texts(), ['调用一组智能体。']);
});

// 假页面里改文字不会触发监听器，真页面会。这里把翻译器自己写的改动也交回给它，看几轮之内能不能停下来
// （2026-12-24：没拆开的说明被来回改成译文和原文，真窗口卡死）
test('菜单说明：翻译器自己写的改动交回来以后会停下，不会来回改', () => {
  for (const parts of [['Invoke a team of agents to tackle large projects.'], ['Invoke a team of agents to tackle large proje', 'c', 'ts.'], ['Control a multiplexer. U', 's', 'e only when asked.']]) {
    const p = menu(parts, { dict: { ...MENU, s: '秒' } });
    let rounds = 0;
    while (p.settle()) assert.ok(++rounds < 5, '一直在改：' + parts.join('|'));
  }
});

test('菜单说明：高亮拆出来的一小段不单独翻；命令名不翻，分类行照翻', () => {
  const p = menu(['Control a multiplexer. U', 's', 'e only when asked.'], { dict: { ...MENU, s: '秒' } });
  assert.deepEqual(p.texts(), ['Control a multiplexer. U', 's', 'e only when asked.']);
  assert.equal(p.zh(), null);
  assert.ok(read('i18n/translator.js').includes(`':not([data-testid="menu-category-row"]) > [data-testid="menu-option-label"]'`));
});

test('菜单说明：英文界面也翻；临时英文、别的语言时不盖', () => {
  const a = ['Invoke a team of agents to tackle large proje', 'c', 'ts.'];
  const p = menu(a, { lang: 'en', dict: MENU });
  assert.equal(p.zh(), '调用一组智能体。');
  p.api.setPaused(true, true);
  assert.equal(p.zh(), null);
  p.api.setPaused(false, true);
  assert.equal(p.zh(), '调用一组智能体。');
  assert.equal(menu(a, { lang: 'ja', dict: MENU }).zh(), null);
});

// loadOfficial：版本号取不到时的处理
function official(versions, cached) {
  const src = cutInject('async function loadOfficial(', 'function officialStatus(');
  const fetched = [], logs = [];
  const make = new Function('officialState', 'cdpEval', 'pageFetch', 'buildOfficial', 'writeFileSafe', 'OFFICIAL_FILE', 'OFFICIAL_RETRY_MS', 'log', 'officialOn', 'zhOn', 'sessions', 'apply', 'setTimeout', 'init',
    'let official = init, mergedCache = null;\n' + src + '\nreturn { loadOfficial, get: () => official };');
  let i = 0;
  const o = make({ busy: false, err: '', tryAt: 0, v: '' }, async () => versions[Math.min(i++, versions.length - 1)], async (_, u) => { fetched.push(u); return '{}'; },
    () => ({ dict: {}, rules: [], stats: { plain: 100, rules: 0 } }), () => {}, 'f', 1, (x) => logs.push(x), () => false, () => false, new Map(), async () => {}, (fn) => fn(), cached);
  return { ...o, fetched, tries: () => i };
}
test('官方中文包：版本号要等页面加载；一直没有时不拿旧的当最新', async () => {
  const a = official(['', '', 'abc'], { v: 'abc' });
  await a.loadOfficial({});
  assert.equal(a.tries(), 3);
  assert.deepEqual(a.fetched, [], '版本没变，不重新取');
  const b = official([''], { v: '' });
  await b.loadOfficial({});
  assert.equal(b.tries(), 10);
  assert.deepEqual(b.fetched, ['/i18n/en.json', '/i18n/zh-CN.json']);
});
