import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, shell, Tray, type IpcMainInvokeEvent } from 'electron';
import { copyFile, lstat, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import specData from '../pet-spec.json';
import type {
  ActionResult,
  CursorDrop,
  DesktopMaskPayload,
  EquipmentSnapshot,
  InteractionResult,
  InventorySnapshot,
  ItemDestroyResult,
  ItemDropResult,
  PetInteractionEvent,
  PetNotice,
  PetProfile,
  PetReaction,
  PetSpec,
  PetStats,
  PetActionId,
  Reminder,
  ReminderCard,
  ReminderPrefs,
  CompanionTask,
  RendererRole,
  RuntimeFailureReport,
  RuntimeReadyReport,
  Settings,
  SlotRef,
  StateActivity,
  SurvivalSnapshot,
  TypingStatus,
  WorldEvent,
  WorldMenuItem,
  WorldMenuPayload,
  WorldSelection,
  WorldSnapshot,
} from './shared/contracts';
import {
  assertInteractionId, assertItemStack, assertProfileInput, assertReminderInput, assertRuntimeFailureReport,
  assertRuntimeReadyReport, assertSettingsPatch, assertSlotRef, assertStringArray,
} from './shared/contracts';
import { draggedBounds, snapBounds, type Point, type Rect } from './main/drag';
import { WindowsBridge } from './main/windows-bridge';
import {
  describeSitMiss, fallTargetY, followBounds, pickSitTarget, sitTopY, shouldDropSit, type SitSession,
} from './main/window-sit';
import { JsonLogger } from './main/logger';
import { atomicWriteJson, uniqueDestination } from './main/persistence';
import { TypingListener } from './main/typing-listener';
import { localDateKey, parsePersistedStats, parseReminders, parseSettings, type PersistedStats } from './main/data-validation';
import { readValidatedJson } from './main/persistence';
import { SIGNAL_PREFIX, SignalWatcher, signalDir } from './main/signals';
import { noticeFromSignal, parseNotices } from './main/notices';
import {
  DEFAULT_REMINDER_PREFS,
  createCustomCard,
  createFocusCard,
  dedupeHit,
  dueCards,
  isDue,
  isQuietAt,
  mergeReminderPrefs,
  migrateLegacyReminders,
  parseCards,
  parseReminderPrefs,
  quietEndAt,
  reviveCard,
  snoozeCard,
} from './main/reminder-center';
import { InventoryStore, inventoryFilePath } from './main/inventory';
import { SurvivalEngine, survivalFilePath } from './main/survival';
import {
  WorldEngine,
  worldFilePath,
  CELL_SIZE,
  PLACEMENT_COLUMNS,
  PLACEMENT_ROWS,
} from './main/world';
import { CompanionStore, companionFilePath, taskProgress } from './main/companion';
import { petMaxHealth } from './shared/pet-stats';
import { planFeed } from './shared/pet-feeding';
import { ITEM_CATALOG, BLOCK_BY_ID, type ItemStack, type ObjectLayer, type ToolKind, type WorldObject } from './shared/mc-catalog';
import { workSpecForBlock, type WorkSpec } from './main/work-blocks';
import { seedCrop } from './main/farming';
import trayIconPath from './assets/tray/tray-icon.png';

const spec = specData as PetSpec;
type Role = RendererRole;
let petWindow: BrowserWindow | undefined;
let reminderWindow: BrowserWindow | undefined;
let dashboardWindow: BrowserWindow | undefined;
let worldWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let inventory: InventoryStore | undefined;
let survival: SurvivalEngine | undefined;
let worldEngine: WorldEngine | undefined;
let companion: CompanionStore | undefined;
let signalWatcher: SignalWatcher | undefined;
let logger: JsonLogger | undefined;
let settings: Settings;
let reminders: Reminder[] = [];
let notices: PetNotice[] = [];
/** 提醒卡队列（自定义提醒 / 专注完成）；外部信号仍走 notices，在渲染层合并成同一叠卡片。 */
let cards: ReminderCard[] = [];
let reminderPrefs: ReminderPrefs = DEFAULT_REMINDER_PREFS;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
let profile: PetProfile = {
  displayName: spec.character.displayName,
  title: '方块世界居民',
  personality: [...spec.character.personality],
};
let stats: PersistedStats;
let sessionStartedAt = Date.now();
let typingStatus: TypingStatus = { enabled: false, reason: 'not-started' };
let isQuitting = false;
let dragSession: { bounds: Rect; cursor: Point } | undefined;
let dashboardDragSession: { bounds: Rect; cursor: Point } | undefined;
let runtimeRendererReport: RuntimeReadyReport | undefined;
const runtimeReadyRenderers = new Set<Role>();
let runtimeWindowReady = false;
let runtimeCommitted = false;
let fatalExitStarted = false;
let quitPersisting = false;
let worldBounds: Rect = { x: 0, y: 0, width: 1920, height: 1080 };
let worldHovered = false;
/** 别的软件窗口的几何信息；不可用时整块"坐窗口/桌面层裁切/置底"功能降级。 */
const windowBridge = new WindowsBridge();
let bridgeReady = false;
let desktopMaskSignature = '';
/** 史蒂夫正坐在某条窗口上沿时记住它是谁。 */
let sitSession: SitSession | undefined;
/** 坐着跟别人窗口拖动时需要跟手：窗口桥采样从 250ms 提到 60ms，跳下来再降回去。 */
const SIT_FOLLOW_RATE_MS = 40;
const IDLE_FOLLOW_RATE_MS = 250;
/** 坐窗口的补间循环：16ms 一帧、每帧逼近目标点 55%，把 16Hz 的采样拉开成连续的。 */
const SIT_FOLLOW_INTERVAL_MS = 16;
const SIT_FOLLOW_EASE = 0.55;
let sitFollowTimer: ReturnType<typeof setInterval> | undefined;
let sitFollowTarget: { x: number; y: number } | undefined;
let sitFollowFrame = 0;
let dropAnimating = false;
let worldMenuOpen = false;
const worldMenuActions = new Map<string, () => void | Promise<void>>();
const worldMenuTargets = new Map<string, string>();
let worldMenuTarget: string | undefined;
let approachToken = 0;
let sleepingBedId: string | null = null;
let sleepingRestoreBounds: Rect | null = null;
let precisionCell: { col: number; row: number } | undefined;
let activeWork: { id: string; spec: WorkSpec } | undefined;
let lastSelectionKey = '';
let dashboardEverShown = false;
let worldTimer: ReturnType<typeof setInterval> | undefined;
let survivalTimer: ReturnType<typeof setInterval> | undefined;
let maskTimer: ReturnType<typeof setInterval> | undefined;
const roles = new Map<number, Role>();
const reminderTimers = new Map<string, ReturnType<typeof setTimeout>>();
const cardTimers = new Map<string, ReturnType<typeof setTimeout>>();
const typingListener = new TypingListener();
const expectedRuntimeAssets = new Set([spec.character.coreAsset, ...spec.states.flatMap((state) => state.frames)]);
const runtimeReadyFile = path.join(process.cwd(), '.build', 'runtime-ready.json');
const runtimeFailureFile = path.join(process.cwd(), '.build', 'runtime-failed.json');
const runtimeEvidenceEnabled = !app.isPackaged || process.env.PET_PREVIEW_MODE === '1';
const e2eMode = process.env.PET_E2E === '1';

if (process.env.PET_E2E_USER_DATA) app.setPath('userData', path.resolve(process.env.PET_E2E_USER_DATA));

const defaultSettings: Settings = {
  edgeSnap: spec.features.edgeSnap,
  alwaysOnTop: true,
  typingReaction: spec.features.typingReaction,
  clickThrough: false,
  petScale: spec.experience.petSizing.defaultScale,
  precisionPlacement: false,
  showPlacementGrid: true,
};
// 原版交互距离 4.5 格，正好覆盖 9×5 放置范围最远的角（4.47 格）。
const WORK_REACH = 1.6;

const defaultStats: PersistedStats = {
  affection: 0,
  mood: 80,
  todayInteractions: 0,
  totalCompanionMs: 0,
  lastInteractionDate: localDateKey(),
};

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (process.env.PET_E2E === '1') {
  (globalThis as typeof globalThis & {
    __PET_E2E__?: {
      snapshot: () => {
        tray: boolean;
        roles: Array<{ role: Role; visible: boolean; destroyed: boolean }>;
        quitting: boolean;
      };
      quit: () => void;
    };
  }).__PET_E2E__ = {
    snapshot: () => ({
      tray: Boolean(tray && !tray.isDestroyed()),
      roles: ([
        ['pet', petWindow],
        ['reminder', reminderWindow],
        ['dashboard', dashboardWindow],
        ['world', worldWindow],
      ] as const).map(([role, window]) => ({
        role,
        visible: Boolean(window?.isVisible()),
        destroyed: Boolean(window?.isDestroyed()),
      })),
      quitting: isQuitting,
    }),
    quit: () => requestQuit(),
  };
}

function userFile(name: string): string { return path.join(app.getPath('userData'), name); }
function filePocket(): string { return path.join(app.getPath('documents'), spec.app.name); }
function stateForTrigger(trigger: string) { return spec.states.find((state) => state.triggers.includes(trigger)); }
function currentName(): string { return profile.displayName || spec.character.displayName; }
function currentTitle(): string { return profile.title || '方块世界居民'; }

async function persistProfile(): Promise<void> { await atomicWriteJson(userFile('profile.json'), profile); }

function broadcastProfile(): void {
  for (const window of [petWindow, reminderWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('profile:changed', profile);
  }
  dashboardWindow?.setTitle(`${currentName()}的小屋`);
}

async function verifySourceAssetGate(): Promise<void> {
  if (app.isPackaged) return;
  const reportPath = path.join(process.cwd(), 'qa', 'assets-report.json');
  const report = JSON.parse(await readFile(reportPath, 'utf8')) as {
    passed?: boolean;
    scope?: string;
    assets?: Array<{ frame?: string; ok?: boolean; fileSha256?: string }>;
  };
  if (report.passed !== true || (report.scope ?? 'all') !== 'all') {
    throw new Error('Source preview requires a complete passing qa/assets-report.json');
  }
  const records = new Map((report.assets ?? []).map((record) => [record.frame, record]));
  for (const relative of expectedRuntimeAssets) {
    const record = records.get(relative);
    if (!record?.ok || !record.fileSha256) throw new Error(`Source preview has no passing QA record for ${relative}`);
    const bytes = await readFile(path.join(process.cwd(), 'src', 'assets', 'pet', relative));
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== record.fileSha256) throw new Error('Source preview asset changed after QA');
  }
}

async function writeRuntimeFile(file: string, value: unknown): Promise<void> {
  if (runtimeEvidenceEnabled) await atomicWriteJson(file, value);
}

async function commitRuntimeReady(): Promise<void> {
  if (
    runtimeCommitted
    || !runtimeWindowReady
    || !runtimeRendererReport
    || runtimeReadyRenderers.size !== 4
    || !petWindow
    || petWindow.isDestroyed()
  ) return;
  const report = {
    ...runtimeRendererReport,
    status: 'ready',
    expectedAssetCount: expectedRuntimeAssets.size,
    windowCount: [petWindow, dashboardWindow, reminderWindow, worldWindow].filter((item) => item && !item.isDestroyed()).length,
    blockLayers: worldEngine?.count() ?? 0,
    petVisible: petWindow.isVisible(),
    ipcReady: true,
    renderers: {
      pet: runtimeReadyRenderers.has('pet'),
      dashboard: runtimeReadyRenderers.has('dashboard'),
      reminder: runtimeReadyRenderers.has('reminder'),
      world: runtimeReadyRenderers.has('world'),
    },
    appName: spec.app.name,
    version: spec.app.version,
    timestamp: new Date().toISOString(),
  };
  if (report.windowCount !== 4 || !report.petVisible) throw new Error(`Runtime window gate failed: windows=${report.windowCount}, visible=${report.petVisible}`);
  await logger?.write('info', 'runtime-ready', report);
  await writeRuntimeFile(runtimeReadyFile, report);
  runtimeCommitted = true;
}

async function fatalExit(event: string, error: unknown, details: Record<string, unknown> = {}): Promise<void> {
  if (fatalExitStarted) return;
  fatalExitStarted = true;
  const message = error instanceof Error ? error.message : String(error);
  const report = { status: 'failed', event, message, ...details, timestamp: new Date().toISOString() };
  console.error(event, error);
  try { await writeRuntimeFile(runtimeFailureFile, report); }
  catch (fileError) { console.error('runtime-failure-file-write-failed', fileError); }
  try { await logger?.write('error', event, { message, ...details }); }
  catch (logError) { console.error('structured-log-write-failed', logError); }
  app.exit(1);
}

function assertSender(event: IpcMainInvokeEvent, allowed: Role[]): Role {
  const role = roles.get(event.sender.id);
  if (!role || !allowed.includes(role) || event.senderFrame !== event.sender.mainFrame) throw new Error('Unauthorized IPC sender');
  return role;
}

function registerWindow(window: BrowserWindow, role: Role): BrowserWindow {
  const webContentsId = window.webContents.id;
  roles.set(webContentsId, role);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.webContents.on('did-fail-load', (_event, code, description) => {
    void fatalExit(`${role}-window-load-failed`, new Error(description), { code, role });
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    if (isQuitting || details.reason === 'clean-exit' || details.reason === 'killed') {
      void logger?.write('warn', `${role}-renderer-stopped`, { role, reason: details.reason, exitCode: details.exitCode });
      return;
    }
    if (['crashed', 'oom', 'integrity-failure'].includes(details.reason)) {
      void fatalExit(`${role}-renderer-gone`, new Error(details.reason), { role, exitCode: details.exitCode });
      return;
    }
    void logger?.write('warn', `${role}-renderer-gone`, { role, reason: details.reason, exitCode: details.exitCode });
  });
  window.webContents.on('console-message', (details, level, legacyMessage) => {
    const message = details.message || legacyMessage;
    const currentLevel = details.level === 'error' ? 3 : level;
    const fatalMessage = /Content Security Policy|unsafe-eval|Refused to evaluate|Uncaught|Unhandled/i.test(message);
    if (fatalMessage || (!runtimeCommitted && currentLevel >= 3)) {
      void fatalExit(`${role}-renderer-console-error`, new Error(message), { role });
    } else if (currentLevel >= 3) {
      void logger?.write('error', `${role}-renderer-console-error`, { role, message: message.slice(0, 2000) });
    }
  });
  window.on('closed', () => roles.delete(webContentsId));
  return window;
}

function secureWindow(options: Electron.BrowserWindowConstructorOptions, role: Role, preload: string): BrowserWindow {
  return registerWindow(new BrowserWindow({
    ...options,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      // 桌宠窗口常年不聚焦；不禁用后台节流会让水纹/人物动画掉到 1fps。
      backgroundThrottling: false,
    },
  }), role);
}

function petSize(): number { return Math.round(spec.experience.petSizing.baseWindowPx * settings.petScale); }

function applyWorldMouse(): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  const interactive = worldMenuOpen || (!settings.clickThrough && worldHovered);
  worldWindow.setIgnoreMouseEvents(!interactive, { forward: true });
}

/** 把"鼠标穿透"状态推给世界层：猫狗和史蒂夫吃同一份设置，生成/切换后都要同步。 */
function broadcastClickThrough(): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  worldWindow.webContents.send('settings:click-through', settings.clickThrough);
}

function applyPetSettings(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const size = petSize();
  const bounds = petWindow.getBounds();
  // Windows 上 resizable=false 会带最小/最大约束；先放开，再设置目标尺寸，最后恢复。
  petWindow.setResizable(true);
  petWindow.setMinimumSize(64, 64);
  petWindow.setMaximumSize(4000, 4000);
  petWindow.setBounds({
    x: bounds.x + Math.round((bounds.width - size) / 2),
    y: bounds.y + (bounds.height - size),
    width: size,
    height: size,
  }, false);
  petWindow.setResizable(false);
  petWindow.setAlwaysOnTop(settings.alwaysOnTop, 'floating');
  petWindow.setIgnoreMouseEvents(settings.clickThrough, { forward: true });
  if (settings.clickThrough) closeWorldMenu();
  applyWorldMouse();
  broadcastClickThrough();
  petWindow.moveTop();
  // moveTop() 会把窗口抬到最上面；切到"只在桌面"时必须在它之后再把窗口压回底层。
  applyPetZOrder();
  if (!settings.alwaysOnTop && sitSession) void dropFromWindow('layer-change');
}

/** 史蒂夫窗口的原生句柄（十六进制），窗口桥用它调 z 序。 */
function petHwndHex(): string | undefined {
  if (!petWindow || petWindow.isDestroyed()) return undefined;
  const handle = petWindow.getNativeWindowHandle();
  if (handle.length >= 8) return handle.readBigUInt64LE(0).toString(16);
  if (handle.length >= 4) return handle.readUInt32LE(0).toString(16);
  return undefined;
}

/** 置顶 → TOPMOST；只在桌面 → 压到 z 序最底层（窗口桥每秒重申一次，防止被别的窗口顶上来）。 */
function applyPetZOrder(): void {
  const hwnd = petHwndHex();
  if (!hwnd) return;
  windowBridge.setZ(hwnd, settings.alwaysOnTop ? 'top' : 'bottom');
}

function petWorkArea(): Rect {
  const bounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : undefined;
  if (!bounds) return { ...worldBounds };
  return { ...screen.getDisplayMatching(bounds).workArea };
}

/** 世界层要裁掉的矩形：别的软件窗口 + 我们自己的小屋/提醒窗（方块不该压在小屋上）。 */
function desktopMaskRects(): Array<{ x: number; y: number; w: number; h: number }> {
  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  // E2E 里所有窗口都是 opacity 0 的隐形窗，遮罩没有意义，反而会让"点得到猫狗"的断言随机失败。
  if (e2eMode) return rects;
  if (bridgeReady) {
    for (const win of windowBridge.list) {
      if (win.x + win.w <= worldBounds.x || win.x >= worldBounds.x + worldBounds.width) continue;
      if (win.y + win.h <= worldBounds.y || win.y >= worldBounds.y + worldBounds.height) continue;
      rects.push({ x: win.x, y: win.y, w: win.w, h: win.h });
    }
  }
  for (const window of [dashboardWindow, reminderWindow]) {
    if (!window || window.isDestroyed() || !window.isVisible()) continue;
    const bounds = window.getBounds();
    rects.push({ x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height });
  }
  return rects;
}

