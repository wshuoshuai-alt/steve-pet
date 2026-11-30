import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await dash.evaluate(() => {
  const list = document.getElementById('equipment-summary')?.textContent?.replace(/\s+/g, ' ');
  const slots = [...document.querySelectorAll('.inv-slot')].map((s) => ({ area: s.dataset.area, i: s.dataset.index, top: s.style.top, has: s.querySelector('img') ? 1 : 0 }));
  return { list, slots: slots.filter((s) => s.has || s.area === 'armor') };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
