// 临时排障：真机验证世界层悬停面板——启动打包后的应用，用 CDP 驱动世界窗口的鼠标。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const EXE = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe';
const app = spawn(EXE, ['--remote-debugging-port=9222'], { stdio: 'ignore', detached: false });

let browser;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
if (!browser) {
  console.log('CDP 连不上，应用可能没起来');
  app.kill();
  process.exit(1);
}

await new Promise((resolve) => setTimeout(resolve, 4000));
const pages = [];
for (const context of browser.contexts()) pages.push(...context.pages());
for (const page of pages) console.log('PAGE', page.url());

const world = pages.find((page) => page.url().includes('world'));
if (!world) {
  console.log('没找到世界窗口');
  await browser.close();
  app.kill();
  process.exit(1);
}

const snap = await world.evaluate(async () => window.petAPI?.world.state());
console.log('objects', JSON.stringify(snap?.objects?.map((o) => ({ id: o.id, kind: o.kind, x: o.x, y: o.y, pet: o.pet ? { species: o.pet.species, tame: o.pet.tame, health: o.pet.health, hunger: o.pet.hunger } : null })), null, 0));
console.log('origin', snap?.originX, snap?.originY, 'cell', snap?.cell);

let pet = snap?.objects?.find((o) => o.kind === 'pet');
if (!pet) {
  const col = Math.max(1, Math.round((snap?.originX ? 0 : 2)));
  const result = await world.evaluate(() => window.petAPI?.world.spawnPet('cat', { col: 2, row: 1 }));
  console.log('spawn', JSON.stringify(result));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const again = await world.evaluate(async () => window.petAPI?.world.state());
  pet = again?.objects?.find((o) => o.kind === 'pet');
  console.log('after spawn objects', JSON.stringify(again?.objects?.map((o) => ({ id: o.id, kind: o.kind, x: o.x, y: o.y }))));
}

if (!pet) {
  console.log('世界层没有宠物，测试终止');
  await browser.close();
  app.kill();
  process.exit(1);
}

const cell = snap?.cell ?? 64;
// 宠物精灵图：左下 (x-32, y+cell-128) 起 128×128。
const cx = pet.x - 32 + 64;
const cy = pet.y + cell - 128 + 96;
console.log('move to', pet.x, pet.y, '→', cx, cy);
await world.mouse.move(cx, cy, { steps: 6 });
await new Promise((resolve) => setTimeout(resolve, 900));
const hud = await world.evaluate(() => {
  const el = document.getElementById('entity-hud');
  return el ? { hidden: el.hidden, left: el.style.left, top: el.style.top, text: el.textContent } : null;
});
console.log('HUD', JSON.stringify(hud));
await world.screenshot({ path: 'C:/temp/hud/live-world-hud.png' });
console.log('C:/temp/hud/live-world-hud.png');

// 走到面板按钮上：hoverId 不能断（真机上窗口一断 hover 就会变鼠标穿透）。
if (hud) {
  const left = Number.parseFloat(hud.left);
  const top = Number.parseFloat(hud.top);
  await world.mouse.move(left + 40, top + 60, { steps: 5 });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const stillOn = await world.evaluate(() => !(document.getElementById('entity-hud')?.hidden ?? true));
  console.log('指针移到面板上仍显示', stillOn);

  // 点第一个按钮（摸摸头）
  const button = await world.evaluate(() => {
    const btn = document.querySelector('.pet-hud-btn');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: btn.textContent };
  });
  console.log('按钮', JSON.stringify(button));
  if (button) {
    await world.mouse.click(button.x, button.y);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const after = await world.evaluate(async () => {
      const state = await window.petAPI?.world.state();
      const p = state?.objects?.find((o) => o.kind === 'pet');
      return { interaction: p?.pet?.interaction ?? null, hudHidden: document.getElementById('entity-hud')?.hidden ?? null };
    });
    console.log('点击后', JSON.stringify(after));
    await world.screenshot({ path: 'C:/temp/hud/live-world-hud-click.png' });
    console.log('C:/temp/hud/live-world-hud-click.png');
  }
}

await browser.close();
app.kill();
