// 状态栏和每日面板的语言开关（v2.0.24，GitHub issue #6）：look.plang = 'en'（默认）/ 'zh'
// 覆盖：statusbar.js 的校验和翻译助手（zt / zs / el）、字典里没有重复和漏项、inject.mjs 的 saveLook / setPlang、插件面板和 Theme 页的接线
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { cut, cutInject, read } from './_helpers.mjs';

// ---------- statusbar.js：cleanLook ----------
const lookBlock = cut('statusbar.js', '  const LOOK_DEFAULT =', '  { // 注入时带来的 look.json');
const { cleanLook, LOOK_DEFAULT } = new Function('ICON_ITEMS', lookBlock + '\nreturn { cleanLook, LOOK_DEFAULT };')({});

test('cleanLook：plang 默认是 en，只认 en / zh，别的值回到默认', () => {
  assert.equal(LOOK_DEFAULT.plang, 'en');
  assert.equal(cleanLook(null).plang, 'en');
  assert.equal(cleanLook({ pal: 'nord' }).plang, 'en'); // 旧版本留下的外观没有这一项
  assert.equal(cleanLook({ plang: 'zh' }).plang, 'zh');
  assert.equal(cleanLook({ plang: 'en' }).plang, 'en');
  for (const bad of ['fr', 'ZH', '', 1, true, null, ['zh'], { x: 1 }]) assert.equal(cleanLook({ plang: bad }).plang, 'en', String(bad));
});

// ---------- statusbar.js：zt / zs / el ----------
const helperBlock = cut('statusbar.js', '  const zhUi =', '  // 一项：kind 决定颜色');
function makeHelpers(look) {
  const S = { look };
  const document = { createElement: (tag) => ({ tag, className: '', textContent: '' }) };
  return new Function('S', 'document', helperBlock + '\nreturn { zt, zs, el, ZH_UI };')(S, document);
}

