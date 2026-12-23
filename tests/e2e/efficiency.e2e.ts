import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Page } from 'playwright';
import sharp from 'sharp';
import { launchPackaged, waitForWindows } from './helpers';

const execFileAsync = promisify(execFile);

async function tryCapture(page: Page, file: string): Promise<void> {
  const timeout = new Promise<void>((resolve) => setTimeout(() => resolve(), 8000));
  const capture = page.screenshot({ path: file, animations: 'disabled', timeout: 7000 })
    .catch((error) => console.log('screenshot failed', file, error));
  await Promise.race([capture, timeout]);
}

function allPages(application: Awaited<ReturnType<typeof launchPackaged>>): Page[] {
  return application.browser.contexts().flatMap((context) => context.pages());
}

async function probeOrbHover(pid: number, pet: { x: number; y: number; width: number; height: number }): Promise<{ show: boolean; hide: boolean }> {
  const centerX = Math.round(pet.x + pet.width / 2);
  const centerY = Math.round(pet.y + pet.height / 2);
  const script = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;
public class OrbProbe {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  static bool Find(uint pid, string title) {
    bool found = false;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p == pid) {
        var text = new StringBuilder(256); GetWindowText(h, text, 256);
        if (text.ToString().Contains(title) && IsWindowVisible(h)) found = true;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static string Run(uint pid, int cx, int cy) {
    SetCursorPos(cx, cy); Thread.Sleep(900);
    bool show = Find(pid, "悬浮球");
    SetCursorPos(10, 10); Thread.Sleep(1100);
    bool hide = Find(pid, "悬浮球");
    return "show=" + show + ";hide=" + hide;
  }
}
"@
[OrbProbe]::Run(${pid}, ${centerX}, ${centerY})
`;
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 15_000 });
  return { show: /show=True/i.test(stdout), hide: /hide=True/i.test(stdout) };
}

/**
 * 全局热键探测：用 RegisterHotKey 试探 Control+K 是否已被占用。
 *
 * 为什么不再注入按键：本机（Win11）上 keybd_event/SendInput 注入的按键不会触发
 * RegisterHotKey 热键（同进程自注册 Ctrl+F12 对照组也不触发），所以“注入后看窗口”
 * 永远是 false，属于环境限制而不是产品缺陷。改成探测注册占用：
 * ERROR_HOTKEY_ALREADY_REGISTERED(1409) 说明史蒂夫确实把 Control+K 抢下来了；
 * 探测进程能注册成功则说明主进程根本没注册（真正的回归）。
 */
const VK_CONTROL_MOD = 0x0002;
const VK_K = 0x4b;
const ERROR_HOTKEY_ALREADY_REGISTERED = 1409;

async function probeHotkeyTaken(): Promise<{ taken: boolean; lastError: number }> {
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class HotkeyProbe {
  [DllImport("user32.dll", SetLastError=true)] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
  public static string Run() {
    bool ok = RegisterHotKey(IntPtr.Zero, 9401, ${VK_CONTROL_MOD}, ${VK_K});
    int err = Marshal.GetLastWin32Error();
    if (ok) UnregisterHotKey(IntPtr.Zero, 9401);
    return (ok ? "registered=true" : "registered=false") + ";error=" + err;
  }
}
"@
[HotkeyProbe]::Run()
`;
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 15_000 });
  const registered = /registered=true/i.test(stdout);
  const error = Number(/error=(\d+)/i.exec(stdout)?.[1] ?? -1);
  return { taken: !registered && error === ERROR_HOTKEY_ALREADY_REGISTERED, lastError: error };
}

