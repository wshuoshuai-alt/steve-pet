import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const pet = pages.find((x) => x.url().includes('pet_window'));
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await pet.evaluate(() => {
  const c = document.querySelector('canvas');
  return { canvas: c ? c.getBoundingClientRect().toJSON() : null, w: innerWidth, h: innerHeight };
});
console.log(JSON.stringify(info));
await pet.screenshot({ path: 'C:\\temp\\g2-pet.png' });
await b.close();
