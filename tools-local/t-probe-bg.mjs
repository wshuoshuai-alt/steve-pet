import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await dash.evaluate(() => {
  const body = document.body;
  const tab = document.querySelector('#tab-status');
  const win = document.querySelector('.mc-window');
  const scroller = document.querySelector('.mc-scroll');
  const pick = (el) => (el ? { bg: getComputedStyle(el).backgroundImage.slice(0, 160), color: getComputedStyle(el).backgroundColor } : null);
  return { cls: body.className, dataset: { ...body.dataset }, tab: pick(tab), win: pick(win), scroller: pick(scroller), stylesheets: [...document.styleSheets].map((s) => s.href || 'inline') };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
