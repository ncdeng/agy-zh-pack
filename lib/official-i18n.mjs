// Antigravity 自带的官方中文包当词典的后备（v2.0.38 加）。
//
// Antigravity 2.42.0 起，前端的界面文字改成 chrome.i18n.getMessage("<编号>") 取，文字包在主窗口同源的
// /i18n/<语言>.json（en、zh-CN、zh-TW、ja 等 30 种）。官方中文由服务器的功能开关 enable-i18n 控制，现在对普通用户是关的，
// 界面仍是英文。注入程序从用户自己电脑上的 Antigravity 取 en.json 和 zh-CN.json（见 inject.mjs 的 loadOfficial），
// 用这里的 buildOfficial 配成“英文 → 中文”的词典和规则，排在我们自己的词典和规则后面：
//   - 我们词典里有的条目照旧用我们的（“你”的口吻、功能名保留英文这些选择不变）；我们的规则也先试。
//   - 官方译文只在本机用，不进仓库、不随插件分发。
// 文字包的格式：{ 编号: { message: "Inspect $APP$", placeholders: { APP: { content: "$1" } } } }。message 有三种：
//   普通文字；带 $占位符$ 的（显示时换成实际的值）；ICU 写法 {COUNT, plural, =1 {# item} other {# items}}（还可能带 {name} 参数）。
// 普通文字进词典；后两种转成正则规则 [正则, 替换, 索引词]。索引词是英文里最长的一个单词（小写），
// 翻译器按文字里出现的单词找候选规则（见 i18n/translator.js 的 fallback），不用把上千条规则逐条试一遍。

// 功能名保留英文（2026-11-23 用户定的“汉化克制”）：官方把 Artifact 译成“产物”、Coordinator 译成“协调者”，
// 句子里带这些词的官方译文一律不用，免得和我们保留英文的写法混在一起
const KEEP_EN = /\b(artifacts?|turbo|coordinators?|swarms?)\b/i;
// 当时删掉的有歧义的单词和 Coordinator 图标选择器里的图标名：官方也有这些词条，但我们的翻译器按整段文字替换、不看上下文，照旧不翻
const SKIP = new Set(['Plan', 'Type', 'Space', 'System', 'Eye', 'Flask', 'Gauge', 'Radar', 'Robot', 'Shield', 'Sliders', 'Sparkles', 'Speedometer', 'Wrench']);
// 规则只用于这么长以内的文字（翻译器里同样的上限）；更长的说明一般是普通文字，在词典里
export const OFFICIAL_RULE_MAX = 400;
const MAX_VARIANTS = 8; // 一条 ICU 消息最多展开成几种写法

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const repEsc = (s) => s.replace(/\$/g, '$$$$'); // 替换文字里的 $ 要写成 $$
const informal = (s) => s.replace(/您/g, '你'); // 我们的词典用“你”
const gname = (kind, name) => kind + '_' + String(name).replace(/[^A-Za-z0-9_]/g, '_');

