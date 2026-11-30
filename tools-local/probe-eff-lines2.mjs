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
  const tab = document.querySelector('#tab-efficiency');
  const lines = [];
  for (const el of tab.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    if ((s.borderTopWidth !== '0px' && s.borderTopStyle !== 'none' && s.borderTopWidth !== '0') ||
        (s.borderBottomWidth !== '0px' && s.borderBottomStyle !== 'none' && s.borderBottomWidth !== '0')) {
      if (s.borderTopColor.includes('0, 0, 0') || s.borderBottomColor.includes('0, 0, 0')) {
        lines.push({ cls: el.className, tag: el.tagName, y: Math.round(b.y), h: Math.round(b.height), bt: s.borderTop, bb: s.borderBottom });
      }
    }
  }
  return { cls: tab.className, outer: tab.outerHTML.slice(0, 300), lines };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