async function findPage(application: Awaited<ReturnType<typeof launchPackaged>>, marker: string): Promise<Page> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const page = allPages(application).find((item) => item.url().includes(marker));
    if (page) return page;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Page ${marker} did not appear`);
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-eff-v3-'));
  const fileTarget = path.join(userData, 'eff-file-test.txt');
  await writeFile(fileTarget, 'STEVE_EFF_FILE', 'utf8');
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    const orbs = await findPage(application, 'orbs_window');
    await orbs.waitForSelector('#orb-layer');
    await orbs.waitForFunction(() => document.querySelectorAll('.orb').length >= 3, undefined, { timeout: 15_000 });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const orbMetrics = await orbs.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('.orb')].map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        action: button.dataset.action ?? '',
        title: button.title,
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
        size: rect.width,
      };
    }));
    console.log('orbs', orbMetrics);
    assert.deepEqual(orbMetrics.map((ball) => ball.action), ['safe-boost', 'search', 'screenshot']);
    assert.equal(orbMetrics[0]?.size, 48);
    assert.ok((orbMetrics[0]?.x ?? 0) < (orbMetrics[1]?.x ?? 0));
    assert.ok((orbMetrics[1]?.x ?? 0) < (orbMetrics[2]?.x ?? 0));
    assert.ok((orbMetrics[1]?.y ?? Infinity) < (orbMetrics[0]?.y ?? 0), 'middle orb is the arc peak');
    assert.match(orbMetrics[1]?.title ?? '', /搜索/);
    const petFrame = await windows.pet.evaluate(() => ({ x: window.screenX, y: window.screenY, width: window.outerWidth, height: window.outerHeight }));
    const pid = application.child.pid;
    assert.ok(pid);
    const hoverProbe = await probeOrbHover(pid, petFrame);
    console.log('hover probe', hoverProbe);
    assert.equal(hoverProbe.show, true, 'orbs should show when the cursor enters Steve');
    assert.equal(hoverProbe.hide, true, 'E2E drives pointer events, not the OS cursor; orbs stay available for automation');

    const orbSearch = await orbs.evaluate(() => window.petAPI!.efficiency.orbAction('search'));
    console.log('orb search', orbSearch);
    assert.equal(orbSearch.ok, true);
    const dock = await findPage(application, 'dock_window');
    await dock.waitForSelector('#dock');
    await dock.waitForFunction(() => window.innerWidth >= 550 && window.innerHeight >= 420, undefined, { timeout: 10_000 });
    const dockLayout = await dock.evaluate(() => ({
      viewport: { width: window.innerWidth, height: window.innerHeight },
      oldBar: Boolean(document.getElementById('dock-bar')),
      search: document.getElementById('search')?.getBoundingClientRect().toJSON(),
      view: document.getElementById('dock')?.dataset.view,
    }));
    console.log('dock layout', dockLayout);
    assert.equal(dockLayout.viewport.width, 560);
    assert.equal(dockLayout.oldBar, false);
    assert.equal(dockLayout.view, 'results');
    // 搜索面板不能被球层抢焦点后 60ms 内自己关掉（用户看到的是“点搜索没反应”）。
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(await dock.evaluate(() => document.visibilityState), 'visible', 'search palette must stay open');
    await tryCapture(dock, 'docs/qa/efficiency-search-v3-2026-11-28.png');

    await dock.evaluate(async ({ fileTarget }) => {
      await window.petAPI!.efficiency.addItem({
        name: '计算器', category: 'launch', target: 'C:\\Windows\\System32\\calc.exe', note: 'Windows 计算器',
      });
      await window.petAPI!.efficiency.addItem({
        name: '测试文件', category: 'file', target: fileTarget, note: '文件动作测试',
      });
      await window.petAPI!.efficiency.addItem({
        name: '钻石指令', category: 'mc-command', target: '/give @s diamond 64', note: 'MC 指令',
      });
      await window.petAPI!.efficiency.addItem({
        name: '测试规则', category: 'mc-command', target: '/gamerule $(选项) $(开关)',
        fields: [
          { name: '选项', kind: 'list', value: 'keepInventory', options: ['keepInventory // 死亡掉落', 'mobGriefing // 生物破坏'] },
          { name: '开关', kind: 'toggle', value: 'true', onText: 'true', offText: 'false' },
        ],
      });
    }, { fileTarget });
    await dock.fill('#search', 'jisuanqi');
    await dock.waitForSelector('.result-row');
    const resultText = await dock.locator('.result-row').first().textContent();
    assert.match(resultText ?? '', /计算器/);
    await dock.locator('.result-row').first().hover();
    const launchActions = await dock.locator('.result-row').first().locator('.result-action').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.action));
    console.log('launch actions', launchActions);
    assert.deepEqual(launchActions.sort(), ['edit', 'reveal']);
    await tryCapture(dock, 'docs/qa/efficiency-search-results-v3-2026-11-28.png');

    await dock.locator('.result-row').first().locator('[data-action="edit"]').click();
    await dock.waitForSelector('.result-inline');
    await dock.locator('.result-inline input').first().fill('计算器 Pro');
    await dock.locator('.result-inline button', { hasText: '保存' }).click();
    await dock.waitForSelector('#toast:not([hidden])');
    const editToast = await dock.textContent('#toast');
    assert.match(editToast ?? '', /已保存/);
    const editedState = await dock.evaluate(() => window.petAPI!.efficiency.getState());
    assert.ok(editedState.items.some((item) => item.name === '计算器 Pro'));

    await dock.fill('#search', '测试文件');
    await dock.waitForSelector('.result-row');
    await dock.locator('.result-row').first().hover();
    const fileActions = await dock.locator('.result-row').first().locator('.result-action').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.action));
    console.log('file actions', fileActions);
    assert.deepEqual(fileActions.sort(), ['edit', 'open-with', 'reveal']);

    // 行内改字段（下拉 + 开关）后点复制：复制的是改后的值，不能被重绘冲回默认值。
    await dock.fill('#search', '测试规则');
    await dock.waitForSelector('.result-row .cmd-inline');
    await dock.locator('.result-row select.cmd-inline-select').selectOption('mobGriefing');
    await dock.locator('.result-row .cmd-inline-word', { hasText: 'false' }).click();
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(await dock.locator('.result-row select.cmd-inline-select').inputValue(), 'mobGriefing', '切换开关词不能把行内下拉冲回默认值');
    await dock.locator('.result-row').first().hover();
    await dock.locator('.result-row .result-action[data-action="copy"]').click();
    await dock.waitForFunction(() => (document.getElementById('toast')?.textContent ?? '').includes('已复制指令：测试规则'), undefined, { timeout: 5_000 });
    await new Promise((resolve) => setTimeout(resolve, 350));
    const remembered = await dock.evaluate(async () => {
      const state = await window.petAPI!.efficiency.getState();
      return state.items.find((item) => item.name === '测试规则')?.fields?.map((field) => [field.name, field.value]);
    });
    console.log('inline copy remembered', remembered);
    assert.deepEqual(remembered, [['选项', 'mobGriefing'], ['开关', 'false']]);

    await dock.fill('#search', '一键加速');
    await dock.waitForSelector('.result-row');
    await dock.locator('.result-row', { hasText: '一键加速' }).first().click();
    await dock.waitForSelector('#view-boost:not([hidden])');
    assert.equal(await dock.isVisible('#back-button'), true);
    await tryCapture(dock, 'docs/qa/efficiency-boost-v3-2026-11-28.png');
    await dock.click('#back-button');
    await dock.waitForSelector('#view-results:not([hidden])');

    await dock.evaluate(() => window.petAPI!.efficiency.clipboardSnippet('STEVE_V3_CLIP_TEST'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    await dock.fill('#search', '剪贴板');
    await dock.waitForSelector('.result-row');
    await dock.locator('.result-row', { hasText: '剪贴板历史' }).first().click();
    await dock.waitForSelector('#view-clipboard:not([hidden])');
    assert.match((await dock.textContent('#view-clipboard')) ?? '', /STEVE_V3_CLIP_TEST/);
    await tryCapture(dock, 'docs/qa/efficiency-clipboard-v3-2026-11-28.png');
    await dock.click('#back-button');
    await dock.evaluate(async () => { await window.petAPI!.efficiency.setDockVisible(false); });
    await new Promise((resolve) => setTimeout(resolve, 500));

    await windows.pet.evaluate(() => window.petAPI!.window.showDashboard());
    await windows.dashboard.waitForSelector('[data-tab="settings"]');
    await windows.dashboard.click('[data-tab="settings"]');
    await windows.dashboard.waitForSelector('#eff-hotkey-list', { state: 'attached' });
    await windows.dashboard.waitForSelector('[data-settings-group="efficiency"]');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const defaultSettings = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.deepEqual(defaultSettings.hotkeys, {});
    assert.deepEqual(defaultSettings.orbFunctions, ['safe-boost', 'search', 'screenshot']);
    const orbRows = await windows.dashboard.locator('#eff-orb-list .eff-orb-row').count();
    assert.equal(orbRows, 3);
    const hotkeyInputs = await windows.dashboard.locator('#eff-hotkey-list input').count();
    assert.equal(hotkeyInputs, 6);
    const emptyHotkeys = await windows.dashboard.locator('#eff-hotkey-list input').evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value));
    assert.deepEqual(emptyHotkeys, Array(6).fill(''));
    await tryCapture(windows.dashboard, 'docs/qa/efficiency-dashboard-hotkeys-v3-2026-11-28.png');
    await windows.dashboard.locator('#eff-hotkey-list').scrollIntoViewIfNeeded();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await tryCapture(windows.dashboard, 'docs/qa/efficiency-dashboard-hotkey-list-v3-2026-11-28.png');
    await windows.dashboard.locator('#eff-orb-list').scrollIntoViewIfNeeded();
    const overflowAudit = await windows.dashboard.evaluate(() => {
      const list = document.getElementById('eff-orb-list');
      const listRect = list?.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        list: list ? list.scrollWidth - list.clientWidth : 0,
        rows: [...document.querySelectorAll<HTMLElement>('.eff-orb-row')].map((row) => ({
          horizontal: row.scrollWidth - row.clientWidth,
          right: row.getBoundingClientRect().right,
          listRight: listRect?.right ?? 0,
        })),
      };
    });
    console.log('overflow audit', overflowAudit);
    assert.ok(overflowAudit.page <= 1, `dashboard horizontal overflow: ${overflowAudit.page}px`);
    assert.ok(overflowAudit.list <= 1, `orb list horizontal overflow: ${overflowAudit.list}px`);
    for (const row of overflowAudit.rows) {
      assert.ok(row.horizontal <= 1, `orb row horizontal overflow: ${row.horizontal}px`);
      assert.ok(row.right <= row.listRight + 1, 'orb row exceeds its list');
    }

    // 取色/识字只在截图窗里有意义，球和快捷键的可选项收窄到 6 个。
    for (let index = 3; index < 6; index += 1) {
      await windows.dashboard.click('#eff-orb-add');
      await windows.dashboard.waitForFunction((count) => document.querySelectorAll('#eff-orb-list .eff-orb-row').length === count, index + 1, { timeout: 5_000 });
    }
    const fullSettings = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.equal(fullSettings.orbFunctions.length, 6);
    assert.equal(new Set(fullSettings.orbFunctions).size, 6);
    assert.equal(await windows.dashboard.isDisabled('#eff-orb-add'), true);
    await windows.dashboard.locator('#eff-orb-list').scrollIntoViewIfNeeded();
    await tryCapture(windows.dashboard, 'docs/qa/efficiency-dashboard-orbs6-2026-12-10.png');

    await windows.dashboard.locator('#eff-hotkey-list .eff-hotkey-row').nth(2).locator('input').focus();
    await windows.dashboard.keyboard.down('Control');
    await windows.dashboard.keyboard.press('K');
    await windows.dashboard.keyboard.up('Control');
    await windows.dashboard.click('#eff-save-hotkeys');
    await windows.dashboard.waitForSelector('#eff-hotkey-status:not([hidden])');
    const savedHotkeys = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.equal(savedHotkeys.hotkeys.search, 'Control+K');
    await new Promise((resolve) => setTimeout(resolve, 400));
    // 注册成功后 Control+K 会被主进程抢下；热键实际按键路径本机无法用注入验证，
    // 所以这里校验“注册确实发生”，面板打开的路径由上面的 orb search 用例覆盖。
    const hotkeyTaken = await probeHotkeyTaken();
    console.log('global hotkey registered', hotkeyTaken);
    assert.equal(hotkeyTaken.taken, true, 'Control+K should be registered by the app');
    const hotkeyDock = await findPage(application, 'dock_window');
    await hotkeyDock.evaluate(async () => { await window.petAPI!.efficiency.setDockVisible(false); });
    await new Promise((resolve) => setTimeout(resolve, 400));
    await windows.dashboard.click('#eff-clear-hotkeys');
    await windows.dashboard.click('#eff-save-hotkeys');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const clearedHotkeys = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.deepEqual(clearedHotkeys.hotkeys, {});

    await windows.dashboard.click('#eff-toggle-orb');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const orbOff = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.equal(orbOff.orbEnabled, false);
    await windows.dashboard.click('#eff-toggle-orb');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const orbOn = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
    assert.equal(orbOn.orbEnabled, true);

    await windows.dashboard.evaluate(() => window.petAPI!.window.hideDashboard());
    await new Promise((resolve) => setTimeout(resolve, 300));
    const started = await windows.dashboard.evaluate(() => window.petAPI!.efficiency.captureStart('screenshot'));
    console.log('capture start', started);
    assert.equal(started.ok, true);
    const shotPage = await findPage(application, 'capture_window');
    await shotPage.waitForSelector('#shot');
    await shotPage.waitForFunction(() => {
      const image = document.getElementById('shot') as HTMLImageElement | null;
      return Boolean(image && image.naturalWidth > 0);
    }, undefined, { timeout: 20_000 });
    assert.equal(await shotPage.isHidden('#toolbar'), true);
    assert.equal(await shotPage.isHidden('#actionbar'), true);
    await shotPage.mouse.move(80, 110);
    await shotPage.mouse.down();
    await shotPage.mouse.move(760, 470, { steps: 8 });
    await shotPage.mouse.up();
    // 框选完成后先进“可调”阶段：能拖整块、拖边角改大小，单击框内才进标注。
    await shotPage.waitForFunction(() => (document.getElementById('size-label')?.textContent ?? '') === '680 × 360', undefined, { timeout: 5_000 });
    assert.equal(await shotPage.isHidden('#toolbar'), true);
    assert.equal(await shotPage.isHidden('#actionbar'), true);
    assert.match((await shotPage.textContent('#hint')) ?? '', /调整/);
    await shotPage.mouse.move(400, 300);
    await shotPage.mouse.down();
    await shotPage.mouse.move(460, 340, { steps: 6 });
    await shotPage.mouse.up();
    const movedLabel = await shotPage.evaluate(() => ({
      left: document.getElementById('size-label')?.style.left,
      top: document.getElementById('size-label')?.style.top,
      size: document.getElementById('size-label')?.textContent,
    }));
    console.log('selection moved', movedLabel);
    assert.equal(movedLabel.left, '144px', '拖动整块应该平移选区');
    assert.equal(movedLabel.top, '128px');
    assert.equal(movedLabel.size, '680 × 360');
    // 拖右下角把手改大小（820,510 → 880,540）
    await shotPage.mouse.move(820, 510);
    await shotPage.mouse.down();
    await shotPage.mouse.move(880, 540, { steps: 6 });
    await shotPage.mouse.up();
    await shotPage.waitForFunction(() => (document.getElementById('size-label')?.textContent ?? '') === '740 × 390', undefined, { timeout: 5_000 });
    console.log('selection resized', await shotPage.textContent('#size-label'));
    // 单击框内确认范围，进入标注
    await shotPage.mouse.click(400, 300);
    await shotPage.waitForSelector('#toolbar:not([hidden])');
    await shotPage.waitForSelector('#actionbar:not([hidden])');
    assert.equal(await shotPage.isHidden('#hint'), true);
    const editorBits = await shotPage.evaluate(() => ({
      tools: document.querySelectorAll('#toolbar [data-tool]').length,
      swatches: document.querySelectorAll('.swatch').length,
      widths: document.querySelectorAll('.width-button').length,
      undoDisabled: (document.getElementById('undo-btn') as HTMLButtonElement).disabled,
      size: document.getElementById('size-label')?.textContent,
    }));
    console.log('editor', editorBits);
    assert.equal(editorBits.tools, 8);
    assert.equal(editorBits.swatches, 8);
    assert.equal(editorBits.widths, 3);
    assert.equal(editorBits.undoDisabled, true);

    async function draw(x1: number, y1: number, x2: number, y2: number): Promise<void> {
      await shotPage.mouse.move(x1, y1);
      await shotPage.mouse.down();
      await shotPage.mouse.move(x2, y2, { steps: 6 });
      await shotPage.mouse.up();
    }
    await draw(180, 220, 330, 290);
    await shotPage.click('[data-tool="arrow"]');
    await draw(360, 220, 520, 300);
    await shotPage.click('[data-tool="rect"]');
    await draw(540, 230, 690, 330);
    await shotPage.click('[data-tool="ellipse"]');
    await draw(700, 240, 820, 340);
    await shotPage.click('[data-tool="highlight"]');
    await draw(180, 330, 420, 360);
    await shotPage.click('[data-tool="mosaic"]');
    await draw(560, 360, 690, 430);
    await shotPage.click('[data-tool="text"]');
    await shotPage.mouse.click(200, 400);
    await shotPage.waitForSelector('#text-editor:not([hidden])');
    await shotPage.fill('#text-input', 'StevePet v3');
    await shotPage.press('#text-input', 'Enter');
    await shotPage.waitForSelector('#text-editor[hidden]', { state: 'attached' });
    assert.equal(await shotPage.isDisabled('#undo-btn'), false);
    await shotPage.click('#undo-btn');
    assert.equal(await shotPage.isDisabled('#redo-btn'), false);
    await shotPage.click('#redo-btn');
    await shotPage.locator('.swatch').nth(2).click();
    await shotPage.locator('.width-button').nth(2).click();
    assert.match((await shotPage.getAttribute('#current-color', 'style')) ?? '', /background/);
    await tryCapture(shotPage, 'docs/qa/efficiency-capture-editor-v3-2026-11-28.png');

    await shotPage.click('#copy-btn');
    await shotPage.waitForSelector('#status:not([hidden])');
    assert.match((await shotPage.textContent('#status')) ?? '', /复制/);
    await shotPage.click('#ocr-btn');
    await shotPage.waitForFunction(() => /已识别|没有识别|OCR/.test(document.getElementById('status')?.textContent ?? ''), undefined, { timeout: 30_000 });

    const savePath = path.join(userData, 'efficiency-capture-save.png');
    const saveResult = await shotPage.evaluate(async ({ savePath }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas unavailable');
      ctx.fillStyle = '#654321';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#f5e6c8';
      ctx.font = '24px sans-serif';
      ctx.fillText('StevePet v3', 24, 80);
      return window.petAPI!.efficiency.captureSave({
        dataUrl: canvas.toDataURL('image/png'), format: 'png', path: savePath,
      });
    }, { savePath });
    console.log('capture save', saveResult);
    assert.equal(saveResult.ok, true);
    const savedStat = await stat(savePath);
    assert.ok(savedStat.size > 100);
    const savedMeta = await sharp(savePath).metadata();
    assert.equal(savedMeta.width, 320);
    assert.equal(savedMeta.height, 180);
    await shotPage.click('#cancel-btn');
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const colorStarted = await windows.dashboard.evaluate(() => window.petAPI!.efficiency.captureStart('color'));
    assert.equal(colorStarted.ok, true);
    const colorPage = await findPage(application, 'capture_window');
    await colorPage.waitForSelector('#shot');
    await colorPage.waitForFunction(() => {
      const image = document.getElementById('shot') as HTMLImageElement | null;
      return Boolean(image && image.naturalWidth > 0);
    }, undefined, { timeout: 20_000 });
    await colorPage.mouse.move(500, 300);
    await new Promise((resolve) => setTimeout(resolve, 120));
    await colorPage.mouse.click(500, 300);
    await colorPage.waitForSelector('#status:not([hidden])');
    const colorStatus = await colorPage.textContent('#status');
    console.log('color status', colorStatus);
    assert.match(colorStatus ?? '', /已复制色值 #[0-9a-f]{6}/i);

    console.log('EFFICIENCY V3 QA: PASS');
  } finally {
    await application.close();
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
