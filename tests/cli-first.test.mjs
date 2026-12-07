// inject.mjs 的 cliFirstScan（2026-12-07）：注入程序刚启动、第一次扫完 agy CLI 的库以前，页面来要某一天的明细原来交回 0 行，
// 页面当成那天没有 CLI 调用，周期开始那天的花费少算（12-07 实测周花费 $104，刚启动时显示 $50、$69，约 5 分钟后才补上）。
// 现在先等第一次扫完再回答；扫完马上推一次历史；交给页面的明细和历史都带上扫完没有
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { cutInject, read } from './_helpers.mjs';

const code = cutInject('const CLI_FIRST_WAIT_MS = ', '// 只看动过的库');
// finish() 照 scanCli 的 finally 收尾（那一段另外按源码查，见最后一个测试）
const mk = ({ done = false, busy = false } = {}) => new Function('log', `
  let cliFirstDone = ${done}, cliBusy = ${busy}, cliScanAt = 0, scans = 0;
  const scanCli = async () => { scans++; cliBusy = true; };
  ${code}
  return {
    cliFirstScan,
    finish() { cliBusy = false; if (!cliFirstDone) { cliFirstDone = true; for (const f of cliFirstWaiters.splice(0)) f(); } },
    get scans() { return scans; },
    get scanAt() { return cliScanAt; },
  };`)(() => {});

test('cliFirstScan：扫完以后马上回答，不再扫', async () => {
  const x = mk({ done: true });
  assert.equal(await x.cliFirstScan(), true);
  assert.equal(x.scans, 0);
});

test('cliFirstScan：还没扫过就马上开始扫；几个请求一起等，扫完都回答；正在扫时不另起一次', async () => {
  const x = mk();
  const a = x.cliFirstScan();
  const b = x.cliFirstScan(); // 第一个已经开始扫（cliBusy），这个只等
  assert.equal(x.scans, 1);
  assert.ok(Date.now() - x.scanAt < 1000, '记下这次扫的时间，30 秒的定时扫不会紧接着再扫一次');
  let settled = false;
  a.then(() => { settled = true; });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(settled, false, '没扫完不回答');
  x.finish();
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  // 定时扫正在跑（启动 3 秒后那次）时来要：不另起，等它扫完
  const y = mk({ busy: true });
  const c = y.cliFirstScan();
  assert.equal(y.scans, 0);
  y.finish();
  assert.equal(await c, true);
});

test('cliFirstScan：30 秒还没扫完就不等了（返回 false，明细照常交、带 ready = false，页面过一会儿再要）', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const x = mk();
    const p = x.cliFirstScan();
    mock.timers.tick(29999);
    let v = null;
    p.then((r) => { v = r; });
    await Promise.resolve();
    assert.equal(v, null);
    mock.timers.tick(1);
    assert.equal(await p, false);
  } finally {
    mock.timers.reset();
  }
});

test('源码：scanCli 扫完第一次时回答等着的请求并马上推历史；回答明细前先等；明细和历史带上扫完没有', () => {
  const src = read('inject.mjs').replace(/\r\n/g, '\n');
  const scan = src.slice(src.indexOf('async function scanCli()'), src.indexOf('// CLI 对话的标题'));
  const fin = scan.slice(scan.lastIndexOf('} finally {'));
  assert.match(fin, /cliBusy = false;\s+if \(!cliFirstDone\) \{[^}]*cliFirstDone = true;\s+costSyncAt = 0;\s+for \(const f of cliFirstWaiters\.splice\(0\)\) f\(\);/);
  const ask = src.slice(src.indexOf('async function onPageAsk('), src.indexOf("} else if (q && q.t === 'history-all')"));
  assert.ok(ask.indexOf('await cliFirstScan();') > 0 && ask.indexOf('await cliFirstScan();') < ask.indexOf('cliCallsFor(q.day)'), '先等扫完再取明细');
  assert.match(src, /return \{ day, rows, convs, at: Date\.now\(\), ready: cliFirstDone \};/);
  const hist = src.slice(src.indexOf('function recentHistory('), src.indexOf('// ---------- 细粒度额度读数'));
  assert.match(hist, /cliReady: cliFirstDone/);
  // 第一次扫在启动 3 秒后（原来 20 秒）；cliFirstDone 要在 recentHistory 之前声明（启动时就会推历史）
  assert.match(src, /let cliScanAt = Date\.now\(\) - CLI_SCAN_MS \+ 3000;/);
  assert.ok(src.indexOf('let cliFirstDone = false;') < src.indexOf('function recentHistory('));
});
