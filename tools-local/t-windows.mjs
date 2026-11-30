import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools-local/fullscreen-test.ps1'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const probe = await dash.evaluate(async () => {
  const api = window.petAPI;
  if (!api.windows?.list) return { noApi: Object.keys(api) };
  const list = await api.windows.list();
  return list.slice(0, 8).map((w) => ({ p: w.process, fs: w.fullscreen, z: w.z, w: w.w, h: w.h, s: w.screenW + 'x' + w.screenH }));
});
console.log(JSON.stringify(probe, null, 1));
child.kill();
await b.close();
