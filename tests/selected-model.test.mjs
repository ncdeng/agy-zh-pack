// 从模型按钮认出当前选的模型（2026-12-12）：不依赖英文界面文字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cut } from './_helpers.mjs';

const code = cut('statusbar.js', '  const selectedLabels = ', '  const isRunning = ');
const MODELS = [['M1', 'Gemini 4 Neon (High)'], ['M2', 'Gemini 4 Neon (XHigh)'], ['M3', 'Gemini 4 Neon (Medium)'], ['M4', 'Gemini 4 Neon (Low)'], ['M5', 'Gemini 4 Hydrogen (High)'],
  ['M6', 'Orchestrator (Neon)'], ['M7', 'Orchestrator (Carbon)'], ['M8', 'Claude Opus 5.5 (High)'], ['M9', 'GPT-OSS 120B']];
const run = (btn) => {
  const el = btn && { textContent: btn.text || '', getAttribute: (k) => (k === 'aria-label' ? btn.aria : k === 'data-model-label' ? btn.data : null) || null };
  return new Function('S', 'document', code + '\nreturn { label: selectedLabel(), key: selectedKey(), fam: selectedFamily() };')(
    { models: new Map(MODELS.map(([k, label]) => [k, { label }])) }, { querySelector: () => el });
};

test('2.40 的按钮、旧版只有 aria-label 的按钮', () => {
  const a = run({ data: 'Gemini 4 Neon Extra High', aria: 'Select model, current: Gemini 4 Neon Extra High', text: 'Gemini 4 Neon 超高' });
  assert.equal(a.label, 'Gemini 4 Neon Extra High');
  assert.equal(a.key, 'M2');
  assert.equal(run({ aria: 'Select model, current: Gemini 4 Hydrogen High' }).key, 'M5');
  assert.equal(run({ aria: 'Select model, current: Claude Opus 5.5 High. Switch to a faster model' }).key, 'M8', '后面带一句说明；型号里的小数点不能当句号');
  assert.equal(run({ data: 'Orchestrator Gemini 4 Neon Extra High' }).key, 'M6');
  assert.equal(run({ data: 'GPT-OSS 120B' }).key, 'M9');
  assert.equal(run({ data: 'Gemini 4 Neon High · Fast' }).key, 'M1', '“ · ”后面是模式名');
  assert.deepEqual(run(null), { label: '', key: '', fam: null });
});

test('界面不是英文：前缀变了、推理强度翻成中文', () => {
  assert.equal(run({ aria: '选择模型，当前：Gemini 4 Neon Extra High' }).key, 'M2');
  for (const [w, k] of [['超高', 'M2'], ['高', 'M1'], ['中', 'M3'], ['中等', 'M3'], ['低', 'M4'], ['（低）', 'M4']]) {
    assert.equal(run({ data: 'Gemini 4 Neon ' + w, aria: '选择模型，当前：Gemini 4 Neon ' + w }).key, k, w);
  }
  assert.equal(run({ text: 'Gemini 4 Neon 超高' }).key, 'M2', '只剩按钮上的字');
});

test('推理强度的写法不认识：不乱猜是哪一档，但认得出是哪个模型', () => {
  const a = run({ data: 'Gemini 4 Neon Ultra' });
  assert.equal(a.key, '');
  assert.equal(a.fam.base, 'Gemini 4 Neon');
  assert.match(a.fam.key, /^M[1-4]$/);
  assert.equal(run({ data: 'Claude Opus 5.5 Ultra' }).fam.key, 'M8');
  assert.equal(run({ data: 'Something Else' }).fam, null);
});
