/** 右键史蒂夫：确认菜单画在世界层且层级压过史蒂夫，并截图菜单样式 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const world = pages.find((page) => page.url().includes('/world_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !world) throw new Error('missing pages');
if (dashboard) await dashboard.evaluate(() => window.petAPI.window.hideDashboard?.()).catch(() => undefined);
await new Promise((resolve) => setTimeout(resolve, 700));

const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
const cx = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const cy = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const script = `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class RC {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f,int dx,int dy,int d,IntPtr e);
  public static void Go(int x,int y){
    SetCursorPos(x,y);
    System.Threading.Thread.Sleep(120);
    mouse_event(0x0008,0,0,0,IntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    mouse_event(0x0010,0,0,0,IntPtr.Zero);
  }
}
'@
[RC]::Go(${cx}, ${cy})`;
await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', script], { stdio: 'ignore' }); child.on('exit', resolve); });
await new Promise((resolve) => setTimeout(resolve, 400));

const menu = await world.evaluate(() => {
  const element = document.querySelector('#mc-context-menu');
  if (!(element instanceof HTMLElement)) return { open: false };
  const rect = element.getBoundingClientRect();
  return {
    open: !element.hidden && rect.width > 0,
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
    title: element.querySelector('.mc-menu-title')?.textContent?.trim(),
    items: [...element.querySelectorAll('.mc-menu-item')].map((item) => item.textContent?.trim()).slice(0, 8),
    body: document.body.className,
  };
});
console.log('menu', JSON.stringify(menu));
if (menu.open) {
  mkdirSync('C:\\temp\\menu-shots', { recursive: true });
  const clip = { x: menu.rect.x - 8, y: menu.rect.y - 8, width: Math.min(menu.rect.w + 16, 400), height: Math.min(menu.rect.h + 16, 520) };
  await world.screenshot({ path: 'C:\\temp\\menu-shots\\pet-menu.png', clip });
}
await browser.close();
