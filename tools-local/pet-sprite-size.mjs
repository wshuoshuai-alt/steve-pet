// 临时排障：量世界层那张 2D 宠物精灵在屏幕上的实际像素尺寸（透明背景求 alpha 包围盒）。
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
const pets = (snap?.objects ?? []).filter((o) => o.kind === 'pet');
console.log('cell', snap.cell, 'pets', pets.map((p) => `${p.pet.species}@${p.x},${p.y}${p.pet.sitting ? ' sit' : ''}`).join(' | '));

const buffer = await world.screenshot({ omitBackground: true });
const { data, info } = await sharp(buffer).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
const alphaAt = (x, y) => data[(y * info.width + x) * 4 + 3];

for (const pet of pets) {
  const left = Math.max(0, pet.x - 100);
  const top = Math.max(0, pet.y + snap.cell - 128 - 24);
  const width = Math.min(240, info.width - left);
  const height = Math.min(220, info.height - top);
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = top; y < top + height; y += 1) {
    for (let x = left; x < left + width; x += 1) {
      if (alphaAt(x, y) > 8) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) { console.log(pet.pet.species, '区域内没有像素'); continue; }
  console.log(pet.pet.species, pet.pet.sitting ? 'sit' : 'stand', `${maxX - minX + 1} × ${maxY - minY + 1} px`, `(左 ${minX} 上 ${minY})`);
}

await browser.close();
app.kill();
