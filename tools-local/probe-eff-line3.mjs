import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9334);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('dashboard_window'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[3]) buttons[3].click();
});
await dashboard.waitForTimeout(400);
const info = await dashboard.evaluate(() => {
  const y = Number(document.querySelector('.eff-subtabs').getBoundingClientRect().bottom);
  const el = document.elementFromPoint(300, y + 1);
  const chain = [];
  let cur = el;
  while (cur && chain.length < 5) {
    const s = getComputedStyle(cur);
    const r = cur.getBoundingClientRect();
    chain.push({ tag: cur.tagName, cls: cur.className, y: Math.round(r.y), h: Math.round(r.height), bt: s.borderTop, bb: s.borderBottom, bg: s.backgroundImage.slice(0, 40), bgc: s.backgroundColor });
    cur = cur.parentElement;
  }
  return { y, chain };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
