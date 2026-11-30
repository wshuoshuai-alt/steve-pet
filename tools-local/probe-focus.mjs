import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[1]) buttons[1].click();
});
await dashboard.waitForTimeout(400);
const info = await dashboard.evaluate(() => {
  const wrap = document.querySelector('#focus-presets');
  const row = wrap?.parentElement;
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { cls: el.className, text: (el.textContent ?? '').trim().slice(0, 6), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  return {
    wrap: wrap ? rect(wrap) : null,
    row: row ? rect(row) : null,
    children: wrap ? [...wrap.children].map(rect) : [],
    overflow: wrap ? getComputedStyle(wrap).overflow + ' / display ' + getComputedStyle(wrap).display + ' / cols ' + getComputedStyle(wrap).gridTemplateColumns : '',
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