function broadcastDesktopMask(force = false): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  const payload = { rects: desktopMaskRects(), available: bridgeReady };
  const signature = JSON.stringify(payload);
  if (!force && signature === desktopMaskSignature) return;
  const changed = signature !== desktopMaskSignature;
  desktopMaskSignature = signature;
  worldWindow.webContents.send('world:desktop-mask', payload);
  // 只在矩形真的变了才记一行（强制重发不算），排查"遮罩把离得远的物体也擦了"时用。
  if (changed && process.env.STEVEPET_TRACE_MASK) {
    void logger?.write('info', 'desktop-mask', { rects: payload.rects, worldBounds, available: payload.available });
  }
}

function startWindowBridge(): void {
  windowBridge.on('windows', () => {
    if (!bridgeReady) {
      bridgeReady = true;
      applyPetZOrder();
    }
    broadcastDesktopMask();
    followSitWindow();
  });
  windowBridge.on('unavailable', (error: unknown) => {
    if (bridgeReady) {
      bridgeReady = false;
      if (sitSession) void dropFromWindow('bridge-lost');
    }
    broadcastDesktopMask();
    void logger?.write('warn', 'window-bridge-unavailable', {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  windowBridge.start(process.pid);
}

/** 拖拽松手时，脚底正好落在某个窗口上沿附近就坐上去。 */
function trySitOnWindow(): boolean {
  if (!petWindow || petWindow.isDestroyed()) return false;
  if (!bridgeReady || !settings.alwaysOnTop || dragSession || dropAnimating) return false;
  const bounds = petWindow.getBounds();
  const workArea = petWorkArea();
  const target = pickSitTarget(bounds, bounds.width, workArea, windowBridge.list);
  if (!target) return false;
  const minX = target.left + 6;
  const maxX = target.right - bounds.width - 6;
  const x = maxX >= minX ? Math.min(Math.max(bounds.x, minX), maxX) : bounds.x;
  const next = {
    x: Math.round(x),
    y: sitTopY(target.edgeY, bounds.width, workArea),
    width: bounds.width,
    height: bounds.height,
  };
  petWindow.setBounds(next, false);
  sitSession = { hwnd: target.hwnd, edgeY: target.edgeY, offsetX: next.x - target.left };
  approachToken += 1;
  // 坐下了：窗口桥提频，拖动窗口时史蒂夫跟着走才不卡。
  windowBridge.setRate(SIT_FOLLOW_RATE_MS);
  sitFollowTarget = { x: next.x, y: next.y };
  setSitFollowActive(true);
  sendActivity({ kind: 'action', stateId: 'idle', visual: 'sit_edge', durationMs: 0 });
  syncWorldSelection(next);
  void logger?.write('info', 'sit-on-window', { hwnd: target.hwnd });
  return true;
}

/** 坐着的窗口被挪动/缩放时记下目标点；真正挪窗口交给 60fps 的补间循环。 */
function followSitWindow(): void {
  if (!sitSession || !petWindow || petWindow.isDestroyed() || dragSession || dropAnimating) return;
  const session = sitSession;
  const win = windowBridge.list.find((item) => item.hwnd === session.hwnd);
  const bounds = petWindow.getBounds();
  const workArea = petWorkArea();
  if (shouldDropSit(win, workArea)) {
    void dropFromWindow(win ? 'window-fullscreen' : 'window-gone');
    return;
  }
  sitFollowTarget = followBounds(session, win!, bounds.height, workArea);
}

/**
 * 补间循环：窗口桥 16Hz 给的坐标是离散的，直接 setBounds 就是一格一格跳；
 * 这里每 16ms 按目标点逼近一小步，拖窗口时看着才是连续跟手。
 */
function tickSitFollowFrame(): void {
  if (!sitSession || !sitFollowTarget || !petWindow || petWindow.isDestroyed()) return;
  if (dragSession || dropAnimating) return;
  const bounds = petWindow.getBounds();
  const dx = sitFollowTarget.x - bounds.x;
  const dy = sitFollowTarget.y - bounds.y;
  if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return;
  const x = Math.abs(dx) <= 2 ? sitFollowTarget.x : bounds.x + Math.round(dx * SIT_FOLLOW_EASE);
  const y = Math.abs(dy) <= 2 ? sitFollowTarget.y : bounds.y + Math.round(dy * SIT_FOLLOW_EASE);
  petWindow.setBounds({ x, y, width: bounds.width, height: bounds.height }, false);
  sitFollowFrame += 1;
  // 世界层选中框不用每帧刷，10 帧一次足够，省得拖窗口时挤主线程。
  if (sitFollowFrame % 10 === 0) syncWorldSelection(petWindow.getBounds());
}

/** 开关补间循环（坐下开、跳下/拎起来关），避免平时白跑 60fps 定时器。 */
function setSitFollowActive(active: boolean): void {
  if (active) {
    if (!sitFollowTimer) sitFollowTimer = setInterval(tickSitFollowFrame, SIT_FOLLOW_INTERVAL_MS);
    return;
  }
  if (sitFollowTimer) { clearInterval(sitFollowTimer); sitFollowTimer = undefined; }
  sitFollowTarget = undefined;
}

/** 从窗口上沿跳下来：落到工作区底部，保证整只都露在屏幕里。 */
async function dropFromWindow(reason: string): Promise<void> {
  if (!sitSession) return;
  sitSession = undefined;
  windowBridge.setRate(IDLE_FOLLOW_RATE_MS);
  setSitFollowActive(false);
  if (!petWindow || petWindow.isDestroyed() || dropAnimating) return;
  const start = petWindow.getBounds();
  const targetY = fallTargetY(petWorkArea(), start.height);
  const distance = targetY - start.y;
  if (distance <= 4) return;
  dropAnimating = true;
  const duration = Math.min(1000, Math.max(380, Math.round(Math.sqrt((2 * distance) / 1800) * 1000)));
  sendActivity({ kind: 'action', stateId: 'idle', visual: 'fall', durationMs: duration });
  await new Promise<void>((resolve) => {
    const startedAt = Date.now();
    const step = (): void => {
      if (!petWindow || petWindow.isDestroyed()) { resolve(); return; }
      const t = Math.min(1, (Date.now() - startedAt) / duration);
      petWindow.setBounds({
        x: start.x,
        y: Math.round(start.y + distance * t * t),
        width: start.width,
        height: start.height,
      }, false);
      if (t >= 1) { resolve(); return; }
      setTimeout(step, 20);
    };
    step();
  });
  dropAnimating = false;
  if (!petWindow || petWindow.isDestroyed()) return;
  const landed = { x: start.x, y: targetY, width: start.width, height: start.height };
  petWindow.setBounds(landed, false);
  syncWorldSelection(landed);
  sendActivity({ kind: 'action', stateId: 'idle', visual: 'land', durationMs: 420 });
  void logger?.write('info', 'drop-from-window', { reason });
}

/** 拖动他、或者要去够别处的方块时，先取消"坐在窗口上"的状态。 */
function cancelSit(): void {
  if (!sitSession) return;
  sitSession = undefined;
  windowBridge.setRate(IDLE_FOLLOW_RATE_MS);
  setSitFollowActive(false);
}

function positionAbovePet(window: BrowserWindow): void {
  if (!petWindow) return;
  const petBounds = petWindow.getBounds();
  const target = window.getBounds();
  const workArea = screen.getDisplayMatching(petBounds).workArea;
  const x = Math.min(workArea.x + workArea.width - target.width, Math.max(workArea.x, petBounds.x + Math.round((petBounds.width - target.width) / 2)));
  const preferredY = petBounds.y - target.height - 12;
  const y = preferredY >= workArea.y ? preferredY : Math.min(workArea.y + workArea.height - target.height, petBounds.y + petBounds.height + 12);
  window.setPosition(x, y, false);
}

function createWindows(): void {
  const size = petSize();
  const primary = screen.getPrimaryDisplay();
  worldBounds = { ...primary.workArea };
  worldWindow = secureWindow({
    x: worldBounds.x,
    y: worldBounds.y,
    width: worldBounds.width,
    height: worldBounds.height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    focusable: true,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    opacity: e2eMode ? 0 : 1,
  }, 'world', WORLD_WINDOW_PRELOAD_WEBPACK_ENTRY);
  worldWindow.setIgnoreMouseEvents(true, { forward: true });
  worldWindow.setAlwaysOnTop(true, 'floating');
  void worldWindow.loadURL(WORLD_WINDOW_WEBPACK_ENTRY);
  // 世界窗口的渲染层要一上来就知道穿透状态（默认是开着穿透的）。
  worldWindow.webContents.on('did-finish-load', () => { broadcastClickThrough(); broadcastDesktopMask(); });
  worldWindow.once('ready-to-show', () => {
    if (!worldWindow || worldWindow.isDestroyed()) return;
    if (e2eMode) worldWindow.showInactive();
    else worldWindow.showInactive();
    applyWorldMouse();
    petWindow?.moveTop();
  });
  worldWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    worldWindow?.showInactive();
  });

  petWindow = secureWindow({
    width: size,
    height: size,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    show: false,
    alwaysOnTop: settings.alwaysOnTop,
    skipTaskbar: true,
    hasShadow: false,
    opacity: e2eMode ? 0 : 1,
  }, 'pet', PET_WINDOW_PRELOAD_WEBPACK_ENTRY);
  petWindow.setBackgroundColor('#00000000');
  void petWindow.loadURL(PET_WINDOW_WEBPACK_ENTRY);
  petWindow.once('ready-to-show', () => {
    applyPetSettings();
    petWindow?.center();
    petWindow?.moveTop();
    if (e2eMode) petWindow?.showInactive();
    else petWindow?.show();
    petWindow?.setBackgroundColor('#00000000');
    runtimeWindowReady = Boolean(petWindow?.isVisible());
    void commitRuntimeReady().catch((error) => fatalExit('runtime-ready-failed', error));
  });

  reminderWindow = secureWindow({
    width: 400,
    height: 430,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: true,
    opacity: e2eMode ? 0 : 1,
  }, 'reminder', REMINDER_WINDOW_PRELOAD_WEBPACK_ENTRY);
  void reminderWindow.loadURL(REMINDER_WINDOW_WEBPACK_ENTRY);
  reminderWindow.on('close', (event) => {
    if (!isQuitting) { event.preventDefault(); reminderWindow?.hide(); }
  });

  dashboardWindow = secureWindow({
    width: 720,
    height: 800,
    minWidth: 640,
    minHeight: 700,
    frame: false,
    // 不透明深色底 + ready-to-show 屏幕外预热：小屋内容本身就是深色木纹，
    // 这样 Chromium 首次 show() 的白色空 surface 不会闪到桌面上。
    transparent: false,
    backgroundColor: '#1b130c',
    show: false,
    resizable: true,
    hasShadow: true,
    title: `${currentName()}的小屋`,
    opacity: e2eMode ? 0 : 1,
  }, 'dashboard', DASHBOARD_WINDOW_PRELOAD_WEBPACK_ENTRY);
  void dashboardWindow.loadURL(DASHBOARD_WINDOW_WEBPACK_ENTRY);
  // 先把小屋在屏幕外完成一次真实映射/合成，再隐藏。这样用户第一次打开时
  // 不会看到 Chromium 首次 show() 时的白色空 surface。
  dashboardWindow.once('ready-to-show', () => {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
    dashboardWindow.setOpacity(0);
    dashboardWindow.setPosition(-10000, -10000);
    dashboardWindow.showInactive();
    setTimeout(() => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      dashboardWindow.hide();
      dashboardWindow.setOpacity(1);
    }, 650);
  });
  dashboardWindow.on('close', (event) => {
    if (!isQuitting) { event.preventDefault(); dashboardWindow?.hide(); }
  });
}

function publicStats(): PetStats {
  const liveMs = stats.totalCompanionMs + Math.max(0, Date.now() - sessionStartedAt);
  return {
    affection: stats.affection,
    mood: stats.mood,
    todayInteractions: stats.todayInteractions,
    companionMinutes: Math.floor(liveMs / 60_000),
    lastInteractionDate: stats.lastInteractionDate,
  };
}

function normalizeStatsDay(): void {
  const today = localDateKey();
  if (stats.lastInteractionDate !== today) {
    stats.todayInteractions = 0;
    stats.lastInteractionDate = today;
  }
}

async function persistStats(): Promise<void> {
  stats.totalCompanionMs += Math.max(0, Date.now() - sessionStartedAt);
  sessionStartedAt = Date.now();
  await atomicWriteJson(userFile('pet-stats.json'), stats);
}

function requestQuit(): void {
  if (quitPersisting) return;
  quitPersisting = true;
  isQuitting = true;
  // 抱着宠物时退出：先放回世界，carried 绝不写进存档。
  worldEngine?.releaseAllCarried();
  typingListener?.stop();
  signalWatcher?.stop();
  companion?.dispose();
  windowBridge.stop();
  if (worldTimer) clearInterval(worldTimer);
  if (maskTimer) clearInterval(maskTimer);
  if (survivalTimer) clearInterval(survivalTimer);
  for (const timer of reminderTimers.values()) clearTimeout(timer);
  reminderTimers.clear();
  for (const timer of cardTimers.values()) clearTimeout(timer);
  cardTimers.clear();
  if (quietTimer) clearTimeout(quietTimer);
  quietTimer = undefined;
  // 兜底：统计落盘如果被文件锁或异常拖住，也必须退出，不能卡在“已关闭菜单但进程还在”。
  const forceExit = (): void => {
    try { app.exit(0); } catch { /* already exiting */ }
  };
  const guard = setTimeout(forceExit, 1400);
  if (!stats) {
    clearTimeout(guard);
    forceExit();
    return;
  }
  void persistStats()
    .catch((error) => logger?.write('error', 'persist-stats-on-quit-failed', { message: error instanceof Error ? error.message : String(error) }))
    .finally(() => {
      clearTimeout(guard);
      forceExit();
    });
}

function broadcastStats(): void {
  const value = publicStats();
  for (const window of [petWindow, reminderWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('pet:stats', value);
  }
}

function sendActivity(activity: StateActivity): void {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('state:activity', activity);
}

function sendReaction(reaction: PetReaction): void {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:reaction', reaction);
}

function sendPetInteraction(event: PetInteractionEvent): void {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:interaction', event);
}

function broadcastInventory(): void {
  if (!inventory) return;
  const snapshot = inventory.snapshot();
  const equipment = inventory.equipment();
  const armor = inventory.armorSummary();
  survival?.setArmor(armor.points, armor.toughness);
  for (const window of [petWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) {
      window.webContents.send('inventory:changed', snapshot);
      window.webContents.send('equipment:changed', equipment);
    }
  }
}

function broadcastSurvival(): void {
  if (!survival) return;
  const snapshot = survival.snapshot();
  for (const window of [petWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('survival:changed', snapshot);
  }
}

function broadcastWorld(): void {
  if (!worldEngine) return;
  const snapshot = worldEngine.snapshot();
  if (worldWindow && !worldWindow.isDestroyed()) worldWindow.webContents.send('world:state', snapshot);
}

function petBounds(): Rect | undefined {
  return petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : undefined;
}

function syncWorldSelection(bounds = petBounds()): void {
  if (!worldEngine || !bounds) return;
  const feet = worldEngine.feetCell(bounds);
  if (precisionCell && (Math.abs(precisionCell.col - feet.col) > 4 || Math.abs(precisionCell.row - feet.row) > 2)) {
    precisionCell = undefined;
  }
  const anchor = settings.precisionPlacement && precisionCell ? precisionCell : feet;
  const selection: WorldSelection = {
    centerCol: feet.col,
    centerRow: feet.row,
    anchorCol: anchor.col,
    anchorRow: anchor.row,
    columns: PLACEMENT_COLUMNS,
    rows: PLACEMENT_ROWS,
    mode: settings.precisionPlacement ? 'precision' : 'normal',
    visible: settings.showPlacementGrid,
  };
  const key = `${selection.centerCol}:${selection.centerRow}:${selection.anchorCol}:${selection.anchorRow}:${selection.mode}:${selection.visible}`;
  if (key === lastSelectionKey) return;
  lastSelectionKey = key;
  worldEngine.setSelection(selection);
}

function placementCell(bounds: Rect, explicit?: { col: number; row: number }): { col: number; row: number } {
  if (explicit) return explicit;
  if (settings.precisionPlacement && precisionCell) return precisionCell;
  return worldEngine!.feetCell(bounds);
}

function cellInPlacementRange(bounds: Rect, cell: { col: number; row: number }): boolean {
  if (!worldEngine) return false;
  return worldEngine.placementRange(bounds).some((entry) => entry.col === cell.col && entry.row === cell.row);
}

function boundsForCell(cell: { col: number; row: number }, base: Rect): Rect {
  const width = base.width;
  const height = base.height;
  const x = worldBounds.x + (cell.col + 0.5) * CELL_SIZE - width / 2;
  const y = worldBounds.y + cell.row * CELL_SIZE + CELL_SIZE - 1 - height;
  const workArea = screen.getDisplayMatching(base).workArea;
  return {
    x: Math.round(Math.min(Math.max(workArea.x, x), Math.max(workArea.x, workArea.x + workArea.width - width))),
    y: Math.round(Math.min(Math.max(workArea.y, y), Math.max(workArea.y, workArea.y + workArea.height - height))),
    width,
    height,
  };
}

/** 用缓动把桌宠窗口搬到指定格，走完后脚底格正好落在目标格。 */
async function walkPetToCell(cell: { col: number; row: number }, token: number): Promise<boolean> {
  // 坐在窗口上沿时不能直接走过去，先让他跳回桌面再迈步。
  if (sitSession) await dropFromWindow('walk');
  const window = petWindow;
  if (!window || window.isDestroyed() || token !== approachToken) return false;
  const start = window.getBounds();
  const target = boundsForCell(cell, start);
  const distance = Math.hypot(target.x - start.x, target.y - start.y);
  if (distance < 2) return true;
  const duration = Math.max(240, Math.min(900, 220 + distance * 1.8));
  sendActivity({ kind: 'action', stateId: 'walk', visual: 'walk', durationMs: duration });
  await new Promise<void>((resolve) => {
    const startedAt = Date.now();
    const step = (): void => {
      if (token !== approachToken || !petWindow || petWindow.isDestroyed()) {
        resolve();
        return;
      }
      const t = Math.min(1, (Date.now() - startedAt) / duration);
      const eased = t * t * (3 - 2 * t);
      petWindow.setBounds({
        x: Math.round(start.x + (target.x - start.x) * eased),
        y: Math.round(start.y + (target.y - start.y) * eased),
        width: start.width,
        height: start.height,
      }, false);
      if (t >= 1) {
        resolve();
        return;
      }
      setTimeout(step, 24);
    };
    step();
  });
  if (token !== approachToken || !petWindow || petWindow.isDestroyed()) return false;
  petWindow.setBounds(target, false);
  syncWorldSelection(target);
  return true;
}

async function approachWorldObject(id: string): Promise<boolean> {
  if (dragSession || !worldEngine) return false;
  const bounds = petBounds();
  if (!bounds) return false;
  if (!worldEngine.publicObjectById(id)) return false;
  if (worldEngine.isAdjacentToPet(id, bounds)) return true;
  const cells = worldEngine.approachCells(id, bounds);
  const target = cells[0];
  if (!target) {
    // 目标正好在交互范围内时，允许史蒂夫原地操作；只有真正够不着才提示被挡住。
    return worldEngine.isInInteractionRange(id, bounds);
  }
  const token = ++approachToken;
  const walked = await walkPetToCell(target, token);
  const after = petBounds();
  if (!after || !worldEngine.publicObjectById(id)) return false;
  if (walked && worldEngine.isAdjacentToPet(id, after)) return true;
  // 窗口贴边时 boundsForCell 会被工作区夹住，脚底不一定正好落在候选格；
  // 路径被挡时，只要还在 9×5 交互范围内就允许原地操作，不再误报被挡住。
  return worldEngine.isInInteractionRange(id, after);
}

function cellsAround(cell: { col: number; row: number }): Array<{ col: number; row: number }> {
  return [
    { col: cell.col - 1, row: cell.row },
    { col: cell.col + 1, row: cell.row },
    { col: cell.col, row: cell.row + 1 },
    { col: cell.col, row: cell.row - 1 },
    // 角落也能站人；四个正方向被占满时，斜角是合法的落点。
    { col: cell.col - 1, row: cell.row - 1 },
    { col: cell.col + 1, row: cell.row - 1 },
    { col: cell.col - 1, row: cell.row + 1 },
    { col: cell.col + 1, row: cell.row + 1 },
  ];
}

/** 放置/点击某个格子之前，先走到它旁边；目标格本身留给方块。 */
async function approachCell(cell: { col: number; row: number }): Promise<boolean> {
  if (dragSession || !worldEngine) return false;
  const bounds = petBounds();
  if (!bounds) return false;
  const feet = worldEngine.feetCell(bounds);
  if (feet.col === cell.col && feet.row === cell.row) return true;
  const candidates = cellsAround(cell)
    .filter((entry) => worldEngine!.canStandAtCell(entry))
    .sort((a, b) => {
      const da = Math.abs(a.col - feet.col) + Math.abs(a.row - feet.row) * 1.35;
      const db = Math.abs(b.col - feet.col) + Math.abs(b.row - feet.row) * 1.35;
      return da - db;
    });
  const target = candidates[0];
  if (!target) return false;
  const token = ++approachToken;
  if (!await walkPetToCell(target, token)) return false;
  const after = petBounds();
  if (!after) return false;
  const nextFeet = worldEngine.feetCell(after);
  return Math.abs(nextFeet.col - cell.col) <= 1 && Math.abs(nextFeet.row - cell.row) <= 1;
}

function unreachableResult(): ActionResult {
  return { ok: false, message: '史蒂夫走不过去，目标周围被挡住了' };
}

async function approachAndRun(id: string, action: () => ActionResult): Promise<ActionResult> {
  if (!worldEngine?.publicObjectById(id)) return { ok: false, message: '这个物体已经不存在了' };
  if (!await approachWorldObject(id)) return unreachableResult();
  return action();
}


function parseCell(value: unknown): { col: number; row: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const cell = value as { col?: unknown; row?: unknown };
  if (typeof cell.col !== 'number' || !Number.isInteger(cell.col) || typeof cell.row !== 'number' || !Number.isInteger(cell.row)) return undefined;
  return { col: cell.col, row: cell.row };
}

function stopActiveWork(feedback = true): void {
  if (!activeWork) return;
  const spec = activeWork.spec;
  activeWork = undefined;
  if (feedback) {
    sendActivity({ kind: 'work-stop', stateId: 'idle', visual: 'idle', durationMs: 700, feedback: spec.stopFeedback });
  }
}

function hotbarSlotFor(itemId: string | undefined): { index: number; stack: ItemStack } | undefined {
  if (!inventory) return undefined;
  const snapshot = inventory.snapshot();
  for (let index = 0; index < 9; index += 1) {
    const stack = snapshot.main[index];
    if (!stack) continue;
    if (itemId && stack.id !== itemId) continue;
    return { index, stack };
  }
  return undefined;
}

function firstFoodStack(): { index: number; stack: ItemStack } | undefined {
  if (!inventory) return undefined;
  const snapshot = inventory.snapshot();
  for (let index = 0; index < 36; index += 1) {
    const stack = snapshot.main[index];
    if (!stack) continue;
    const def = ITEM_CATALOG[stack.id];
    if (def?.kind === 'food') return { index, stack };
  }
  return undefined;
}

function firstPotionStack(): { index: number; stack: ItemStack } | undefined {
  if (!inventory) return undefined;
  const snapshot = inventory.snapshot();
  for (let index = 0; index < 36; index += 1) {
    const stack = snapshot.main[index];
    if (!stack) continue;
    if (ITEM_CATALOG[stack.id]?.kind === 'potion') return { index, stack };
  }
  return undefined;
}

function mainSlotForItem(itemId: string): { index: number; stack: ItemStack } | undefined {
  if (!inventory) return undefined;
  const snapshot = inventory.snapshot();
  for (let index = 0; index < 36; index += 1) {
    const stack = snapshot.main[index];
    if (stack?.id === itemId) return { index, stack };
  }
  return undefined;
}

function selectedToolKind(): ToolKind {
  const stack = inventory?.selectedStack();
  return (stack ? ITEM_CATALOG[stack.id]?.tool?.kind : undefined) ?? 'none';
}

function mineCore(targetId?: string): ActionResult {
  if (carriedPet()) return { ok: false, message: '怀里抱着宠物，先放下再挖' };
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const mined = targetId
    ? worldEngine.mineById(targetId, selectedToolKind())
    : worldEngine.mineNearest(bounds, selectedToolKind());
  if (!mined) return { ok: false, message: '附近没有能挖的方块，或者当前工具不对' };
  survival?.addExhaustion(0.005);
  return {
    ok: true,
    message: mined.kind === 'bed' ? '把床挖回背包了' : mined.kind === 'tnt' ? '把 TNT 挖回背包了' : `挖掉了${ITEM_CATALOG[mined.block ?? 'stone']?.name ?? '方块'}`,
  };
}

async function mineNearestWithApproach(): Promise<ActionResult> {
  if (!worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const target = worldEngine.findNearestMineable(bounds, selectedToolKind());
  if (!target) return { ok: false, message: '附近没有能挖的方块，或者当前工具不对' };
  if (!await approachWorldObject(target.id)) return unreachableResult();
  return mineCore(target.id);
}

function placeBlockCore(blockId?: string, explicitCell?: { col: number; row: number }): ActionResult {
  if (carriedPet()) return { ok: false, message: '怀里抱着宠物，先放下再搭方块' };
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const cell = placementCell(bounds, explicitCell);
  if (!cellInPlacementRange(bounds, cell)) return { ok: false, message: '这个格子不在放置范围内' };
  let slot = blockId ? hotbarSlotFor(blockId) : undefined;
  if (!slot) {
    const snapshot = inventory.snapshot();
    const selected = snapshot.main[snapshot.selected];
    const selectedKind = selected ? ITEM_CATALOG[selected.id]?.kind : undefined;
    if (selected && (selectedKind === 'block' || selectedKind === 'bed' || selectedKind === 'tnt' || selectedKind === 'spawn_egg')) {
      slot = { index: snapshot.selected, stack: selected };
    } else {
      for (let index = 0; index < 9 && !slot; index += 1) {
        const stack = snapshot.main[index];
        const kind = stack ? ITEM_CATALOG[stack.id]?.kind : undefined;
        if (stack && (kind === 'block' || kind === 'bed' || kind === 'tnt' || kind === 'spawn_egg')) slot = { index, stack };
      }
    }
  }
  const kind = slot ? ITEM_CATALOG[slot.stack.id]?.kind : undefined;
  if (!slot || (kind !== 'block' && kind !== 'bed' && kind !== 'tnt' && kind !== 'spawn_egg')) {
    return { ok: false, message: '快捷栏里没有可放置的物品' };
  }
  const precise = Boolean(explicitCell) || settings.precisionPlacement;
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.select(slot.index);
  let object: ReturnType<WorldEngine['placeBlockAtCell']> | undefined;
  if (kind === 'bed') {
    object = precise ? worldEngine.placeBedAtCell(bounds, cell) : worldEngine.placeBedAtFeet(bounds);
  } else if (kind === 'tnt') {
    object = precise ? worldEngine.placeTntAtCell(bounds, cell) : worldEngine.placeTntAtFeet(bounds);
  } else if (kind === 'spawn_egg') {
    const species = ITEM_CATALOG[slot.stack.id]?.spawnEgg;
    object = species ? worldEngine.spawnPet(species, cell) : undefined;
  } else {
    object = precise ? worldEngine.placeBlockAtCell(bounds, slot.stack.id, cell) : worldEngine.placeBlockAtFeet(bounds, slot.stack.id);
  }
  if (!object) {
    inventory.add(slot.stack.id, 1);
    return { ok: false, message: kind === 'bed' ? '这一格放不下床' : kind === 'tnt' ? '这一格放不下 TNT' : kind === 'spawn_egg' ? '这一格放不下宠物' : '这一格放不下方块' };
  }
  survival?.addExhaustion(0.005);
  const name = ITEM_CATALOG[slot.stack.id]?.name ?? '方块';
  if (kind === 'tnt') return { ok: true, message: '放下一块 TNT，右键可以点燃' };
  if (kind === 'spawn_egg') return { ok: true, message: `召唤了一只${name.replace('生成蛋', '')}，右键可以驯服` };
  return { ok: true, message: `放下了${name}` };
}

function placeTntCore(cell?: { col: number; row: number }): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const target = placementCell(bounds, cell);
  if (!cellInPlacementRange(bounds, target)) return { ok: false, message: '这个格子不在放置范围内' };
  const slot = hotbarSlotFor('tnt');
  if (!slot) return { ok: false, message: '快捷栏里没有 TNT' };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.select(slot.index);
  const object = Boolean(cell) || settings.precisionPlacement
    ? worldEngine.placeTntAtCell(bounds, target)
    : worldEngine.placeTntAtFeet(bounds);
  if (!object) {
    inventory.add('tnt', 1);
    return { ok: false, message: '这一格放不下 TNT' };
  }
  return { ok: true, message: '放下一块 TNT，右键可以点燃' };
}

function placeBedCore(cell?: { col: number; row: number }): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const target = placementCell(bounds, cell);
  if (!cellInPlacementRange(bounds, target)) return { ok: false, message: '这个格子不在放置范围内' };
  const slot = hotbarSlotFor('red_bed') ?? mainSlotForItem('red_bed');
  if (!slot) return { ok: false, message: '背包里没有床' };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.select(slot.index);
  const object = Boolean(cell) || settings.precisionPlacement
    ? worldEngine.placeBedAtCell(bounds, target)
    : worldEngine.placeBedAtFeet(bounds);
  if (!object) {
    inventory.add('red_bed', 1);
    return { ok: false, message: '这一格放不下床' };
  }
  return { ok: true, message: '放下了红色床' };
}

function dropCursorCore(stack: ItemStack, count = stack.count): ItemDropResult {
  if (!inventory || !worldEngine) return { ok: false, dropped: 0, remaining: stack, message: '世界还没准备好', snapshot: inventory?.snapshot() ?? emptyInventorySnapshot() };
  const bounds = petBounds();
  if (!bounds) return { ok: false, dropped: 0, remaining: stack, message: '史蒂夫不在桌面上', snapshot: inventory.snapshot() };
  const def = ITEM_CATALOG[stack.id];
  const amount = Math.max(1, Math.min(stack.count, Math.floor(count)));
  const object = worldEngine.dropItemNear(bounds, stack.id, amount);
  if (!object) return { ok: false, dropped: 0, remaining: stack, message: '桌子这一格放不下掉落物', snapshot: inventory.snapshot() };
  survival?.addExhaustion(0.001);
  const remaining = stack.count > amount ? { id: stack.id, count: stack.count - amount } : null;
  return {
    ok: true,
    dropped: amount,
    remaining,
    message: `丢出了 ${def?.name ?? stack.id} × ${amount}`,
    snapshot: inventory.snapshot(),
  };
}

function dropSlotCore(ref: SlotRef, count = 1): ItemDropResult {
  if (!inventory || !worldEngine) return { ok: false, dropped: 0, remaining: null, message: '世界还没准备好', snapshot: inventory?.snapshot() ?? emptyInventorySnapshot() };
  const bounds = petBounds();
  if (!bounds) return { ok: false, dropped: 0, remaining: null, message: '史蒂夫不在桌面上', snapshot: inventory.snapshot() };
  const removed = inventory.drop(ref, count);
  if (!removed.stack) return { ok: false, dropped: 0, remaining: null, message: '这一格是空的', snapshot: removed.snapshot };
  const object = worldEngine.dropItemNear(bounds, removed.stack.id, removed.stack.count);
  if (!object) {
    inventory.add(removed.stack.id, removed.stack.count);
    return { ok: false, dropped: 0, remaining: removed.stack, message: '桌子这一格放不下掉落物，物品已退回背包', snapshot: inventory.snapshot() };
  }
  survival?.addExhaustion(0.001);
  const def = ITEM_CATALOG[removed.stack.id];
  return {
    ok: true,
    dropped: removed.stack.count,
    remaining: null,
    message: `丢出了 ${def?.name ?? removed.stack.id} × ${removed.stack.count}`,
    snapshot: inventory.snapshot(),
  };
}

function emptyInventorySnapshot(): InventorySnapshot {
  return { main: Array.from({ length: 36 }, () => null), armor: [null, null, null, null], offhand: null, selected: 0, version: 0 };
}

function destroyCursorCore(stack: ItemStack, count = stack.count): ItemDestroyResult {
  const snapshot = inventory?.snapshot() ?? emptyInventorySnapshot();
  if (!inventory) return { ok: false, destroyed: 0, remaining: stack, message: '背包还没准备好', snapshot };
  const amount = Math.max(1, Math.min(stack.count, Number.isFinite(count) ? Math.floor(count) : stack.count));
  const def = ITEM_CATALOG[stack.id];
  const remaining = stack.count > amount ? { id: stack.id, count: stack.count - amount } : null;
  return {
    ok: true,
    destroyed: amount,
    remaining,
    message: `销毁了 ${def?.name ?? stack.id} × ${amount}`,
    snapshot,
  };
}

function destroySlotCore(ref: SlotRef, count = 1): ItemDestroyResult {
  if (!inventory) return { ok: false, destroyed: 0, remaining: null, message: '背包还没准备好', snapshot: emptyInventorySnapshot() };
  const removed = inventory.destroy(ref, count);
  if (!removed.stack) return { ok: false, destroyed: 0, remaining: null, message: '这一格是空的', snapshot: removed.snapshot };
  const def = ITEM_CATALOG[removed.stack.id];
  return {
    ok: true,
    destroyed: removed.destroyed,
    remaining: null,
    message: `销毁了 ${def?.name ?? removed.stack.id} × ${removed.destroyed}`,
    snapshot: removed.snapshot,
  };
}

function bedSleepBounds(object: WorldObject, base: Rect): Rect {
  const cell = CELL_SIZE;
  // 与 src/renderer/world/bed.ts 的床模型一致：床腿 3/16 格、床垫 6/16 格。
  const legHeight = Math.max(6, Math.round((cell * 3) / 16));
  const mattressHeight = Math.max(14, Math.round((cell * 6) / 16));
  const mattressTop = object.y + cell - legHeight - mattressHeight;
  // 躺下时身体绕 bodyGroup 旋转 90°；在 176px 窗口里实测身体下沿约在窗口高度的 80%。
  // 让下沿正好落在床垫上，而不是让史蒂夫悬在床边。
  const lyingBodyBottom = Math.round(base.height * 0.8);
  const target = {
    x: Math.round(object.x + cell - base.width / 2),
    y: Math.round(mattressTop - lyingBodyBottom),
    width: base.width,
    height: base.height,
  };
  const workArea = screen.getDisplayMatching(base).workArea;
  return {
    x: Math.round(Math.min(Math.max(workArea.x, target.x), Math.max(workArea.x, workArea.x + workArea.width - target.width))),
    y: Math.round(Math.min(Math.max(workArea.y, target.y), Math.max(workArea.y, workArea.y + workArea.height - target.height))),
    width: target.width,
    height: target.height,
  };
}

/** 把窗口吸附到床上并进入睡眠；restoreBounds 用于醒来后回到躺下前的位置。 */
function sleepAtBed(object: WorldObject): ActionResult {
  if (sleepingBedId) return { ok: true, message: '史蒂夫已经躺在床上了' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const target = bedSleepBounds(object, bounds);
  sleepingRestoreBounds = bounds;
  petWindow?.setBounds(target, false);
  syncWorldSelection(target);
  sleepingBedId = object.id;
  sendReaction({ kind: 'sleep' });
  return { ok: true, message: '史蒂夫躺到床上睡着了' };
}

/** 离开床；restore=true 时回到躺下前的站位，拖动唤醒时由鼠标接管窗口位置。 */
function leaveBed(restore: boolean, announce: boolean): boolean {
  if (!sleepingBedId) return false;
  sleepingBedId = null;
  if (restore && sleepingRestoreBounds && petWindow && !petWindow.isDestroyed()) {
    petWindow.setBounds(sleepingRestoreBounds, false);
    syncWorldSelection(sleepingRestoreBounds);
  }
  sleepingRestoreBounds = null;
  if (announce) sendReaction({ kind: 'wake' });
  return true;
}

async function sleepOnBed(id: string): Promise<ActionResult> {
  if (sleepingBedId === id) return { ok: true, message: '史蒂夫已经躺在床上了' };
  const object = worldEngine?.publicObjectById(id);
  if (!object || object.kind !== 'bed') return { ok: false, message: '这张床已经不存在了' };
  // 不能隔着半个桌面直接躺下：先走到床边，再吸附到床垫。
  if (!await approachWorldObject(id)) return unreachableResult();
  const after = petBounds();
  if (!after || !worldEngine?.isAdjacentToPet(id, after)) {
    return { ok: false, message: '史蒂夫还没走到床边' };
  }
  return sleepAtBed(object);
}

function sleepCore(): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  if (sleepingBedId) return { ok: true, message: '史蒂夫已经躺在床上了' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  const slot = hotbarSlotFor('red_bed');
  if (!slot) return { ok: false, message: '快捷栏里没有床' };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.select(slot.index);
  const object = worldEngine.placeBedAtFeet(bounds);
  if (!object) {
    inventory.add('red_bed', 1);
    return { ok: false, message: '这一格放不下床' };
  }
  return sleepAtBed(object);
}

function wakeCore(): ActionResult {
  if (!sleepingBedId) return { ok: false, message: '史蒂夫现在醒着' };
  leaveBed(true, true);
  return { ok: true, message: '已唤醒史蒂夫' };
}

function feedCore(itemId?: string, slot?: SlotRef): ActionResult {
  if (!inventory || !survival) return { ok: false, message: '生存系统还没准备好' };
  let index = -1;
  if (slot && slot.area === 'main' && slot.index >= 0 && slot.index < 36) index = slot.index;
  if (index < 0) {
    if (itemId) index = mainSlotForItem(itemId)?.index ?? -1;
    else index = firstFoodStack()?.index ?? -1;
  }
  if (index < 0) return { ok: false, message: '背包里没有食物' };
  const stack = inventory.snapshot().main[index];
  if (!stack) return { ok: false, message: '背包里没有食物' };
  if (itemId && stack.id !== itemId) return { ok: false, message: '这一格不是指定食物' };
  const def = ITEM_CATALOG[stack.id];
  if (!def?.food) return { ok: false, message: '这一格不是能吃的食物' };
  if (survival.snapshot().hunger >= 20 && !def.food.alwaysEdible) return { ok: false, message: '史蒂夫已经吃饱了' };
  const consumed = inventory.consumeSlot({ area: 'main', index }, 1);
  if (!consumed.ok) return { ok: false, message: '食物数量不足' };
  const fed = survival.feed(stack.id);
  if (!fed.ok) {
    inventory.add(stack.id, 1);
    return { ok: false, message: fed.message };
  }
  sendReaction({ kind: 'eat' });
  return { ok: true, message: fed.message };
}

function drinkCore(itemId?: string, slot?: SlotRef): ActionResult {
  if (!inventory || !survival) return { ok: false, message: '生存系统还没准备好' };
  let index = -1;
  if (slot && slot.area === 'main' && slot.index >= 0 && slot.index < 36) index = slot.index;
  if (index < 0) {
    if (itemId) index = mainSlotForItem(itemId)?.index ?? -1;
    else index = firstPotionStack()?.index ?? -1;
  }
  if (index < 0) return { ok: false, message: '背包里没有药水或奶' };
  const stack = inventory.snapshot().main[index];
  if (!stack) return { ok: false, message: '背包里没有药水' };
  if (itemId && stack.id !== itemId) return { ok: false, message: '这一格不是指定药水' };
  const def = ITEM_CATALOG[stack.id];
  if (!def || !(def.potion || def.clearEffects)) return { ok: false, message: '这一格不是可以喝的' };
  const consumed = inventory.consumeSlot({ area: 'main', index }, 1);
  if (!consumed.ok) return { ok: false, message: '物品数量不足' };
  const drunk = survival.drink(stack.id);
  if (!drunk.ok) {
    inventory.add(stack.id, 1);
    return { ok: false, message: drunk.message };
  }
  if (def.bucket === 'milk') inventory.add('bucket', 1);
  sendReaction({ kind: 'drink' });
  return { ok: true, message: drunk.message };
}

function bucketCore(fluid: 'water' | 'lava' | 'empty'): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const bounds = petBounds();
  if (!bounds) return { ok: false, message: '史蒂夫不在桌面上' };
  if (fluid === 'empty') {
    const slot = mainSlotForItem('bucket');
    if (!slot) return { ok: false, message: '背包里没有空桶' };
    const source = worldEngine.nearestFluidSource(bounds);
    if (!source) return { ok: false, message: '附近没有可以收起的流体源' };
    worldEngine.pickFluidSource(source.id);
    inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
    inventory.add(source.fluid === 'water' ? 'water_bucket' : 'lava_bucket', 1);
    return { ok: true, message: `收起了${source.fluid === 'water' ? '水源' : '岩浆源'}` };
  }
  const slot = mainSlotForItem(`${fluid}_bucket`);
  if (!slot) return { ok: false, message: `背包里没有${fluid === 'water' ? '水桶' : '岩浆桶'}` };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.add('bucket', 1);
  if (slot.index <= 8) inventory.select(slot.index);
  const object = worldEngine.placeFluidAtFeet(bounds, fluid);
  if (!object) {
    inventory.add(`${fluid}_bucket`, 1);
    return { ok: false, message: '这一格放不下流体' };
  }
  return { ok: true, message: fluid === 'water' ? '倒下一桶水，开始流动' : '倒下一桶岩浆，小心着火' };
}

async function actionWithFeedback(action: ActionResult, visual: string, stateId: string, durationMs = 1800, visualItem?: string): Promise<ActionResult> {
  if (action.ok) sendActivity({ kind: 'action', stateId, visual, durationMs, visualItem, feedback: action.message });
  else sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${action.message}` });
  return { ...action, snapshot: inventory?.snapshot(), survival: survival?.snapshot() };
}

async function actionFeed(itemId?: string, slot?: SlotRef): Promise<ActionResult> {
  const foodId = itemId ?? (slot ? inventory?.snapshot().main[slot.index]?.id : firstFoodStack()?.stack.id);
  return actionWithFeedback(feedCore(itemId, slot), 'eat', 'eat', 1800, foodId);
}

async function actionDrink(itemId?: string, slot?: SlotRef): Promise<ActionResult> {
  const potionId = itemId ?? (slot ? inventory?.snapshot().main[slot.index]?.id : firstPotionStack()?.stack.id);
  return actionWithFeedback(drinkCore(itemId, slot), 'drink', 'happy', 1600, potionId);
}

async function actionPlaceBlock(blockId?: string): Promise<ActionResult> {
  const result = placeBlockCore(blockId);
  if (result.ok) companion?.unlock('first_place');
  return actionWithFeedback(result, 'place', 'place', 1800, inventory?.selectedStack()?.id);
}

async function actionPlaceTnt(): Promise<ActionResult> {
  return actionWithFeedback(placeTntCore(), 'place', 'place', 1800, 'tnt');
}

async function actionSleep(): Promise<ActionResult> {
  return actionWithFeedback(sleepCore(), 'sleep', 'happy', 9000);
}

async function actionWake(): Promise<ActionResult> {
  return actionWithFeedback(wakeCore(), 'wake', 'happy', 1200);
}

async function actionBucket(fluid: 'water' | 'lava' | 'empty'): Promise<ActionResult> {
  const result = await actionWithFeedback(bucketCore(fluid), 'place', 'place', 1800, fluid === 'empty' ? 'bucket' : `${fluid}_bucket`);
  if (result.ok && fluid === 'empty') companion?.unlock('first_fluid');
  return result;
}

async function igniteNearest(): Promise<ActionResult> {
  const bounds = petBounds();
  if (!worldEngine || !bounds) return { ok: false, message: '世界还没准备好' };
  const count = worldEngine.igniteAllNear(bounds);
  if (!count) return { ok: false, message: '附近没有未点燃的 TNT' };
  return actionWithFeedback({ ok: true, message: `点燃了 ${count} 块 TNT，4 秒后爆炸` }, 'ignite', 'mine', 1600);
}

async function mineFromContext(id: string): Promise<ActionResult> {
  if (!worldEngine) return { ok: false, message: '世界还没准备好' };
  const object = worldEngine.publicObjectById(id);
  if (!object) return { ok: false, message: '这个方块已经不存在了' };
  const mined = worldEngine.mineById(id, selectedToolKind());
  if (!mined) return { ok: false, message: '当前手里的工具挖不动它' };
  const action: ActionResult = {
    ok: true,
    message: mined.kind === 'bed' ? '把床挖回背包了' : mined.kind === 'tnt' ? '把 TNT 挖回背包了' : `挖掉了${ITEM_CATALOG[mined.block ?? 'stone']?.name ?? '方块'}`,
  };
  companion?.unlock('first_mine');
  return actionWithFeedback(action, 'mine', 'mine', 1800);
}

function pickupItemFromContext(id: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const picked = worldEngine.pickupById(id);
  if (!picked) return { ok: false, message: '这个掉落物已经不存在了' };
  const leftover = inventory.add(picked.item, picked.count);
  if (leftover > 0) {
    const bounds = petBounds();
    if (bounds) worldEngine.dropItemNear(bounds, picked.item, leftover);
  }
  const def = ITEM_CATALOG[picked.item];
  if (leftover >= picked.count) return { ok: false, message: '背包满了，捡不起来' };
  return { ok: true, message: `捡起了 ${def?.name ?? picked.item} × ${picked.count - leftover}` };
}

function hotbarToolSlot(kind: ToolKind): { index: number; stack: ItemStack } | undefined {
  if (!inventory) return undefined;
  const snapshot = inventory.snapshot();
  for (let index = 0; index < 9; index += 1) {
    const stack = snapshot.main[index];
    if (stack && ITEM_CATALOG[stack.id]?.tool?.kind === kind) return { index, stack };
  }
  return undefined;
}

function seedSlots(): Array<{ index: number; stack: ItemStack }> {
  if (!inventory) return [];
  const snapshot = inventory.snapshot();
  const result: Array<{ index: number; stack: ItemStack }> = [];
  for (let index = 0; index < 36; index += 1) {
    const stack = snapshot.main[index];
    if (stack && seedCrop(stack.id)) result.push({ index, stack });
  }
  return result;
}

function actionHoe(id: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const slot = hotbarToolSlot('hoe');
  if (!slot) return { ok: false, message: '快捷栏里没有锄头' };
  const result = worldEngine.hoeAt(id);
  if (!result) return { ok: false, message: '只有草方块、泥土、砂土、灰化土或菌丝才能开垦' };
  inventory.select(slot.index);
  survival?.addExhaustion(0.005);
  return { ok: true, message: '把这块地开垦成了耕地' };
}

function actionPlant(id: string, seedItemId: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const seed = ITEM_CATALOG[seedItemId];
  const cropKind = seedCrop(seedItemId);
  if (!seed || !cropKind) return { ok: false, message: '这不是能种下的种子或作物' };
  const slot = mainSlotForItem(seedItemId);
  if (!slot) return { ok: false, message: `背包里没有${seed.name}` };
  const result = worldEngine.plantCrop(id, seedItemId);
  if (!result) return { ok: false, message: '这块耕地已经种了作物，或者还没开垦' };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  return { ok: true, message: `种下了${seed.name}` };
}

function actionHarvest(id: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const result = worldEngine.harvestAt(id);
  if (!result) return { ok: false, message: '这株作物还没成熟' };
  const names: string[] = [];
  for (const item of result.items) {
    const leftover = inventory.add(item.id, item.count);
    if (leftover > 0) {
      const bounds = petBounds();
      if (bounds) worldEngine.dropItemNear(bounds, item.id, leftover);
    }
    names.push(`${ITEM_CATALOG[item.id]?.name ?? item.id} ×${item.count - leftover}`);
  }
  return { ok: true, message: `收获了${names.join('、')}` };
}

function actionBoneMeal(id: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const slot = mainSlotForItem('bone_meal');
  if (!slot) return { ok: false, message: '背包里没有骨粉' };
  const result = worldEngine.boneMealAt(id);
  if (!result) return { ok: false, message: '这里没有可以催熟的作物' };
  if (!result.applied) {
    inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
    return { ok: false, message: '骨粉没有生效，作物没有长高' };
  }
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.select(slot.index);
  const crop = result.object.crop;
  return { ok: true, message: `骨粉催熟了作物（${crop?.stage ?? 0}/${crop?.maxStage ?? 0} 阶段）` };
}

function actionWork(id: string): ActionResult {
  const engine = worldEngine;
  if (!engine) return { ok: false, message: '世界还没准备好' };
  const object = engine.publicObjectById(id);
  const spec = workSpecForBlock(object?.block);
  if (!object || object.kind !== 'block' || !spec) return { ok: false, message: '这不是工作方块' };
  const pet = petBounds();
  if (!pet) return { ok: false, message: '需要让史蒂夫靠近这个工作方块' };
  const distance = engine.distanceToPet(id, pet);
  if (distance === undefined || distance > WORK_REACH) return { ok: false, message: '需要让史蒂夫靠近这个工作方块' };
  if (activeWork && activeWork.id !== id) stopActiveWork(true);
  activeWork = { id, spec };
  engine.workAt(id);
  sendActivity({
    kind: 'work',
    stateId: 'idle',
    visual: spec.visual,
    visualItem: spec.prop,
    durationMs: 0,
    feedback: spec.startFeedback,
  });
  return { ok: true, message: `${spec.startFeedback} 右键可以停止。` };
}

function pickFluidFromContext(id: string): ActionResult {
  if (!inventory || !worldEngine) return { ok: false, message: '世界还没准备好' };
  const object = worldEngine.publicObjectById(id);
  if (!object || object.kind !== 'fluid' || !object.source) return { ok: false, message: '这不是可以收起的流体源' };
  const slot = hotbarSlotFor('bucket');
  if (!slot) return { ok: false, message: '需要快捷栏里有空桶' };
  inventory.consumeSlot({ area: 'main', index: slot.index }, 1);
  inventory.add(object.fluid === 'water' ? 'water_bucket' : 'lava_bucket', 1);
  worldEngine.pickFluidSource(id);
  return { ok: true, message: `收起了${object.fluid === 'water' ? '水源' : '岩浆源'}` };
}

async function playMiningAction(feedback?: string): Promise<void> {
  const action = await mineNearestWithApproach();
  if (action.ok) companion?.unlock('first_mine');
  sendActivity({ kind: 'interaction', stateId: 'mine', durationMs: 1800, feedback: action.ok ? action.message : feedback ?? action.message, visualItem: 'diamond_pickaxe' });
}

async function triggerInteraction(id: string): Promise<InteractionResult> {
  const interaction = spec.experience.interactions.find((item) => item.id === id);
  if (!interaction || !spec.features.interactions) throw new Error(`Unknown or disabled interaction: ${id}`);
  normalizeStatsDay();
  stats.affection = Math.min(300, stats.affection + interaction.affectionGain);
  stats.mood = Math.min(100, stats.mood + Math.max(1, Math.ceil(interaction.affectionGain / 2)));
  stats.todayInteractions += 1;
  let feedback = interaction.feedback[Math.floor(Math.random() * interaction.feedback.length)] ?? interaction.label;

  if (interaction.stateId === 'place') {
    const bounds = petBounds();
    if (settings.precisionPlacement && precisionCell && bounds) {
      if (!await approachCell(precisionCell)) {
        feedback = `⚠️ ${unreachableResult().message}`;
        await persistStats();
        const failed: InteractionResult = { interaction, feedback, stats: publicStats() };
        sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1100, feedback });
        broadcastStats();
        return failed;
      }
    }
    const action = placeBlockCore();
    feedback = action.ok ? `🧱 ${action.message}` : `⚠️ ${action.message}`;
  } else if (interaction.stateId === 'mine') {
    const action = await mineNearestWithApproach();
    feedback = action.ok ? `⛏️ ${action.message}` : `⛏️ ${action.message}`;
  } else if (interaction.stateId === 'eat') {
    const action = feedCore('apple');
    feedback = action.ok ? `🍎 ${action.message}` : `⚠️ ${action.message}`;
  }

  await persistStats();
  const result: InteractionResult = { interaction, feedback, stats: publicStats() };
  sendActivity({
    kind: 'interaction',
    stateId: interaction.stateId,
    durationMs: interaction.durationMs,
    feedback,
    visualItem: interaction.stateId === 'mine' ? 'diamond_pickaxe' : interaction.stateId === 'eat' ? 'apple' : undefined,
  });
  broadcastStats();
  return result;
}

function showReminderComposer(): void {
  if (!spec.features.reminders || !reminderWindow) return;
  positionAbovePet(reminderWindow);
  if (e2eMode) reminderWindow.showInactive();
  else {
    reminderWindow.show();
    reminderWindow.focus();
  }
  reminderWindow.webContents.send('reminder:compose');
}

function showPet(): void {
  petWindow?.show();
  worldWindow?.showInactive();
  applyWorldMouse();
  petWindow?.moveTop();
}

function hidePet(): void {
  closeWorldMenu();
  petWindow?.hide();
  worldWindow?.hide();
}

function broadcastCompanion(): void {
  if (!companion) return;
  const snapshot = companion.snapshot();
  for (const window of [dashboardWindow, reminderWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('companion:state', snapshot);
  }
}

async function handleFocusDue(data: { mode: 'focus' | 'break'; minutes: number; completedCount: number; streak: number }): Promise<void> {
  // 专注/休息结束改走提醒卡：卡片上直接给「完成本轮 / 休息 5 分钟 / 再来一轮」。
  await pushCard(createFocusCard(data, randomUUID()));
  for (const window of [dashboardWindow, reminderWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('companion:focus-due', data);
  }
  const state = stateForTrigger('reminder:due');
  sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 4500, feedback: data.mode === 'break' ? '☕ 休息结束，继续吧' : '⏱️ 专注完成' });
  await logger?.write('info', 'companion-focus-due', data);
  broadcastCompanion();
}

function showDashboard(): void {
  if (!spec.features.dashboard || !dashboardWindow || dashboardWindow.isDestroyed()) return;
  closeWorldMenu();
  if (!dashboardEverShown) dashboardWindow.center();
  dashboardEverShown = true;
  if (e2eMode) {
    dashboardWindow.showInactive();
  } else if (!dashboardWindow.isVisible()) {
    // 小屋是隐藏预热窗口；第一次显示时先透明显示，等 Chromium 真正提交一帧
    // 后再淡入，避免双击菜单时看到一瞬间空白/闪烁。
    dashboardWindow.setOpacity(0);
    dashboardWindow.show();
    dashboardWindow.focus();
    setTimeout(() => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      dashboardWindow.setOpacity(1);
    }, 90);
  } else {
    dashboardWindow.focus();
  }
  broadcastStats();
}

function showNoticeWindow(notice: PetNotice): void {
  if (!spec.features.reminders || !reminderWindow) return;
  positionAbovePet(reminderWindow);
  // 统一不抢焦点：通知只显示，用户点一下才进窗口。
  reminderWindow.showInactive();
  reminderWindow.webContents.send('notice:show', notice);
  broadcastCards();
}

async function enqueueNotice(signal: Parameters<typeof noticeFromSignal>[0]): Promise<void> {
  const notice = noticeFromSignal(signal);
  notices = [...notices, notice].slice(-20);
  await atomicWriteJson(userFile('notices.json'), notices);
  const prefix = SIGNAL_PREFIX[signal.kind];
  const body = `${notice.percent === undefined ? '' : `${notice.percent}% `}${notice.text}`;
  const text = body.length > 10 ? `${body.slice(0, 10)}…` : body;
  const state = stateForTrigger('reminder:due');
  sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 4000, feedback: `${prefix}${text}` });
  showNoticeWindow(notice);
  void logger?.write('info', 'notice-received', { kind: notice.kind, percent: notice.percent });
}

async function ackNotice(id: string): Promise<boolean> {
  const before = notices.length;
  notices = notices.filter((notice) => notice.id !== id);
  // 先更新窗口再落盘：pending 立刻变 0，窗口不能滞后于数据。
  if (notices.length === 0) {
    reminderWindow?.webContents.send('notice:cleared');
    hideReminderIfEmpty();
  } else {
    showNoticeWindow(notices[notices.length - 1]!);
  }
  await atomicWriteJson(userFile('notices.json'), notices);
  return before !== notices.length;
}

const PET_ACTION_SPECS: Record<PetActionId, { label: string; durationMs: number; feedback: string; group: string }> = {
  wave: { label: '👋 挥手打招呼', durationMs: 1400, feedback: '👋 史蒂夫抬手跟你打招呼。', group: '打招呼' },
  yes: { label: '🙆 点头', durationMs: 1100, feedback: '🙆 史蒂夫点了点头。', group: '打招呼' },
  no: { label: '🙅 摇头', durationMs: 1200, feedback: '🙅 史蒂夫摇了摇头。', group: '打招呼' },
  point: { label: '👉 向前指', durationMs: 1500, feedback: '👉 史蒂夫伸手指向前方。', group: '打招呼' },
  cheer: { label: '🙌 欢呼', durationMs: 2400, feedback: '🙌 史蒂夫欢呼了一声。', group: '打招呼' },
  clap: { label: '👏 鼓掌', durationMs: 2200, feedback: '👏 史蒂夫为你鼓掌。', group: '情绪' },
  think: { label: '🤔 思考', durationMs: 3000, feedback: '🤔 史蒂夫托着下巴开始思考。', group: '情绪' },
  shrug: { label: '🤷 耸肩', durationMs: 1600, feedback: '🤷 史蒂夫耸了耸肩：我也不知道。', group: '情绪' },
  facepalm: { label: '🤦 捂脸', durationMs: 3400, feedback: '🤦 史蒂夫无奈地捂住了脸。', group: '情绪' },
  weep: { label: '😭 哭泣', durationMs: 5200, feedback: '😭 史蒂夫抹起了眼泪。', group: '情绪' },
  headbang: { label: '🤘 甩头', durationMs: 4200, feedback: '🤘 史蒂夫甩了甩头。', group: '情绪' },
  dance: { label: '💃 跳舞', durationMs: 2800, feedback: '💃 史蒂夫跳了一小段。', group: '整活' },
  dab: { label: '🕺 嘻哈超人手势', durationMs: 2600, feedback: '🕺 史蒂夫摆了个嘻哈超人手势。', group: '整活' },
  tpose: { label: '🧍 T 型姿势', durationMs: 8000, feedback: '🧍 史蒂夫张开双臂摆成 T 型。', group: '整活' },
  jet: { label: '🚀 冲天姿势', durationMs: 4200, feedback: '🚀 史蒂夫摆出冲天姿势。', group: '整活' },
  exorcist: { label: '🌀 驱魔人姿势', durationMs: 8000, feedback: '🌀 史蒂夫的脑袋转了一圈。', group: '整活' },
  zombie: { label: '🧟 模仿僵尸', durationMs: 6000, feedback: '🧟 史蒂夫模仿起了僵尸。', group: '整活' },
  sit: { label: '🪑 盘腿坐地', durationMs: 8000, feedback: '🪑 史蒂夫盘腿坐下歇一会儿。', group: '休息' },
  heavy_punch: { label: '👊 蓄力重击', durationMs: 1600, feedback: '👊 史蒂夫蓄力打出一记重拳。', group: '休息' },
};

function performPetAction(actionId: PetActionId): void {
  const action = PET_ACTION_SPECS[actionId];
  if (!action) return;
  sendActivity({
    kind: 'action',
    stateId: 'idle',
    visual: actionId,
    durationMs: action.durationMs,
    feedback: action.feedback,
  });
  void logger?.write('info', 'pet-action', { action: actionId });
}

function inventoryHasItem(itemId: string): boolean {
  const snapshot = inventory?.snapshot();
  return Boolean(snapshot?.main.some((stack) => stack?.id === itemId));
}

/** 背包里某种物品的总数量（跨格相加，含副手/装备槽，和 consumeById 的扣减口径一致）。 */
function inventoryCount(itemId: string): number {
  const snapshot = inventory?.snapshot();
  if (!snapshot) return 0;
  const total = [...snapshot.main, ...snapshot.armor, snapshot.offhand]
    .reduce((sum, stack) => (stack?.id === itemId ? sum + stack.count : sum), 0);
  return total;
}

// 与 WorldEngine.feedPet 的可食表严格一致，避免菜单给出「能吃」却结算失败。
const PET_FOODS = {
  wolf: ['bone', 'beef', 'cooked_beef', 'porkchop', 'cooked_porkchop', 'mutton', 'cooked_mutton', 'chicken', 'cooked_chicken', 'rotten_flesh'],
  cat: ['cod', 'salmon', 'cooked_salmon'],
} as const;
const PET_INTERACTION_MS = { feed: 1500, pet: 1600, carry: 1500, putdown: 1300 } as const;

function carriedPet(): WorldObject | undefined {
  return worldEngine?.snapshot().objects.find((object) => object.kind === 'pet' && object.pet?.interaction === 'carry');
}

/** 宠物互动唯一入口：改世界状态 → 通知 pet 窗口编排双端动作。 */
function runPetInteraction(id: string, action: PetInteractionEvent['action'], itemId?: string): ActionResult {
  if (!worldEngine || !inventory) return { ok: false, message: '世界还没准备好' };
  const object = worldEngine.publicObjectById(id);
  if (object?.kind !== 'pet' || !object.pet) return { ok: false, message: '宠物已经不在了' };
  const species = object.pet.species;
  const name = species === 'wolf' ? '狼' : '猫';
  if (action !== 'feed' && !object.pet.tame) return { ok: false, message: '先驯服它才能互动' };
  if ((action === 'feed' || action === 'pet') && carriedPet()) {
    return { ok: false, message: '先放下怀里的宠物' };
  }

  let foodId = itemId;
  let fedCount = 0;
  let tamedNow = false;
  let fedShort = false;
  if (action === 'feed') {
    const foods: readonly string[] = PET_FOODS[species];
    // 背包里能吃的东西排个队：指定优先，其余按可食表顺序。
    const ordered = [...(itemId && foods.includes(itemId) ? [itemId] : []), ...foods.filter((food) => food !== itemId)];
    const stock = ordered
      .map((food) => ({ id: food, count: inventoryCount(food) }))
      .filter((entry) => entry.count > 0);
    if (stock.length === 0) {
      return { ok: false, message: `背包里没有${species === 'wolf' ? '骨头或肉' : '鳕鱼/鲑鱼'}` };
    }
    foodId = stock[0]!.id;
    // 一次喂到饱：差几点饥饿就吃几份；只差血就补一份；两样都满就不再浪费食物。
    const plan = planFeed(stock, object.pet.hunger, object.pet.health, petMaxHealth(species));
    if (plan.needed === 0) return { ok: false, message: `🍖 ${name}已经吃得饱饱的` };
    // 食物不够一顿就全喂了——喂多少算多少，吃剩下多少它自己饿着。
    for (const bite of plan.eat) {
      const fed = worldEngine.feedPet(id, bite.id, bite.count);
      if (!fed?.ate) continue;
      const eaten = inventory.consumeById(bite.id, Math.min(fed.used, bite.count));
      fedCount += eaten;
      tamedNow = tamedNow || fed.tamed;
      if (eaten < bite.count) break;
    }
    if (fedCount === 0) return { ok: false, message: '它不吃这个' };
    fedShort = plan.short;
  } else if (action === 'pet') {
    if (!worldEngine.patPet(id)) return { ok: false, message: '现在摸不了它' };
  } else {
    if (action === 'carry' && carriedPet()) return { ok: false, message: '一次只能抱一只宠物' };
    if (!worldEngine.setPetCarried(id, action === 'carry')) {
      return { ok: false, message: action === 'carry' ? '它不想被抱起来' : '它已经不在怀里了' };
    }
  }

  const after = worldEngine.publicObjectById(id);
  const foodWord = species === 'wolf' ? '肉' : '鱼';
  const justTamed = tamedNow || Boolean(after?.pet?.tame && !object.pet.tame);
  const feedback = action === 'feed'
    ? (justTamed
      ? `❤️ ${name}被驯服了！`
      : fedShort
        ? `🍖 背包里的${foodWord}全喂了（${fedCount} 份），${name}还没吃饱`
        : `🍖 ${name}一口气吃掉 ${fedCount} 份${foodWord}，吃饱了`)
    : action === 'pet' ? `🤚 ${name}眯起了眼睛`
      : action === 'carry' ? `🤗 抱起了${name}` : `🐾 放下了${name}`;
  // 把宠物在世界层的真实相对位置一起送过去：前景层据此决定站哪一侧、用哪只手。
  const bounds = petBounds();
  const feet = bounds ? worldEngine.feetCell(bounds) : undefined;
  const petColCenter = (object.x - worldBounds.x) / CELL_SIZE + 0.5;
  const placement = feet ? {
    side: petColCenter >= feet.col + 0.5 ? 1 : -1,
    offsetPx: (petColCenter - (feet.col + 0.5)) * CELL_SIZE,
    facing: (object.pet.facing ?? 1) as 1 | -1,
    sitting: Boolean(object.pet.sitting),
  } : undefined;
  sendPetInteraction({
    id, species, action, durationMs: PET_INTERACTION_MS[action],
    itemId: foodId, tamed: after?.pet?.tame ?? object.pet.tame, feedback,
    placement,
  });
  return { ok: true, message: feedback };
}

function menuAction(
  items: WorldMenuItem[],
  id: string,
  label: string,
  action: () => void | Promise<void>,
  options: Pick<WorldMenuItem, 'enabled' | 'hint' | 'danger'> = {},
): void {
  worldMenuActions.set(id, action);
  if (worldMenuTarget && id !== 'world:stop-work') worldMenuTargets.set(id, worldMenuTarget);
  items.push({ id, label, ...options });
}

function buildPetMenuItems(): WorldMenuItem[] {
  const items: WorldMenuItem[] = [];
  const held = carriedPet();
  if (held?.pet) {
    menuAction(items, 'pet:putdown', `🤗 放下${held.pet.species === 'wolf' ? '狼' : '猫'}`, () => {
      const result = runPetInteraction(held.id, 'putdown');
      if (!result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1000, feedback: `⚠️ ${result.message}` });
    });
    items.push({ id: 'pet:held-hint', label: '💡 抱着宠物时无法俯身挖矿/搭方块', enabled: false });
  }
  const actionGroups = new Map<string, WorldMenuItem[]>();
  for (const actionId of Object.keys(PET_ACTION_SPECS) as PetActionId[]) {
    const action = PET_ACTION_SPECS[actionId];
    const group = actionGroups.get(action.group) ?? [];
    menuAction(group, `pet:action:${actionId}`, action.label, () => performPetAction(actionId));
    actionGroups.set(action.group, group);
  }
  const groupOrder = [
    ['打招呼', '🙋 打招呼'],
    ['情绪', '😄 情绪'],
    ['整活', '🤪 整活'],
    ['休息', '🪑 休息'],
  ] as const;
  const actionItems: WorldMenuItem[] = groupOrder
    .filter(([key]) => actionGroups.has(key))
    .map(([key, label]) => ({ id: `pet:actions:${key}`, label, children: actionGroups.get(key)! }));
  items.push({ id: 'pet:actions', label: '🎬 动作', children: actionItems });
  menuAction(items, 'pet:mine-block', '⛏️ 挖方块', () => playMiningAction());
  menuAction(items, 'pet:place-block', '🧱 搭方块', () => void actionPlaceBlock());

  if (inventory) {
    const snapshot = inventory.snapshot();
    const food = snapshot.main
      .map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: ItemStack; index: number } => Boolean(entry.stack && ITEM_CATALOG[entry.stack.id]?.kind === 'food'))
      .slice(0, 10);
    if (food.length) {
      const foodItems: WorldMenuItem[] = [];
      for (const entry of food) {
        menuAction(foodItems, `pet:food:${entry.index}`, `${ITEM_CATALOG[entry.stack.id]?.name ?? entry.stack.id} ×${entry.stack.count}`, () => {
          void actionFeed(entry.stack.id, { area: 'main', index: entry.index }).then((result) => {
            if (!result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${result.message}` });
          });
        });
      }
      items.push({ id: 'pet:food', label: '🍎 食物', children: foodItems });
    }
    const potions = snapshot.main
      .map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: ItemStack; index: number } => Boolean(entry.stack && ITEM_CATALOG[entry.stack.id]?.kind === 'potion'))
      .slice(0, 8);
    if (potions.length) {
      const potionItems: WorldMenuItem[] = [];
      for (const entry of potions) {
        menuAction(potionItems, `pet:potion:${entry.index}`, `${ITEM_CATALOG[entry.stack.id]?.name ?? entry.stack.id} ×${entry.stack.count}`, () => {
          void actionDrink(entry.stack.id, { area: 'main', index: entry.index });
        });
      }
      items.push({ id: 'pet:potion', label: '🧪 药水', children: potionItems });
    }

    // 桶放在主背包任意格也能用，不再只认快捷栏，避免“有桶却倒不出来”。
    const fluidItems: WorldMenuItem[] = [];
    if (mainSlotForItem('water_bucket')) {
      menuAction(fluidItems, 'pet:fluid:water', '💧 倒一桶水', () => { void actionBucket('water'); });
    } else {
      fluidItems.push({ id: 'pet:fluid:water-missing', label: '🔒 背包里没有水桶', enabled: false });
    }
    if (mainSlotForItem('lava_bucket')) {
      menuAction(fluidItems, 'pet:fluid:lava', '🌋 倒一桶岩浆', () => { void actionBucket('lava'); });
    } else {
      fluidItems.push({ id: 'pet:fluid:lava-missing', label: '🔒 背包里没有岩浆桶', enabled: false });
    }
    if (mainSlotForItem('bucket')) {
      menuAction(fluidItems, 'pet:fluid:empty', '🪣 收起附近流体', () => { void actionBucket('empty'); });
    }
    items.push({ id: 'pet:fluid', label: '🪣 流体', children: fluidItems });
  }

  if (spec.features.dashboard) {
    menuAction(items, 'pet:dashboard', `🏠 ${currentName()}的小屋`, () => showDashboard());
  }
  if (spec.features.filePocket) {
    menuAction(items, 'pet:files', '📁 文件口袋', () => void openPocket());
  }
  menuAction(items, 'pet:click-through', settings.clickThrough ? '🖱️ 关闭鼠标穿透' : '🖱️ 开启鼠标穿透', () => {
    void saveSettings({ ...settings, clickThrough: !settings.clickThrough });
  });
  menuAction(items, 'pet:hide', '🙈 隐藏桌宠', () => hidePet());
  items.push({ id: 'pet:separator', label: '', enabled: false });
  menuAction(items, 'pet:quit', '🚪 退出', () => requestQuit(), { danger: true });
  return items;
}

