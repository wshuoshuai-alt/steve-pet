import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright';

const exec = promisify(execFile);

const PS = String.raw`
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class QaW {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, uint extra);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out R rect);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P point);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
  public static string Rect(string title) {
    SetProcessDPIAware();
    IntPtr h = FindWindow(null, title);
    if (h == IntPtr.Zero) return "null";
    R r; if (!GetWindowRect(h, out r)) return "null";
    return (r.Left + "," + r.Top + "," + (r.Right-r.Left) + "," + (r.Bottom-r.Top));
  }
  public static string Move(int x, int y) { SetProcessDPIAware(); return SetCursorPos(x, y) ? "ok" : "fail"; }
  public static string Click() {
    SetProcessDPIAware();
    mouse_event(0x0002, 0, 0, 0, 0);
    mouse_event(0x0004, 0, 0, 0, 0);
    return "ok";
  }
  public static string Down() { SetProcessDPIAware(); mouse_event(0x0002, 0, 0, 0, 0); return "ok"; }
  public static string Up() { SetProcessDPIAware(); mouse_event(0x0004, 0, 0, 0, 0); return "ok"; }
  public static string At(int x, int y) {
    SetProcessDPIAware();
    IntPtr h = WindowFromPoint(new P { X = x, Y = y });
    var sb = new StringBuilder(256);
    GetWindowText(h, sb, 256);
    R r; GetWindowRect(h, out r);
    return sb.ToString() + "|" + (r.Right-r.Left) + "x" + (r.Bottom-r.Top) + "|" + r.Left + "," + r.Top;
  }
  public static string Visible(string title) {
    IntPtr h = FindWindow(null, title);
    return (h != IntPtr.Zero && IsWindowVisible(h)) ? "yes" : "no";
  }
}
"@
`;

