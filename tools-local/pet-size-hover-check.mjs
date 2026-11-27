// 临时排障：新体型下悬停命中是否贴合宠物（身体能亮、面板能亮、旁边/上方空处不该亮），并截图。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const EXE = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe';
const app = spawn(EXE, ['--remote-debugging-port=9222'], { stdio: 'ignore' });
let browser;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222'); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!browser) { console.log('CDP 连不上'); app.kill(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4200));
const pages = [];
for (const context of browser.contexts()) pages.push(...context.pages());
const world = pages.find((page) => page.url().includes('world'));

const snap = await world.evaluate(async () => window.petAPI?.world.state());
const pets = (snap?.objects ?? []).filter((o) => o.kind === 'pet');
console.log('pets', pets.map((p) => `${p.pet.species}@${p.x},${p.y}`).join(' | '));

const probe = async (label, point) => {
  await world.mouse.move(point.x - 24, point.y - 18, { steps: 3 });
  await world.mouse.move(point.x, point.y, { steps: 3 });
  await new Promise((r) => setTimeout(r, 380));
  const shown = await world.evaluate(() => {
    const el = document.getElementById('entity-hud');
    return el && !el.hidden ? el.querySelector('.pet-hud-title')?.textContent : null;
  });
  return `${label} → ${shown ?? '未出现'}`;
};

const results = [];
for (const pet of pets) {
  const bottom = pet.y + snap.cell;
  results.push(`${pet.pet.species} 身体`, await probe('身体', { x: pet.x, y: bottom - 22 }));
  const panel = await world.evaluate(() => {
    const el = document.getElementById('entity-hud');
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: Math.round(r.left), top: Math.round(r.top) };
  });
  if (panel) {
    results.push(`${pet.pet.species} 面板`, await probe('面板', { x: panel.x, y: panel.y }));
    results.push(`${pet.pet.species} 左侧空处`, await probe('左侧空处', { x: pet.x - 110, y: bottom - 22 }));
    results.push(`${pet.pet.species} 上方空处`, await probe('上方空处', { x: pet.x, y: Math.max(8, panel.top - 120) }));
  } else {
    results.push(`${pet.pet.species} 无面板`);
  }
}
console.log(results.join('\n'));

await world.mouse.move(40, 40, { steps: 3 });
await new Promise((r) => setTimeout(r, 300));
await world.mouse.move(pets[0].x, pets[0].y + snap.cell - 22, { steps: 4 });
await new Promise((r) => setTimeout(r, 400));
await world.screenshot({ path: 'C:/temp/hud/world-size.png' });
console.log('C:/temp/hud/world-size.png');

await browser.close();
app.kill();