function appendMoveAndDelete(items: WorldMenuItem[], id: string, label: string): void {
  // 一格一格挪的菜单项已删除；世界里的物体统一用鼠标拖动移动。
  menuAction(items, `world:delete:${id}`, '🗑️ 删除（不返还）', () => {
    if (activeWork?.id === id) stopActiveWork(true);
    const deleted = worldEngine?.deleteById(id);
    sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1000, feedback: deleted ? `🗑️ 删除了${label}` : '这个物体已经不存在了' });
  }, { danger: true });
}

function blockLabel(object: WorldObject): string {
  return object.block ? (ITEM_CATALOG[object.block]?.name ?? object.block) : '方块';
}

/** 非生物物体的层级开关：默认只在桌面（被窗口盖住），可以单独拎到窗口之上。 */
function appendLayerItem(items: WorldMenuItem[], object: WorldObject): void {
  const isTop = object.layer === 'top';
  menuAction(items, 'world:layer', isTop ? '🖥 只留桌面' : '📌 置顶显示', () => {
    const changed = worldEngine?.setLayer(object.id, isTop ? 'desktop' : 'top') ?? 0;
    sendActivity({
      kind: 'feedback',
      stateId: 'idle',
      durationMs: 900,
      feedback: changed ? (isTop ? '🖥 收进桌面层了，不再挡窗口' : '📌 置顶显示了，浮在所有窗口之上') : '层级没有变化',
    });
  });
}

