import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[3]) buttons[3].click();
});
await dashboard.waitForTimeout(400);
const info = await dashboard.evaluate(() => {
  const sub = document.querySelector('.eff-subtabs');
  const pane = document.querySelector('.eff-pane-items');
  const style = (el) => {
    const s = getComputedStyle(el);
    return { cls: el.className, borderTop: s.borderTop, borderBottom: s.borderBottom, padding: s.padding, margin: s.margin, bg: s.backgroundColor };
  };
  const out = [style(sub), style(pane)];
  const toolbar = document.querySelector('.eff-toolbar');
  out.push(style(toolbar));
  const filter = document.querySelector('.eff-filter');
  out.push(style(filter));
  // 谁在 y=243 处画线
  const cands = [...document.querySelectorAll('.eff-page *')].filter((el) => {
    const s = getComputedStyle(el);
    return (s.borderTopWidth !== '0px' && s.borderTopStyle !== 'none') || (s.borderBottomWidth !== '0px' && s.borderBottomStyle !== 'none');
  }).map((el) => {
    const b = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return { cls: el.className, y: Math.round(b.y), h: Math.round(b.height), bt: s.borderTop, bb: s.borderBottom };
  });
  return { out, cands };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