// 英文里最长的单词（至少 3 个字母，小写）。翻译器用同样的写法把文字拆成单词再查
export const WORD_RE = /[A-Za-z][A-Za-z']*/g;
function keyWord(lits) {
  let best = '';
  for (const l of lits) for (const w of l.match(WORD_RE) || []) if (w.length > best.length) best = w;
  return best.length >= 3 ? best.toLowerCase() : '';
}

// ---------- ICU 消息解析 ----------
// 结果是节点数组：字符串、{ arg: 名字 }、{ num: true }（#）、{ choice: 名字, type: 'plural'|'select', branches: { 选择: 节点数组 } }。
// 写法看不懂（不配对的括号、ICU 的单引号转义、selectordinal、带格式的参数）就抛错，这条消息跳过
function parseIcu(s) {
  let i = 0;
  const nodes = (inBranch) => {
    const out = [];
    let text = '';
    const flush = () => { if (text) { out.push(text); text = ''; } };
    while (i < s.length) {
      const c = s[i];
      if (c === "'" && /['{}#]/.test(s[i + 1] || '')) throw Error('quote');
      if (c === '}') { if (!inBranch) throw Error('brace'); break; }
      if (c === '#' && inBranch) { flush(); out.push({ num: true }); i++; continue; }
      if (c !== '{') { text += c; i++; continue; }
      flush();
      const close = s.indexOf('}', i);
      const comma = s.indexOf(',', i);
      if (close < 0) throw Error('brace');
      if (comma < 0 || comma > close) { // {name}
        const name = s.slice(i + 1, close).trim();
        if (!/^[A-Za-z_][\w]*$/.test(name)) throw Error('arg');
        out.push({ arg: name });
        i = close + 1;
        continue;
      }
      const m = /^\{\s*([A-Za-z_]\w*)\s*,\s*(plural|select)\s*,/.exec(s.slice(i));
      if (!m) throw Error('choice');
      i += m[0].length;
      const branches = {};
      for (;;) {
        while (/\s/.test(s[i] || '')) i++;
        if (s[i] === '}') { i++; break; }
        const sm = /^(=?[\w-]+)\s*\{/.exec(s.slice(i));
        if (!sm) throw Error('branch');
        i += sm[0].length;
        branches[sm[1]] = nodes(true);
        if (s[i] !== '}') throw Error('brace');
        i++;
      }
      if (!Object.keys(branches).length) throw Error('empty');
      out.push({ choice: m[1], type: m[2], branches });
    }
    flush();
    return out;
  };
  const r = nodes(false);
  if (i < s.length) throw Error('trailing');
  return r;
}
// 把节点数组展开成几种写法：每种是 { pick: { 选择变量: 选的分支 }, toks: [字符串 | {arg} | {num: 变量名}] }
function variants(ns, pick = {}, numVar = null) {
  let acc = [{ pick: { ...pick }, toks: [] }];
  for (const n of ns) {
    if (typeof n === 'string' || n.arg) { for (const v of acc) v.toks.push(n); continue; }
    if (n.num) { if (!numVar) throw Error('num'); for (const v of acc) v.toks.push({ num: numVar }); continue; }
    const next = [];
    for (const v of acc) {
      // other 先展开：两种分支英文一样、中文不一样时，留下更通用的 other
      const sels = Object.keys(n.branches).sort((a, b) => (b === 'other') - (a === 'other'));
      for (const sel of sels) {
        for (const sub of variants(n.branches[sel], { ...v.pick, [n.choice]: sel }, n.type === 'plural' ? n.choice : numVar)) {
          next.push({ pick: sub.pick, toks: [...v.toks, ...sub.toks] });
        }
      }
    }
    acc = next;
    if (acc.length > MAX_VARIANTS) throw Error('too many');
  }
  return acc;
}
// 中文按英文那种写法选的分支展开（中文一般只有 other；同名分支优先，没有就 other，再没有取第一个）
function zhVariant(ns, pick, numVar = null) {
  const toks = [];
  for (const n of ns) {
    if (typeof n === 'string' || n.arg) { toks.push(n); continue; }
    if (n.num) { if (!numVar) throw Error('num'); toks.push({ num: numVar }); continue; }
    const want = pick[n.choice];
    const sel = n.branches[want] ? want : n.branches.other ? 'other' : Object.keys(n.branches)[0];
    toks.push(...zhVariant(n.branches[sel], pick, n.type === 'plural' ? n.choice : numVar));
  }
  return toks;
}

// 一种写法的英文、中文记号 → [正则, 替换, 索引词]；写不成规则（全是占位符、两个占位符挨着、中文多出英文没有的参数）返回 null
function toRule(enToks, zhToks) {
  let pat = '^';
  const lits = [];
  const groups = new Set();
  let prevPh = false;
  for (const t of enToks) {
    if (typeof t === 'string') { if (t) { pat += reEsc(t); lits.push(t); prevPh = false; } continue; }
    if (prevPh) return null; // 两个占位符中间没有文字，分不开
    prevPh = true;
    const g = t.num ? gname('n', t.num) : gname('a', t.arg);
    if (groups.has(g)) { pat += '\\k<' + g + '>'; continue; }
    groups.add(g);
    pat += t.num ? '(?<' + g + '>\\d[\\d,.\u00a0]*)' : '(?<' + g + '>.+?)';
  }
  pat += '$';
  const lit = lits.join('');
  if ((lit.match(/[A-Za-z]/g) || []).length < 4 || lit.length > OFFICIAL_RULE_MAX) return null;
  // 太泛的规则不要：只有一个英文单词、又没有数字和标记符号的（“Open $NAME$”“$NAME$ added”），会把不相干的文字
  // （“Open Settings”、智能体写的 “Update the docs”）翻成半中半英。带数字（“3 comments”）、冒号引号括号这类标记的照用
  const words = lits.join(' ').match(WORD_RE) || [];
  if (groups.size && words.length < 2 && !enToks.some((t) => t.num) && !/[:：“”"'(（)）·#%…,，/]/.test(lit)) return null;
  let rep = '';
  for (const t of zhToks) {
    if (typeof t === 'string') { rep += repEsc(informal(t)); continue; }
    const g = t.num ? gname('n', t.num) : gname('a', t.arg);
    if (!groups.has(g)) return null;
    rep += '$<' + g + '>';
  }
  if (!/[\u3400-\u9fff]/.test(rep)) return null; // 中文里没有汉字（官方没翻）
  const key = keyWord(lits);
  return key ? [pat, rep, key] : null;
}

// $占位符$ 换成记号：chrome.i18n 的 $NAME$（名字不分大小写），$$ 是字面的 $（这种少见，整条跳过）
function phToks(s) {
  if (s.includes('$$')) throw Error('dollar');
  return s.split(/(\$[A-Za-z0-9_]+\$)/).map((p, i) => (i % 2 ? { arg: p.slice(1, -1).toUpperCase() } : p)).filter((p) => p !== '');
}

// en、zh：两份文字包（对象）。返回 { dict: { 英文: 中文 }, rules: [[正则, 替换, 索引词], …], stats }
export function buildOfficial(en, zh) {
  const plain = new Map(); // 英文 → Set(中文)
  const rules = new Map(); // 正则 → { rep, key, bad }
  const st = { messages: 0, plain: 0, rules: 0, skipped: 0, ambiguous: 0 };
  const addRule = (r) => {
    const old = rules.get(r[0]);
    if (!old) rules.set(r[0], { rep: r[1], key: r[2] });
    else if (old.rep !== r[1]) old.bad = true;
  };
  for (const [id, m] of Object.entries(en || {})) {
    const e = m && typeof m.message === 'string' ? m.message : '';
    const zm = zh && zh[id];
    const z = zm && typeof zm.message === 'string' ? zm.message : '';
    if (!e || !z) continue;
    st.messages++;
    if (z === e || !/[A-Za-z]/.test(e) || !/[\u3400-\u9fff]/.test(z) || KEEP_EN.test(e) || SKIP.has(e.trim()) || e.length > 1000) { st.skipped++; continue; }
    try {
      if (!/[{$]/.test(e)) { // 普通文字
        const k = e.trim();
        if (!plain.has(k)) plain.set(k, new Set());
        plain.get(k).add(informal(z.trim()));
        continue;
      }
      if (/\{\s*[A-Za-z_]\w*\s*,/.test(e)) { // ICU 复数 / 选择
        const enAst = parseIcu(e.replace(/\$[A-Za-z0-9_]+\$/g, (p) => '{' + p.slice(1, -1).toUpperCase() + '}'));
        const zhAst = parseIcu(z.replace(/\$[A-Za-z0-9_]+\$/g, (p) => '{' + p.slice(1, -1).toUpperCase() + '}'));
        let n = 0;
        for (const v of variants(enAst)) {
          const r = toRule(v.toks, zhVariant(zhAst, v.pick));
          if (r) { addRule(r); n++; }
        }
        if (!n) st.skipped++;
        continue;
      }
      const toks = /\{[A-Za-z_]\w*\}/.test(e) ? parseIcu(e.replace(/\$[A-Za-z0-9_]+\$/g, (p) => '{' + p.slice(1, -1).toUpperCase() + '}')) : phToks(e);
      const ztoks = /\{[A-Za-z_]\w*\}/.test(z) ? parseIcu(z.replace(/\$[A-Za-z0-9_]+\$/g, (p) => '{' + p.slice(1, -1).toUpperCase() + '}')) : phToks(z);
      if (toks.some((t) => t.num || t.choice) || ztoks.some((t) => t.num || t.choice)) throw Error('mixed');
      if (toks.every((t) => typeof t === 'string')) { // 只是带了 $ 或 { 字符的普通文字（例如价格）
        const k = e.trim();
        if (!plain.has(k)) plain.set(k, new Set());
        plain.get(k).add(informal(z.trim()));
        continue;
      }
      const r = toRule(toks, ztoks);
      if (r) addRule(r); else st.skipped++;
    } catch { st.skipped++; }
  }
  const dict = {};
  for (const [k, set] of plain) {
    if (set.size > 1) { st.ambiguous++; continue; } // 同一句英文官方有两种译法（不同地方不同意思），按整段替换分不清，不用
    dict[k] = [...set][0];
  }
  const out = [];
  for (const [pat, r] of rules) {
    if (r.bad) { st.ambiguous++; continue; }
    out.push([pat, r.rep, r.key]);
  }
  st.plain = Object.keys(dict).length;
  st.rules = out.length;
  return { dict, rules: out, stats: st };
}
