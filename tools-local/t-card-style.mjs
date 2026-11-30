import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await dash.evaluate(() => {
  const s = document.querySelector('#tab-status .mc-section');
  const cs = getComputedStyle(s);
  const sheets = [...document.styleSheets].map((sh) => ({ href: sh.href, rules: sh.cssRules?.length ?? 'x' }));
  return { theme: document.body.dataset.theme, bg: cs.backgroundImage.slice(0, 120), bc: cs.backgroundColor, sheets };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