function buildWorldMenuItems(id: string): { title: string; items: WorldMenuItem[] } | undefined {
  if (!worldEngine) return undefined;
  const object = worldEngine.publicObjectById(id);
  if (!object) return undefined;
  const pet = petBounds();
  const items: WorldMenuItem[] = [];
  const inRange = pet ? worldEngine.isInInteractionRange(id, pet) : false;

  if (object.kind === 'pet' && object.pet) {
    const state = object.pet;
    const name = state.species === 'wolf' ? '狼' : '猫';
    const tameItem = state.species === 'wolf' ? 'bone' : 'cod';
    const maxHealth = petMaxHealth(state.species);
    const health = `${state.health}/${maxHealth}`;
    items.push({ id: 'world:pet-info', label: `${state.tame ? '已驯服' : '野生'} · ${name} · 生命 ${health} · 饥饿 ${state.hunger}/20`, enabled: false });
    // 互动已经搬到悬停面板（鼠标指到猫狗就出按钮），右键菜单只留信息和一个原地吆喝。
    if (!state.tame && !inventoryHasItem(tameItem)) {
      items.push({ id: 'world:pet-need-food', label: `🔒 需要背包里有${ITEM_CATALOG[tameItem]?.name ?? tameItem}才能驯服`, enabled: false });
    }
    items.push({ id: 'world:pet-hint', label: '💡 鼠标移到它身上，头顶会弹出摸摸头/抱起/喂食/坐下', enabled: false });
    appendLayerItem(items, object);
    return { title: name, items };
  }

  if (object.kind === 'item') {
    const def = ITEM_CATALOG[object.item ?? ''];
    menuAction(items, 'world:pickup', `🫳 捡起 ${def?.name ?? object.item ?? '掉落物'} × ${object.count ?? 1}`, () => {
      const result = pickupItemFromContext(id);
      if (result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1000, feedback: `🫳 ${result.message}` });
      else sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${result.message}` });
    });
    items.push({ id: 'world:item-hint', label: '💡 右键掉落物可以捡回背包', enabled: false });
    appendLayerItem(items, object);
    return { title: def?.name ?? '掉落物', items };
  }

  if (object.kind === 'tnt') {
    if (object.fuseEndsAt) {
      items.push({ id: 'world:tnt-timer', label: `💥 正在燃烧（${Math.max(0, Math.ceil(((object.fuseEndsAt ?? Date.now()) - Date.now()) / 1000))} 秒）`, enabled: false });
    } else if (inRange && inventoryHasItem('flint_and_steel')) {
      menuAction(items, 'world:ignite-tnt', '🔥 点燃 TNT', () => {
        if (!worldEngine?.ignite(id)) return;
        sendActivity({ kind: 'action', stateId: 'mine', visual: 'ignite', durationMs: 1600, visualItem: 'flint_and_steel', feedback: '🔥 点燃了 TNT，4 秒后爆炸' });
        void logger?.write('info', 'tnt-ignited-by-menu');
      });
    } else {
      items.push({ id: 'world:tnt-locked', label: inRange ? '🔒 需要携带打火石' : '🔒 需要靠近 TNT 并携带打火石', enabled: false });
    }
    menuAction(items, 'world:mine-tnt', '⛏️ 挖掉并收回 TNT', () => void mineFromContext(id));
    appendMoveAndDelete(items, id, 'TNT');
    appendLayerItem(items, object);
    return { title: 'TNT', items };
  }

  if (object.kind === 'bed') {
    if (sleepingBedId === id) {
      menuAction(items, 'world:wake', '☀️ 唤醒史蒂夫', () => void actionWake().then(() => undefined));
    } else if (inRange) {
      menuAction(items, 'world:sleep', '😴 让史蒂夫躺下', () => {
        void sleepOnBed(id).then((result) => {
          if (result.ok) return;
          sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1200, feedback: `⚠️ ${result.message}` });
        });
      });
    } else {
      items.push({ id: 'world:sleep-locked', label: '🔒 需要靠近床才能躺下', enabled: false });
    }
    menuAction(items, 'world:mine-bed', '⛏️ 挖掉床并收回', () => void mineFromContext(id));
    appendMoveAndDelete(items, id, '床');
    appendLayerItem(items, object);
    return { title: '床', items };
  }

  if (object.kind === 'fluid') {
    const fluidName = object.fluid === 'water' ? '水源' : '岩浆源';
    const bucket = inventoryHasItem('bucket');
    if (object.source && inRange && bucket) {
      menuAction(items, 'world:pick-fluid', `🪣 收起${fluidName}`, () => void actionPickFluid(id));
    } else if (object.source) {
      items.push({ id: 'world:fluid-locked', label: inRange ? '🔒 需要手持空桶' : '🔒 需要靠近并手持空桶', enabled: false });
    }
    items.push({ id: 'world:fluid-hint', label: object.fluid === 'water' ? '💧 水会流动并灭火' : '🌋 岩浆会点燃附近方块', enabled: false });
    appendMoveAndDelete(items, id, fluidName);
    appendLayerItem(items, object);
    return { title: fluidName, items };
  }

  const def = object.block ? BLOCK_BY_ID[object.block] : undefined;
  const label = blockLabel(object);
  const work = workSpecForBlock(object.block);
  if (work) {
    if (activeWork?.id === id) {
      menuAction(items, 'world:stop-work', '🛑 停止工作', () => {
        stopActiveWork(true);
      });
    } else if (inRange) {
      menuAction(items, 'world:work', `🛠️ 使用${work.label}工作`, () => {
        const result = actionWork(id);
        if (!result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1000, feedback: `⚠️ ${result.message}` });
      });
    } else {
      items.push({ id: 'world:work-locked', label: `🔒 需要靠近${work.label}`, enabled: false });
    }
  }
  if (def?.shape === 'door') {
    menuAction(items, 'world:door', object.open ? '🚪 关上门' : '🚪 打开门', () => {
      worldEngine?.toggleDoor(id);
      sendActivity({ kind: 'interaction', stateId: 'idle', durationMs: 700, feedback: object.open ? '🚪 关上了门' : '🚪 打开了门' });
    });
  }
  if (def?.shape === 'stairs') {
    menuAction(items, 'world:facing', '🔄 翻转楼梯朝向', () => {
      worldEngine?.toggleFacing(id);
      sendActivity({ kind: 'interaction', stateId: 'idle', durationMs: 700, feedback: '🔄 楼梯朝向翻转了' });
    });
  }
  if (object.block === 'farmland') {
    if (object.crop) {
      if (object.crop.stage >= object.crop.maxStage) {
        menuAction(items, 'world:harvest', '🌾 收获成熟作物', () => {
          const result = actionHarvest(id);
          sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'happy' : 'idle', visual: result.ok ? 'happy' : undefined, durationMs: 1200, feedback: result.ok ? `🌾 ${result.message}` : `⚠️ ${result.message}` });
        });
      } else {
        items.push({ id: 'world:crop-growing', label: `🌱 生长中 ${object.crop.stage}/${object.crop.maxStage} 阶段`, enabled: false });
        if (mainSlotForItem('bone_meal')) {
          menuAction(items, 'world:bone-meal', '🦴 用骨粉催熟', () => {
            const result = actionBoneMeal(id);
            sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'happy' : 'idle', visual: result.ok ? 'place' : undefined, visualItem: 'bone_meal', durationMs: 1200, feedback: result.ok ? `🦴 ${result.message}` : `⚠️ ${result.message}` });
          });
        } else {
          items.push({ id: 'world:bone-meal-missing', label: '🔒 背包里没有骨粉', enabled: false });
        }
      }
    } else {
      const seeds = seedSlots().slice(0, 8);
      if (seeds.length) {
        const seedItems: WorldMenuItem[] = [];
        for (const entry of seeds) {
          menuAction(seedItems, `world:plant:${entry.stack.id}:${entry.index}`, `${ITEM_CATALOG[entry.stack.id]?.name ?? entry.stack.id} ×${entry.stack.count}`, () => {
            const result = actionPlant(id, entry.stack.id);
            sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'place' : 'idle', visual: result.ok ? 'place' : undefined, durationMs: 1000, feedback: result.ok ? `🌱 ${result.message}` : `⚠️ ${result.message}` });
          });
        }
        items.push({ id: 'world:plant', label: '🌱 种下作物', children: seedItems });
      } else {
        items.push({ id: 'world:plant-missing', label: '🔒 背包里没有种子', enabled: false });
      }
    }
  }
  if (def && !def.farmland && ['dirt', 'grass_block', 'coarse_dirt', 'podzol', 'mycelium'].includes(object.block ?? '')) {
    if (inRange && hotbarToolSlot('hoe')) {
      menuAction(items, 'world:hoe', '🪓 用锄头开垦成耕地', () => {
        const result = actionHoe(id);
        sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'place' : 'idle', visual: result.ok ? 'place' : undefined, durationMs: 1300, feedback: result.ok ? `🌱 ${result.message}` : `⚠️ ${result.message}` });
      });
    } else {
      items.push({ id: 'world:hoe-locked', label: inRange ? '🔒 快捷栏里没有锄头' : '🔒 需要靠近这块地', enabled: false });
    }
  }
  appendMoveAndDelete(items, id, label);
  menuAction(items, 'world:mine-block', `⛏️ 挖掉 ${label}`, () => void mineFromContext(id));
  appendLayerItem(items, object);
  return { title: label, items };
}

function toWorldClientPoint(screenX: number, screenY: number): { x: number; y: number } {
  return { x: Math.round(screenX - worldBounds.x), y: Math.round(screenY - worldBounds.y) };
}

function openWorldMenu(payload: WorldMenuPayload): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  worldMenuOpen = true;
  applyWorldMouse();
  worldWindow.webContents.send('world:menu', payload);
}

function closeWorldMenu(notifyRenderer = true): void {
  const wasOpen = worldMenuOpen;
  worldMenuOpen = false;
  worldMenuActions.clear();
  worldMenuTargets.clear();
  worldMenuTarget = undefined;
  if (wasOpen && notifyRenderer && worldWindow && !worldWindow.isDestroyed()) {
    worldWindow.webContents.send('world:menu-close');
  }
  applyWorldMouse();
}

function showPetMenu(pointX?: number, pointY?: number): void {
  if (!petWindow || petWindow.isDestroyed() || settings.clickThrough) return;
  void pointX;
  void pointY;
  const bounds = petWindow.getBounds();
  const workArea = screen.getDisplayMatching(bounds).workArea;
  let screenX = bounds.x + bounds.width / 2;
  let screenY = bounds.y + bounds.height + 10;
  if (screenY + 240 > workArea.y + workArea.height) {
    screenX = bounds.x + bounds.width + 10;
    screenY = Math.max(workArea.y + 8, bounds.y - 10);
    if (screenX + 250 > workArea.x + workArea.width) screenX = Math.max(workArea.x + 8, bounds.x - 250);
  }
  const client = toWorldClientPoint(screenX, screenY);
  worldMenuActions.clear();
  worldMenuTargets.clear();
  worldMenuTarget = undefined;
  const items = buildPetMenuItems();
  openWorldMenu({ source: 'pet', title: currentName(), x: client.x, y: client.y, items });
}

function showWorldMenu(id: string, x?: number, y?: number): void {
  if (!worldEngine || !worldWindow || settings.clickThrough) return;
  const object = worldEngine.publicObjectById(id);
  if (!object) return;
  worldMenuActions.clear();
  worldMenuTargets.clear();
  worldMenuTarget = id;
  const menu = buildWorldMenuItems(id);
  if (!menu) return;
  menu.items.push({ id: 'world:cancel', label: '取消', enabled: true });
  worldMenuActions.set('world:cancel', () => undefined);
  const screenX = typeof x === 'number' && Number.isFinite(x) ? x : object.x - worldBounds.x + 32;
  const screenY = typeof y === 'number' && Number.isFinite(y) ? y : object.y - worldBounds.y + 32;
  openWorldMenu({ source: 'world', title: menu.title, x: Math.round(screenX), y: Math.round(screenY), items: menu.items });
}

async function actionPickFluid(id: string): Promise<void> {
  const result = pickFluidFromContext(id);
  if (result.ok) {
    companion?.unlock('first_fluid');
    sendActivity({ kind: 'action', stateId: 'place', durationMs: 1500, visual: 'place', feedback: result.message });
  } else sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${result.message}` });
}

