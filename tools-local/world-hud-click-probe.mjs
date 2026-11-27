// 临时排障：按钮点击是否真的触发互动。
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const EXE = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe';
const app = spawn(EXE, ['--remote-debugging-port=9222'], { stdio: 'ignore' });
let browser;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222'); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!browser) { console.log('CDP 连不上'); app.kill(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4500));
const pages = [];
for (const context of browser.contexts()) pages.push(...context.pages());
const world = pages.find((page) => page.url().includes('world'));

let snap = await world.evaluate(async () => window.petAPI?.world.state());
const pet = snap?.objects?.find((o) => o.kind === 'pet' && o.pet?.tame);
console.log('pet', pet?.pet?.species, 'interaction', pet?.pet?.interaction ?? null);

await world.evaluate(() => {
  window.__calls = [];
  const original = window.petAPI.world.petInteract;
  window.petAPI.world.petInteract = (id, action, item) => {
    window.__calls.push([action]);
    return original(id, action, item);
  };
});

// 等宠物回到世界层（互动结束后 interaction 才清空）
for (let i = 0; i < 15; i += 1) {
  snap = await world.evaluate(async () => window.petAPI?.world.state());
  const current = snap?.objects?.find((o) => o.kind === 'pet');
  if (!current?.pet?.interaction) break;
  await new Promise((r) => setTimeout(r, 700));
}
// 宠物会走动，读数后马上移过去，最多重试 4 次。
let hud = null;
for (let attempt = 0; attempt < 4 && !hud; attempt += 1) {
  const live = await world.evaluate(async () => window.petAPI?.world.state());
  const t = live?.objects?.find((o) => o.kind === 'pet' && !o.pet?.interaction);
  if (!t) { await new Promise((r) => setTimeout(r, 500)); continue; }
  const cx = t.x - 32 + 64;
  const cy = t.y + live.cell - 128 + 96;
  await world.mouse.move(cx - 30, cy - 20, { steps: 4 });
  await world.mouse.move(cx, cy, { steps: 4 });
  await new Promise((r) => setTimeout(r, 700));
  hud = await world.evaluate(() => {
    const el = document.getElementById('entity-hud');
    if (!el || el.hidden) return null;
    const btn = el.querySelectorAll('.pet-hud-btn')[0];
    const r = btn.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return { left: box.left, top: box.top, hoverId: window.__debugWorldHover ?? null, btn: { x: r.left + r.width / 2, y: r.top + r.height / 2, label: btn.textContent, disabled: btn.disabled } };
  });
}
console.log('hud', JSON.stringify(hud));
if (!hud) { console.log('面板没出现'); await browser.close(); app.kill(); process.exit(1); }

await world.mouse.move(hud.btn.x, hud.btn.y, { steps: 4 });
await new Promise((r) => setTimeout(r, 250));
const overBtn = await world.evaluate(() => !(document.getElementById('entity-hud')?.hidden ?? true));
console.log('指针在按钮上仍显示', overBtn);
await world.mouse.down();
await new Promise((r) => setTimeout(r, 120));
await world.mouse.up();
await new Promise((r) => setTimeout(r, 700));
const after = await world.evaluate(async () => {
  const state = await window.petAPI?.world.state();
  const p = state?.objects?.find((o) => o.kind === 'pet');
  const hint = document.querySelector('.pet-hud-hint');
  return { calls: window.__calls, interaction: p?.pet?.interaction ?? null, hint: hint && !hint.hidden ? hint.textContent : null };
});
console.log('点击后', JSON.stringify(after));
await world.screenshot({ path: 'C:/temp/hud/live-click.png' });
console.log('C:/temp/hud/live-click.png');

await browser.close();
app.kill();

