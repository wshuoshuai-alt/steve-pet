import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(async () => { await window.petAPI.settings.update({ theme: 'garden', activeSkin: '', skins: [] }); });
await b.close();
console.log('reset done');
