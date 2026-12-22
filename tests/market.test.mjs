// 插件市场的译文（v2.0.39）：单独的词典 i18n/zh-CN.market.json，开关打开时才下载、才合并；插件页左上角的路径和超长说明也翻
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutInject, read, readJson } from './_helpers.mjs';

const MARKET = readJson('i18n/zh-CN.market.json');

// inject.mjs 的 marketOn / marketDict / i18nData，look.json 和各份词典用假的
function load({ look = {}, market = { Desc: '说明', Same: '市场' }, online = true } = {}) {
  const st = { look, remote: { dict: null, rules: null, market } };
  const src = cutInject('const marketOn =', 'const isObj =') + cutInject('function i18nData(', '// Antigravity 2.42.0 起自带官方文字包');
  const f = new Function('readLook', 'remote', 'onlineOn', 'officialOn', 'assets', 'official',
    'let mergedCache = null;\n' + src + '\nreturn { i18nData, marketDict, MARKET_AT };')(
    () => st.look, st.remote, () => online, () => true, { dict: { Same: '主词典' }, rules: [] }, { dict: { Same: '官方', Desc: '官方', Only: '只有官方有' }, rules: [] });
  return { ...f, st };
}

test('默认打开：市场译文排在主词典后面、官方中文包前面；Swarm 面板不带', () => {
  const { i18nData } = load();
  assert.deepEqual(i18nData().dict, { Same: '主词典', Desc: '说明', Only: '只有官方有' });
  assert.deepEqual(i18nData(false).dict, { Same: '主词典' });
});

test('关掉开关、关掉在线更新、还没下载：都不用市场译文；切换后马上换（不用旧的合并结果）', () => {
  const a = load();
  assert.equal(a.i18nData().dict.Desc, '说明');
  a.st.look = { market: 'off' };
  assert.equal(a.i18nData().dict.Desc, '官方');
  a.st.look = { market: 'on' };
  assert.equal(a.i18nData().dict.Desc, '说明');
  assert.equal(load({ online: false }).marketDict(), null);
  assert.equal(load({ market: null }).marketDict(), null);
});

test('漏翻记录：只认市场页和插件详情页的位置', () => {
  const { MARKET_AT } = load();
  for (const w of ['customization-card', 'plugin-detail', 'plugin-detail-footer-author', 'plugin-suggested-prompt-row', 'featured-carousel']) assert.ok(MARKET_AT.test(w), w);
  for (const w of ['', 'settings-panel', 'plugins-button', 'mcp-server-row']) assert.ok(!MARKET_AT.test(w), w);
});

test('外观里的 market 开关：页面交来的外观没有这一项时沿用文件里的值', () => {
  assert.match(read('inject.mjs'), /for \(const k of \[[^\]]*'market'\]\) if \(keep\[k\] === undefined/);
});

// 用假页面跑翻译器：路径栏的一段放在 breadcrumb-segment 里，按地址决定翻不翻
function crumb(pathname, text) {
  let cb;
  const mk = (tid) => {
    const el = { nodeType: 1, matches: () => false, hasAttribute: () => false, getAttribute: () => null, setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [] };
    el.closest = (sel) => (tid && sel.includes(`[data-testid="${tid}"]`) ? el : null);
    return el;
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.MutationObserver = class { constructor(f) { cb = f; } observe() {} disconnect() {} };
  globalThis.document = { documentElement: {}, body: mk(null), addEventListener() {}, createTreeWalker: () => ({ nextNode: () => null }) };
  const loc = { pathname };
  new Function('location', read('i18n/translator.js') + '\nreturn agyI18n;')(loc)({ Plugins: '插件', ...MARKET }, []);
  const node = { nodeType: 3, nodeValue: text, parentElement: mk('breadcrumb-segment'), isConnected: true };
  const fire = () => cb([{ type: 'characterData', target: node }]);
  fire();
  return { node, loc, fire, api: globalThis.window.__agyI18n };
}

test('插件页左上角的路径翻译，别的页面不翻（那里是项目名、文件名）；换页后按新地址判断', () => {
  const at = '/customizations/marketplaces/antigravity-plugins-official/plugins/scientific-literature';
  assert.equal(crumb(at, 'Plugins').node.nodeValue, '插件');
  assert.equal(crumb(at, 'Scientific Literature').node.nodeValue, '科学文献');
  const c = crumb('/c/123', 'Plugins');
  assert.equal(c.node.nodeValue, 'Plugins');
  c.loc.pathname = at; // 同一个元素换到插件页：不受 10 秒排除缓存影响
  c.fire();
  assert.equal(c.node.nodeValue, '插件');
  const brand = crumb(at, 'Some Brand Name');
  assert.equal(brand.node.nodeValue, 'Some Brand Name');
  assert.deepEqual(brand.api.takeMissing(), [], '没有译文的插件名不记');
});

test('超过 1000 字的技能说明也翻', () => {
  const long = Object.keys(MARKET).filter((k) => k.length > 1000);
  assert.ok(long.length >= 1);
  for (const k of long) {
    const c = crumb('/customizations/x', k);
    assert.equal(c.node.nodeValue, MARKET[k]);
  }
});
