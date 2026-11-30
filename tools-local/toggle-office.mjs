import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = b.contexts().flatMap((c) => c.pages());
const pet = pages.find((p) => p.url().includes('/pet_window/'));
const st = await pet.evaluate(() => window.petAPI.office.toggle(true));
console.log('OFFICE', JSON.stringify(st));
await new Promise((r) => setTimeout(r, 1200));
console.log('STATE', JSON.stringify(await pet.evaluate(() => window.petAPI.office.state())));
await b.close();
