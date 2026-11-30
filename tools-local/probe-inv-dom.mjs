import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[2]) buttons[2].click();
});
await dashboard.waitForTimeout(400);
const info = await dashboard.evaluate(() => {
  const panel = document.querySelector('.inventory-panel');
  const walk = (el, depth) => {
    const rect = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: el.className,
      id: el.id,
      rect: [Math.round(rect.x - panel.getBoundingClientRect().x), Math.round(rect.y - panel.getBoundingClientRect().y), Math.round(rect.width), Math.round(rect.height)],
      bg: getComputedStyle(el).backgroundColor,
      children: depth > 2 ? [] : [...el.children].map((c) => walk(c, depth + 1)),
    };
  };
  return walk(panel, 0);
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
