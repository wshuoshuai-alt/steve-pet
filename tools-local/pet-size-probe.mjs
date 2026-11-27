// 临时排障：量"地面站/坐姿"和"抱在怀里"的实际世界尺寸，看差多少。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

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
const petPage = pages.find((page) => page.url().includes('pet_window'));

const measure = async (species, mode, elapsed) => petPage.evaluate(({ species, mode, elapsed }) => {
  window.__petDebug.interact(species, mode, Number(elapsed), 1, false);
  return null;
}, { species, mode, elapsed });

const sizes = async () => petPage.evaluate(() => {
  const pet = window.__petDebug.inspect()?.pet ?? {};
  const dim = (box) => (box ? [Math.round((box.max[0] - box.min[0]) * 100) / 100, Math.round((box.max[1] - box.min[1]) * 100) / 100, Math.round((box.max[2] - box.min[2]) * 100) / 100] : null);
  return { active: pet.active, mode: pet.mode, progress: pet.progress, scale: pet.scale, bbox: dim(pet.bbox), head: dim(pet.bones?.head), body: dim(pet.bones?.body) };
});

for (const species of ['wolf', 'cat']) {
  for (const [mode, elapsed] of [['feed', 0], ['feed', 400], ['pet', 0], ['carry', 0], ['carry', 700], ['putdown', 1200]]) {
    await measure(species, mode, elapsed);
    await new Promise((r) => setTimeout(r, 260));
    const info = await sizes();
    console.log(species, mode, elapsed, JSON.stringify(info));
  }
}

await browser.close();
app.kill();
