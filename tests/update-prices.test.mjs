// tools/update-prices.mjs：用合成的价格页跑一遍整个脚本（--out 写到临时文件，不联网、不动 data/prices.json）。
// 2026-12-15 AI Studio 价格页改版（issue #13）：章节 ID 从 {% id="…" %} 改成 {#…}，Standard 从 {% tab %} 标签页改成一行 “Standard” 加 HTML 表格。
// 这里新旧两种写法都放，两种都要认得出来。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from './_helpers.mjs';

const SCRIPT = path.join(ROOT, 'tools', 'update-prices.mjs');

// 新写法的一张表：rows = [[项目名, 免费档, 付费档], …]，第一行用 <th>，后面用 <td>，格子前后空行和真页面一样
const table = (rows) => '<table>\n<thead>\n<tr>\n<th>\n\nFeature\n\n</th>\n<th>\n\nFree Tier\n\n</th>\n<th>\n\nPaid Tier, per 1M tokens in USD\n\n</th>\n</tr>\n</thead>\n<tbody>\n' +
  rows.map((r, i) => '<tr>\n' + r.map((c) => (i ? `<td>\n\n${c}\n\n</td>\n` : `<th>\n\n${c}\n\n</th>\n`)).join('') + '</tr>\n').join('') + '</tbody>\n</table>\n';
const prices = (inp, out, cache) => [['Input price', 'Not available', inp], ['Output price (including thinking tokens)', 'Not available', out],
  ['Context caching price', 'Not available', cache], ['Used to improve our products', 'Not available', '[No](/docs/terms)']];
const newSection = (title, id, std, batch) => `## ${title} {#${id}}\n\n*[\`${id}\`](/docs/models/${id})*\n\nA model.\n\nStandard\n\n${table(std)}\n` +
  (batch ? `Batch\n\n${table(batch)}\n` : '');

// 旧写法：{% tab title="Standard" %}，每行是 “* 格” 列表，行之间用 --- 隔开
const oldTab = (title, rows) => `{% tab title="${title}" %}\n` + rows.map((r) => r.map((c) => `* ${c}`).join('\n')).join('\n\n---\n\n') + '\n{% /tab %}\n';
const oldSection = (title, id, std, batch) => `## ${title} {% id="${id}" %}\n\nA model.\n\n{% tabs %}\n${oldTab('Standard', [['', 'Free Tier', 'Paid Tier'], ...std])}` +
  (batch ? oldTab('Batch', [['', 'Free Tier', 'Paid Tier'], ...batch]) : '') + '{% /tabs %}\n';

const PAGE = [
  '# Gemini Developer API pricing\n\nIntro.\n',
  // 新写法；后面的 Batch 表是半价，不能被当成 Standard
  newSection('Gemini 4 Carbon', 'gemini-4-carbon', prices('$4.00', '$20.00', '$0.20   \nImplicit caching only (explicit caching is not supported).'),
    prices('$2.00', '$10.00', '$0.10')),
  newSection('Gemini 4 Hydrogen', 'gemini-4-hydrogen', prices('$1.50', '$7.50', '$0.075   \nImplicit caching only.')),
  // 2026-12-20：ID 不带代号数字（{#gemini-helium}），以前被筛掉；还要按 ALIASES 给接口名 gemini-4-helium 补一份
  newSection('Gemini Helium', 'gemini-helium', prices('$1.50', '$7.50', '$0.075   \nImplicit caching only (explicit caching is not supported).')),
  // 新写法 + 按日期换价 + 缓存存储费（不要）
  newSection('Gemini 3.8 Flash', 'gemini-3.8-flash', prices(
    '$0.75 through December 31, 2026.   \n$1.50 starting January 1, 2027.',
    '$3.75 through December 31, 2026.   \n$7.50 starting January 1, 2027.',
    '$0.075 through December 31, 2026.   \n$0.15 starting January 1, 2027.   \n$0.50 / 1,000,000 tokens per hour (storage price) through December 31, 2026.   \n$1.00 / 1,000,000 tokens per hour (storage price) starting January 1, 2027.')),
  // 按提示长度分档：原文里的 “<= 200k … >” 不能被当成 HTML 标签删掉，要整个模型跳过
  newSection('Gemini 3.1 Pro Preview', 'gemini-3.1-pro-preview', prices(
    '$2.00, prompts <= 200k tokens    \n$4.00, prompts > 200k tokens', '$12.00, prompts <= 200k tokens    \n$18.00, prompts > 200k',
    '$0.20, prompts <= 200k tokens    \n$0.40, prompts > 200k')),
  // 同样的分档写成 HTML 转义
  newSection('Gemini 2.9 Pro', 'gemini-2.9-pro', prices(
    '$1.25, prompts &lt;= 200k tokens<br>$2.50, prompts &gt; 200k tokens', '$10.00', '$0.125')),
  // 按名字排除的模型
  newSection('Gemini 3 Pro Image', 'gemini-3-pro-image', prices('$2.00', '$12.00', '$0.20')),
  // 旧写法
  oldSection('Gemini 4 Neon', 'gemini-4-neon', prices('$3.00', '$15.00', '$0.15 Implicit caching only.'), prices('$1.50', '$7.50', '$0.075')),
].join('\n');

