import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
const EXE = "C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/steve-pet/release/StevePet-win32-x64-ready-to-run/StevePet.exe";
const app = spawn(EXE, ["--remote-debugging-port=9222"], { stdio: "ignore" });
let browser;
for (let i = 0; i < 60; i += 1) { try { browser = await chromium.connectOverCDP("http://127.0.0.1:9222"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
if (!browser) { console.log("CDP 连不上"); app.kill(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4200));
const pages = [];
for (const c of browser.contexts()) pages.push(...c.pages());
const world = pages.find((p) => p.url().includes("world"));
const snap = await world.evaluate(async () => window.petAPI?.world.state());
const pets = (snap?.objects ?? []).filter((o) => o.kind === "pet");
for (const pet of pets) {
  await world.mouse.move(40, 40, { steps: 2 });
  await new Promise((r) => setTimeout(r, 260));
  await world.mouse.move(pet.x, pet.y + snap.cell - 22, { steps: 4 });
  await new Promise((r) => setTimeout(r, 500));
  const read = await world.evaluate(() => {
    const el = document.getElementById("entity-hud");
    const hit = window.__debugWorldHit;
    if (!el || el.hidden) return { shown: false };
    const r = el.getBoundingClientRect();
    return {
      shown: true,
      title: el.querySelector(".pet-hud-title")?.textContent,
      panel: { left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) },
      box: hit?.petBox ? { left: Math.round(hit.petBox.left), top: Math.round(hit.petBox.top), width: Math.round(hit.petBox.width), height: Math.round(hit.petBox.height) } : null,
    };
  });
  const gap = read.box ? read.box.top - read.panel.bottom : null;
  console.log(pet.pet.species, JSON.stringify({ ...read, gapPx: gap }));
}
await world.screenshot({ path: "C:/temp/hud/world-size.png" });
await browser.close();
app.kill();
