/** 探针2：真实移动系统光标扫过小屋，统计 hover 往返（判定“元素在指针下跳动”） */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pet/dashboard page');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(900);

await dashboard.evaluate(() => {
  window.__hover = { over: 0, out: 0, log: [] };
  const path = (element) => {
    const parts = [];
    let node = element;
    for (let depth = 0; depth < 4 && node; depth += 1) {
      parts.push(`${node.tagName?.toLowerCase()}.${String(node.className).split(' ')[0]}`);
      node = node.parentElement;
    }
    return parts.join('<');
  };
  document.addEventListener('mouseover', (event) => {
    window.__hover.over += 1;
    if (window.__hover.log.length < 400) window.__hover.log.push(`over ${path(event.target)}`);
  }, true);
  document.addEventListener('mouseout', (event) => {
    window.__hover.out += 1;
    if (window.__hover.log.length < 400) window.__hover.log.push(`out ${path(event.target)}`);
  }, true);
});

const geometry = await dashboard.evaluate(() => ({
  screenX: window.screenX, screenY: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
}));
const physicalLeft = Math.round(geometry.screenX * geometry.dpr);
const physicalTop = Math.round(geometry.screenY * geometry.dpr);
const physicalWidth = Math.round(geometry.w * geometry.dpr);
const physicalHeight = Math.round(geometry.h * geometry.dpr);

const sweepY = physicalTop + Math.round(physicalHeight * 0.55);
const sweepScript = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Mv {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
}
'@
for ($i = 0; $i -lt 160; $i++) {
  [void][Mv]::SetCursorPos(${physicalLeft + 40} + $i * 3, ${sweepY})
  Start-Sleep -Milliseconds 12
}
`;
await new Promise((resolve) => {
  const child = spawn('pwsh', ['-NoProfile', '-Command', sweepScript], { stdio: 'ignore' });
  child.on('exit', resolve);
});
await dashboard.waitForTimeout(500);
const result = await dashboard.evaluate(() => window.__hover);
const json = { geometry, over: result.over, out: result.out, log: result.log.slice(0, 200) };
console.log(JSON.stringify(json, null, 1));
await browser.close();
