import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[4]) buttons[4].click();
});
await dashboard.waitForTimeout(500);
const info = await dashboard.evaluate(() => {
  const group = document.querySelector('.settings-group');
  const out = [];
  const walk = (el, depth) => {
    if (depth > 3) return;
    for (const child of [...el.children]) {
      const s = getComputedStyle(child);
      const r = child.getBoundingClientRect();
      out.push({
        depth,
        cls: child.className,
        w: Math.round(r.width),
        h: Math.round(r.height),
        bg: s.backgroundColor,
        border: s.borderTopWidth + ' ' + s.borderTopColor,
        radius: s.borderRadius,
        shadow: s.boxShadow.slice(0, 30),
      });
      walk(child, depth + 1);
    }
  };
  if (group) walk(group, 1);
  return out.slice(0, 18);
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
