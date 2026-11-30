import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const pet = pages.find((x) => x.url().includes('/pet_window/'));
const world = pages.find((x) => x.url().includes('/world_window/'));

async function menuLabels() {
  return world.evaluate(() => [...document.querySelectorAll('.mc-menu-label')].map((el) => el.textContent));
}

await dash.evaluate(() => window.petAPI.office.toggle(true));
await new Promise((r) => setTimeout(r, 1800));
console.log('office viewport:', await pet.evaluate(() => window.innerWidth + 'x' + window.innerHeight));
await pet.screenshot({ path: 'C:\\temp\\office-head.png', animations: 'disabled', timeout: 15000 });
await pet.evaluate(() => window.petAPI.window.showContextMenu(5, 5));
await new Promise((r) => setTimeout(r, 700));
console.log('office menu:', JSON.stringify(await menuLabels()));

await new Promise((r) => setTimeout(r, 400));

await dash.evaluate(() => window.petAPI.office.toggle(false));
await new Promise((r) => setTimeout(r, 1500));
await pet.evaluate(() => window.petAPI.window.showContextMenu(5, 5));
await new Promise((r) => setTimeout(r, 700));
console.log('normal menu:', JSON.stringify(await menuLabels()));
await b.close();



