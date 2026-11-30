import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(async () => { await window.petAPI.settings.update({ theme: 'ocean' }); });
await dash.reload();
await new Promise((r) => setTimeout(r, 1000));
const info = await dash.evaluate(() => {
  const s = document.querySelector('#tab-status .mc-section');
  const cs = getComputedStyle(s);
  return { theme: document.body.dataset.theme, bg: cs.backgroundImage.slice(0, 140), bc: cs.backgroundColor, cardTop: getComputedStyle(document.body).getPropertyValue('--card-top') };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