function createTray(): void {
  if (!spec.features.tray) return;
  const resolvedTrayIconPath = path.resolve(__dirname, trayIconPath);
  const trayImage = nativeImage.createFromPath(resolvedTrayIconPath);
  if (trayImage.isEmpty()) throw new Error(`Tray icon is empty: ${resolvedTrayIconPath}`);
  tray = new Tray(trayImage.resize({ width: 32, height: 32, quality: 'best' }));
  tray.setToolTip(spec.app.name);
  refreshTrayMenu();
  tray.on('click', () => petWindow?.isVisible() ? petWindow.hide() : petWindow?.show());
}

function refreshTrayMenu(): void {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `🐾 显示${currentName()}`, click: showPet },
    { label: `🏠 ${currentName()}的小屋`, click: showDashboard },
    { label: '⏰ 提醒与专注', click: showDashboard },
    { label: settings.clickThrough ? '🖱️ 关闭鼠标穿透' : '🖱️ 开启鼠标穿透', click: () => void saveSettings({ ...settings, clickThrough: !settings.clickThrough }) },
    { type: 'separator' },
    { label: '🚪 退出', click: () => requestQuit() },
  ]));
}

async function saveSettings(next: Settings): Promise<Settings> {
  settings = next;
  await atomicWriteJson(userFile('settings.json'), settings);
  applyPetSettings();
  syncWorldSelection();
  restartTypingListener();
  refreshTrayMenu();
  return settings;
}

