// 给官方中文让位（v2.0.40，翻译器 v17）：主窗口按 <html lang> 决定用哪些译文；插件框架不受影响
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutInject, read } from './_helpers.mjs';

const DICT = { Settings: '设置', Skill: '技能', Both: '主词典' };
const RULES = [['^(\\d+)h$', '$1小时'], ['^(\\d+) comments$', '$1 条评论']];
const MARKET = { 'Build with Google': '借助 Google 进行构建', Both: '市场' };

// 假页面：几段文字 + 可以改的 <html lang>、地址
function page(lang, texts, { opts = null, pathname = '/c/1' } = {}) {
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
  fn(DICT, RULES, opts, MARKET);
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

test('官方中文界面：只用市场译文和相对时间；别的语言什么都不翻', () => {
  const p = page('zh-CN', TEXTS);
  assert.equal(p.api.mode, 'market');
  assert.deepEqual(p.out(), ['Settings', 'Skill', '13小时', '借助 Google 进行构建', '市场', '3 comments']);
  assert.equal(page('zh-TW', TEXTS).api.mode, 'market');
  const ja = page('ja', TEXTS);
  assert.equal(ja.api.mode, 'none');
  assert.deepEqual(ja.out(), TEXTS);
});

test('在设置里换语言：不刷新页面，当场换；换回英文又全部翻译', () => {
  const p = page('en', TEXTS);
  assert.ok(p.filter().includes('lang'));
  p.setLang('zh-CN');
  assert.deepEqual(p.out(), ['Settings', 'Skill', '13小时', '借助 Google 进行构建', '市场', '3 comments'], '主词典的译文换回原文');
  p.setLang('en');
  assert.deepEqual(p.out(), ['设置', '技能', '13小时', '借助 Google 进行构建', '主词典', '3 条评论']);
});

test('官方中文界面里再次注入（换词典、开关市场译文）：不会把主词典带回来', () => {
  const p = page('zh-CN', TEXTS);
  p.fn(DICT, RULES, null, {});
  assert.deepEqual(p.out(), ['Settings', 'Skill', '13小时', 'Build with Google', 'Both', '3 comments'], '市场译文关掉');
  p.fn(DICT, RULES, null, MARKET);
  assert.equal(p.out()[3], '借助 Google 进行构建');
  assert.equal(p.out()[0], 'Settings');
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

test('漏翻记录：官方中文界面里只记插件页的，别的语言不记', () => {
  const t = ['Brand new button'];
  assert.equal(page('en', t).api.takeMissing().length, 1);
  assert.equal(page('zh-CN', t).api.takeMissing().length, 0);
  assert.equal(page('zh-CN', t, { pathname: '/customizations' }).api.takeMissing().length, 1);
  assert.equal(page('zh-CN', t, { pathname: '/customizations/x' }).api.takeMissing().length, 1);
  assert.equal(page('zh-CN', t, { pathname: '/customizationsx' }).api.takeMissing().length, 0);
  assert.equal(page('ja', t, { pathname: '/customizations' }).api.takeMissing().length, 0);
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

test('相对时间：规则文件里的那几条都在，别的规则不混进来', () => {
  const src = read('i18n/translator.js').match(/const TIME_RULE = (\/.*\/);/)[1];
  const re = new Function('return ' + src)();
  const hit = JSON.parse(read('i18n/zh-CN.rules.json')).filter((r) => re.test(r[0]));
  const tr = (t) => { const r = hit.find((x) => new RegExp(x[0]).test(t)); return r ? t.replace(new RegExp(r[0]), r[1]) : null; };
  assert.deepEqual(['5s', '1m', '13h', '2d', '3w', '1mo', '2y', '2h ago', '1mo ago', 'just now', 'now'].map(tr),
    ['5秒', '1分钟', '13小时', '2天', '3周', '1个月', '2年', '2 小时前', '1 个月前', '刚刚', '刚刚']);
  assert.equal(hit.length, 16);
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