// 和 data/prices.json 一样按模型 ID 排好序（脚本排序后再比较，没排序会被当成“有变化”）
const OLD = {
  schema: 1, updated: '2026-12-01', sources: {},
  models: {
    'claude-opus-5-5': { title: 'Claude Opus 5.5', src: 'claude', t: [[null, { in: 5, cache: 0.5, cw: 6.25, out: 25 }]] },
    'claude-sonnet-5-5': { title: 'Claude Sonnet 5.5', src: 'claude', t: [[null, { in: 3, cache: 0.3, cw: 3.75, out: 15 }]] },
    'gemini-4-carbon': { title: 'Gemini 4 Carbon', src: 'gemini', t: [['2026-12-01', { in: 2, cache: 0.1, out: 10 }], [null, { in: 4, cache: 0.2, out: 20 }]] },
  },
};

// 跑一次脚本：Claude 页给空文件（不解析、也不算出问题）。返回 { data: 写出的价格表, changed, problems: [] }
function run(page) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-prices-'));
  try {
    const f = (n, s) => { const p = path.join(dir, n); fs.writeFileSync(p, s); return p; };
    const out = f('prices.json', JSON.stringify(OLD, null, 2) + '\n');
    const gho = f('github-output.txt', '');
    execFileSync(process.execPath, [SCRIPT, '--gemini', f('gemini.md', page), '--claude', f('claude.html', ''), '--today', '2026-12-16', '--out', out],
      { env: { ...process.env, GITHUB_OUTPUT: gho }, stdio: 'pipe' });
    const o = fs.readFileSync(gho, 'utf8');
    return {
      data: JSON.parse(fs.readFileSync(out, 'utf8')),
      changed: /^changed=true$/m.test(o),
      problems: ((/problems<<EOF\n([\s\S]*?)\nEOF/.exec(o) || [])[1] || '').split('\n').filter(Boolean),
    };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('价格页新旧两种写法都能解析出 Standard 价格', () => {
  const { data, changed, problems } = run(PAGE);
  const m = data.models;
  assert.deepEqual(problems, []);
  assert.equal(changed, true);
  // 新写法：取 Standard 表，不取后面的 Batch；已经过去的旧价（12-01 以前）留着
  assert.deepEqual(m['gemini-4-carbon'], { title: 'Gemini 4 Carbon', src: 'gemini', t: [['2026-12-01', { in: 2, cache: 0.1, out: 10 }], [null, { in: 4, cache: 0.2, out: 20 }]] });
  assert.deepEqual(m['gemini-4-hydrogen'].t, [[null, { in: 1.5, cache: 0.075, out: 7.5 }]]);
  // 不带代号数字的 ID 也收；别名和原 ID 一样的价
  assert.deepEqual(m['gemini-helium'], { title: 'Gemini Helium', src: 'gemini', t: [[null, { in: 1.5, cache: 0.075, out: 7.5 }]] });
  assert.deepEqual(m['gemini-4-helium'], m['gemini-helium']);
  assert.deepEqual(m['gemini-3.8-flash'].t, [['2027-01-01', { in: 0.75, cache: 0.075, out: 3.75 }], [null, { in: 1.5, cache: 0.15, out: 7.5 }]]);
  // 旧写法
  assert.deepEqual(m['gemini-4-neon'], { title: 'Gemini 4 Neon', src: 'gemini', t: [[null, { in: 3, cache: 0.15, out: 15 }]] });
  // 分档（原文和转义两种）、按名字排除的都不进价格表
  for (const id of ['gemini-3.1-pro-preview', 'gemini-2.9-pro', 'gemini-3-pro-image']) assert.equal(m[id], undefined, id);
  // 页面上没出现的 Claude 保留原价
  assert.deepEqual(m['claude-opus-5-5'], OLD.models['claude-opus-5-5']);
});

test('价格页又改版、一个 Gemini 都认不出来时：保留原价，必需的模型记进 problems', () => {
  const page = PAGE.replace(/^Standard$/gm, 'Pricing').replace(/\{% tab title="Standard" %\}/g, '{% tab title="Pricing" %}');
  const { data, changed, problems } = run(page);
  assert.equal(changed, false);
  assert.deepEqual(data, OLD);
  assert.equal(data.models['gemini-4-helium'], undefined); // 原 ID 没解析出来，别名也不补
  for (const id of ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-helium']) assert.ok(problems.some((p) => p.startsWith(id + ': 页面上没解析出来')), id);
});