function broadcastTypingStatus(): void {
  for (const window of [petWindow, reminderWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('typing:status', typingStatus);
  }
}

function restartTypingListener(): void {
  typingListener.stop();
  typingStatus = typingListener.start(settings.typingReaction, () => {
    const state = stateForTrigger('typing:activity');
    sendActivity({ kind: 'typing', stateId: state?.id, durationMs: 500 });
  });
  broadcastTypingStatus();
  void logger?.write(typingStatus.enabled ? 'info' : 'warn', 'typing-listener-status', typingStatus as unknown as Record<string, unknown>);
}

function clearReminderTimer(id: string): void {
  const timer = reminderTimers.get(id);
  if (timer) clearTimeout(timer);
  reminderTimers.delete(id);
}

function clearCardTimer(id: string): void {
  const timer = cardTimers.get(id);
  if (timer) clearTimeout(timer);
  cardTimers.delete(id);
}

async function persistReminders(): Promise<void> { await atomicWriteJson(userFile('reminders.json'), reminders); }
async function persistCards(): Promise<void> { await atomicWriteJson(userFile('cards.json'), { version: 2, cards }); }

/** 当前应该出现在卡片堆里的卡（已到点、没被完成/丢弃）。 */
function dueCardList(): ReminderCard[] {
  return dueCards(cards, new Date(), reminderPrefs.maxCardsOnScreen + 6);
}

function broadcastCards(): void {
  if (!reminderWindow || reminderWindow.isDestroyed()) return;
  reminderWindow.webContents.send('cards:state', dueCardList());
}

function hideReminderIfEmpty(): void {
  if (!reminderWindow || reminderWindow.isDestroyed()) return;
  if (dueCardList().length === 0 && notices.length === 0) reminderWindow.hide();
}

function surfaceCards(): void {
  if (!spec.features.reminders || !reminderWindow) return;
  positionAbovePet(reminderWindow);
  // 提醒 2.0：到点只显示、不抢键盘焦点，避免打字被打断。
  reminderWindow.showInactive();
  broadcastCards();
  if (notices.length > 0) reminderWindow.webContents.send('notice:show', notices[notices.length - 1]!);
}

function scheduleQuietWake(): void {
  if (quietTimer) return;
  const wait = quietEndAt(reminderPrefs, new Date()).getTime() - Date.now();
  quietTimer = setTimeout(() => {
    quietTimer = undefined;
    if (dueCardList().length > 0) surfaceCards();
  }, Math.max(1000, wait));
}

async function handleCardDue(id: string): Promise<void> {
  const current = cards.find((item) => item.id === id);
  if (!current) return;
  const revived = reviveCard(current, new Date());
  cards = cards.map((item) => (item.id === id ? revived : item));
  if (!isDue(revived)) return;
  if (isQuietAt(reminderPrefs, new Date())) {
    await persistCards();
    if (dueCardList().length > 0) scheduleQuietWake();
    return;
  }
  await persistCards();
  surfaceCards();
  if (revived.kind === 'task' && revived.sourceId) {
    void companion?.markReminded(revived.sourceId, revived.title === '任务快到期' ? 'lead' : 'due');
  }
  const state = stateForTrigger('reminder:due');
  sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 1800, feedback: `${revived.title}：${revived.body.slice(0, 12)}` });
}

function scheduleCardTimer(card: ReminderCard): void {
  clearCardTimer(card.id);
  const at = card.status === 'snoozed' && card.snoozeUntil ? card.snoozeUntil : card.dueAt;
  const delay = Date.parse(at) - Date.now();
  if (!Number.isFinite(delay)) return;
  if (delay <= 0) {
    void handleCardDue(card.id);
    return;
  }
  cardTimers.set(card.id, setTimeout(() => {
    cardTimers.delete(card.id);
    void handleCardDue(card.id);
  }, delay));
}

/** 造一张卡并排队；同源同正文在去重窗口内不重复造。 */
async function pushCard(card: ReminderCard): Promise<ReminderCard | undefined> {
  if (!spec.features.reminders) return undefined;
  const hit = dedupeHit(cards, card, reminderPrefs.dedupeWindowMinutes);
  if (hit) return hit;
  cards = [...cards, card].slice(-120);
  await persistCards();
  scheduleCardTimer(card);
  if (isDue(card)) {
    if (isQuietAt(reminderPrefs, new Date())) {
      if (dueCardList().length > 0) scheduleQuietWake();
    } else {
      surfaceCards();
    }
    const state = stateForTrigger('reminder:due');
    sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 2200, feedback: `${card.title}：${card.body.slice(0, 12)}` });
  }
  return card;
}

async function finishCard(id: string, status: 'done' | 'dismissed'): Promise<boolean> {
  const card = cards.find((item) => item.id === id);
  if (!card) return false;
  cards = cards.map((item) => (item.id === id ? { ...item, status } : item));
  clearCardTimer(id);
  if (card.kind === 'custom') {
    reminders = reminders.filter((item) => item.id !== id);
    await persistReminders();
  }
  await persistCards();
  broadcastCards();
  hideReminderIfEmpty();
  return true;
}