async function ps(command: string): Promise<string> {
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${PS}\n${command}`], { timeout: 15_000 });
  return stdout.trim();
}

interface Rect { x: number; y: number; w: number; h: number }

async function rect(title: string): Promise<Rect | undefined> {
  const raw = await ps(`[QaW]::Rect('${title}')`);
  if (raw === 'null') return undefined;
  const [x, y, w, h] = raw.split(',').map(Number);
  return { x, y, w, h };
}

async function move(x: number, y: number): Promise<void> { await ps(`[QaW]::Move(${Math.round(x)}, ${Math.round(y)})`); }
async function click(): Promise<void> { await ps('[QaW]::Click()'); }
async function instantClick(x: number, y: number): Promise<void> { await ps(`[QaW]::Move(${Math.round(x)}, ${Math.round(y)}); [QaW]::Click()`); }
async function mouseDown(): Promise<void> { await ps('[QaW]::Down()'); }
async function mouseUp(): Promise<void> { await ps('[QaW]::Up()'); }

async function waitDockVisibility(page: Page, visible: boolean, timeoutMs = 8_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => document.visibilityState).catch(() => 'gone');
    if ((state === 'visible') === visible) return true;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  return false;
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-orb-repeat-'));
  await writeFile(path.join(userData, 'window-state.json'), JSON.stringify({ pet: { x: 1262, y: 798 } }), 'utf8');
  const port = 9334;
  const child = spawn(
    path.resolve('release/StevePet-win32-x64-ready-to-run/StevePet.exe'),
    [`--remote-debugging-port=${port}`],
    { env: { ...process.env, PET_E2E_USER_DATA: userData }, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  child.stdin.end();
  let browser: Browser | undefined;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode === null) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1_000 }); break; }
    catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  if (!browser) throw new Error('no CDP');
  const pages = (): Page[] => browser!.contexts().flatMap((context) => context.pages());
  try {
    let orbs: Page | undefined;
    const pageDeadline = Date.now() + 15_000;
    while (Date.now() < pageDeadline) {
      orbs = pages().find((page) => page.url().includes('/orbs_window/'));
      if (orbs) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!orbs) throw new Error('no orbs page');
    const hitPage = pages().find((page) => page.url() === 'about:blank');
    if (!hitPage) throw new Error('no orb hit page');
    await hitPage.evaluate(() => {
      (window as unknown as { __qaOrbDowns: number }).__qaOrbDowns = 0;
      document.addEventListener('pointerdown', () => {
        (window as unknown as { __qaOrbDowns: number }).__qaOrbDowns += 1;
      }, true);
    });

    const firstPet = await rect('桌宠');
    if (!firstPet) throw new Error('no pet rect for first click');
    await move(firstPet.x + firstPet.w / 2, firstPet.y + firstPet.h / 2);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const firstOrb = await rect('史蒂夫悬浮球');
    if (!firstOrb) throw new Error('no orbs rect for first click');
    const firstInner = await orbs.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    const firstBall = await orbs.evaluate(() => {
      const b = document.querySelector<HTMLButtonElement>('[data-action="safe-boost"]')!;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const firstScale = firstOrb.w / firstInner.w;
    const firstPoint = { x: firstOrb.x + firstBall.x * firstScale, y: firstOrb.y + firstBall.y * firstScale };
    console.log('first-click point', { firstOrb, firstInner, firstBall, firstPoint, under: await ps(`[QaW]::At(${Math.round(firstPoint.x)}, ${Math.round(firstPoint.y)})`) });
    await instantClick(firstPoint.x, firstPoint.y);
    await new Promise((resolve) => setTimeout(resolve, 2_600));
    const firstDowns = await hitPage.evaluate(() => (window as unknown as { __qaOrbDowns: number }).__qaOrbDowns);
    console.log('first-click pointerdowns', firstDowns);
    if (firstDowns < 1) throw new Error('native click did not reach orb hit page');
    const firstToast = await orbs.evaluate(() => {
      const el = document.getElementById('orb-toast') as HTMLElement | null;
      return { hidden: Boolean(el?.hidden), text: el?.textContent ?? '' };
    }).catch((error) => ({ hidden: true, text: `eval-error:${String(error)}` }));
    console.log('first-click safe-boost', { toast: firstToast });

    const dragFrom = await rect('桌宠');
    if (!dragFrom) throw new Error('no pet rect for drag');
    const sx = dragFrom.x + dragFrom.w / 2;
    const sy = dragFrom.y + dragFrom.h / 2;
    await move(sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await mouseDown();
    for (let step = 1; step <= 8; step += 1) {
      await move(sx + step * 10, sy - step * 6);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    await mouseUp();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    console.log('drag pet', { from: dragFrom, to: await rect('桌宠') });

    let lastPoint: { x: number; y: number } | undefined;
    let lastAction: string | undefined;
    let searchDockOpen = false;
    const actions = ['safe-boost', 'safe-boost', 'search', 'search', 'screenshot', 'screenshot'];
    for (let round = 1; round <= actions.length; round += 1) {
      const action = actions[round - 1]!;
      if (action === 'safe-boost') await new Promise((resolve) => setTimeout(resolve, 4_000));
      if (round === 5) {
        // 用户实际会先去看第一个面板，再把鼠标移回球上点第二个；
        // 这里专门把光标移出史蒂夫/球区域，验证球不会 380ms 自动消失。
        await move(80, 120);
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        console.log('round 5 after leaving visible', await ps("[QaW]::Visible('史蒂夫悬浮球')"));
      }
      if (!lastPoint || action !== lastAction) {
        const pet = await rect('桌宠');
        if (!pet) throw new Error('no pet rect');
        if (round !== 5) {
          await move(pet.x + pet.w / 2, pet.y + pet.h / 2);
          await new Promise((resolve) => setTimeout(resolve, 650));
        }
        const orb = await rect('史蒂夫悬浮球');
        if (!orb) throw new Error('no orbs rect');
        const inner = await orbs.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
        const ball = await orbs.evaluate((name) => {
          const b = document.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
          const r = b.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, action);
        const scale = orb.w / inner.w;
        const offsetX = action === 'safe-boost' ? 18 : action === 'screenshot' ? -18 : 0;
        lastPoint = { x: orb.x + (ball.x + offsetX) * scale, y: orb.y + ball.y * scale };
        lastAction = action;
        console.log(`round ${round} point`, { orb, inner, ball, lastPoint });
        await move(lastPoint.x, lastPoint.y);
        await new Promise((resolve) => setTimeout(resolve, 350));
        console.log(`round ${round} hit-under`, await ps(`[QaW]::At(${Math.round(lastPoint.x)}, ${Math.round(lastPoint.y)})`));
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      const started = Date.now();
      await click();
      if (action === 'safe-boost') {
        await new Promise((resolve) => setTimeout(resolve, 2_500));
        const toast = await orbs.evaluate(() => {
          const el = document.getElementById('orb-toast') as HTMLElement | null;
          return { hidden: Boolean(el?.hidden), text: el?.textContent ?? '' };
        }).catch((error) => ({ hidden: true, text: `eval-error:${String(error)}` }));
        console.log(`round ${round} safe-boost`, { ms: Date.now() - started, toast });
      } else if (action === 'search') {
        let dock: Page | undefined;
        const waitDeadline = Date.now() + 8_000;
        while (!dock && Date.now() < waitDeadline) {
          dock = pages().find((page) => page.url().includes('/dock_window/'));
          if (!dock) await new Promise((resolve) => setTimeout(resolve, 80));
        }
        if (searchDockOpen) {
          // 第二次点同一个搜索球应该把面板收起来；重点验证点击确实进了动作处理。
          const hidden = dock ? await waitDockVisibility(dock, false, 2_000) : false;
          console.log(`round ${round} search-toggle-close`, { ms: Date.now() - started, dock: Boolean(dock), hidden });
          searchDockOpen = !hidden;
        } else {
          const shown = dock ? await waitDockVisibility(dock, true, 2_000) : false;
          console.log(`round ${round} search-open`, { ms: Date.now() - started, dock: Boolean(dock), shown });
          searchDockOpen = shown;
        }
      } else {
        console.log(`round ${round} before screenshot`, await Promise.all(pages().map(async (page) => ({ url: page.url(), state: await page.evaluate(() => document.visibilityState).catch(() => 'gone') }))));
        let capture: Page | undefined;
        const waitDeadline = Date.now() + 8_000;
        while (!capture && Date.now() < waitDeadline) {
          capture = pages().find((page) => page.url().includes('/capture_window/'));
          if (!capture) await new Promise((resolve) => setTimeout(resolve, 80));
        }
        const shown = capture ? await waitDockVisibility(capture, true, 2_000) : false;
        console.log(`round ${round} screenshot`, { ms: Date.now() - started, capture: Boolean(capture), shown });
        if (capture) {
          await capture.keyboard.press('Escape').catch(() => undefined);
          const closeDeadline = Date.now() + 6_000;
          while (pages().some((page) => page.url().includes('/capture_window/')) && Date.now() < closeDeadline) {
            await new Promise((resolve) => setTimeout(resolve, 80));
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
  } finally {
    await browser.close().catch(() => undefined);
    if (child.exitCode === null) child.kill('SIGTERM');
  }
}

void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
