// 说明文字的中英两种写法（v2.0.32）：悬停说明、插件面板、弹框、报错里的每处中文都要写成 say(英文, 中文)（状态栏上直接显示的字用 zs）。
// 以后新加的中文说明忘了配英文，这里会报出文件和行号。注释、正则里的中文不管。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, read, cutInject } from './_helpers.mjs';

const CJK = /[一-鿿]|[（），。：；“”、？！]/;
const noCss = (s) => s.replace(/\/\*[\s\S]*?(\*\/|$)/g, '').replace(/^[\s\S]*\*\//, ''); // 样式表写在字符串里，里面的注释不算
// 把代码切成记号：只分清注释、字符串、模板字符串、正则和其他；模板字符串里的 ${…} 按普通代码再切
export function tokens(src) {
  const out = [];
  let i = 0, line = 1;
  const push = (t, v, l) => out.push({ t, v, line: l });
  const code = (end) => { // end = '}' 时读到配对的 } 为止（模板字符串里的 ${…}）
    let depth = 0;
    while (i < src.length) {
      const c = src[i], l = line;
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); for (const ch of src.slice(i, e)) if (ch === '\n') line++; i = e + 2; continue; }
      if (c === "'" || c === '"') {
        let s = '', j = i + 1;
        while (src[j] !== c) { if (src[j] === '\\') { s += src[j] + src[j + 1]; j += 2; } else { if (src[j] === '\n') throw Error('第 ' + l + ' 行的字符串没有结束'); s += src[j++]; } }
        push('str', s, l); i = j + 1; continue;
      }
      if (c === '`') {
        i++;
        let s = '', sl = line;
        while (src[i] !== '`') {
          if (src[i] === '\\') { s += src[i] + src[i + 1]; i += 2; }
          else if (src[i] === '$' && src[i + 1] === '{') { push('str', s, sl); s = ''; i += 2; push('p', '(', line); code('}'); push('p', ')', line); sl = line; }
          else { if (src[i] === '\n') line++; s += src[i++]; }
        }
        push('str', s, sl); i++; continue;
      }
      const prev = out[out.length - 1];
      if (c === '/' && (!prev || (prev.t === 'p' && !/^[)\]}]$/.test(prev.v)) || (prev.t === 'id' && /^(return|typeof|case|in|of)$/.test(prev.v)))) {
        let j = i + 1, cls = false;
        while (src[j] !== '/' || cls) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
        j++; while (/[a-z]/.test(src[j])) j++;
        push('re', src.slice(i, j), l); i = j; continue;
      }
      const id = /^[\w$]+/.exec(src.slice(i, i + 80));
      if (id) { push('id', id[0], l); i += id[0].length; continue; }
      if (end && c === '{') depth++;
      if (end && c === '}') { if (!depth) { i++; return; } depth--; }
      push('p', c, l); i++;
    }
  };
  code(null);
  return out;
}
// 语言按钮上的“中文”两种语言下都这么写，不用配英文。
// 每处中文字符串在哪：在 say / zs 的第二个参数里就对，在第一个参数里是英文写法里混进了中文，都不在就是没配英文
export function problems(src, { tables = [], allow = [], line0 = 0, fns = /^(say|zs)$/ } = {}) {
  const ts = tokens(src), bad = [];
  const stack = []; // 每层括号：{ fn: 'say' / 'zs' / '', arg: 第几个参数, table }
  let table = '';
  ts.forEach((t, k) => {
    if (t.t === 'p' && '([{'.includes(t.v)) {
      const p = ts[k - 1], fn = t.v === '(' && p && p.t === 'id' && fns.test(p.v) && !(ts[k - 2] && ts[k - 2].v === '.') ? p.v : '';
      stack.push({ fn, arg: 0, table });
      if (ts[k - 1] && ts[k - 1].v === '=' && ts[k - 2] && tables.includes(ts[k - 2].v)) table = ts[k - 2].v;
    } else if (t.t === 'p' && ')]}'.includes(t.v)) { const s = stack.pop(); if (s.fn && s.arg !== 1) bad.push(`${t.line + line0} 行：${s.fn} 的参数不是两个`); table = s.table; }
    else if (t.t === 'p' && t.v === ',' && stack.length && stack[stack.length - 1].fn) stack[stack.length - 1].arg++;
    else if (t.t === 'str' && CJK.test(noCss(t.v)) && t.v !== '中文' && !table && !allow.some((a) => (typeof a === 'string' ? t.v === a : a.test(t.v)))) {
      if (stack.some((x) => x.fn !== 'zs' && x.fn && x.arg === 1)) return; // 中文那一份里面
      const s = stack.findLast((x) => x.fn);
      if (!s) bad.push(`${t.line + line0} 行没配英文：${t.v.slice(0, 80)}`);
      else if (s.arg !== 1) bad.push(`${t.line + line0} 行英文写法里有中文：${t.v.slice(0, 80)}`);
    }
  });
  assert.equal(stack.length, 0, '括号没有配对');
  return bad;
}