/** 任务卡：到期前 N 分钟一张、到点一张；body 带截止时刻和备注。 */
function createTaskCard(task: CompanionTask, phase: 'lead' | 'due', at: Date): ReminderCard {
  const dueText = task.dueAt
    ? new Date(task.dueAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';
  const label = phase === 'lead' ? `还有 ${reminderPrefs.taskLeadMinutes} 分钟到期` : '现在到期';
  const progress = taskProgress(task);
  return {
    id: randomUUID(),
    kind: 'task',
    title: phase === 'lead' ? '任务快到期' : '任务到期',
    body: `${task.title}${dueText ? ` · ${dueText}` : ''} ${label}${task.note ? ` · ${task.note}` : ''}`,
    dueAt: at.toISOString(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    priority: 1,
    sourceId: task.id,
    ...(progress !== undefined ? { percent: progress } : {}),
    actions: ['complete', 'snooze'],
  };
}

async function dismissCardsForTask(taskId: string): Promise<void> {
  const affected = cards.filter((card) => card.sourceId === taskId
    && (card.status === 'pending' || card.status === 'snoozed'));
  if (affected.length === 0) return;
  for (const card of affected) clearCardTimer(card.id);
  cards = cards.map((card) => (affected.some((item) => item.id === card.id) ? { ...card, status: 'dismissed' } : card));
  await persistCards();
  broadcastCards();
  hideReminderIfEmpty();
}

/** 排任务的提醒：到期前 N 分钟 + 到点各一张，里程碑写回任务避免重启后重弹。 */
async function scheduleTaskCards(task: CompanionTask): Promise<void> {
  if (!spec.features.reminders || task.done || !task.dueAt) return;
  const due = Date.parse(task.dueAt);
  if (!Number.isFinite(due)) return;
  const now = Date.now();
  const labels = task.remindedAt ?? [];
  const existing = cards.filter((card) => card.sourceId === task.id
    && (card.status === 'pending' || card.status === 'snoozed'));
  const plan: Array<{ phase: 'lead' | 'due'; at: number }> = [];
  const lead = due - reminderPrefs.taskLeadMinutes * 60_000;
  if (reminderPrefs.taskLeadMinutes > 0 && lead > now && !labels.includes('lead')) plan.push({ phase: 'lead', at: lead });
  if (due > now && !labels.includes('due')) plan.push({ phase: 'due', at: due });
  for (const step of plan) {
    const atIso = new Date(step.at).toISOString();
    if (existing.some((card) => card.dueAt === atIso)) continue;
    await pushCard(createTaskCard(task, step.phase, new Date(step.at)));
  }
}

/** 起点漏排的任务（例如手动改过 dueAt）在启动时补齐。 */
async function reconcileTaskCards(): Promise<void> {
  const tasks = companion?.snapshot().tasks ?? [];
  for (const task of tasks) await scheduleTaskCards(task);
}

async function snoozeCardById(id: string, minutes: number): Promise<boolean> {
  const card = cards.find((item) => item.id === id);
  if (!card) return false;
  const result = snoozeCard(card, minutes, new Date());
  if (!result.ok) return false;
  cards = cards.map((item) => (item.id === id ? result.card : item));
  clearCardTimer(id);
  scheduleCardTimer(result.card);
  await persistCards();
  broadcastCards();
  hideReminderIfEmpty();
  return true;
}

async function openPocket(): Promise<void> {
  if (!spec.features.filePocket) throw new Error('File pocket is disabled');
  const directory = filePocket();
  await mkdir(directory, { recursive: true });
  const failure = await shell.openPath(directory);
  if (failure) throw new Error(failure);
}

function autoLaunchEnabled(): boolean {
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
}

function setAutoLaunch(enabled: boolean): boolean {
  app.setLoginItemSettings({ openAtLogin: enabled });
  return autoLaunchEnabled();
}

function registerIpc(): void {
  if (process.env.PET_E2E === '1') {
    ipcMain.handle('runtime:e2e-snapshot', (event) => {
      assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
      return (globalThis as typeof globalThis & { __PET_E2E__?: { snapshot: () => unknown } }).__PET_E2E__?.snapshot();
    });
    ipcMain.handle('runtime:e2e-quit', (event) => {
      assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
      setTimeout(() => { isQuitting = true; app.quit(); }, 0);
    });
  }
  ipcMain.handle('runtime:renderer-ready', async (event, payload: unknown) => {
    const role = assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
    if (!payload || typeof payload !== 'object' || !('role' in payload) || payload.role !== role || !('bootstrapComplete' in payload) || payload.bootstrapComplete !== true) {
      throw new TypeError('Invalid renderer-ready report');
    }
    runtimeReadyRenderers.add(role);
    await commitRuntimeReady();
  });
  ipcMain.handle('runtime:renderer-failed', async (event, payload: unknown) => {
    const role = assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
    const message = payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
      ? payload.message.slice(0, 2000)
      : 'Unknown renderer bootstrap failure';
    await fatalExit(`${role}-renderer-bootstrap-failed`, new Error(message), { role });
  });
  ipcMain.handle('runtime:ready', async (event, report: unknown) => {
    assertSender(event, ['pet']);
    assertRuntimeReadyReport(report);
    const state = spec.states.find((item) => item.id === report.stateId);
    if (!state || !state.frames.includes(report.frame)) throw new Error('Runtime report references an unknown state/frame pair');
    if (report.assetCount !== expectedRuntimeAssets.size) throw new Error(`Runtime asset count mismatch: ${report.assetCount}/${expectedRuntimeAssets.size}`);
    if (report.naturalWidth !== 512 || report.naturalHeight !== 512) throw new Error('Runtime frame must be 512x512');
    runtimeRendererReport = report;
    await commitRuntimeReady();
  });
  ipcMain.handle('runtime:fail', async (event, report: unknown) => {
    assertSender(event, ['pet']);
    assertRuntimeFailureReport(report);
    await fatalExit('renderer-runtime-failed', new Error(report.message), report as unknown as Record<string, unknown>);
  });
  ipcMain.handle('settings:get', (event) => { assertSender(event, ['pet', 'reminder', 'dashboard']); return settings; });
  ipcMain.handle('settings:update', async (event, patch: unknown) => {
    assertSender(event, ['dashboard']);
    assertSettingsPatch(patch);
    return saveSettings(parseSettings({ ...settings, ...patch }));
  });
  ipcMain.handle('system:get-auto-launch', (event) => {
    assertSender(event, ['dashboard']);
    return autoLaunchEnabled();
  });
  ipcMain.handle('system:set-auto-launch', (event, enabled: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid auto launch value');
    return setAutoLaunch(enabled);
  });
  ipcMain.handle('profile:get', (event) => {
    assertSender(event, ['pet', 'reminder', 'dashboard']);
    return profile;
  });
  ipcMain.handle('profile:update', async (event, input: unknown) => {
    assertSender(event, ['dashboard']);
    assertProfileInput(input);
    profile = {
      displayName: input.displayName.trim(),
      title: (input.title ?? profile.title).trim() || '方块世界居民',
      personality: (input.personality ?? profile.personality).map((item) => item.trim()).filter(Boolean).slice(0, 8),
    };
    await persistProfile();
    broadcastProfile();
    refreshTrayMenu();
    return profile;
  });
  ipcMain.handle('notices:pending', (event) => { assertSender(event, ['reminder', 'dashboard']); return notices; });
  ipcMain.handle('notices:ack', async (event, id: unknown) => {
    assertSender(event, ['reminder']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid notice id');
    return ackNotice(id);
  });
  ipcMain.handle('companion:get', (event) => {
    assertSender(event, ['dashboard']);
    return companion?.snapshot();
  });
  ipcMain.handle('companion:start-focus', async (event, minutes: unknown, mode: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > 60) throw new TypeError('Invalid focus minutes');
    if (mode !== undefined && mode !== 'focus' && mode !== 'break') throw new TypeError('Invalid focus mode');
    const snapshot = await companion?.startFocus(minutes, mode ?? 'focus');
    sendActivity(mode === 'break'
      ? { kind: 'action', stateId: 'idle', visual: 'sit', durationMs: 5000, feedback: `☕ 休息 ${Math.round(minutes)} 分钟，史蒂夫坐下等你。` }
      : { kind: 'action', stateId: 'idle', visual: 'mine', durationMs: 0, visualItem: 'diamond_pickaxe', feedback: `⏱️ 专注 ${Math.round(minutes)} 分钟开始。` });
    return snapshot;
  });
  ipcMain.handle('companion:cancel-focus', async (event) => {
    assertSender(event, ['dashboard', 'reminder']);
    const snapshot = await companion?.cancelFocus();
    if (snapshot) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: '⏹️ 这一轮专注已结束。' });
    return snapshot;
  });
  ipcMain.handle('companion:start-break', async (event) => {
    assertSender(event, ['dashboard', 'reminder']);
    const snapshot = await companion?.startBreak();
    sendActivity({ kind: 'action', stateId: 'idle', visual: 'sit', durationMs: 5000, feedback: '☕ 休息 5 分钟，史蒂夫坐下等你。' });
    return snapshot;
  });
  ipcMain.handle('companion:add-task', async (event, title: unknown, category: unknown, meta: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof title !== 'string' || title.trim().length < 1 || title.length > 48) throw new TypeError('Invalid task title');
    if (category !== '生存' && category !== '建造' && category !== '探索' && category !== '生活') throw new TypeError('Invalid task category');
    const cleanMeta = meta && typeof meta === 'object' ? meta as Record<string, unknown> : {};
    const dueAt = typeof cleanMeta.dueAt === 'string' && Number.isFinite(Date.parse(cleanMeta.dueAt)) ? cleanMeta.dueAt : undefined;
    const priority = cleanMeta.priority === 'low' || cleanMeta.priority === 'high' ? cleanMeta.priority : undefined;
    const note = typeof cleanMeta.note === 'string' ? cleanMeta.note.slice(0, 120) : undefined;
    const snapshot = await companion?.addTask(title, category, { dueAt, priority, note });
    const task = companion?.snapshot().tasks.find((item) => item.title === title.trim() && !item.done);
    if (task) await scheduleTaskCards(task);
    return snapshot;
  });
  ipcMain.handle('companion:toggle-task', async (event, id: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid task id');
    const snapshot = await companion?.toggleTask(id);
    const task = companion?.taskById(id);
    if (task?.done) await dismissCardsForTask(id);
    else if (task) await scheduleTaskCards(task);
    return snapshot;
  });
  ipcMain.handle('companion:remove-task', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid task id');
    await dismissCardsForTask(id);
    return companion?.removeTask(id);
  });
  ipcMain.handle('companion:add-subtask', async (event, taskId: unknown, title: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof taskId !== 'string' || taskId.length > 100) throw new TypeError('Invalid task id');
    if (typeof title !== 'string' || title.trim().length < 1 || title.length > 48) throw new TypeError('Invalid subtask title');
    return companion?.addSubtask(taskId, title);
  });
  ipcMain.handle('companion:toggle-subtask', async (event, taskId: unknown, subtaskId: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof taskId !== 'string' || taskId.length > 100) throw new TypeError('Invalid task id');
    if (typeof subtaskId !== 'string' || subtaskId.length > 100) throw new TypeError('Invalid subtask id');
    return companion?.toggleSubtask(taskId, subtaskId);
  });
  ipcMain.handle('companion:remove-subtask', async (event, taskId: unknown, subtaskId: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof taskId !== 'string' || taskId.length > 100) throw new TypeError('Invalid task id');
    if (typeof subtaskId !== 'string' || subtaskId.length > 100) throw new TypeError('Invalid subtask id');
    return companion?.removeSubtask(taskId, subtaskId);
  });
  ipcMain.handle('reminders:list', (event) => { assertSender(event, ['dashboard', 'reminder']); return reminders; });
  ipcMain.handle('reminders:save', async (event, input: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    assertReminderInput(input);
    const reminder: Reminder = { id: randomUUID(), text: input.text.trim(), dueAt: new Date(input.dueAt).toISOString(), createdAt: new Date().toISOString() };
    reminders.push(reminder);
    await persistReminders();
    await pushCard(createCustomCard({ id: reminder.id, text: reminder.text, dueAt: reminder.dueAt, createdAt: reminder.createdAt }));
    return reminder;
  });
  ipcMain.handle('reminders:remove', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid reminder id');
    const oldLength = reminders.length;
    reminders = reminders.filter((item) => item.id !== id);
    clearReminderTimer(id);
    await persistReminders();
    await finishCard(id, 'dismissed');
    return oldLength !== reminders.length;
  });
  ipcMain.handle('cards:list', (event) => { assertSender(event, ['dashboard', 'reminder']); return dueCardList(); });
  ipcMain.handle('cards:complete', async (event, id: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    return finishCard(id, 'done');
  });
  ipcMain.handle('cards:dismiss', async (event, id: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    return finishCard(id, 'dismissed');
  });
  ipcMain.handle('cards:snooze', async (event, id: unknown, minutes: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > 720) throw new TypeError('Invalid snooze minutes');
    return snoozeCardById(id, minutes);
  });
  ipcMain.handle('prefs:get', (event) => { assertSender(event, ['dashboard', 'reminder']); return reminderPrefs; });
  ipcMain.handle('prefs:update', async (event, patch: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    reminderPrefs = mergeReminderPrefs(reminderPrefs, patch);
    await atomicWriteJson(userFile('reminder-prefs.json'), reminderPrefs);
    for (const card of cards) scheduleCardTimer(card);
    if (dueCardList().length > 0) surfaceCards();
    return reminderPrefs;
  });
  ipcMain.handle('interactions:list', (event) => { assertSender(event, ['pet', 'dashboard']); return spec.experience.interactions; });
  ipcMain.handle('interactions:stats', (event) => { assertSender(event, ['pet', 'dashboard']); normalizeStatsDay(); return publicStats(); });
  ipcMain.handle('interactions:trigger', async (event, id: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    assertInteractionId(id);
    return triggerInteraction(id);
  });
  ipcMain.handle('survival:get', (event) => { assertSender(event, ['pet', 'dashboard']); return survival?.snapshot(); });
  ipcMain.handle('inventory:get', (event) => { assertSender(event, ['pet', 'dashboard']); return inventory?.snapshot(); });
  ipcMain.handle('inventory:equipment', (event) => { assertSender(event, ['pet', 'dashboard']); return inventory?.equipment(); });
  ipcMain.handle('inventory:creative', (event) => { assertSender(event, ['dashboard']); return ITEM_CATALOG; });
  ipcMain.handle('inventory:take', (event, ref: unknown): CursorDrop => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    const result = inventory.take(ref);
    return { stack: result.stack, snapshot: result.snapshot };
  });
  ipcMain.handle('inventory:put', (event, ref: unknown, stack: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    assertItemStack(stack);
    const result = inventory.put(ref, stack);
    return { remaining: result.remaining, snapshot: result.snapshot };
  });
  ipcMain.handle('inventory:quick-move', (event, ref: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    return inventory.quickMove(ref);
  });
  ipcMain.handle('inventory:select', (event, index: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    if (typeof index !== 'number') throw new TypeError('Invalid hotbar index');
    return inventory.select(index);
  });
  ipcMain.handle('inventory:give', (event, id: unknown, count: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    if (typeof id !== 'string') throw new TypeError('Invalid item id');
    return inventory.creativeGive(id, typeof count === 'number' ? count : 1);
  });
  ipcMain.handle('inventory:destroy-cursor', (event, stack: unknown, count: unknown): ItemDestroyResult => {
    assertSender(event, ['dashboard']);
    assertItemStack(stack);
    return destroyCursorCore(stack, typeof count === 'number' ? count : stack.count);
  });
  ipcMain.handle('inventory:destroy-slot', (event, ref: unknown, count: unknown): ItemDestroyResult => {
    assertSender(event, ['dashboard']);
    assertSlotRef(ref);
    return destroySlotCore(ref, typeof count === 'number' ? count : 1);
  });
  ipcMain.handle('inventory:drop-cursor', (event, stack: unknown, count: unknown): ItemDropResult => {
    assertSender(event, ['dashboard']);
    assertItemStack(stack);
    return dropCursorCore(stack, typeof count === 'number' ? count : stack.count);
  });
  ipcMain.handle('inventory:drop-slot', (event, ref: unknown, count: unknown): ItemDropResult => {
    assertSender(event, ['dashboard']);
    assertSlotRef(ref);
    return dropSlotCore(ref, typeof count === 'number' ? count : 1);
  });
  ipcMain.handle('action:feed', (event, itemId: unknown, slot: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid food id');
    if (slot !== undefined) assertSlotRef(slot);
    return actionFeed(itemId as string | undefined, slot as SlotRef | undefined);
  });
  ipcMain.handle('action:drink', (event, itemId: unknown, slot: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid potion id');
    if (slot !== undefined) assertSlotRef(slot);
    return actionDrink(itemId as string | undefined, slot as SlotRef | undefined);
  });
  ipcMain.handle('action:place-block', (event, blockId: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (blockId !== undefined && typeof blockId !== 'string') throw new TypeError('Invalid block id');
    return actionPlaceBlock(blockId as string | undefined);
  });
  ipcMain.handle('action:place-tnt', (event) => { assertSender(event, ['pet', 'dashboard']); return actionPlaceTnt(); });
  ipcMain.handle('action:sleep', (event) => { assertSender(event, ['pet', 'dashboard']); return actionSleep(); });
  ipcMain.handle('action:wake', (event) => { assertSender(event, ['pet', 'dashboard']); return actionWake(); });
  ipcMain.handle('action:bucket', (event, fluid: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (fluid !== 'water' && fluid !== 'lava' && fluid !== 'empty') throw new TypeError('Invalid bucket fluid');
    return actionBucket(fluid);
  });
  ipcMain.handle('world:get', (event) => { assertSender(event, ['world', 'dashboard']); return worldEngine?.snapshot(); });
  ipcMain.handle('world:hover', (event, id: unknown) => {
    assertSender(event, ['world']);
    if (id !== null && typeof id !== 'string') throw new TypeError('Invalid world hover id');
    worldHovered = Boolean(id) && !settings.clickThrough;
    if (!worldMenuOpen) applyWorldMouse();
  });
  ipcMain.handle('world:context', (event, id: unknown, x: unknown, y: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid world object id');
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x))) throw new TypeError('Invalid menu x');
    if (y !== undefined && (typeof y !== 'number' || !Number.isFinite(y))) throw new TypeError('Invalid menu y');
    if (settings.clickThrough) return;
    showWorldMenu(id, x, y);
  });
  ipcMain.handle('world:menu-select', async (event, id: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || id.length > 120) throw new TypeError('Invalid menu item id');
    const action = worldMenuActions.get(id);
    if (!action) return;
    const target = worldMenuTargets.get(id);
    closeWorldMenu();
    if (target) {
      const approached = await approachWorldObject(target);
      if (!approached) {
        sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1100, feedback: '⚠️ 走不过去，目标周围被挡住了' });
        return;
      }
    }
    try {
      await action();
    } catch (error) {
      void logger?.write('error', 'menu-action-failed', { id, message: error instanceof Error ? error.message : String(error) });
    }
  });
  ipcMain.handle('world:menu-close', (event) => {
    assertSender(event, ['world']);
    closeWorldMenu(false);
  });
  ipcMain.handle('world:pickup', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => pickupItemFromContext(id));
  });
  ipcMain.handle('world:select-cell', (event, col: unknown, row: unknown) => {
    assertSender(event, ['world']);
    if (typeof col !== 'number' || !Number.isInteger(col) || typeof row !== 'number' || !Number.isInteger(row)) {
      throw new TypeError('Invalid world cell');
    }
    const bounds = petBounds();
    if (!bounds || !worldEngine) return worldEngine?.snapshot();
    if (!cellInPlacementRange(bounds, { col, row })) return worldEngine.snapshot();
    precisionCell = { col, row };
    syncWorldSelection(bounds);
    return worldEngine.snapshot();
  });
  ipcMain.handle('world:clear-selection', (event) => {
    assertSender(event, ['world']);
    precisionCell = undefined;
    syncWorldSelection();
    return worldEngine?.snapshot();
  });
  ipcMain.handle('world:place-block', async (event, blockId: unknown, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (blockId !== undefined && typeof blockId !== 'string') throw new TypeError('Invalid block id');
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeBlockCore(blockId as string | undefined, parsed);
  });
  ipcMain.handle('world:place-tnt', async (event, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeTntCore(parsed);
  });
  ipcMain.handle('world:place-bed', async (event, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeBedCore(parsed);
  });
  ipcMain.handle('world:hoe', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionHoe(id));
  });
  ipcMain.handle('world:plant', async (event, id: unknown, seedItemId: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof seedItemId !== 'string') throw new TypeError('Invalid planting request');
    return approachAndRun(id, () => actionPlant(id, seedItemId));
  });
  ipcMain.handle('world:harvest', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionHarvest(id));
  });
  ipcMain.handle('world:bone-meal', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionBoneMeal(id));
  });
  ipcMain.handle('world:work', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionWork(id));
  });
  ipcMain.handle('world:stop-work', (event) => {
    // 桌宠窗口拖动/点击史蒂夫时也会停止工作，这是合法的 UI 操作。
    assertSender(event, ['pet', 'world']);
    if (!activeWork) return { ok: true, message: '史蒂夫现在没有在工作' };
    stopActiveWork(true);
    return { ok: true, message: '史蒂夫停下了手里的工作' };
  });
  ipcMain.handle('world:move-object', (event, id: unknown, cell: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    const parsed = parseCell(cell);
    if (!parsed) throw new TypeError('Invalid world cell');
    // 拖动物体时如果它正在被使用，先停止工作循环，避免工作计时器继续引用被拖走的方块。
    if (activeWork?.id === id) stopActiveWork(true);
    const moved = worldEngine?.moveToCell(id, parsed);
    return moved ? { ok: true, message: '移动成功' } : { ok: false, message: '目标格被挡住了' };
  });
  ipcMain.handle('world:delete-object', (event, id: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    if (activeWork?.id === id) stopActiveWork(true);
    const deleted = worldEngine?.deleteById(id);
    return deleted ? { ok: true, message: '删除成功' } : { ok: false, message: '这个物体已经不存在了' };
  });
  ipcMain.handle('world:spawn-pet', (event, species: unknown, cell: unknown): ActionResult => {
    assertSender(event, ['world', 'dashboard']);
    if (species !== 'wolf' && species !== 'cat') throw new TypeError('Invalid pet species');
    const parsed = cell === undefined ? undefined : parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const target = parsed ?? (() => {
      const pet = petBounds();
      if (!pet || !worldEngine) return undefined;
      const feet = worldEngine.feetCell(pet);
      return { col: feet.col, row: Math.max(0, feet.row - 1) };
    })();
    if (!target) return { ok: false, message: '史蒂夫还没站到世界里' };
    const spawned = worldEngine?.spawnPet(species, target);
    return spawned
      ? { ok: true, message: `生成了一只${species === 'wolf' ? '狼' : '猫'}` }
      : { ok: false, message: '这一格放不下宠物' };
  });
  ipcMain.handle('world:feed-pet', (event, id: unknown, itemId: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof itemId !== 'string') throw new TypeError('Invalid feed arguments');
    const result = worldEngine?.feedPet(id, itemId);
    if (!result) return { ok: false, message: '宠物已经不在了' };
    if (!result.ate) return { ok: false, message: '它不吃这个' };
    return { ok: true, message: result.tamed ? '驯服成功！' : '它吃了，再喂一次试试' };
  });
  ipcMain.handle('world:sit-pet', (event, id: unknown, sitting: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof sitting !== 'boolean') throw new TypeError('Invalid sit arguments');
    const ok = worldEngine?.setPetSitting(id, sitting);
    return ok ? { ok: true, message: sitting ? '坐下了' : '站起来了' } : { ok: false, message: '只有驯服的宠物会听指令' };
  });
  ipcMain.handle('world:pet-follow', (event, id: unknown, follow: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof follow !== 'boolean') throw new TypeError('Invalid follow arguments');
    const ok = worldEngine?.setPetFollow(id, follow);
    return ok ? { ok: true, message: follow ? '开始跟随' : '改为自己游荡' } : { ok: false, message: '只有驯服的宠物听得懂' };
  });
  ipcMain.handle('world:pet-layer', (event, id: unknown, layer: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet layer id');
    if (layer !== 'desktop' && layer !== 'top') throw new TypeError('Invalid pet layer');
    const object = worldEngine?.publicObjectById(id);
    if (!object || object.kind !== 'pet') return { ok: false, message: '这只宠物已经不在了' };
    const current: ObjectLayer = object.layer === 'top' ? 'top' : 'desktop';
    if (current === layer) return { ok: true, message: layer === 'top' ? '已经在置顶层' : '已经在桌面层' };
    const changed = worldEngine!.setLayer(id, layer);
    const name = object.pet?.species === 'wolf' ? '狼' : '猫';
    return {
      ok: changed > 0,
      message: changed > 0
        ? (layer === 'top' ? `📌 ${name}浮到所有窗口之上了` : `🖥 ${name}回到桌面层，不再挡窗口`)
        : '层级没有变化',
    };
  });
  ipcMain.handle('world:mask-snapshot', (event): DesktopMaskPayload => {
    assertSender(event, ['world', 'dashboard', 'pet']);
    return { rects: desktopMaskRects(), available: bridgeReady };
  });
  ipcMain.handle('world:pet-interact', (event: IpcMainInvokeEvent, id: unknown, action: unknown, itemId: unknown): ActionResult => {
    assertSender(event, ['world', 'dashboard']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet interaction id');
    if (action !== 'feed' && action !== 'pet' && action !== 'carry' && action !== 'putdown') {
      throw new TypeError('Invalid pet interaction action');
    }
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid pet interaction item');
    return runPetInteraction(id, action, itemId);
  });
  ipcMain.handle('files:put', async (event, paths: unknown) => {
    assertSender(event, ['pet']);
    if (!spec.features.filePocket) throw new Error('File pocket is disabled');
    assertStringArray(paths);
    const destination = filePocket();
    await mkdir(destination, { recursive: true });
    const result = { copied: [] as string[], failed: [] as Array<{ source: string; reason: string }> };
    for (const source of paths) {
      try {
        if (!(await lstat(source)).isFile()) throw new Error('Only regular files are accepted');
        const target = await uniqueDestination(destination, path.basename(source));
        await copyFile(source, target);
        result.copied.push(target);
      } catch (error) {
        result.failed.push({ source, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return result;
  });
  ipcMain.handle('files:open-pocket', async (event) => { assertSender(event, ['pet', 'dashboard']); await openPocket(); });
  ipcMain.handle('window:drag-begin', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !spec.features.drag) return;
    // 拖动史蒂夫等于打断当前交互：停止工作循环、收起世界菜单、取消寻路；
    // 正躺在床上时被拖动，也按“被唤醒”处理，但窗口交给鼠标继续拖。
    if (sleepingBedId) leaveBed(false, true);
    if (activeWork) stopActiveWork(true);
    closeWorldMenu();
    precisionCell = undefined;
    approachToken += 1;
    // 被拎起来的时候不再"坐在窗口上"，松手后按新位置重新判定。
    cancelSit();
    dragSession = { bounds: petWindow.getBounds(), cursor: screen.getCursorScreenPoint() };
  });
  ipcMain.handle('window:drag-update', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !dragSession) return;
    petWindow.setBounds(draggedBounds(dragSession.bounds, dragSession.cursor, screen.getCursorScreenPoint()), false);
  });
  ipcMain.handle('window:drag-end', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !dragSession) return;
    dragSession = undefined;
    // 松手先看是不是落在某条窗口上沿上；坐上了就不再做贴边吸附。
    if (trySitOnWindow()) return;
    // 没坐上时记一条落点带：谁被哪条门槛挡掉，排查"压在沿上却坐不上去"用。
    if (bridgeReady && petWindow && !petWindow.isDestroyed() && windowBridge.list.length) {
      const petRect = petWindow.getBounds();
      void logger?.write('info', 'sit-probe', describeSitMiss(petRect, petRect.width, petWorkArea(), windowBridge.list));
    }
    if (settings.edgeSnap) {
      const point = screen.getCursorScreenPoint();
      const workArea = screen.getDisplayNearestPoint(point).workArea;
      petWindow.setBounds(snapBounds(petWindow.getBounds(), workArea), true);
      const state = stateForTrigger('window:edge-snap');
      sendActivity({ kind: 'edge-snap', stateId: state?.id, durationMs: 900 });
    }
  });
  ipcMain.handle('window:dashboard-drag-begin', (event) => {
    assertSender(event, ['dashboard']);
    if (!dashboardWindow) return;
    dashboardDragSession = { bounds: dashboardWindow.getBounds(), cursor: screen.getCursorScreenPoint() };
  });
  ipcMain.handle('window:dashboard-drag-update', (event) => {
    assertSender(event, ['dashboard']);
    if (!dashboardWindow || !dashboardDragSession) return;
    dashboardWindow.setBounds(draggedBounds(dashboardDragSession.bounds, dashboardDragSession.cursor, screen.getCursorScreenPoint()), false);
  });
  ipcMain.handle('window:dashboard-drag-end', (event) => {
    assertSender(event, ['dashboard']);
    dashboardDragSession = undefined;
  });
  ipcMain.handle('window:show-context-menu', (event, x: unknown, y: unknown) => {
    assertSender(event, ['pet']);
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x))) throw new TypeError('Invalid menu x');
    if (y !== undefined && (typeof y !== 'number' || !Number.isFinite(y))) throw new TypeError('Invalid menu y');
    showPetMenu(x, y);
  });
  ipcMain.handle('window:show-reminder', (event) => { assertSender(event, ['pet', 'dashboard']); showReminderComposer(); });
  ipcMain.handle('window:show-dashboard', (event) => { assertSender(event, ['pet']); showDashboard(); });
  ipcMain.handle('window:hide-reminder', (event) => { assertSender(event, ['reminder']); reminderWindow?.hide(); });
  ipcMain.handle('window:hide-dashboard', (event) => { assertSender(event, ['dashboard']); dashboardWindow?.hide(); });
  ipcMain.handle('window:set-dashboard-height', (event, height: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 560 || height > 1200) throw new TypeError('Invalid dashboard height');
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
    const bounds = dashboardWindow.getBounds();
    const workArea = screen.getDisplayMatching(bounds).workArea;
    const nextHeight = Math.min(Math.round(height), workArea.height);
    const nextY = Math.min(bounds.y, workArea.y + workArea.height - nextHeight);
    dashboardWindow.setBounds({ x: bounds.x, y: Math.max(workArea.y, nextY), width: bounds.width, height: nextHeight }, false);
  });
  ipcMain.handle('window:hide-pet', (event) => { assertSender(event, ['pet', 'dashboard']); hidePet(); });
}

