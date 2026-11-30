import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[2]) buttons[2].click();
});
await dashboard.waitForTimeout(300);
const info = await dashboard.evaluate(() => {
  const panel = document.querySelector('.inventory-panel');
  const before = getComputedStyle(panel, '::before');
  return {
    bodyClass: document.body.className,
    beforeContent: before.content,
    beforeHeight: before.height,
    beforePosition: before.position,
    beforeZ: before.zIndex,
    beforeBg: before.backgroundImage.slice(0, 60),
    panelPos: getComputedStyle(panel).position,
    sheets: [...document.styleSheets].map((s) => s.href),
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
