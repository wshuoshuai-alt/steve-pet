import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await dash.evaluate(async () => {
  const s = await window.petAPI.settings.get();
  return { dataset: document.body.dataset.theme, stored: s.theme, skins: s.skins.length, active: s.activeSkin };
});
console.log(JSON.stringify(info));
await b.close();
