import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(() => document.querySelector('[data-tab="inventory"]')?.click());
await new Promise((r) => setTimeout(r, 600));
const data = await dash.evaluate(() => {
  const c = document.getElementById('inv-portrait');
  return { url: c.toDataURL('image/png'), w: c.width, h: c.height, css: getComputedStyle(c).width + ' ' + getComputedStyle(c).height };
});
writeFileSync('C:\\temp\\j-portrait.png', Buffer.from(data.url.split(',')[1], 'base64'));
console.log(data.w, data.h, data.css);
await b.close();
