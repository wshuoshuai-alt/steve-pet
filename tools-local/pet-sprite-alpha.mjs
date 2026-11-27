// 临时排障：世界层截图里到底哪些像素是非透明的，宠物画在哪。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import sharp from 'sharp';

const EXE = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe';
const app = spawn(EXE, ['--remote-debugging-port=9222'], { stdio: 'ignore' });
let browser;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222'); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!browser) { console.log('CDP 连不上'); app.kill(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4000));
const pages = [];
for (const context of browser.contexts()) pages.push(...context.pages());
const world = pages.find((page) => page.url().includes('world'));

const snap = await world.evaluate(async () => window.petAPI?.world.state());
console.log('cell', snap.cell, 'objects', JSON.stringify(snap.objects.map((o) => ({ kind: o.kind, x: o.x, y: o.y, species: o.pet?.species }))));
console.log('window size', await world.evaluate(() => [innerWidth, innerHeight]));

const raw = await world.screenshot({ omitBackground: true });
await sharp(raw).toFile('C:/temp/hud/world-alpha.png');
const { data, info } = await sharp(raw).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
console.log('image', info.width, info.height, 'channels', info.channels, 'bytes', data.length);

let opaque = 0, minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
const ch = info.channels;
for (let y = 0; y < info.height; y += 1) {
  for (let x = 0; x < info.width; x += 1) {
    const a = data[(y * info.width + x) * ch + (ch - 1)];
    if (a > 8) {
      opaque += 1;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
}
console.log('不透明像素', opaque, '包围盒', maxX < 0 ? '无' : `${minX},${minY} → ${maxX},${maxY} (${maxX - minX + 1}×${maxY - minY + 1})`);

await browser.close();
app.kill();
