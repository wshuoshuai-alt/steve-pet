// 临时排障：确认悬停面板四个按钮都真的能触发（坐/站、抱起/放下、喂食）。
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

const state = async () => world.evaluate(async () => {
  const snap = await window.petAPI?.world.state();
  const pets = (snap?.objects ?? []).filter((o) => o.kind === 'pet');
  return pets.map((p) => ({ id: p.id, species: p.pet.species, sitting: p.pet.sitting, interaction: p.pet.interaction ?? null }));
});

const before = await state();
console.log('初始', JSON.stringify(before));
const target = before[0];

for (const action of ['sit', 'sit', 'carry', 'putdown']) {
  const result = await world.evaluate(async ({ id, action }) => {
    const api = window.petAPI.world;
    return action === 'sit'
      ? api.sitPet(id, !(await api.state()).objects.find((o) => o.id === id).pet.sitting)
      : api.petInteract(id, action);
  }, { id: target.id, action });
  const after = await world.evaluate(async (id) => {
    const snap = await window.petAPI.world.state();
    const p = snap.objects.find((o) => o.id === id);
    return { sitting: p.pet.sitting, interaction: p.pet.interaction ?? null, health: p.pet.health, hunger: p.pet.hunger };
  }, target.id);
  console.log(action, JSON.stringify(result), '→', JSON.stringify(after));
  await new Promise((r) => setTimeout(r, 2200));
}

await browser.close();
app.kill();