test('检查方法本身：认得出没配英文、英文里混中文、参数个数不对；注释、正则、词典表不管', () => {
  assert.deepEqual(problems("a(say('x', '字' + (b ? '（' + c(1, 2) + '）' : '')), /字[/]/.test(s)); // 注释\n/* 中 */ const T = { a: '字' }; const r = 4 / 2;", { tables: ['T'] }), []);
  assert.deepEqual(problems("a('字');\nsay('字', '字');\nsay('x');\nsay(`a${zs('b', '字')}`, '字')").map((x) => x.replace(/：.*/, '')), ['1 行没配英文', '2 行英文写法里有中文', '3 行']);
});

test('状态栏和每日用量面板：每处中文说明都有英文写法', () => {
  assert.deepEqual(problems(read('statusbar.js'), { tables: ['ZH_UI', 'ICON_NAME_ZH', 'WEEKDAY_ZH'] }), []);
});

test('插件面板：网页代码和静态 HTML 里没有落单的中文，英文里没有会断掉代码的撇号', () => {
  const src = read('lib/panel.mjs').replace(/\r\n/g, '\n');
  const a = src.indexOf('const PAGE = `') + 'const PAGE = `'.length, b = src.indexOf('</html>', a) + '</html>'.length;
  assert.ok(a > 20 && b > a);
  const page = new Function('return `' + src.slice(a, b) + '`;')();
  const s0 = page.indexOf('<script>') + 8, s1 = page.lastIndexOf('</script>');
  new Function(page.slice(s0, s1)); // 语法对不对
  const line0 = src.slice(0, a).split('\n').length - 1 + page.slice(0, s0).split('\n').length - 1;
  assert.deepEqual(problems(page.slice(s0, s1), { line0 }), []);
  assert.deepEqual(problems(src.slice(0, a - 'const PAGE = `'.length)), []);
  assert.deepEqual(page.slice(0, s0).replace(/<style[\s\S]*?<\/style>/g, '').match(/[^<>\n]*[一-鿿][^<>\n]*/g), null);
});

test('重启弹框、更新报错、通知：每处中文都有英文写法', () => {
  assert.deepEqual(problems(read('lib/relaunch.mjs')), []);
  assert.deepEqual(problems(read('lib/update.mjs')), []);
  assert.deepEqual(problems(read('inject.mjs'), { allow: ['来自 $1', '发给 $1', /^;\s+const put = /] }), []);
});

test('安装、卸载、下载脚本：每处中文提示都有英文写法（这里用 tr(英文, 中文)，say 是直接打印）', () => {
  assert.deepEqual(problems(read('package/app/setup.mjs'), { fns: /^tr$/ }), []);
  assert.deepEqual(problems(read('package/web-install.mjs'), { fns: /^tr$/ }), []);
  const sh = read('package/install.sh').split('\n').filter((l) => !/^\s*#/.test(l) && CJK.test(l.replace(/ #.*$/, '')));
  assert.ok(sh.length >= 4);
  for (const l of sh) assert.match(l, /msg "[^"\u4e00-\u9fff]+" "[^"]*[\u4e00-\u9fff]/, l);
});

test('安装程序用中文还是英文：指定了就照指定的；没指定看系统语言和以前选过的', async () => {
  const { pickZh } = await import(pathToFileURL(path.join(ROOT, 'package/app/setup.mjs')).href);
  assert.equal(pickZh({ lang: 'en', system: ['zh-CN'], look: { zh: 'on' } }), false);
  assert.equal(pickZh({ lang: 'zh', system: ['en-US'] }), true);
  assert.equal(pickZh({ system: ['en-US', 'en-US', 'zh-Hans-CN'] }), true); // 界面英文、语言列表里有中文
  assert.equal(pickZh({ system: ['zh_CN'] }), false); // 只认 BCP 47 的写法（Node、PowerShell、AppleLanguages 给的都是）
  assert.equal(pickZh({ system: ['en-US'], look: { zh: 'auto', plang: 'en' } }), false);
  assert.equal(pickZh({ system: ['en-US'], look: { zh: 'on' } }), true);
  assert.equal(pickZh({ system: ['ja-JP'], look: { zh: 'off', plang: 'zh' } }), true);
  assert.equal(pickZh({ system: ['zha', ''], look: null }), false);
  assert.equal(pickZh(), false);
});

test('用中文还是英文：标签选了中文、开着中文界面、系统语言是中文，有一个成立就用中文', () => {
  const code = cutInject('const zhOn =', '// 说明文字（悬停说明') + cutInject('const tipZh =', 'globalThis.__agyTipZh');
  const tip = (look, locale) => new Function('readLook', 'Intl', 'log', code + '\nreturn tipZh();')(() => look, { DateTimeFormat: () => ({ resolvedOptions: () => ({ locale }) }) }, () => {});
  assert.equal(tip(null, 'en-US'), true); // 以前装的，没有 zh 这一项 = 中文界面开着：照旧是中文
  assert.equal(tip({ zh: 'on' }, 'en-US'), true);
  assert.equal(tip({ zh: 'auto' }, 'zh-CN'), true);
  assert.equal(tip({ zh: 'off' }, 'zh-CN'), true); // 中文系统上关掉汉化（例如官方出了中文）：说明还是中文
  assert.equal(tip({ zh: 'auto' }, 'en-US'), false); // 英文系统新装的
  assert.equal(tip({ zh: 'off', plang: 'en' }, 'en-US'), false);
  assert.equal(tip({ zh: 'auto', plang: 'zh' }, 'en-US'), true);
});
