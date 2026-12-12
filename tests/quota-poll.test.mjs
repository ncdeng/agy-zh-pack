// 什么时候查额度（2026-12-12，用户要的“克制一些”）：用过模型才查，没在用时很少查，在后台更少
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cut } from './_helpers.mjs';

const MIN = 60e3;
const code = cut('statusbar.js', '  const QUOTA_EVERY = ', '  // 向本机后台发一个一元请求');
const { quotaDue } = new Function('S', code + '\nreturn { quotaDue };')({});
const T0 = 1e12;
const due = (o) => quotaDue({ now: T0, askAt: 0, at: 0, retryAt: 0, hid: false, used: () => false, resets: [], resetAsked: 0, ...o });

test('quotaDue：用过模型 5 分钟一次，在后台 15 分钟；没用过 60 分钟一次，在后台不查', () => {
  const ago = (m) => ({ askAt: T0 - m * MIN, at: T0 - m * MIN });
  const used = () => true;
  assert.equal(due({ ...ago(4.9), used }), false);
  assert.equal(due({ ...ago(5), used }), true);
  assert.equal(due({ ...ago(14.9), used, hid: true }), false);
  assert.equal(due({ ...ago(15), used, hid: true }), true);
  assert.equal(due(ago(59)), false);
  assert.equal(due(ago(60)), true);
  assert.equal(due({ ...ago(600), hid: true }), false);
  // 应用自己刚查过（读数比我们上次去查的新）：从那时重新计时
  assert.equal(due({ askAt: T0 - 60 * MIN, at: T0 - 2 * MIN, used }), false);
  // 间隔没到就不去算今天的用量（每 10 秒一次，省着点）
  due({ ...ago(1), used: () => assert.fail('不该算') });
});

test('quotaDue：到了重置时间查一次，同一个重置时间不反复查；没拿到时按重试时间；还没有读数时也查', () => {
  const base = { askAt: T0 - 2 * MIN, at: T0 - 2 * MIN, hid: true };
  const r = T0 - 30e3;
  assert.equal(due({ ...base, resets: [r, T0 + 1] }), 'reset');
  assert.equal(due({ ...base, resets: [r], resetAsked: r }), false);
  assert.equal(due({ ...base, resets: [r - 1000, r], resetAsked: r }), false, '几个额度先后重置，查不到时也不每分钟查');
  assert.equal(due({ ...base, resets: [T0 - 5 * MIN] }), false, '重置以后已经读过');
  assert.equal(due({ askAt: T0 - 10e3, at: T0 - 10e3, resets: [T0 - 1] }), false, '1 分钟内不查第二次');
  assert.equal(due({ askAt: T0 - 10e3, retryAt: T0 + 1 }), false);
  assert.equal(due({ askAt: T0 - 20e3, retryAt: T0 }), true);
  assert.equal(due({ askAt: T0 - 5 * MIN }), true, '还没有读数');
});

test('quotaTick：一天开着不用只查 24 次，在后台 0 次（原来 480 次）', () => {
  const run = (hid, usage) => {
    const clock = { now: T0 };
    const S = { lsHeaders: {}, quota: { at: T0, groups: [] }, quotaAskAt: T0, quotaUse: '0', n: 0 };
    S.usageKey = () => usage(clock.now);
    S.fetchQuota = () => { S.n++; S.quotaAskAt = clock.now; S.quotaUse = S.usageKey(); S.quota.at = clock.now; };
    new Function('S', 'Date', code)(S, Object.assign(function (x) { return new Date(x); }, { now: () => clock.now }));
    for (let i = 0; i < 8640; i++) { clock.now += 10e3; S.quotaTick(hid, false); }
    return S.n;
  };
  assert.equal(run(false, () => '0'), 24);
  assert.equal(run(true, () => '0'), 0);
  assert.equal(run(false, (t) => String(t)), 288); // 一直在用：5 分钟一次
  assert.equal(run(true, (t) => String(t)), 96);
});
