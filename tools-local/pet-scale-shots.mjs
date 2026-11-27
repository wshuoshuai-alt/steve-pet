// 临时排障：地面站/坐姿 vs 抱在怀里，四张对照图。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';

const EXE = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe';
const outDir = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/qa/pet-scale';
await fs.mkdir(outDir, { recursive: true });

const app = spawn(EXE, ['--remote-debugging-port=9222'], { stdio: 'ignore' });
let browser;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222'); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!browser) { console.log('CDP 连不上'); app.kill(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4000));
const pages = [];
for (const context of browser.contexts()) pages.push(...context.pages());
const petPage = pages.find((page) => page.url().includes('pet_window'));

const shots = [
  ['wolf', 'feed', 400, 'wolf-stand'],
  ['wolf', 'carry', 700, 'wolf-held'],
  ['cat', 'feed', 400, 'cat-stand'],
  ['cat', 'carry', 700, 'cat-held'],
];
for (const [species, mode, elapsed, name] of shots) {
  const info = await petPage.evaluate(({ species, mode, elapsed }) => {
    window.__petDebug.interact(species, mode, Number(elapsed), 1, false);
    return null;
  }, { species, mode, elapsed });
  await new Promise((r) => setTimeout(r, 320));
  const readout = await petPage.evaluate(() => {
    const pet = window.__petDebug.inspect()?.pet ?? {};
    const dim = (box) => (box ? [Math.round((box.max[0] - box.min[0]) * 100) / 100, Math.round((box.max[1] - box.min[1]) * 100) / 100] : null);
    return { mode: pet.mode, scale: pet.scale, bbox: dim(pet.bbox) };
  });
  const path = `${outDir}/${name}.png`;
  await petPage.screenshot({ path });
  console.log(name, JSON.stringify(readout), path);
}

await browser.close();
app.kill();