function wireSurvivalAndWorld(): void {
  inventory = new InventoryStore(inventoryFilePath(app.getPath('userData')), () => {
    broadcastInventory();
  });
  survival = new SurvivalEngine(survivalFilePath(app.getPath('userData')), {
    onChange: () => broadcastSurvival(),
    onDamage: (amount, source) => {
      sendReaction({ kind: 'hurt', amount, source });
    },
    onDeath: () => {
      sendReaction({ kind: 'die' });
      sleepingBedId = null;
      sleepingRestoreBounds = null;
    },
    onRespawn: () => sendReaction({ kind: 'respawn' }),
  });
  worldEngine = new WorldEngine(worldFilePath(app.getPath('userData')), worldBounds, {
    onState: () => broadcastWorld(),
    onEvent: (event: WorldEvent) => {
      if (worldWindow && !worldWindow.isDestroyed()) worldWindow.webContents.send('world:event', event);
      if (event.type === 'explode') {
        companion?.unlock('first_tnt');
        sendReaction({ kind: 'explosion', source: event.source });
      }
    },
    onDrop: (itemId, count) => { inventory?.add(itemId, count); },
    onDamage: (amount, source) => { survival?.damage(amount, source); },
    onEnvironment: (environment) => { survival?.setEnvironment(environment); },
    onWake: () => {
      leaveBed(true, true);
    },
  });
  const initialBounds = petBounds();
  if (initialBounds) syncWorldSelection(initialBounds);
  worldTimer = setInterval(() => {
    const bounds = petBounds();
    if (bounds) {
      worldEngine?.setPetBounds(bounds);
      syncWorldSelection(bounds);
    }
    if (activeWork && worldEngine) {
      const object = worldEngine.publicObjectById(activeWork.id);
      const distance = object && bounds ? worldEngine.distanceToPet(activeWork.id, bounds) : undefined;
      if (!object || distance === undefined || distance > WORK_REACH) stopActiveWork(true);
    }
    worldEngine?.tick();
  }, 50);
  survivalTimer = setInterval(() => {
    survival?.tick();
    const armor = inventory?.armorSummary();
    if (armor) survival?.setArmor(armor.points, armor.toughness);
  }, 500);
}

async function initialize(): Promise<void> {
  await verifySourceAssetGate();
  logger = new JsonLogger(userFile('logs/app.jsonl'));
  settings = await readValidatedJson(userFile('settings.json'), defaultSettings, parseSettings);
  reminders = await readValidatedJson(userFile('reminders.json'), [] as Reminder[], parseReminders);
  reminderPrefs = await readValidatedJson(userFile('reminder-prefs.json'), DEFAULT_REMINDER_PREFS, parseReminderPrefs);
  const storedCards = await readValidatedJson(userFile('cards.json'), [] as ReminderCard[], (value) => {
    if (!value || typeof value !== 'object') throw new TypeError('Invalid cards file');
    return parseCards((value as Record<string, unknown>).cards);
  });
  // 没有 cards.json 时把旧版 reminders.json 迁过来（id 保持不变，和小屋列表对齐）。
  cards = storedCards.length > 0 ? storedCards : migrateLegacyReminders(reminders);
  if (storedCards.length === 0 && cards.length > 0) {
    try {
      await persistCards();
    } catch (error) {
      // 迁移写盘失败不该把启动拖死；内存里的卡片照常调度。
      await logger?.write?.('warn', 'cards-migrate-persist-failed', { message: error instanceof Error ? error.message : String(error) });
    }
  }
  stats = await readValidatedJson(userFile('pet-stats.json'), defaultStats, parsePersistedStats);
  profile = await readValidatedJson(userFile('profile.json'), profile, (value) => {
    if (!value || typeof value !== 'object') throw new TypeError('Invalid profile');
    const record = value as Record<string, unknown>;
    const name = typeof record.displayName === 'string' ? record.displayName.trim() : '';
    if (name.length < 1 || name.length > 16) throw new TypeError('Invalid displayName');
    const title = typeof record.title === 'string' ? record.title.trim() : '方块世界居民';
    const personality = Array.isArray(record.personality)
      ? record.personality.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 8)
      : [...spec.character.personality];
    return { displayName: name, title: title || '方块世界居民', personality };
  });
  notices = await readValidatedJson(userFile('notices.json'), [] as PetNotice[], parseNotices);
  companion = new CompanionStore(companionFilePath(app.getPath('userData')));
  companion.events.onChange = () => broadcastCompanion();
  companion.events.onFocusDue = (data) => { void handleFocusDue(data); };
  companion.events.onAchievement = (achievement) => {
    sendActivity({ kind: 'notify', stateId: 'happy', durationMs: 4200, feedback: `🏆 成就解锁：${achievement.title}` });
    const now = new Date().toISOString();
    void pushCard({
      id: randomUUID(),
      kind: 'achievement',
      title: `成就解锁：${achievement.title}`,
      body: achievement.desc,
      dueAt: now,
      createdAt: now,
      status: 'pending',
      priority: 0,
      sourceId: achievement.id,
      actions: ['complete', 'snooze'],
    });
    broadcastCompanion();
  };
  await companion.load();
  normalizeStatsDay();
  sessionStartedAt = Date.now();
  registerIpc();
  await logger.write('info', 'main-initializing', { platform: process.platform, arch: process.arch, version: spec.app.version, schemaVersion: spec.schemaVersion });

  const primary = screen.getPrimaryDisplay();
  worldBounds = { ...primary.workArea };
  wireSurvivalAndWorld();
  createWindows();
  createTray();
  startWindowBridge();
  // 屋子里的小窗会开关/拖动，遮罩按固定节拍补一次（内容没变就直接跳过）；
  // 每 5 拍再强制重发一次，兜住"渲染层晚挂监听"或丢消息的极端情况。
  let maskTick = 0;
  maskTimer = setInterval(() => {
    maskTick += 1;
    broadcastDesktopMask(maskTick % 5 === 0);
    followSitWindow();
  }, 400);
  await inventory?.restore();
  await survival?.restore();
  const restoredWorld = await worldEngine?.restore();
  if (inventory) {
    const armor = inventory.armorSummary();
    survival?.setArmor(armor.points, armor.toughness);
  }
  await logger.write('info', 'world-restored', { objects: restoredWorld ?? 0 });
  await persistProfile();

  signalWatcher = new SignalWatcher(signalDir(app.getPath('userData')), (signal) => {
    void enqueueNotice(signal).catch((error) => {
      void logger?.write('error', 'notice-enqueue-failed', { message: error instanceof Error ? error.message : String(error) });
    });
  });
  await signalWatcher.start();
  for (const card of cards) {
    if (card.status === 'pending' || card.status === 'snoozed') scheduleCardTimer(card);
  }
  await reconcileTaskCards();
  restartTypingListener();
  if (dueCardList().length > 0) {
    setTimeout(() => surfaceCards(), 1500);
  } else if (notices.length > 0) {
    setTimeout(() => {
      const latest = notices[notices.length - 1];
      if (latest) showNoticeWindow(latest);
    }, 1500);
  }
}

if (hasSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (e2eMode) petWindow.showInactive();
    else {
      petWindow.show();
      petWindow.focus();
    }
  });
  app.whenReady().then(() => {
    if (e2eMode) app.dock?.hide();
    return initialize();
  }).catch((error) => { void fatalExit('initialize-failed', error); });
} else {
  app.exit(0);
}

app.on('window-all-closed', () => { /* tray app stays alive */ });
app.on('before-quit', (event) => {
  if (quitPersisting) return;
  event.preventDefault();
  requestQuit();
});
app.on('render-process-gone', (_event, webContents, details) => {
  if (isQuitting || details.reason === 'clean-exit' || details.reason === 'killed') return;
  if (['crashed', 'oom', 'integrity-failure'].includes(details.reason)) {
    void fatalExit('render-process-gone', new Error(details.reason), { webContentsId: webContents.id, exitCode: details.exitCode });
  } else {
    void logger?.write('warn', 'render-process-gone', { webContentsId: webContents.id, reason: details.reason, exitCode: details.exitCode });
  }
});

process.on('uncaughtException', (error) => { void fatalExit('uncaught-exception', error, { stack: error.stack }); });
process.on('unhandledRejection', (reason) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  void fatalExit('unhandled-rejection', error, { stack: error.stack });
});
