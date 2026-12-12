// 说明文字的语言（v2.0.32）：悬停说明、插件面板、弹框和报错用中文还是英文。
// say(英文, 中文)：两种写法都写在原处，按当前语言挑一个。
// 用哪种由 inject.mjs 的 tipZh 决定（挂在 globalThis 上：代码热更新会产生这个文件的多个副本，挂在全局就不会各用各的）；
// 还没有设定时（测试、只加载了单个文件）用中文。
export const tipsZh = () => { const f = globalThis.__agyTipZh; return typeof f === 'function' ? f() !== false : true; };
export const say = (en, zh) => (tipsZh() ? zh : en);
