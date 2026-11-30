import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const pet = pages.find((x) => x.url().includes('/pet_window/'));
const world = pages.find((x) => x.url().includes('/world_window/'));

console.log(JSON.stringify(await dash.evaluate(() => window.petAPI.office.toggle(true))));
await new Promise((r) => setTimeout(r, 2000));
console.log('viewport', await pet.evaluate(() => [innerWidth, innerHeight]));
try {
  await pet.screenshot({ path: 'C:\\temp\\office-head.png', animations: 'disabled', timeout: 15000 });
  console.log('pet shot ok');
} catch (e) { console.log('pet shot fail', String(e).slice(0, 120)); }

await pet.evaluate(() => window.petAPI.window.showContextMenu(10, 10)).catch(() => {});
await new Promise((r) => setTimeout(r, 700));
await world.screenshot({ path: 'C:\\temp\\office-menu.png', animations: 'disabled', timeout: 15000 }).catch((e) => console.log('menu shot fail', String(e).slice(0, 120)));
console.log('world menu shot');

await dash.evaluate(() => window.petAPI.office.toggle(false));
await new Promise((r) => setTimeout(r, 1500));
console.log('viewport back', await pet.evaluate(() => [innerWidth, innerHeight]));
await b.close();
console.log('done');
