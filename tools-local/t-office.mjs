import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const pet = pages.find((x) => x.url().includes('/pet_window/'));
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const world = pages.find((x) => x.url().includes('/world_window/'));

console.log('pet viewport', await pet.evaluate(() => [window.innerWidth, window.innerHeight]));

const state = await dash.evaluate(async () => window.petAPI.office.toggle(true));
console.log('toggle on', JSON.stringify(state));
await new Promise((r) => setTimeout(r, 1800));
console.log('pet viewport after', await pet.evaluate(() => [window.innerWidth, window.innerHeight]));
await pet.screenshot({ path: 'C:\\temp\\office-head.png' });

// 右键菜单裁剪
await pet.evaluate(() => window.petAPI.window.showContextMenu(10, 10));
await new Promise((r) => setTimeout(r, 800));
await world.screenshot({ path: 'C:\\temp\\office-menu.png' });
await pet.evaluate(() => window.petAPI.world.menuClose?.()).catch(() => {});

const off = await dash.evaluate(async () => window.petAPI.office.toggle(false));
console.log('toggle off', JSON.stringify(off));
await new Promise((r) => setTimeout(r, 1200));
await pet.screenshot({ path: 'C:\\temp\\office-normal.png' });
await b.close();
console.log('done');