test('zt：英文模式原样返回；中文模式只换字典里有的整段文字', () => {
  for (const look of [undefined, {}, { plang: 'en' }, { plang: 'fr' }]) {
    const { zt } = makeHelpers(look);
    assert.equal(zt('running'), 'running');
    assert.equal(zt('Daily usage'), 'Daily usage');
  }
  const { zt } = makeHelpers({ plang: 'zh' });
  assert.equal(zt('running'), '运行中');
  assert.equal(zt('Free space'), '剩余空间');
  assert.equal(zt('Daily usage'), '每日用量');
  assert.equal(zt('Neon (High)'), 'Neon (High)'); // 型号名不在字典里
  assert.equal(zt('Running'), 'Running'); // 精确匹配，大小写不同不算
  assert.equal(zt('running 3'), 'running 3'); // 只匹配整段
  assert.equal(zt(42), 42);
  assert.equal(zt(undefined), undefined);
  for (const k of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal(zt(k), k, k); // 不能走到原型上的属性
});

test('zs：中文模式用中文那句，其余用英文那句', () => {
  assert.equal(makeHelpers({ plang: 'zh' }).zs('hit 98%', '命中 98%'), '命中 98%');
  assert.equal(makeHelpers({ plang: 'en' }).zs('hit 98%', '命中 98%'), 'hit 98%');
  assert.equal(makeHelpers(undefined).zs('hit 98%', '命中 98%'), 'hit 98%');
});

test('el：中文模式下文字自动过字典，但图标元素（class 含 ic）的文字是字体连字名，绝不翻', () => {
  const { el } = makeHelpers({ plang: 'zh' });
  assert.equal(el('button', 'p-btn', 'speed').textContent, '速度');
  assert.equal(el('span', undefined, 'running').textContent, '运行中');
  assert.equal(el('span', 'ic', 'speed').textContent, 'speed');
  assert.equal(el('span', 'ic', 'palette').textContent, 'palette');
  assert.equal(el('span', 'x ic y', 'speed').textContent, 'speed');
  assert.equal(el('span', 'ic-wrap', 'speed').textContent, '速度'); // ic-wrap 不是图标
  assert.equal(el('span', 'ic', 'calendar_month').textContent, 'calendar_month');
  assert.equal(el('div', 'a').textContent, ''); // 没给文字就不写
  const en = makeHelpers({ plang: 'en' }).el;
  assert.equal(en('button', 'p-btn', 'speed').textContent, 'speed');
  assert.equal(en('span', 'ic', 'speed').textContent, 'speed');
});

// ---------- 字典本身 ----------
test('字典：键不重复；代码里 zt(\'字面量\') 的字面量都在字典里；值都是非空中文说法', () => {
  const { ZH_UI } = makeHelpers({ plang: 'zh' });
  const dictSrc = cut('statusbar.js', '  const ZH_UI = {', '  const zt = ');
  const keys = [...dictSrc.matchAll(/(?:^|[\s,{])(?:'((?:[^'\\]|\\.)*)'|([A-Za-z_]\w*)):\s*'/g)].map((m) => m[1] ?? m[2]);
  assert.equal(new Set(keys).size, keys.length, '字典里有重复的键');
  assert.equal(keys.length, Object.keys(ZH_UI).length, '字典键数对不上（正则没读全？）');
  for (const [k, v] of Object.entries(ZH_UI)) {
    assert.equal(typeof v, 'string', k);
    assert.ok(v.trim().length > 0, k + ' 的译文是空的');
    assert.notEqual(v, k, k + ' 的译文和原文一样');
  }
  const src = read('statusbar.js');
  const used = [...src.matchAll(/(?<![\w$.])zt\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 5, '找不到 zt() 的调用（正则失效？）');
  for (const u of used) assert.ok(Object.hasOwn(ZH_UI, u), `zt('${u}') 不在字典里`);
});

test('助手名 zt / zs 在 statusbar.js 里只声明一次，不被局部变量盖住（速度页曾有局部变量 L 盖住过它）', () => {
  const src = read('statusbar.js');
  // 出事的写法是逗号连着的声明（const W = …, H = 120, L = 30），所以不看行首的 const，而是数“名字 = 值”出现几次：
  // 助手自己的定义算 1 次，多出来的就是局部变量；再查函数参数里有没有同名
  for (const name of ['zt', 'zs', 'zhUi']) {
    const assigned = src.match(new RegExp(`(?<![\\w$.])${name}\\s*=(?![=>])`, 'g')) || [];
    assert.equal(assigned.length, 1, `${name} 被赋值 / 声明了 ${assigned.length} 次（应为 1 次，多的会盖住助手）`);
    const asParam = src.match(new RegExp(`(?:function\\s*[\\w$]*\\s*\\([^)]*|\\([^()]*,\\s*|\\(\\s*)(?<![\\w$.])${name}\\s*(?:,[^()]*)?\\)\\s*(?:=>|\\{)`, 'g')) || [];
    assert.equal(asParam.length, 0, `${name} 被当成函数参数名：${asParam[0]}`);
  }
  // 翻译助手不叫 L / Z：这两个名字在图表、表格代码里常被当作局部变量
  assert.equal((src.match(/(?<![\w$.])[LZ]\(\s*['`]/g) || []).length, 0, '还有旧名 L(...) / Z(...) 的调用');
});

test('星期：中文模式用周几，其余用英文三字母，下标和 Date.getDay() 对得上', () => {
  const blk = cut('statusbar.js', '  const WEEKDAY = [', '  const WEEK_MS');
  const mk = (look) => new Function('zhUi', blk + '\nreturn wdName;')(() => !!(look && look.plang === 'zh'));
  const zh = mk({ plang: 'zh' }), en = mk({ plang: 'en' });
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(zh), ['周日', '周一', '周二', '周三', '周四', '周五', '周六']);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(en), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
});

// ---------- inject.mjs：saveLook / setPlang ----------
const injectLook = cutInject('const zhOn =', '// 关汉化时') + cutInject('const LOOK_FILE =', '// ---------- 今天花费的账本');
function makeLook(file) {
  const env = { file, writes: [], pushed: 0, logs: [] };
  const fns = new Function('path', 'DATA', 'readJsonKeep', 'writeFileSafe', 'log', injectLook + '\nreturn { readLook, saveLook };')(
    path, 'D:/data',
    () => { if (env.file === null) throw Error('missing'); return env.file; },
    (f, text) => { env.writes.push(JSON.parse(text)); env.file = JSON.parse(text); },
    (m) => env.logs.push(m));
  const set = new Function('readLook', 'saveLook', 'pushLook', 'log',
    cutInject('function setPal(', '// ---------- 交给插件 sidecar') + '\nreturn { setPlang };')(fns.readLook, fns.saveLook, async () => { env.pushed++; }, (m) => env.logs.push(m));
  return { ...fns, ...set, env };
}

test('saveLook：存 plang；页面交来的外观里没有它（旧版本页面）时沿用文件里的', () => {
  const L = makeLook({ pal: 'cometix', plang: 'zh' });
  L.saveLook({ pal: 'nord', at: 1 });
  assert.equal(L.env.writes.at(-1).plang, 'zh');
  L.saveLook({ pal: 'nord', plang: 'en', at: 2 });
  assert.equal(L.env.writes.at(-1).plang, 'en');
  L.saveLook({ pal: 'nord', plang: 5, at: 3 }); // 不是字符串：当作没给，沿用文件里的
  assert.equal(L.env.writes.at(-1).plang, 'en');
  L.saveLook({ pal: 'nord', plang: 'z'.repeat(40), at: 4 });
  assert.equal(L.env.writes.at(-1).plang.length, 24); // 限长度，取值由页面校验
  const fresh = makeLook(null); // 没有 look.json
  fresh.saveLook({ pal: 'nord', at: 1 });
  assert.equal('plang' in fresh.env.writes.at(-1), false); // 没选过就不写，读的时候按默认 en
});

test('setPlang：存进 look.json 并推给各窗口；别的设置不动；同一个值不重复写', () => {
  const L = makeLook({ pal: 'dracula', statusbar: 'on', zh: 'off', hide: ['speed'], colors: { light: { cost: '#123456' } } });
  L.setPlang('zh');
  const w = L.env.writes.at(-1);
  assert.equal(w.plang, 'zh');
  assert.equal(w.pal, 'dracula');
  assert.equal(w.statusbar, 'on');
  assert.equal(w.zh, 'off'); // “中文界面”（Antigravity 自己的汉化）是另一个开关，互不影响
  assert.deepEqual(w.hide, ['speed']);
  assert.deepEqual(w.colors, { light: { cost: '#123456' } });
  assert.ok(w.at > 0);
  assert.equal(L.env.pushed, 1);
  assert.ok(L.env.logs.some((m) => /panel language: zh/.test(m)));
  const n = L.env.writes.length;
  L.setPlang('zh'); // 没变
  assert.equal(L.env.writes.length, n);
  assert.equal(L.env.pushed, 1);
  L.setPlang('en');
  assert.equal(L.env.writes.at(-1).plang, 'en');
  assert.equal(L.env.pushed, 2);
});

test('setPlang：只认 en / zh；默认就是 en，所以没选过时设成 en 不用写文件', () => {
  const L = makeLook({ pal: 'nord' });
  for (const bad of ['fr', 'ZH', '', null, undefined, 1, {}, ['zh']]) L.setPlang(bad);
  assert.equal(L.env.writes.length, 0);
  L.setPlang('en');
  assert.equal(L.env.writes.length, 0);
  assert.equal(L.env.pushed, 0);
  const none = makeLook(null); // look.json 还没有
  none.setPlang('zh');
  assert.equal(none.env.writes.at(-1).plang, 'zh');
  assert.equal(none.env.pushed, 1);
});

// ---------- 接线 ----------
test('接线：插件面板的按钮 → ctx.zh.setPlang；Theme 页的按钮 → S.setLook；重置外观不动语言', () => {
  const panel = read('lib/panel.mjs');
  assert.match(panel, /case 'plang': ctx\.zh\.setPlang\(a\.plang === 'zh' \? 'zh' : 'en'\)/);
  assert.match(panel, /seg\('plang', \[\['en', 'English'\], \['zh', '中文'\]\], lk\.plang\)/);
  assert.match(panel, /querySelectorAll\('\[data-plang\]'\)/);
  assert.match(read('inject.mjs'), /^\s+setPlang,$/m);
  const sb = read('statusbar.js').replace(/\r\n/g, '\n');
  assert.match(sb, /S\.setLook\(\{ plang: v \}\)/);
  assert.match(sb, /S\.setLook\(\{ \.\.\.LOOK_DEFAULT, plang: S\.look\.plang, quotaSource: S\.look\.quotaSource, quotaNum: S\.look\.quotaNum \}\)/);
  assert.match(sb, /plang: S\.look\.plang \|\| 'en'/); // 给插件面板的快照
});
