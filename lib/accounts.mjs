// 换账号（2026-12-12）：同一台电脑先后登录几个账号时，哪些花费算给哪个账号。
//
// 谷歌的额度是每个账号各算各的，这台电脑的花费（对话库、agy CLI 的库）里却没有账号。原来推“用满大约多少钱”（cap）用的是
// 这个周期里全部的花费 ÷ 已用比例：换了账号以后，前一个账号的花费也除进去了，新账号在别处用掉的比例却没有对应的花费，数字没有意义。
// 现在按时段算，只用这两样互相对得上的数：
//   花费 = 这个账号“在用”的时段里的花费；已用 = 同样这些时段里增加的已用比例。
// 账号什么时候在用，看两处：
//   - 桌面版：每次查到额度都记着是哪个账号（inject.mjs 的 quota-samples.json，在用时约 5 分钟一笔）。相邻两笔都是这个账号、
//     中间没见过别的账号，这一段就是它的；中间见过别的账号，这一段不算给任何一个（不知道是几点换的）。
//   - agy CLI：日志里每次登录都有一行 applyAuthResult: email=…。CLI 登录着别的账号的时候，CLI 的调用不算。
//     邮箱只在内存里算哈希（和 statusbar.js 的 acctOf 一样），不写文件、不写日志。
import { samePeriod } from './quota.mjs';

// 账号键：邮箱的 FNV-1a 哈希。和 statusbar.js 的 fnv 必须一样（测试里核对）
export function acctKey(email) {
  const s = String(email || '').trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// 从 CLI 日志里找登录记录：[[时间毫秒, 账号键], …]。日志的时间是本地时间、没有年份（I1212 11:45:38.341238 …），年份按文件的修改时间定
export function parseLogins(text, mtimeMs) {
  const out = [];
  const ref = new Date(mtimeMs);
  for (const m of String(text).matchAll(/^[IWEF](\d\d)(\d\d) (\d\d):(\d\d):(\d\d)\.\d+ [^\n]*?\bapplyAuthResult: email=([^,\s@]+@[^,\s]+)/gm)) {
    const [mo, d, hh, mi, ss] = m.slice(1, 6).map(Number);
    const year = ref.getFullYear() - (mo > ref.getMonth() + 1 ? 1 : 0); // 跨年的日志
    const t = new Date(year, mo - 1, d, hh, mi, ss).getTime();
    if (t > 0) out.push([t, acctKey(m[6])]);
  }
  return out;
}

// start～end 里 CLI 登录着别的账号的时段：[[从, 到], …]，到 = null 表示一直到现在。第一次登录以前是谁不知道，当成是这个账号
export function cliOff(logins, key, start, end) {
  const out = [];
  const l = [...logins].sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < l.length; i++) {
    if (l[i][1] === key) continue;
    const a = Math.max(start, l[i][0]);
    const next = l[i + 1] ? l[i + 1][0] : Infinity;
    if (next <= a || a >= end) continue;
    const b = next >= end ? null : next;
    const last = out[out.length - 1];
    if (last && last[1] === a) last[1] = b; else out.push([a, b]);
  }
  return out;
}

// 一个账号、一个额度桶、一个周期：哪些时段的花费算它的。
//   mine    这个账号这个桶的读数 [[时间, 已用比例, 重置时间], …]
//   others  见到别的账号的时间 [毫秒, …]
//   logins  CLI 的登录记录（parseLogins）
//   start / end / reset  周期开始、到什么时候为止（现在，或者周期结束）、周期的重置时间
//   dayOther  采样已经过期、但每天的记录里见过别的账号（采样只留 8 天）
// 返回 null = 这个周期只见过这一个账号，照原来的算（整个周期的花费 ÷ 已用比例）；
// 否则 { spans: [[从, 到, 开始时已用, 结束时已用], …], off }。最后一段一直到现在时，到 和 结束时已用 是 null（由页面用现在的读数）
export function accountSpans({ mine, others, logins, key, start, end, reset, dayOther = false }) {
  const off = cliOff(logins || [], key, start, end);
  const seen = others.filter((t) => t >= start && t <= end).sort((a, b) => a - b);
  if (!seen.length) {
    if (dayOther) return { spans: [], off };
    return off.length ? { spans: [[start, null, 0, null]], off } : null;
  }
  const list = mine.filter((x) => x[0] >= start && x[0] <= end && samePeriod(x[2], reset)).sort((a, b) => a[0] - b[0]);
  const spans = [];
  let cur = [start, start, 0, 0]; // 周期刚开始时已用是 0
  let j = 0, n = 0; // j：上一笔读数以前见过几次别的账号
  for (const [t, used] of list) {
    while (n < seen.length && seen[n] < t) n++;
    if (n > j) { spans.push(cur); cur = [t, t, used, used]; } else { cur[1] = t; cur[3] = used; }
    j = n;
  }
  if (j === seen.length) { cur[1] = null; cur[3] = null; } // 最后一笔以后没见过别的账号：一直到现在
  spans.push(cur);
  return { spans: spans.filter((s) => s[1] === null || s[1] > s[0]), off };
}
