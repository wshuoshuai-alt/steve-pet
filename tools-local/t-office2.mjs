import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const pet = pages.find((x) => x.url().includes('/pet_window/'));

async function shot(page, file, w, h) {
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
  writeFileSync(file, Buffer.from(data, 'base64'));
  await cdp.detach();
}

console.log('state', JSON.stringify(await dash.evaluate(() => window.petAPI.office.state())));
console.log('viewport', await pet.evaluate(() => [innerWidth, innerHeight]));
const canvas = await pet.evaluate(() => { const c = document.querySelector('canvas'); return c ? [c.width, c.height, c.getBoundingClientRect().width, c.getBoundingClientRect().height] : null; });
console.log('canvas', JSON.stringify(canvas));
await shot(pet, 'C:\\temp\\office-head.png', 64, 64);
await dash.evaluate(() => window.petAPI.office.toggle(false));
await new Promise((r) => setTimeout(r, 1200));
await shot(pet, 'C:\\temp\\office-normal.png', 220, 220);
await b.close();
console.log('done');
