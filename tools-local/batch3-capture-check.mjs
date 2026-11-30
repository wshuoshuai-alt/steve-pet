import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!dashboard) throw new Error('no dashboard');
console.log('start', await dashboard.evaluate(() => window.petAPI.efficiency.captureStart('screenshot')));
await dashboard.waitForTimeout(1500);
let capture;
for (let attempt = 0; attempt < 10; attempt += 1) {
  capture = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().includes('/capture_window/'));
  if (capture) break;
  await dashboard.waitForTimeout(500);
}
if (!capture) throw new Error('no capture page');
const payload = await capture.evaluate(() => window.petAPI.efficiency.capturePayload());
if (!payload) throw new Error('no payload');
await fs.writeFile('C:\\temp\\batch3-capture-current.png', Buffer.from(payload.dataUrl.split(',')[1], 'base64'));
console.log('payload', payload.width, payload.height, payload.mode);
await capture.evaluate(() => window.petAPI.efficiency.captureCancel());
await dashboard.waitForTimeout(500);
await browser.close();
