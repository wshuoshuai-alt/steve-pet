import {
  app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, protocol, screen, session, shell, Tray,
  type Display,
  type IpcMainInvokeEvent,
} from 'electron';
import { spawn } from 'node:child_process';
import { copyFile, lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import specData from '../pet-spec.json';
import type {
  ActionResult,
  AlarmInput,
  CursorDrop,
  DesktopMaskPayload,
  DoubaoMonitorState,
  EquipmentSnapshot,
  GameModeFeatureSettings,
  InteractionResult,
  InventorySnapshot,
  ItemDestroyResult,
  ItemDropResult,
  LunarDateParts,
  OfficeModeState,
  PetInteractionEvent,
  PetNotice,
  PetProfile,
  PetReaction,
  PetSpec,
  PetStats,
  Reminder,
  ReminderCard,
  ReminderPrefs,
  AnniversaryCycleUnit,
  RendererRole,
  RuntimeFailureReport,
  RuntimeReadyReport,
  Settings,
  SlotRef,
  StateActivity,
  SurvivalSnapshot,
  SyncConnectionEvent,
  SyncUiState,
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
import { PET_ACTION_GROUPS, PET_ACTION_SPECS, type PetActionId, type PetActionSpec } from './shared/pet-actions';
import { clampBoundsToWorkArea, draggedBounds, snapBounds, type Point, type Rect } from './shared/drag';
import { WindowsBridge } from './main/windows-bridge';
import { AudioBridge } from './main/audio-bridge';
import { trayClickAction } from './main/tray-click';
import {
  canAttemptWindowSit, describeSitMiss, fallTargetY, followBounds, pickSitTarget, sitTopY, shouldDropSit, type SitSession,
} from './main/window-sit';
import { detectOfficeTrigger, pickOfficeTriggerWindow } from './main/office-detect';
import { initialModeTracker, manualExitGameTracker, stepModeTracker, type ModeTracker, type PetMode } from './main/pet-mode';
import { JsonLogger } from './main/logger';
import { installRpcDispatcher, rpcHandle } from './main/ipc/rpc';
import { BroadcastPipeline } from './main/ipc/broadcast';
import { captureDisplay, captureWindowLayer, stopCaptureHelper } from './main/efficiency/screen-capture';
import { atomicWriteJson, uniqueDestination } from './main/persistence';
import { TypingListener } from './main/typing-listener';
import { localDateKey, parsePersistedStats, parseReminders, parseSettings, type PersistedStats } from './main/data-validation';
import { defaultCompanionLayout } from './shared/companion-layout';
import { readValidatedJson } from './main/persistence';
import { monitorStatePath, readMonitorChannelState, SIGNAL_PREFIX, SignalWatcher, signalDir, type SignalPayload } from './main/signals';
import { noticeFromSignal, parseNotices } from './main/notices';
import { applyDoubaoMonitorSignal, IDLE_DOUBAO_MONITOR_STATE, latestUnackCriticalNotice } from './main/doubao-monitor';
import {
  DOUBAO_MONITOR_PROMPT, doubaoUserSkillDir, downloadMonitorMod, downloadMonitorPack, extensionStatus, installDoubaoSkill, integrationsRoot,
} from './main/extensions';
import { McMonitorService, type McMonitorAlert } from './main/mc-monitor';
import {
  MC_MONITOR_HOST, MC_MONITOR_PORT, parseMcMonitorRuleInputs, type McMonitorRuleInput, type McMonitorState,
} from './shared/mc-monitor';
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
import { CompanionStore, companionFilePath } from './main/companion';
import { AnniversaryStore, anniversaryFilePath } from './main/anniversary';
import { AlarmCenter, type AlarmFireEvent } from './main/alarms';
import { SyncPairingStore } from './main/sync/pairing';
import { SyncHub } from './main/sync/hub';
import { SyncDiscovery } from './main/sync/discovery';
import { lanHosts } from './main/sync/net';
import { renderQrDataUrl } from './main/sync/qr';
import type {
  SyncCommand, SyncCommandResult, SyncMcMonitorState, SyncMirroredPetState, SyncPairingPayload, SyncPetActionSpec,
  SyncPetEntry, SyncPetLiveState, SyncSnapshotData,
} from './shared/sync-protocol';
import { SYNC_MIRRORED_PET_STATES, SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES, isMirroredPetState } from './shared/sync-protocol';
import {
  anniversaryAnchor,
  anniversaryDaysElapsed,
  anniversaryCycleLabel,
  anniversaryDateKey,
  anniversaryDateLabel,
  anniversaryKey,
  anniversaryOrdinalLabel,
  nextAnniversary,
  parseAnniversaryDate,
} from './shared/anniversary';
import { isValidLunarDate, lunarToSolar } from './shared/lunar';
import { LIVESTOCK_BREED_FOODS, petMaxHealth } from './shared/pet-stats';
import { planFeed } from './shared/pet-feeding';
import {
  BLOCK_BY_ID, ITEM_CATALOG, PET_SPECIES_LABELS, catVariantLabel, isLivestockSpecies, type ItemStack, type ObjectLayer,
  type PetSpecies, type ToolKind, type WorldObject,
} from './shared/mc-catalog';
import { workSpecForBlock, type WorkSpec } from './main/work-blocks';
import { seedCrop } from './shared/farming';
import trayIconPath from './assets/tray/tray-icon.png';
import { EfficiencyStore, categoryOfFile, efficiencyRoot } from './main/efficiency/store';
import { readSystemSnapshot, listHeavyProcesses, boostSafe, boostSystem } from './main/efficiency/system';
import { defaultDockResults, searchEfficiency } from './main/efficiency/search';
import { searchSettingsGroups } from './shared/settings-search';
import { recognizeImage } from './main/efficiency/ocr';
import { scanMinecraft } from './main/efficiency/minecraft-scan';
import { assertEfficiencyItemInput, commandFieldIssues, commandFieldVisibility, renderCommandWithFields, type BoostResult, type BuiltinTool, type CaptureFinish, type CaptureOverlay, type CapturePayload, type CaptureSaveRequest, type CaptureSaveResult, type CaptureWindowRect, type EfficiencyAction, type EfficiencyDockState, type EfficiencyItemInput, type EfficiencyPaletteView, type EfficiencyRunResult, type EfficiencySearchResult, type EfficiencyState, type OrbRenderState, DEFAULT_ORB_FUNCTIONS, ORB_ACTIONS, EFFICIENCY_ACTION_LABELS, computeOrbLayout, hitOrbBall, isEfficiencyAction, normalizeHotkey } from './shared/efficiency';

const spec = specData as PetSpec;

// 自定义铃声走专用协议，避免把大文件塞进 data URL。
protocol.registerSchemesAsPrivileged([{
  scheme: 'pet-alarm',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

type Role = RendererRole;
let petWindow: BrowserWindow | undefined;
let reminderWindow: BrowserWindow | undefined;
let dashboardWindow: BrowserWindow | undefined;
let worldWindow: BrowserWindow | undefined;
let dockWindow: BrowserWindow | undefined;
let orbsWindow: BrowserWindow | undefined;
let captureWindow: BrowserWindow | undefined;
let efficiency: EfficiencyStore | undefined;
let alarmCenter: AlarmCenter | undefined;
let syncPairing: SyncPairingStore | undefined;
let syncHub: SyncHub | undefined;
let syncDiscovery: SyncDiscovery | undefined;
/** 本进程启动的唯一标识：手机端发现它变了就知道电脑重启过。 */
const SERVER_BOOT_ID = randomUUID();
/** 持久化的最近 50 条手机同步连接事件（同步服务尚未初始化时给面板兜底）。 */
let syncHistory: SyncConnectionEvent[] = [];
let mcMonitor: McMonitorService | undefined;
/** 史蒂夫当前动作（宠物渲染层上报，手机端镜像播放同名动画）。 */
let petLiveState: SyncPetLiveState = { stateId: 'idle', updatedAt: Date.now() };
let dockState: EfficiencyDockState = { mode: 'bar', visible: false };
let dockView: EfficiencyPaletteView = 'results';
let dockSaveTimer: ReturnType<typeof setTimeout> | undefined;
let dockDragSession: { bounds: Rect; cursor: Point } | undefined;
let dockHiddenByFullscreen = false;
let dockLoaded = false;
let pendingDockMessages: Array<{ channel: string; payload?: unknown }> = [];
let orbVisible = false;
let petOrbMouseBypass = false;
/** 宠物窗渲染层上报的贴身命中：光标像素真的落在史蒂夫身上才为 true。 */
let petBodyHoverReport = false;
/** applyPetMouseState 幂等记忆，避免每个轮询周期都调系统 API。 */
let petMouseIgnored = false;
let orbHitWindow: BrowserWindow | undefined;
let orbHitLoaded = false;
let orbHitShapeKey = '';
let orbLoaded = false;
let orbPendingState: OrbRenderState | undefined;
let orbPendingToast: string | undefined;
let orbToastRestoreTimer: ReturnType<typeof setTimeout> | undefined;
/** 悬浮球 toast（含错误提示）展示到什么时候；期间球层保持压在宠物窗口上方，避免 toast 被挡住。 */
let orbToastUntil = 0;
let orbHovered: EfficiencyAction | undefined;
let orbPollTimer: ReturnType<typeof setTimeout> | undefined;
let orbPolling = false;
let orbLastSignature = '';
let orbLayoutKey = '';
let orbPollKick: (() => void) | undefined;
let orbLastStatsAt = 0;
let orbStats: { cpuLoad: number; memPercent: number } = { cpuLoad: 0, memPercent: 0 };
let orbBalls: ReturnType<typeof computeOrbLayout> = [];
/** 光标离开“史蒂夫 + 球簇”后的收回倒计时；留一段缓冲，避免移向球的中途消失。 */
let orbHideAt = 0;
/**
 * 球层窗口预热状态。全屏透明置顶窗每次 show 都要重建合成面，首帧会吃掉几十毫秒，
 * 正好撞在入场动画的起跑线上——所以光标刚进史蒂夫边界就先把它“空着”放出来，
 * 真浮出时只剩内容变化；收回后也留一段时间不销毁，避免来回悬停反复付这笔钱。
 */
let orbWindowWarm = false;
let orbWarmAt = 0;
let orbWarmTimer: ReturnType<typeof setTimeout> | undefined;
/** 球层真正浮出的时刻：入场动画播完之前不做 z 序调整，否则会在动画中途卡一下。 */
let orbShownAt = 0;
let orbRaisedAt = 0;
const ORB_WARM_IDLE_MS = 6000;
const ORB_INTRO_MS = 620;
let petHover = false;
let dockShownAt = 0;
let capturePayload: CapturePayload | undefined;
/** 截图窗口常驻；这个标记表示“正在截图”，窗口是否存在不再代表占用。 */
let captureActive = false;
let captureWindowReady: Promise<void> | undefined;
let captureOrbsWereVisible = false;
let captureClosing = false;
let captureStarting = false;
let lastClipboardText = '';
let clipboardTimer: ReturnType<typeof setInterval> | undefined;
// ---- 三态模式：默认 / 办公（手动）/ 游戏（自动触发）----
// officeModeActive 表示“只剩史蒂夫头”的头模式（办公或游戏共用表现）；modeTracker.mode 区分具体模式。
let officeModeActive = false;
let officeOrigin: 'auto' | 'manual' | null = null;
let officeReason = '';
let modeTracker: ModeTracker = initialModeTracker();
let officeWorldWasVisible = false;
let officeDetectTimer: ReturnType<typeof setInterval> | undefined;
/** 头模式下世界层是隐藏的；右键菜单临时把它放出来，关菜单再收回去。 */
let worldShownForMenu = false;
/** 办公模式头窗边长基准：按 petScale 等比缩放（petScale 0.8 时正好是 44px）。 */
const OFFICE_HEAD_BASE_PX = 55;
function officeHeadSize(): number { return Math.round(OFFICE_HEAD_BASE_PX * settings.petScale); }
/** 进/出办公模式的过渡时长，窗口尺寸和相机用同一条曲线。 */
const OFFICE_MORPH_MS = 280;
let officeMorphTimer: ReturnType<typeof setInterval> | undefined;
/** 本次 applyPetSettings 是否要带过渡（只给进/出办公模式用，其余调用保持瞬时）。 */
let officeMorphing = false;

/** 办公模式窗口就是一颗头：正方形，不带任何 HUD 带。 */
function officeWindowSize(): { width: number; height: number } {
  const head = officeHeadSize();
  return { width: head, height: head };
}
/** 自己家的窗口（桌宠悬浮层、面板）参与 z 序，但不算"用户前台窗口"。 */
const OFFICE_SELF_PROCESSES = new Set(['stevepet.exe', 'electron.exe']);
let safeBoostAt = 0;
let systemBoostAt = 0;
let tray: Tray | undefined;
let inventory: InventoryStore | undefined;
let survival: SurvivalEngine | undefined;
let worldEngine: WorldEngine | undefined;
let companion: CompanionStore | undefined;
let anniversaries: AnniversaryStore | undefined;
let signalWatcher: SignalWatcher | undefined;
let criticalNoticeTimer: ReturnType<typeof setInterval> | undefined;
let logger: JsonLogger | undefined;
let settings: Settings;
let reminders: Reminder[] = [];
let notices: PetNotice[] = [];
let doubaoMonitorState: DoubaoMonitorState = { ...IDLE_DOUBAO_MONITOR_STATE };
/** 提醒卡队列（自定义提醒 / 专注完成）；外部信号仍走 notices，在渲染层合并成同一叠卡片。 */
let cards: ReminderCard[] = [];
/** 进入不允许弹提醒的模式/关闭弹窗开关的时刻；只补提示这之后到点的提醒，切模式不重弹旧提醒。 */
let remindersSuppressedSince: number | null = null;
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
/** 拖动时主进程自己按系统光标高频跟随：渲染层 pointermove 跟不上快甩，窗口会被甩在原地。 */
let dragPollTimer: ReturnType<typeof setInterval> | undefined;
let dragLastCursor: Point | undefined;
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
/** 声音中心：懒启动的常驻音频桥，首次请求时才拉起 PowerShell+WASAPI。 */
const audioBridge = new AudioBridge();
let bridgeReady = false;
let desktopMaskSignature = '';
/** 史蒂夫正坐在某条窗口上沿时记住它是谁。 */
let sitSession: SitSession | undefined;
/** 坐着跟别人窗口拖动时需要跟手：窗口桥采样从 400ms 提到 40ms，跳下来再降回去。 */
const SIT_FOLLOW_RATE_MS = 40;
const IDLE_FOLLOW_RATE_MS = 400;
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
let dashboardPrewarm = false;
let worldTimer: ReturnType<typeof setInterval> | undefined;
let survivalTimer: ReturnType<typeof setInterval> | undefined;
let anniversaryTimer: ReturnType<typeof setInterval> | undefined;
let maskTimer: ReturnType<typeof setInterval> | undefined;

/** 上次退出时的史蒂夫位置；下次启动直接落回原处，而不是屏幕居中。 */
interface WindowState {
  pet?: { x: number; y: number };
}
let windowState: WindowState = {};
let windowStateTimer: ReturnType<typeof setTimeout> | undefined;
let windowStatePollTimer: ReturnType<typeof setInterval> | undefined;
let petPositionReady = false;

function parseWindowState(value: unknown): WindowState {
  if (!value || typeof value !== 'object') return {};
  const pet = (value as Record<string, unknown>).pet;
  if (!pet || typeof pet !== 'object') return {};
  const record = pet as Record<string, unknown>;
  const x = typeof record.x === 'number' && Number.isFinite(record.x) ? Math.round(record.x) : undefined;
  const y = typeof record.y === 'number' && Number.isFinite(record.y) ? Math.round(record.y) : undefined;
  if (x === undefined || y === undefined) return {};
  if (Math.abs(x) > 100_000 || Math.abs(y) > 100_000) return {};
  return { pet: { x, y } };
}

function visiblePetPosition(): { x: number; y: number } | undefined {
  const saved = windowState.pet;
  if (!saved) return undefined;
  const visible = screen.getAllDisplays().some(({ workArea }) => (
    saved.x + 32 >= workArea.x
    && saved.x + 32 < workArea.x + workArea.width
    && saved.y + 32 >= workArea.y
    && saved.y + 32 < workArea.y + workArea.height
  ));
  return visible ? saved : undefined;
}

async function persistWindowState(): Promise<void> {
  await atomicWriteJson(userFile('window-state.json'), windowState);
}

function scheduleWindowStateSave(): void {
  if (windowStateTimer) clearTimeout(windowStateTimer);
  windowStateTimer = setTimeout(() => {
    windowStateTimer = undefined;
    void persistWindowState().catch(() => undefined);
  }, 400);
}

/** 拖动期间窗口每 10ms 搬一次，不用每个 move 事件都读位置/重置保存定时器；松手后统一记一次。 */
function trackPetPosition(): void {
  if (dragSession || !petPositionReady || !petWindow || petWindow.isDestroyed()) return;
  const bounds = petWindow.getBounds();
  if (windowState.pet && windowState.pet.x === bounds.x && windowState.pet.y === bounds.y) return;
  windowState.pet = { x: bounds.x, y: bounds.y };
  scheduleWindowStateSave();
}
const roles = new Map<number, Role>();
const broadcaster = new BroadcastPipeline(8);
broadcaster.register('pet', () => petWindow);
broadcaster.register('reminder', () => reminderWindow);
broadcaster.register('dashboard', () => dashboardWindow);
broadcaster.register('world', () => worldWindow);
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
  captureHide: false,
  petScale: spec.experience.petSizing.defaultScale,
  precisionPlacement: false,
  showPlacementGrid: true,
  pinyinFull: true,
  pinyinInitials: false,
  dockEnabled: true,
  dockAutoHideFullscreen: true,
  orbEnabled: true,
  orbFunctions: [...DEFAULT_ORB_FUNCTIONS],
  hotkeys: {},
  hotkeySearch: '',
  hotkeyCapture: '',
  theme: 'garden',
  activeSkin: '',
  skins: [],
  faceExpressions: true,
  officeMode: {
    enabled: true,
    reminderInterrupt: true,
    hotkey: '',
  },
  gameMode: {
    enabled: true,
    detectMode: 'whitelist',
    features: {
      hotkeys: true,
      screenshot: true,
      ocr: true,
      colorPick: true,
      clipboard: true,
      reminderPopup: true,
      orb: true,
    },
  },
  doubaoMonitor: { enabled: true },
  mcMonitor: { enabled: true, repeatMinutes: 0, muted: [] },
  audio: { deviceAliases: {} },
  companionLayout: defaultCompanionLayout(),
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

// ---- 手机同步（局域网直连）：电脑端是唯一权威，手机发命令、收快照 ----

/** 电脑端业务状态变了（喂食、背包、世界、伴侣、剪贴板、卡片…）→ 合并后推给已连手机。 */
function notifySyncChanged(urgent = true): void {
  // 世界层流体/宠物移动最高 20Hz 触发；降成 500ms 合并，关键状态仍走 150ms。
  syncHub?.scheduleBroadcast(urgent ? 150 : 500);
}

function buildSyncSnapshot(): SyncSnapshotData {
  normalizeStatsDay();
  const worldSnapshot = worldEngine?.snapshot();
  const pets: SyncPetEntry[] = [];
  for (const object of worldSnapshot?.objects ?? []) {
    if (object.kind === 'pet' && object.pet) pets.push({ id: object.id, pet: object.pet, stored: false });
  }
  for (const stored of worldSnapshot?.storedPets ?? []) pets.push({ id: stored.id, pet: stored.pet, stored: true });
  const efficiency = efficiencyState();
  return {
    serverName: hostname(),
    serverVersion: spec.app.version,
    serverBootId: SERVER_BOOT_ID,
    profile: { ...profile, personality: [...profile.personality] },
    stats: publicStats(),
    pet: { ...petLiveState },
    survival: survival?.snapshot() ?? null,
    inventory: inventory?.snapshot() ?? null,
    equipment: inventory?.equipment() ?? null,
    pets,
    companion: companion?.snapshot() ?? null,
    alarms: alarmCenter?.snapshot() ?? null,
    anniversaries: anniversaries?.list() ?? [],
    reminders: reminders.map((item) => ({ ...item })),
    cards: cards
      .filter((card) => card.status === 'pending' || card.status === 'snoozed')
      .map((card) => ({ ...card })),
    notices: notices.map((notice) => ({ ...notice })),
    clipboard: efficiency.clipboard,
    efficiency: { items: efficiency.items },
    interactions: spec.experience.interactions,
    actions: buildSyncPetActions(),
    office: { mode: modeTracker.mode, active: officeModeActive },
    mcMonitor: buildSyncMcMonitorState(),
  };
}

/** 同步快照里的存档监控状态：与桌面面板同一份数据，去掉日志/内部字段即可。 */
function buildSyncMcMonitorState(): SyncMcMonitorState {
  const state = mcMonitor?.state() ?? defaultMcMonitorState();
  return {
    enabled: state.enabled,
    listening: state.listening,
    connected: state.connected,
    world: state.world,
    player: state.player,
    lastSnapshotAt: state.lastSnapshotAt,
    repeatMinutes: state.repeatMinutes,
    monitors: state.monitors,
    mutedIds: state.mutedIds,
    ...(state.error ? { error: state.error } : {}),
  };
}

/** 桌面「动作」菜单全量条目 → 同步快照，手机端「动作」面板直接用这份清单。 */
function buildSyncPetActions(): SyncPetActionSpec[] {
  return (Object.keys(PET_ACTION_SPECS) as (keyof typeof PET_ACTION_SPECS)[]).map((id) => {
    const action = PET_ACTION_SPECS[id];
    return { id, label: action.label, group: action.group, durationMs: action.durationMs };
  });
}

/** 手机发来的命令 → 转到桌面端现有业务函数，规则只在这里执行一份。 */
async function executeSyncCommand(cmd: SyncCommand): Promise<SyncCommandResult> {
  switch (cmd.op) {
    case 'interact': {
      const result = await triggerInteraction(cmd.id);
      return { ok: true, message: result.feedback };
    }
    case 'pet-action': {
      if (officeModeActive) return { ok: false, message: '办公模式下史蒂夫只露出脑袋，先切回默认模式' };
      const action = PET_ACTION_SPECS[cmd.id as keyof typeof PET_ACTION_SPECS];
      if (!action) return { ok: false, message: '没有这个动作' };
      await performPetAction(cmd.id as keyof typeof PET_ACTION_SPECS);
      return { ok: true, message: action.feedback };
    }
    case 'office-mode': {
      if (modeTracker.mode === 'game') {
        return { ok: false, message: '游戏模式由电脑自动识别控制，退出游戏后会自动恢复' };
      }
      if (cmd.active) {
        if (officeModeActive) return { ok: true, message: '已在办公模式' };
        if (!settings.officeMode.enabled) return { ok: false, message: '电脑端设置里还没开启办公模式' };
        toggleOfficeMode(true);
        return officeModeActive ? { ok: true, message: '已进入办公模式' } : { ok: false, message: '进入办公模式失败' };
      }
      if (!officeModeActive) return { ok: true, message: '已是默认模式' };
      toggleOfficeMode(false);
      return !officeModeActive ? { ok: true, message: '已切回默认模式' } : { ok: false, message: '退出办公模式失败' };
    }
    case 'feed':
    case 'drink': {
      const result = cmd.op === 'feed'
        ? await actionFeed(cmd.itemId, cmd.slot)
        : await actionDrink(cmd.itemId, cmd.slot);
      return { ok: result.ok, message: result.message };
    }
    case 'profile-update': {
      const input = { displayName: cmd.displayName, title: cmd.title, personality: cmd.personality };
      assertProfileInput(input);
      profile = {
        displayName: input.displayName.trim(),
        title: (input.title ?? profile.title).trim() || '方块世界居民',
        personality: (input.personality ?? profile.personality).map((item) => item.trim()).filter(Boolean).slice(0, 8),
      };
      await persistProfile();
      broadcastProfile();
      refreshTrayMenu();
      return { ok: true, message: '基本信息已保存' };
    }
    case 'inv-move': {
      if (!inventory) return { ok: false, message: '背包还没准备好' };
      if (cmd.from.area === cmd.to.area && cmd.from.index === cmd.to.index) return { ok: true, message: '没有移动' };
      const taken = inventory.take(cmd.from);
      if (!taken.stack) return { ok: false, message: '这一格是空的' };
      try {
        const placed = inventory.put(cmd.to, taken.stack);
        if (placed.remaining) inventory.put(cmd.from, placed.remaining);
        return { ok: true, message: '已移动' };
      } catch {
        inventory.put(cmd.from, taken.stack);
        return { ok: false, message: '这个物品不能放进这里' };
      }
    }
    case 'inv-quick-move': {
      if (!inventory) return { ok: false, message: '背包还没准备好' };
      if (cmd.ref.area !== 'main') return { ok: true, message: '护甲槽不能快速转移' };
      inventory.quickMove(cmd.ref);
      return { ok: true, message: '已快速转移' };
    }
    case 'inv-select': {
      if (!inventory) return { ok: false, message: '背包还没准备好' };
      inventory.select(cmd.index);
      return { ok: true, message: '已切换手持物品' };
    }
    case 'inv-give': {
      if (!inventory) return { ok: false, message: '背包还没准备好' };
      const def = ITEM_CATALOG[cmd.itemId];
      if (!def) return { ok: false, message: '没有这个物品' };
      inventory.creativeGive(cmd.itemId, cmd.count ?? 1);
      return { ok: true, message: `已拿出 ${def.name}` };
    }
    case 'inv-drop': {
      const result = dropSlotCore(cmd.ref, cmd.count ?? 1);
      return { ok: result.ok, message: result.message };
    }
    case 'inv-destroy': {
      const result = destroySlotCore(cmd.ref, cmd.count ?? 1);
      return { ok: result.ok, message: result.message };
    }
    case 'pet-interact':
      return runPetInteraction(cmd.id, cmd.action, cmd.itemId);
    case 'pet-sit': {
      const ok = worldEngine?.setPetSitting(cmd.id, cmd.sitting);
      return ok ? { ok: true, message: cmd.sitting ? '坐下了' : '站起来了' } : { ok: false, message: '只有驯服的宠物会听指令' };
    }
    case 'pet-follow': {
      const ok = worldEngine?.setPetFollow(cmd.id, cmd.follow);
      return ok ? { ok: true, message: cmd.follow ? '开始跟随' : '改为自己游荡' } : { ok: false, message: '只有驯服的宠物听得懂' };
    }
    case 'pet-rename': {
      const ok = worldEngine?.renamePet(cmd.id, cmd.name) ?? false;
      return ok ? { ok: true, message: '名字已保存' } : { ok: false, message: '这只宠物已经不在了' };
    }
    case 'pet-store':
      return worldEngine?.storePet(cmd.id) ?? { ok: false, message: '世界还没准备好' };
    case 'pet-release': {
      const result = worldEngine?.releasePet(cmd.id);
      if (!result) return { ok: false, message: '世界还没准备好' };
      return { ok: result.ok, message: result.message };
    }
    case 'alarm-save': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.saveAlarm(cmd.input, cmd.id);
      return { ok: true, message: '闹钟已保存' };
    }
    case 'alarm-remove': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.removeAlarm(cmd.id);
      return { ok: true, message: '闹钟已删除' };
    }
    case 'alarm-toggle': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.setEnabled(cmd.id, cmd.enabled);
      return { ok: true, message: cmd.enabled ? '闹钟已启用' : '闹钟已关闭' };
    }
    case 'countdown-start': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.countdownStart(cmd.durationMs, cmd.sound);
      return { ok: true, message: '倒计时已开始' };
    }
    case 'countdown-pause': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.countdownPause();
      return { ok: true, message: '倒计时已暂停' };
    }
    case 'countdown-resume': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.countdownResume();
      return { ok: true, message: '倒计时已继续' };
    }
    case 'countdown-reset': {
      if (!alarmCenter) return { ok: false, message: '闹钟中心还没准备好' };
      await alarmCenter.countdownReset();
      return { ok: true, message: '倒计时已重置' };
    }
    case 'anniversary-add': {
      await anniversaries?.add(parseAnniversaryInput(cmd.input));
      return { ok: true, message: '纪念日已添加' };
    }
    case 'anniversary-update': {
      await anniversaries?.update(cmd.id, parseAnniversaryInput(cmd.input));
      return { ok: true, message: '纪念日已更新' };
    }
    case 'anniversary-remove': {
      const item = anniversaries?.find(cmd.id);
      if (item?.photoFile) await removeAnniversaryPhotoFile(item.photoFile);
      await anniversaries?.remove(cmd.id);
      return { ok: true, message: '纪念日已删除' };
    }
    case 'reminder-add': {
      const input = { text: cmd.text, dueAt: cmd.dueAt };
      assertReminderInput(input);
      const reminder: Reminder = {
        id: randomUUID(),
        text: input.text.trim(),
        dueAt: new Date(input.dueAt).toISOString(),
        createdAt: new Date().toISOString(),
      };
      reminders.push(reminder);
      await persistReminders();
      await pushCard(createCustomCard({ id: reminder.id, text: reminder.text, dueAt: reminder.dueAt, createdAt: reminder.createdAt }));
      return { ok: true, message: '提醒已保存' };
    }
    case 'reminder-remove': {
      const oldLength = reminders.length;
      reminders = reminders.filter((item) => item.id !== cmd.id);
      clearReminderTimer(cmd.id);
      await persistReminders();
      await finishCard(cmd.id, 'dismissed');
      return oldLength !== reminders.length
        ? { ok: true, message: '提醒已删除' }
        : { ok: false, message: '这条提醒已经不在了' };
    }
    case 'card-action': {
      if (cmd.action === 'snooze') {
        const ok = await snoozeCardById(cmd.id, cmd.minutes ?? 10);
        return ok ? { ok: true, message: `已稍后提醒 ${cmd.minutes ?? 10} 分钟` } : { ok: false, message: '这张卡片已经不在了' };
      }
      const ok = await finishCard(cmd.id, cmd.action === 'complete' ? 'done' : 'dismissed');
      return ok ? { ok: true, message: cmd.action === 'complete' ? '已完成' : '已忽略' } : { ok: false, message: '这张卡片已经不在了' };
    }
    case 'focus-start': {
      if (!companion) return { ok: false, message: '陪伴数据还没准备好' };
      const mode = cmd.mode ?? 'focus';
      await companion.startFocus(cmd.minutes, mode);
      sendActivity(mode === 'break'
        ? { kind: 'action', stateId: 'idle', visual: 'sit', durationMs: 5000, feedback: `☕ 休息 ${Math.round(cmd.minutes)} 分钟，史蒂夫坐下等你。` }
        : { kind: 'action', stateId: 'idle', visual: 'mine', durationMs: 0, visualItem: 'diamond_pickaxe', feedback: `⏱️ 专注 ${Math.round(cmd.minutes)} 分钟开始。` });
      return { ok: true, message: mode === 'break' ? '休息开始' : '专注开始' };
    }
    case 'focus-cancel': {
      if (!companion) return { ok: false, message: '陪伴数据还没准备好' };
      const snapshot = await companion.cancelFocus();
      if (snapshot) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: '⏹️ 这一轮专注已结束。' });
      return { ok: true, message: '这一轮专注已结束' };
    }
    case 'clip-add': {
      if (!efficiency) return { ok: false, message: '剪贴板还没准备好' };
      efficiency.addSnippet(cmd.text);
      broadcastEfficiency();
      return { ok: true, message: '已保存到剪贴板' };
    }
    case 'clip-pin': {
      const updated = efficiency?.toggleClipboardPin(cmd.id);
      if (!updated) return { ok: false, message: '这条剪贴板记录不存在' };
      broadcastEfficiency();
      return { ok: true, message: updated.pinned ? '已固定' : '已取消固定' };
    }
    case 'clip-remove': {
      if (!efficiency) return { ok: false, message: '剪贴板还没准备好' };
      efficiency.removeClipboard(cmd.id);
      broadcastEfficiency();
      return { ok: true, message: '已删除' };
    }
    case 'clip-clear': {
      if (!efficiency) return { ok: false, message: '剪贴板还没准备好' };
      efficiency.clearClipboard(false);
      broadcastEfficiency();
      return { ok: true, message: '已清空未固定的记录' };
    }
    case 'mc-monitor-config': {
      const next = { ...settings.mcMonitor };
      if (cmd.enabled !== undefined) next.enabled = cmd.enabled;
      if (cmd.repeatMinutes !== undefined) next.repeatMinutes = cmd.repeatMinutes;
      await saveSettings({ ...settings, mcMonitor: next });
      broadcastMcMonitorState();
      return { ok: true, message: '存档监控设置已更新' };
    }
    case 'mc-monitor-rules': {
      const result = await updateMcMonitorRules(cmd.id, cmd.rules);
      if (result.ok) broadcastMcMonitorState();
      return result;
    }
    case 'mc-monitor-mute': {
      const muted = new Set(settings.mcMonitor.muted);
      if (cmd.muted) muted.add(cmd.id);
      else muted.delete(cmd.id);
      await saveSettings({ ...settings, mcMonitor: { ...settings.mcMonitor, muted: [...muted] } });
      broadcastMcMonitorState();
      return { ok: true, message: cmd.muted ? '已静音该监控器' : '已取消静音' };
    }
    case 'eff-item-save': {
      if (!efficiency) return { ok: false, message: '效率中心还没准备好' };
      const allowed = SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES as readonly string[];
      try {
        if (cmd.id) {
          const existing = efficiency.item(cmd.id);
          if (!existing) return { ok: false, message: '这条快捷入口不存在，可能已在电脑上删除' };
          if (!allowed.includes(existing.category)) return { ok: false, message: '手机端只能编辑文件、文件夹与网址快捷入口' };
          // 手机端表单不编辑自定义图标，保存时保留电脑端已设置的图标。
          await efficiency.updateItem(cmd.id, {
            ...cmd.input,
            icon: (cmd.input as EfficiencyItemInput & { icon?: string }).icon ?? existing.icon,
          });
          broadcastEfficiency();
          return { ok: true, message: `已保存：${cmd.input.name.trim()}` };
        }
        await efficiency.addItem(cmd.input);
        broadcastEfficiency();
        return { ok: true, message: `已添加：${cmd.input.name.trim()}` };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }
    case 'eff-item-remove': {
      if (!efficiency) return { ok: false, message: '效率中心还没准备好' };
      const existing = efficiency.item(cmd.id);
      if (!existing) return { ok: false, message: '这条快捷入口不存在，可能已在电脑上删除' };
      if (!(SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES as readonly string[]).includes(existing.category)) {
        return { ok: false, message: '手机端只能删除文件、文件夹与网址快捷入口' };
      }
      await efficiency.removeItem(cmd.id);
      broadcastEfficiency();
      return { ok: true, message: `已删除：${existing.name}` };
    }
    case 'eff-item-open': {
      const item = efficiency?.item(cmd.id);
      if (!item) return { ok: false, message: '这条快捷入口不存在' };
      if (item.category === 'web') return { ok: false, message: '快捷网址请在手机上用浏览器打开' };
      if (item.category === 'mc-command' || item.category === 'mc-dir') return { ok: false, message: '这类条目请在手机上单独操作' };
      const result = await runEfficiencyItem(cmd.id);
      return { ok: result.ok, message: result.message };
    }
    case 'eff-command-copy': {
      const result = await copyEfficiencyCommand(cmd.id, cmd.values);
      return { ok: result.ok, message: result.message };
    }
    default:
      return { ok: false, message: '不支持的命令' };
  }
}

function syncUiState(): SyncUiState {
  const enabled = syncPairing?.enabled ?? false;
  const running = syncHub?.running ?? false;
  const port = syncHub?.port ?? null;
  const token = syncPairing?.token ?? '';
  const hosts = running ? lanHosts() : [];
  const payload: SyncPairingPayload | null = running && port !== null && hosts.length > 0 && token
    ? { v: 1, name: hostname(), hosts, port, token }
    : null;
  const pairingText = payload ? JSON.stringify(payload) : '';
  let qr: string | null = null;
  if (pairingText) {
    try { qr = renderQrDataUrl(pairingText); } catch { qr = null; }
  }
  return {
    enabled,
    running,
    port,
    hosts,
    token,
    qr,
    pairingText,
    devices: syncHub?.devices() ?? [],
    connected: syncHub?.connectedCount ?? 0,
    history: syncHub?.historyEvents() ?? syncHistory,
    ...(syncHub?.lastError ? { error: syncHub.lastError } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function broadcastSyncState(): void {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send('sync:changed', syncUiState());
  }
}

function parseSyncHistory(raw: unknown): SyncConnectionEvent[] {
  if (!Array.isArray(raw)) return [];
  const list: SyncConnectionEvent[] = [];
  for (const item of raw.slice(-50)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.at !== 'string' || (obj.kind !== 'connected' && obj.kind !== 'disconnected' && obj.kind !== 'note')) continue;
    list.push({
      at: obj.at,
      kind: obj.kind,
      ...(typeof obj.deviceId === 'string' ? { deviceId: obj.deviceId } : {}),
      ...(typeof obj.deviceName === 'string' ? { deviceName: obj.deviceName } : {}),
      ...(typeof obj.reason === 'string' ? { reason: obj.reason } : {}),
      ...(typeof obj.detail === 'string' ? { detail: obj.detail } : {}),
      ...(typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) ? { durationMs: obj.durationMs } : {}),
      ...(typeof obj.closeCode === 'number' && Number.isFinite(obj.closeCode) ? { closeCode: obj.closeCode } : {}),
    });
  }
  return list;
}

async function initSyncHub(): Promise<void> {
  syncPairing = new SyncPairingStore(userFile('sync.json'));
  await syncPairing.load();
  try {
    syncHistory = parseSyncHistory(JSON.parse(await readFile(userFile('sync-history.json'), 'utf8')));
  } catch {
    syncHistory = [];
  }
  syncHub = new SyncHub({
    serverName: hostname(),
    serverVersion: spec.app.version,
    pairing: syncPairing,
    getSnapshot: buildSyncSnapshot,
    execute: executeSyncCommand,
    log: (message, data) => { void logger?.write('info', message, data); },
    onChanged: () => broadcastSyncState(),
    initialHistory: syncHistory,
    onHistory: (events) => {
      syncHistory = events;
      void atomicWriteJson(userFile('sync-history.json'), events).catch(() => undefined);
    },
  });
  await syncHub.start();
  // UDP 重新发现：手机连不上旧 IP 时广播请求，电脑回复当前端口和候选地址（电脑 IP 变了也能自动找回）。
  syncDiscovery = new SyncDiscovery(() => {
    if (!syncHub?.running || syncHub.port === null) return undefined;
    const hosts = lanHosts();
    if (hosts.length === 0) return undefined;
    return { port: syncHub.port, name: hostname(), hosts, version: spec.app.version };
  });
  syncDiscovery.start();
  // 电脑休眠唤醒后旧的 TCP/WebSocket 连接已失效：立刻做存活检查并补发快照，不等下一个 20 秒周期。
  powerMonitor.on('resume', () => {
    syncHub?.note('system-resume', '电脑从休眠/锁屏恢复，检查手机连接');
    syncHub?.kick();
  });
}

function broadcastProfile(): void {
  broadcaster.send(['pet', 'reminder', 'dashboard'], 'profile:changed', profile);
  dashboardWindow?.setTitle(`${currentName()}的小屋`);
  notifySyncChanged();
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
  const window = registerWindow(new BrowserWindow({
    ...options,
    ...(process.platform === 'win32' && !options.icon
      ? { icon: path.resolve(app.getAppPath(), 'assets', 'icons', 'steve-head.ico') }
      : {}),
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      // pet/world 常年不聚焦，必须关掉后台节流；dashboard/reminder 隐藏时允许 Chromium 降到 1Hz，
      // 重新显示会自动恢复，省掉"面板开着但没看"时的常驻绘制。
      // 除常开的宠物窗外都允许后台节流：隐藏/被遮住时渲染进程自动降频，
      // 办公模式收起世界层、悬浮球收起时不再空转烧 CPU。
      backgroundThrottling: role !== 'pet',
    },
  }), role);
  // 截图隐身只在史蒂夫窗口本体上开（见 applyCaptureHide）。全屏的世界层/悬浮球层/搜索面板
  // 一旦带上 WDA_EXCLUDEFROMCAPTURE，光标压到这些窗口上时系统会反复重绘光标，
  // 表现就是"鼠标到哪儿指针都在闪"；那几层本来也不需要从截图里消失。
  return window;
}

function petSize(): number { return Math.round(spec.experience.petSizing.baseWindowPx * settings.petScale); }

function applyPetMouseState(cursor?: { x: number; y: number }, petBounds?: Electron.Rectangle): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  // 贴身命中：只有光标真的压在史蒂夫身体像素上才接住鼠标，
  // 窗口的其余透明区域把点击穿给下面的桌面/窗口。
  const bounds = petBounds ?? petWindow.getBounds();
  const point = cursor ?? screen.getCursorScreenPoint();
  const active = e2eMode || petHitActiveAt(point, bounds);
  const ignore = settings.clickThrough || (!dragSession && (petOrbMouseBypass || !active));
  if (petMouseIgnored === ignore) return;
  petMouseIgnored = ignore;
  petWindow.setIgnoreMouseEvents(ignore, { forward: true });
}

/**
 * 光标这一点是不是被别的窗口盖住了（史蒂夫不置顶时）：
 * 渲染层的贴身命中靠 setIgnoreMouseEvents(true, { forward: true }) 转发的鼠标移动，
 * 窗口压在别的窗口下面时转发照样会来，所以这里按窗口桥快照确认光标下面那层有没有窗口。
 * 置顶显示时窗口桥会把史蒂夫持续钉回 TOPMOST 最上层，其他窗口（包括同样置顶的窗口）
 * 都会被压在他下面，因此不能再因为快照里某个窗口写着 topmost 就把史蒂夫判成被遮挡，
 * 否则会出现“明明显示在最上面却完全点不到”。只有“只留桌面”时才需要判断普通窗口遮挡。
 */
function cursorBlockedFromPet(cursor: { x: number; y: number }): boolean {
  if (!windowBridge.ready) return false;
  if (petTopmostWanted()) return false;
  return windowBridge.list.some((win) => (
    cursor.x >= win.x && cursor.x < win.x + win.w && cursor.y >= win.y && cursor.y < win.y + win.h
  ));
}

/**
 * 光标是否真的在史蒂夫身上：渲染层按像素上报（pet:body-hover），
 * 这里再按系统光标位置复核一次，光标离开窗口、或被别的窗口盖住就立刻失配。
 */
function petHitActiveAt(cursor: { x: number; y: number }, bounds: Electron.Rectangle): boolean {
  if (e2eMode) return true;
  if (!petBodyHoverReport) return false;
  if (!petWindow || petWindow.isDestroyed()) return false;
  if (cursor.x < bounds.x || cursor.x >= bounds.x + bounds.width
    || cursor.y < bounds.y || cursor.y >= bounds.y + bounds.height) return false;
  return !cursorBlockedFromPet(cursor);
}

function petHitActive(): boolean {
  if (e2eMode) return true;
  if (!petWindow || petWindow.isDestroyed()) return false;
  return petHitActiveAt(screen.getCursorScreenPoint(), petWindow.getBounds());
}

/**
 * 球压在史蒂夫窗口边缘时必须临时让史蒂夫鼠标穿透。
 * 只靠 z 序不够：窗口桥会周期性把史蒂夫重申到 TOPMOST，点击仍可能先落在史蒂夫身上；
 * 让史蒂夫在球热区内忽略鼠标，点击才会稳定交给下面的悬浮球层。
 */
function setPetOrbMouseBypass(on: boolean): void {
  if (petOrbMouseBypass === on) return;
  petOrbMouseBypass = on;
  applyPetMouseState();
}

function applyWorldMouse(): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  // 办公模式下世界层常驻空白画布（不整窗隐藏），除菜单打开期间外一律不接鼠标，避免截走桌面点击。
  const interactive = worldMenuOpen || (!officeModeActive && !settings.clickThrough && worldHovered);
  worldWindow.setIgnoreMouseEvents(!interactive, { forward: true });
}

/** Windows 的 WDA_EXCLUDEFROMCAPTURE 会让史蒂夫在所有系统截图里消失，已取消截图隐身，始终可被拍到。 */
function applyCaptureHide(): void {
  if (e2eMode || !petWindow || petWindow.isDestroyed()) return;
  petWindow.setContentProtection(false);
}

/** 把"鼠标穿透"状态推给世界层：猫狗和史蒂夫吃同一份设置，生成/切换后都要同步。 */function broadcastClickThrough(): void {
  broadcaster.send(['world'], 'settings:click-through', settings.clickThrough);
}

function officeState(): OfficeModeState {
  return { mode: modeTracker.mode, active: officeModeActive, origin: officeOrigin, reason: officeReason };
}

function broadcastOfficeState(): void {
  const state = officeState();
  for (const window of [dashboardWindow, reminderWindow, worldWindow, orbsWindow, dockWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('office:state', state);
  }
  // 手机端需要第一时间看到默认/办公/游戏模式变化（模式开关 + 办公只留头渲染）。
  notifySyncChanged();
}

function broadcastDoubaoMonitorState(): void {
  if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
  dashboardWindow.webContents.send('doubao-monitor:state', doubaoMonitorState);
}

/**
 * 显示层级：所有模式统一只看「置顶显示」开关 settings.alwaysOnTop。
 * 不再因为头模式遇到全屏窗口/游戏窗口而临时取消置顶：以前那样会在进入办公/游戏模式或
 * 关掉右键菜单的那一刻把史蒂夫钉到底层，而且窗口桥会持续重申置底层级，导致头模式
 * 直接沉底、看得见却点不到、甚至再也回不到置顶层。
 */
function petTopmostWanted(): boolean {
  return settings.alwaysOnTop;
}

/** 当前层级偏好（菜单文案和切换都用它）。 */
function petLayerPrefersTop(): boolean {
  return settings.alwaysOnTop;
}

/** 切换史蒂夫层级：动的是全局「置顶显示」。 */
function togglePetLayer(): void {
  const wantTop = !settings.alwaysOnTop;
  // 头模式里不播"从窗口上沿掉下来"的动画（那只头只有 44px），直接解除坐窗状态。
  if (officeModeActive && !wantTop && sitSession) cancelSit();
  void saveSettings({
    ...settings,
    alwaysOnTop: wantTop,
  });
  sendActivity({
    kind: 'feedback',
    stateId: 'idle',
    durationMs: 900,
    feedback: wantTop ? '📌 置顶显示了，浮在所有窗口之上' : '🖥 收进桌面层了，不再挡窗口',
  });
}

/** 当前前台窗口；游戏检测还会结合可见窗口列表做兜底。 */
function topForeignWindow() {
  return windowBridge.foreground;
}

function gameTrigger(): { on: boolean; reason: string; hwnd: string } {
  const mode = settings.gameMode.detectMode;
  const games = windowBridge.gameProcesses;
  const top = pickOfficeTriggerWindow(windowBridge.foreground, windowBridge.list, mode, games);
  const trigger = detectOfficeTrigger(top, mode, games);
  return { ...trigger, hwnd: top?.hwnd ?? '' };
}

/** 七项功能开关只在游戏模式下收窄；默认/办公模式保持原行为。OCR 与取色依赖截图，截图关闭时一并关闭。 */
function gameFeatureEnabled(feature: keyof GameModeFeatureSettings): boolean {
  if (modeTracker.mode !== 'game') return true;
  const features = settings.gameMode.features;
  if (feature === 'ocr' || feature === 'colorPick') return features.screenshot && features[feature];
  return features[feature];
}

function effectiveOrbFunctions(): EfficiencyAction[] {
  if (modeTracker.mode !== 'game') return settings.orbFunctions;
  return settings.orbFunctions.filter((action) => {
    if (action === 'screenshot') return settings.gameMode.features.screenshot;
    if (action === 'clipboard') return settings.gameMode.features.clipboard;
    return true;
  });
}

function effectiveOrbEnabled(): boolean {
  return settings.orbEnabled && gameFeatureEnabled('orb') && effectiveOrbFunctions().length > 0;
}

function remindersAllowedFor(snapshot: Settings, mode: PetMode): boolean {
  if (mode === 'office') return snapshot.officeMode.reminderInterrupt;
  if (mode === 'game') return snapshot.gameMode.features.reminderPopup;
  return true;
}

function remindersAllowedNow(): boolean {
  return remindersAllowedFor(settings, modeTracker.mode);
}

function setModeTracker(next: ModeTracker): void {
  modeTracker = next;
  officeModeActive = next.mode !== 'default';
  officeOrigin = next.mode === 'game' ? 'auto' : next.mode === 'office' ? 'manual' : null;
}

function logModeChange(mode: PetMode, on: boolean, reason: string, extra: Record<string, unknown> = {}): void {
  void logger?.write('info', 'pet-mode', { mode, on, reason, ...extra });
}

function applyReminderWindowVisibility(): void {
  if (remindersAllowedNow()) return;
  // 记下被当前模式压住的起点：之后只补提示这段时间内新到点的卡/新来的通知，
  // 已经露过面又被用户关掉的旧提醒不会因为切回允许模式再次弹出来。
  if (remindersSuppressedSince === null) remindersSuppressedSince = Date.now();
  if (reminderWindow && !reminderWindow.isDestroyed() && reminderWindow.isVisible()) {
    reminderWindow.hide();
  }
}

function refreshModeFeatures(): void {
  applyGlobalHotkeys();
  syncClipboardWatcher();
  if (!effectiveOrbEnabled()) hideOrbs('mode-feature-disabled');
  applyReminderWindowVisibility();
  refreshTrayMenu();
}

function reminderCardDueAt(card: ReminderCard): number {
  const at = card.status === 'snoozed' && card.snoozeUntil ? card.snoozeUntil : card.dueAt;
  const parsed = Date.parse(at);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 回到允许弹提醒的模式后，只补提示在“被压住”期间到点/新来的提醒。 */
function scheduleSuppressedReminders(): void {
  if (!remindersAllowedNow()) return;
  const since = remindersSuppressedSince;
  remindersSuppressedSince = null;
  if (since === null) return;
  const hasSuppressedCard = dueCardList().some((card) => reminderCardDueAt(card) >= since);
  const hasSuppressedNotice = notices.some((notice) => Date.parse(notice.createdAt) >= since);
  if (!hasSuppressedCard && !hasSuppressedNotice) return;
  setTimeout(() => {
    if (!remindersAllowedNow()) return;
    if (dueCardList().length === 0 && notices.length === 0) return;
    surfaceCards();
  }, 400);
}

/** 从默认模式进入头模式（办公或游戏）：缩成头、暂停生存/坐窗，隐藏世界层与悬浮球。 */
function enterHeadPresentation(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  // 头模式只渲染头，不能继续把 44px 的头按“坐窗口”几何吸到别人窗口上沿。
  // 只暂停跟随、保留 sitSession；退回默认模式后原样恢复坐在那扇窗口上。
  if (sitSession) {
    windowBridge.setRate(IDLE_FOLLOW_RATE_MS);
    setSitFollowActive(false);
  }
  survival?.setPaused(true);
  // 不再把世界层整窗 hide：右键菜单画在这层里，藏了再 showInactive 会被 Windows 当成新窗口播出现动画。
  // 改成留在原地清空画布 + 强制鼠标穿透（applyWorldMouse 在头模式下恒定穿透），菜单直接出现在已显示的窗口里。
  officeWorldWasVisible = true;
  worldHovered = false;
  closeWorldMenu();
  worldHideSerial += 1;
  if (worldWindow && !worldWindow.isDestroyed()) {
    if (!worldWindow.isVisible() && petWindow.isVisible()) worldWindow.showInactive();
    worldWindow.webContents.send('world:bare', true);
  }
  hideDock();
  hideOrbs('head-mode');
  // 窗口尺寸和相机一起走 280ms 的过渡，不再一步跳到 44px。
  officeMorphing = true;
  applyPetSettings();
  officeMorphing = false;
  if (!petWindow.isDestroyed()) petWindow.webContents.send('pet:office-mode', true);
}

/** 从头模式退回默认模式：头缩小位置为锚点居中长回全身，恢复世界层与生存。 */
function exitHeadPresentation(): void {
  survival?.setPaused(false);
  officeMorphing = true;
  const headBounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : undefined;
  const body = petSize();
  if (headBounds) {
    applyPetSettings({
      x: Math.round(headBounds.x + (headBounds.width - body) / 2),
      y: Math.round(headBounds.y + (headBounds.height - body) / 2),
      width: body,
      height: body,
    });
  } else {
    applyPetSettings();
  }
  officeMorphing = false;
  if (sitSession) {
    windowBridge.setRate(SIT_FOLLOW_RATE_MS);
    followSitWindow();
    if (sitSession && !dropAnimating) setSitFollowActive(true);
  }
  closeWorldMenu();
  if (officeWorldWasVisible && worldWindow && !worldWindow.isDestroyed()) {
    worldHideSerial += 1;
    worldWindow.webContents.send('world:bare', false);
    if (!petWindow || petWindow.isDestroyed() || petWindow.isVisible()) worldWindow.showInactive();
    applyPetZOrder();
  }
  officeWorldWasVisible = false;
  worldHovered = false;
  applyWorldMouse();
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:office-mode', false);
}

function enterHeadFromDefault(kind: 'office' | 'game', reason: string): void {
  enterHeadPresentation();
  refreshModeFeatures();
  broadcastOfficeState();
  logModeChange(kind, true, reason, { from: 'default' });
}

/** 办公 <-> 游戏切换时已经是头模式，不重播缩头/长回动画，只切换功能与菜单。 */
function refreshHeadModeInPlace(kind: 'office' | 'game', reason: string, from: PetMode): void {
  hideDock();
  hideOrbs('switch-head-mode');
  closeWorldMenu();
  refreshModeFeatures();
  broadcastOfficeState();
  logModeChange(kind, true, reason, { from });
}

function applyEnterOffice(reason: string): void {
  if (modeTracker.mode !== 'default' || !settings.officeMode.enabled) return;
  if (!petWindow || petWindow.isDestroyed()) return;
  const remindersBefore = remindersAllowedNow();
  setModeTracker({
    mode: 'office', preGameMode: 'default', activeGameHwnd: '', dismissedGameHwnd: null, gameReason: '',
  });
  officeReason = reason;
  enterHeadFromDefault('office', reason);
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
}

function applyExitOffice(reason: string, nextTracker?: ModeTracker): void {
  if (modeTracker.mode !== 'office') return;
  const remindersBefore = remindersAllowedNow();
  setModeTracker(nextTracker ?? {
    mode: 'default', preGameMode: 'default', activeGameHwnd: '', dismissedGameHwnd: modeTracker.dismissedGameHwnd, gameReason: '',
  });
  officeReason = '';
  exitHeadPresentation();
  refreshModeFeatures();
  broadcastOfficeState();
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
  logModeChange('office', false, reason);
}

function applyEnterGame(nextTracker: ModeTracker, reason: string, fromMode: 'default' | 'office'): void {
  if (modeTracker.mode !== fromMode) return;
  if (!petWindow || petWindow.isDestroyed()) return;
  const remindersBefore = remindersAllowedNow();
  setModeTracker(nextTracker);
  officeReason = reason;
  if (fromMode === 'default') {
    enterHeadFromDefault('game', reason);
  } else {
    refreshHeadModeInPlace('game', reason, 'office');
  }
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
}

function applySwitchGameToOffice(nextTracker: ModeTracker, reason: string): void {
  if (modeTracker.mode !== 'game') return;
  const remindersBefore = remindersAllowedNow();
  setModeTracker(nextTracker);
  officeReason = reason;
  refreshHeadModeInPlace('office', reason, 'game');
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
}

function applyExitGameToDefault(nextTracker: ModeTracker, reason: string): void {
  if (modeTracker.mode !== 'game') return;
  const remindersBefore = remindersAllowedNow();
  setModeTracker(nextTracker);
  officeReason = '';
  exitHeadPresentation();
  refreshModeFeatures();
  broadcastOfficeState();
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
  logModeChange('game', false, reason);
}

function exitGameModeManually(reason: string): void {
  if (modeTracker.mode !== 'game') return;
  const trigger = gameTrigger();
  const remindersBefore = remindersAllowedNow();
  setModeTracker(manualExitGameTracker(modeTracker, trigger.hwnd));
  officeReason = '';
  exitHeadPresentation();
  refreshModeFeatures();
  broadcastOfficeState();
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
  logModeChange('game', false, reason, { manual: true });
}

function currentOfficeState(): OfficeModeState { return officeState(); }

function toggleOfficeMode(force?: boolean): OfficeModeState {
  if (modeTracker.mode === 'game') {
    // 游戏模式下不能进入办公模式，只能退出游戏模式。
    if (force !== true) exitGameModeManually('手动退出游戏模式');
    return officeState();
  }
  if (modeTracker.mode === 'office') {
    if (force !== true) applyExitOffice('手动关闭');
    return officeState();
  }
  if (force === false || !settings.officeMode.enabled) return officeState();
  applyEnterOffice('手动 · 办公');
  return officeState();
}

function tickOfficeMode(): void {
  if (!settings) return;
  const trigger = gameTrigger();
  const result = stepModeTracker(modeTracker, {
    gameEnabled: settings.gameMode.enabled,
    officeEnabled: settings.officeMode.enabled,
    gameOn: trigger.on,
    gameReason: trigger.reason,
    gameHwnd: trigger.hwnd,
  });
  if (result.actions.length === 0) {
    modeTracker = result.tracker;
    return;
  }
  for (const action of result.actions) {
    switch (action.type) {
      case 'enter-game':
        applyEnterGame(result.tracker, action.reason, action.fromMode);
        break;
      case 'switch-to-office':
        applySwitchGameToOffice(result.tracker, action.reason);
        break;
      case 'exit-to-default':
        if (action.fromMode === 'game') applyExitGameToDefault(result.tracker, action.reason);
        else applyExitOffice(action.reason, result.tracker);
        break;
      case 'update-game-reason':
        modeTracker = result.tracker;
        if (officeReason !== action.reason) {
          officeReason = action.reason;
          broadcastOfficeState();
        }
        break;
    }
  }
}

/** 当前模式下的标准窗口尺寸：拖动/夹回时用它固定宽高，不能反复以 getBounds() 的取整结果为基准。 */
function petWindowFrameSize(): { width: number; height: number } {
  if (officeModeActive) return officeWindowSize();
  const body = petSize();
  return { width: body, height: body };
}

/** 缓入缓出：0→1 的过渡曲线，窗口和相机共用。 */
function morphEase(t: number): number { return t * t * (3 - 2 * t); }

/**
 * 办公模式进/出时窗口尺寸不能一步跳（44px 的突变最显僵硬）：
 * 按 60fps 把 bounds 从当前位置推到目标位置，中心锚点不动。
 */
function morphPetBounds(target: Electron.Rectangle): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (officeMorphTimer) { clearInterval(officeMorphTimer); officeMorphTimer = undefined; }
  const from = petWindow.getBounds();
  if (from.width === target.width && from.height === target.height && from.x === target.x && from.y === target.y) {
    petWindow.setBounds(target, false);
    petWindow.setResizable(false);
    return;
  }
  const startedAt = Date.now();
  petWindow.setResizable(true);
  officeMorphTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed()) {
      if (officeMorphTimer) clearInterval(officeMorphTimer);
      officeMorphTimer = undefined;
      return;
    }
    const k = Math.min(1, (Date.now() - startedAt) / OFFICE_MORPH_MS);
    const ease = morphEase(k);
    const lerp = (a: number, b: number) => Math.round(a + (b - a) * ease);
    petWindow.setBounds({
      x: lerp(from.x, target.x),
      y: lerp(from.y, target.y),
      width: lerp(from.width, target.width),
      height: lerp(from.height, target.height),
    }, false);
    if (k >= 1) {
      if (officeMorphTimer) clearInterval(officeMorphTimer);
      officeMorphTimer = undefined;
      petWindow.setBounds(target, false);
      petWindow.setResizable(false);
    }
  }, 16);
}

function applyPetSettings(morphTarget?: Electron.Rectangle): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const bounds = petWindow.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  const officeSize = officeModeActive ? officeWindowSize() : undefined;
  const body = petSize();
  const width = officeSize ? officeSize.width : body;
  const height = officeSize ? officeSize.height : body;
  // 中心锚点：进办公模式时史蒂夫在原地居中缩成一个头，不会偏到窗口右下角。
  const headX = clamp(bounds.x + Math.round((bounds.width - width) / 2), area.x, area.x + area.width - width);
  const headY = clamp(bounds.y + Math.round((bounds.height - height) / 2), area.y, area.y + area.height - height);
  // Windows 上 resizable=false 会带最小/最大约束；先放开，再设置目标尺寸，最后恢复。
  petWindow.setResizable(true);
  petWindow.setMinimumSize(32, 32);
  petWindow.setMaximumSize(4000, 4000);
  const target = officeSize
    ? { x: headX, y: headY, width, height }
    : {
      // 恢复全身时也夹回工作区：显示器拔插或分辨率变化后，旧坐标可能整块落在屏幕外，
      // 史蒂夫就此"消失"，用户只能说他不见了。
      x: clamp(morphTarget?.x ?? bounds.x + Math.round((bounds.width - width) / 2), area.x, area.x + area.width - width),
      y: clamp(morphTarget?.y ?? bounds.y + Math.round(bounds.height - height), area.y, area.y + area.height - height),
      width,
      height,
    };
  if (officeMorphing || morphTarget) morphPetBounds(target);
  else {
    petWindow.setBounds(target, false);
    petWindow.setResizable(false);
  }
  const wantTop = petTopmostWanted();
  // 不能用 'floating'：Electron 在 Windows 上会把 floating 级别标成 behind_task_bar_，
  // 窗口获得焦点时（MoveBehindTaskBarIfNeeded）会被插到任务栏后面；全屏视频时任务栏
  // 自动隐藏，史蒂夫就会被排到全屏窗口后面、失去 WS_EX_TOPMOST，看起来消失但鼠标捕获
  // 仍能拖动。使用 screen-saver 级别（与悬浮球/小屋一致）不会触发该重排。
  petWindow.setAlwaysOnTop(wantTop, 'screen-saver');
  petOrbMouseBypass = false;
  applyPetMouseState();
  applyCaptureHide();
  if (settings.clickThrough) closeWorldMenu();
  if (settings.clickThrough) hideOrbs('apply-settings-click-through');
  orbLastSignature = '';
  applyWorldMouse();
  broadcastClickThrough();
  orbPollKick?.();
  // 只有置顶时才抬到最上面；切"只留桌面"不能先 moveTop()，
  // 否则在窗口桥把窗口压回底层前的一小段时间里，他会浮在所有窗口之上还能被悬停出悬浮球。
  if (wantTop) petWindow.moveTop();
  applyPetZOrder();
  if (!settings.alwaysOnTop && sitSession && !officeModeActive) void dropFromWindow('layer-change');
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
  windowBridge.setZ(hwnd, petTopmostWanted() ? 'top' : 'bottom');
}

/**
 * 兜底：用户要求置顶时，防止获得焦点/开始拖动时被系统或 Electron 剥掉 WS_EX_TOPMOST。
 * 全屏视频下窗口一旦掉到普通层就会被全屏窗口盖住，但拖动依赖鼠标捕获仍会生效。
 */
function ensurePetTopmost(stage: string): void {
  if (!petWindow || petWindow.isDestroyed() || !petTopmostWanted()) return;
  if (petWindow.isAlwaysOnTop()) return;
  petWindow.setAlwaysOnTop(true, 'screen-saver');
  petWindow.moveTop();
  applyPetZOrder();
  void logger?.write('info', 'pet-topmost-restored', { stage });
}

/**
 * 右键菜单画在世界层里，而窗口桥每秒会把史蒂夫重新钉回 TOPMOST，
 * 结果菜单刚发出去就被按回他身体下面。菜单打开的这段时间先把史蒂夫解钉，
 * 关掉菜单再按设置钉回去。
 */
function unpinPetZOrderForMenu(): void {
  const hwnd = petHwndHex();
  if (!hwnd) return;
  windowBridge.setZ(hwnd, 'normal');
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
  for (const window of [dashboardWindow, reminderWindow, dockWindow]) {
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
  broadcaster.send(['world'], 'world:desktop-mask', payload);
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
    maybeAutoHideDock();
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
  if (!canAttemptWindowSit({
    officeMode: officeModeActive,
    bridgeReady,
    alwaysOnTop: settings.alwaysOnTop,
    dragging: Boolean(dragSession),
    dropping: dropAnimating,
  })) return false;
  if (!petWindow || petWindow.isDestroyed()) return false;
  const bounds = petWindow.getBounds();
  const workArea = petWorkArea();
  const target = pickSitTarget(bounds, bounds.width, workArea, windowBridge.list);
  if (!target) return false;
  const minX = target.left + 6;
  const maxX = target.right - bounds.width - 6;
  const x = maxX >= minX ? Math.min(Math.max(bounds.x, minX), maxX) : bounds.x;
  const clampedX = clampBoundsToWorkArea({ ...bounds, x: Math.round(x) }, workArea).x;
  const next = {
    x: clampedX,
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
  if (!sitSession || officeModeActive || !petWindow || petWindow.isDestroyed() || dragSession || dropAnimating) return;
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
  if (!sitSession || officeModeActive || !sitFollowTarget || !petWindow || petWindow.isDestroyed()) return;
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
      setTimeout(step, 16);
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
  // 世界层只该浮在桌面上：保持在普通层（史蒂夫自己仍是 screen-saver，一定盖住它）。
  // 常驻 floating 会让这层全屏透明窗盖住小屋和其它应用，光标在按钮上移动时会被
  // 反复"命中→转交"，表现出来就是指针闪一下。
  worldWindow.setAlwaysOnTop(false);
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
  applyCaptureHide();
  void petWindow.loadURL(PET_WINDOW_WEBPACK_ENTRY);
  petWindow.webContents.on('did-finish-load', () => {
    petWindow?.webContents.send('pet:orbs-visible', orbVisible);
    pushActiveSkin();
  });
  petWindow.on('focus', () => {
    ensurePetTopmost('window-focus');
  });
  petWindow.once('ready-to-show', () => {
    applyPetSettings();
    const saved = visiblePetPosition();
    if (saved && petWindow) {
      // 旧版本可能留下“只露一点边”的保存坐标，启动恢复时也按整个窗口夹回工作区。
      const bounds = petWindow.getBounds();
      const size = petWindowFrameSize();
      const area = screen.getDisplayNearestPoint(saved).workArea;
      const clamped = clampBoundsToWorkArea({ ...bounds, ...size, x: saved.x, y: saved.y }, area);
      movePetWindow(clamped.x, clamped.y, size);
    } else petWindow?.center();
    petPositionReady = true;
    trackPetPosition();
    // 系统级移动（多屏拖动、远程桌面改分辨率）不一定触发 moved，低频兜底读一次坐标即可。
    windowStatePollTimer = setInterval(trackPetPosition, 2000);
    petWindow?.moveTop();
    if (e2eMode) petWindow?.showInactive();
    else petWindow?.show();
    petWindow?.setBackgroundColor('#00000000');
    runtimeWindowReady = Boolean(petWindow?.isVisible());
    void commitRuntimeReady().catch((error) => fatalExit('runtime-ready-failed', error));
  });
  petWindow.on('moved', trackPetPosition);
  petWindow.on('move', trackPetPosition);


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
    width: 960,
    height: 860,
    minWidth: 640,
    minHeight: 700,
    frame: false,
    // 不透明米白底 + ready-to-show 屏幕外预热：新的小屋是亮色纸面主题，
    // 底色跟窗口内容一致，Chromium 首次 show() 的空 surface 不会闪成一块白板。
    transparent: false,
    backgroundColor: '#f3ead6',
    show: false,
    resizable: true,
    hasShadow: true,
    title: `${currentName()}的小屋`,
    opacity: e2eMode ? 0 : 1,
  }, 'dashboard', DASHBOARD_WINDOW_PRELOAD_WEBPACK_ENTRY);
  void dashboardWindow.loadURL(DASHBOARD_WINDOW_WEBPACK_ENTRY);
  dashboardWindow.webContents.on('did-finish-load', () => {
    // 极端情况下用户在渲染进程脚本挂监听前就打开了小屋，补发一次真实可见状态。
    if (dashboardWindow && !dashboardWindow.isDestroyed() && dashboardWindow.isVisible() && dashboardEverShown) {
      setDashboardVisible(true);
    }
  });
  // 先把小屋在屏幕外完成一次真实映射/合成，再隐藏。这样用户第一次打开时
  // 不会看到 Chromium 首次 show() 时的白色空 surface。
  // 延后到启动首屏稳定后再预热，避免和主窗口/宠物渲染抢主线程。
  dashboardWindow.once('ready-to-show', () => {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
    const prewarmTimer = setTimeout(() => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      if (dashboardEverShown || dashboardWindow.isVisible()) return;
      dashboardPrewarm = true;
      dashboardWindow.setOpacity(0);
      dashboardWindow.setPosition(-10000, -10000);
      dashboardWindow.showInactive();
      setTimeout(() => {
        if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
        if (dashboardEverShown) {
          // 预热期间用户主动打开了小屋：不要把它隐藏掉。
          dashboardWindow.setOpacity(1);
          dashboardPrewarm = false;
          return;
        }
        dashboardWindow.hide();
        setDashboardVisible(false);
        dashboardWindow.setOpacity(1);
        dashboardPrewarm = false;
      }, 650);
    }, 1600);
    dashboardWindow.once('closed', () => clearTimeout(prewarmTimer));
  });
  dashboardWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      setDashboardVisible(false);
      dashboardWindow?.hide();
    }
  });
  if (spec.features.dashboard) createDockWindow();
  createOrbsWindow();
}

function parseDockState(value: unknown): EfficiencyDockState {
  if (!value || typeof value !== 'object') return { mode: 'bar', visible: false };
  const record = value as Record<string, unknown>;
  const mode = record.mode === 'avatar' ? 'avatar' : 'bar';
  const x = typeof record.x === 'number' && Number.isFinite(record.x) ? Math.round(record.x) : undefined;
  const y = typeof record.y === 'number' && Number.isFinite(record.y) ? Math.round(record.y) : undefined;
  // v3 不再恢复常驻坞；持久化的 visible 只作为历史状态保留为 false。
  return { mode, visible: false, x, y };
}

function dockBoundsFor(mode: EfficiencyDockState['mode'], height = 430): { width: number; height: number } {
  const area = screen.getPrimaryDisplay().workArea;
  return { width: Math.max(420, Math.min(560, area.width - 12)), height: Math.max(300, Math.min(520, height)) };
}

function paletteSize(height = 430): { width: number; height: number } {
  return dockBoundsFor('bar', height);
}

/** 搜索/系统面板贴着史蒂夫显示；上方放不下就翻到下方。 */
function palettePosition(width: number, height: number): { x: number; y: number; area: { x: number; y: number; width: number; height: number } } {
  const pet = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : undefined;
  const display = pet ? screen.getDisplayMatching(pet) : screen.getPrimaryDisplay();
  const area = display.workArea;
  const gap = 14;
  // 发现搜索/加速面板会正好盖住悬浮球，用户点第二次时其实点到面板上，
  // 所以上方弹出时多留出球的高度，让三/八个球仍然露在面板下方。
  const aboveGap = 92;
  let x = Math.round((pet ? pet.x + pet.width / 2 : area.x + area.width / 2) - width / 2);
  x = Math.min(Math.max(x, area.x + 6), area.x + area.width - width - 6);
  const above = pet ? pet.y - height - aboveGap : area.y + 40;
  const below = pet ? pet.y + pet.height + gap : above;
  let y: number;
  if (above >= area.y + 6) y = above;
  else if (below + height <= area.y + area.height - 6) y = below;
  else y = Math.max(area.y + 6, Math.min(above, area.y + area.height - height - 6));
  return { x, y: Math.round(y), area };
}

function applyPaletteBounds(height = 430): void {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  const size = paletteSize(height);
  const target = palettePosition(size.width, size.height);
  dockWindow.setBounds({ x: target.x, y: target.y, width: size.width, height: size.height }, false);
  dockState.x = target.x;
  dockState.y = target.y;
}


function scheduleDockStateSave(): void {
  if (dockSaveTimer) clearTimeout(dockSaveTimer);
  dockSaveTimer = setTimeout(() => {
    dockSaveTimer = undefined;
    void persistDockState().catch(() => undefined);
  }, 350);
}

async function persistDockState(): Promise<void> {
  await atomicWriteJson(userFile('efficiency-dock.json'), dockState);
}

async function loadDockState(): Promise<void> {
  try {
    dockState = parseDockState(JSON.parse(await readFile(userFile('efficiency-dock.json'), 'utf8')));
  } catch { dockState = { mode: 'bar', visible: false }; }
}

function createDockWindow(): void {
  const size = paletteSize();
  const initial = palettePosition(size.width, size.height);
  dockWindow = secureWindow({
    x: initial.x,
    y: initial.y,
    width: size.width,
    height: size.height,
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
    opacity: e2eMode ? 0 : 1,
  }, 'dock', DOCK_WINDOW_PRELOAD_WEBPACK_ENTRY);
  dockWindow.setAlwaysOnTop(true, 'floating');
  void dockWindow.loadURL(DOCK_WINDOW_WEBPACK_ENTRY);
  dockWindow.webContents.on('did-finish-load', () => {
    dockLoaded = true;
    for (const message of pendingDockMessages) dockWindow?.webContents.send(message.channel, message.payload);
    pendingDockMessages = [];
  });
  dockWindow.once('ready-to-show', () => {
    if (!dockWindow || dockWindow.isDestroyed()) return;
    applyPaletteBounds();
    // v3 不常驻显示；只在用户点悬浮球/快捷键/右键菜单时按需弹出。
  });
  dockWindow.on('close', (event) => {
    if (!isQuitting) { event.preventDefault(); dockWindow?.hide(); }
  });
  dockWindow.on('blur', () => {
    if (isQuitting || !dockWindow?.isVisible()) return;
    // 刚弹出的 300ms 内 Windows 偶尔还没把前台真正给到面板；此时失焦不能当成“点了别处”。
    if (Date.now() - dockShownAt < 300) return;
    hideDock();
  });
}

function deliverDockMessage(channel: string, payload?: unknown): void {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  if (dockLoaded) {
    dockWindow.webContents.send(channel, payload);
    return;
  }
  pendingDockMessages.push({ channel, payload });
}

function showDock(focus = false, view: EfficiencyPaletteView = 'results'): void {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  // 面板一弹出就收起球层和隐形点击窗。之前光标还压在球上，主进程每 40ms 把点击窗
  // 重新设为可聚焦并抬到最上层，会立刻把面板的焦点抢走，面板在 60ms 内被 blur 关掉，
  // 用户看到的就是“点搜索没反应”。
  hideOrbs('dock-open');
  releaseOrbHitFocus();
  dockHiddenByFullscreen = false;
  dockView = view;
  applyPaletteBounds();
  dockState.visible = true;
  dockShownAt = Date.now();
  scheduleDockStateSave();
  if (!e2eMode) {
    dockWindow.show();
    dockWindow.setAlwaysOnTop(true, 'screen-saver');
    dockWindow.moveTop();
    if (focus) {
      dockWindow.focus();
      // 前台切换偶尔会被 Windows 的前台锁拒绝；60ms 后再补一次，并保证面板仍压在最上面。
      setTimeout(() => {
        if (!dockWindow || dockWindow.isDestroyed() || !dockWindow.isVisible()) return;
        dockWindow.setAlwaysOnTop(true, 'screen-saver');
        dockWindow.moveTop();
        if (!dockWindow.isFocused()) dockWindow.focus();
      }, 60);
    }
  } else {
    dockWindow.showInactive();
  }
  deliverDockMessage('efficiency:palette-open', view);
  if (view === 'results') deliverDockMessage('efficiency:focus-search');
}

function hideDock(): void {
  if (dockWindow && !dockWindow.isDestroyed()) dockWindow.hide();
  if (dockState.visible) {
    dockState.visible = false;
    scheduleDockStateSave();
  }
}

function maybeAutoHideDock(): void {
  if (!settings.dockAutoHideFullscreen) return;
  if (captureActive) return;
  const top = bridgeReady ? windowBridge.list.find((item) => item.z === 0 && item.fullscreen) : undefined;
  if (top) {
    if (dockWindow?.isVisible()) hideDock();
    hideOrbs('auto-hide-dock-fullscreen');
  }
}

function setDockMode(mode: EfficiencyDockState['mode']): EfficiencyDockState {
  if (mode !== 'bar' && mode !== 'avatar') throw new TypeError('Invalid dock mode');
  dockState.mode = mode;
  scheduleDockStateSave();
  return { ...dockState };
}

function setDockVisible(visible: boolean): EfficiencyDockState {
  if (visible) showDock(true, 'results');
  else hideDock();
  scheduleDockStateSave();
  return { ...dockState };
}

function dockDrag(phase: 'begin' | 'update' | 'end'): void {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  if (phase === 'begin') {
    dockDragSession = { bounds: dockWindow.getBounds(), cursor: screen.getCursorScreenPoint() };
    return;
  }
  if (!dockDragSession) return;
  if (phase === 'update') {
    const cursor = screen.getCursorScreenPoint();
    dockWindow.setPosition(
      dockDragSession.bounds.x + cursor.x - dockDragSession.cursor.x,
      dockDragSession.bounds.y + cursor.y - dockDragSession.cursor.y,
      false,
    );
    return;
  }
  dockDragSession = undefined;
  const bounds = dockWindow.getBounds();
  dockState.x = bounds.x;
  dockState.y = bounds.y;
  scheduleDockStateSave();
}

function applyDockSettings(): void {
  if (!effectiveOrbEnabled()) hideOrbs('dock-settings-disabled');
  maybeAutoHideDock();
}

const ORB_POLL_NEAR_MS = 40;
const ORB_POLL_FAR_MS = 200;
const ORB_POLL_IDLE_MS = 500;
const ORB_POLL_NEAR_MARGIN = 24;
function startOrbPolling(): void {
  if (orbPolling) return;
  orbPolling = true;
  const schedule = (delay: number): void => {
    if (!orbPolling) return;
    orbPollTimer = setTimeout(tick, delay);
  };
  const tick = (): void => {
    orbPollTimer = undefined;
    if (!orbPolling) return;
    if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible() || !settings || settings.clickThrough) {
      // 宠物隐藏、鼠标穿透或设置未就绪：不读系统光标/窗口坐标，只留低频看门狗等待恢复。
      if (settings && !settings.clickThrough) updatePetHover(false);
      schedule(ORB_POLL_IDLE_MS);
      return;
    }
    // 每轮只读一次光标与窗口位置，避免 40ms 轮询里重复调系统 API。
    const petBounds = petWindow.getBounds();
    const cursor = screen.getCursorScreenPoint();
    applyPetMouseState(cursor, petBounds);
    tickOrbs({ cursor, petBounds });
    const orbEnabled = effectiveOrbEnabled();
    const near = Boolean(orbEnabled && (
      orbVisible || dragSession || dropAnimating || petOrbMouseBypass
      || (cursor.x >= petBounds.x - ORB_POLL_NEAR_MARGIN
        && cursor.x <= petBounds.x + petBounds.width + ORB_POLL_NEAR_MARGIN
        && cursor.y >= petBounds.y - ORB_POLL_NEAR_MARGIN
        && cursor.y <= petBounds.y + petBounds.height + ORB_POLL_NEAR_MARGIN)
    ));
    schedule(near ? ORB_POLL_NEAR_MS : ORB_POLL_FAR_MS);
  };
  orbPollKick = () => {
    if (!orbPolling) return;
    if (orbPollTimer) clearTimeout(orbPollTimer);
    orbPollTimer = setTimeout(tick, 0);
  };
  orbPollTimer = setTimeout(tick, 0);
}

function createOrbsWindow(): void {
  const area = screen.getPrimaryDisplay().workArea;
  orbsWindow = secureWindow({
    x: area.x,
    y: area.y,
    width: area.width,
    height: area.height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    type: 'toolbar',
    hasShadow: false,
    opacity: e2eMode ? 0 : 1,
  }, 'orbs', ORBS_WINDOW_PRELOAD_WEBPACK_ENTRY);
  orbsWindow.setAlwaysOnTop(true, 'screen-saver');
  orbsWindow.setIgnoreMouseEvents(true);
  void orbsWindow.loadURL(ORBS_WINDOW_WEBPACK_ENTRY);
  orbsWindow.webContents.on('did-finish-load', () => {
    orbLoaded = true;
    startOrbPolling();
    if (orbPendingState) {
      orbsWindow?.webContents.send('orbs:state', orbPendingState);
      orbPendingState = undefined;
    }
    if (orbPendingToast) {
      orbsWindow?.webContents.send('orbs:toast', orbPendingToast);
      orbPendingToast = undefined;
    }
    pushOrbState(true);
  });
  orbsWindow.once('ready-to-show', () => {
    startOrbPolling();
  });
  createOrbHitWindow();
  startOrbPolling();
  orbsWindow.on('close', (event) => {
    if (!isQuitting) { event.preventDefault(); orbsWindow?.hide(); }
  });
}

function createOrbHitWindow(): void {
  const display = screen.getPrimaryDisplay();
  orbHitWindow = secureWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    // 必须可聚焦：Windows/Chromium 对 WS_EX_NOACTIVATE 的透明窗只派发
    // pointermove，不派发 pointerdown；showInactive() 仍不会主动抢焦点，
    // 只有用户点球时才聚焦并触发点击。
    focusable: true,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    // WS_EX_TOOLWINDOW：工具窗永远不会在任务栏生成按钮，也不会进 Alt-Tab，
    // 避免“光标一压到球上任务栏闪一下小窗”。
    type: 'toolbar',
    hasShadow: false,
    opacity: e2eMode ? 0 : 1,
  }, 'orbs', ORBS_WINDOW_PRELOAD_WEBPACK_ENTRY);
  orbHitWindow.setAlwaysOnTop(true, 'screen-saver');
  orbHitWindow.setMenuBarVisibility(false);
  orbHitWindow.webContents.on('did-finish-load', () => {
    orbHitLoaded = true;
  });
  // 之前用 about:blank，开发模式下 Electron 会因为没有 CSP 弹安全告警并被启动器判为失败。
  // 这里换成一个带 CSP 的本地 data 页面，同时把 pointerdown 直接写进页面，少一次注入。
  const hitPage = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src ws: http: https:">',
    '<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}body{cursor:pointer}</style>',
    '</head><body><script>',
    "document.body.addEventListener('pointerdown', function (event) { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); var api = window.petAPI; if (!api) return; void api.efficiency.orbActionAtCursor().catch(function () {}); }, true);",
    "document.addEventListener('contextmenu', function (event) { event.preventDefault(); }, true);",
    '</script></body></html>',
  ].join('');
  void orbHitWindow.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(hitPage)}`);
}

function setOrbHitFocusable(want: boolean): void {
  if (!orbHitWindow || orbHitWindow.isDestroyed()) return;
  if (orbHitWindow.isFocusable() === want) return;
  try {
    orbHitWindow.setFocusable(want);
    // 切换 focusable 会让 Windows 重建窗口的扩展样式，skipTaskbar 可能被吞掉，
    // 表现就是“光标一压到球上任务栏就冒出一个小窗”，移开又消失。这里补回来。
    orbHitWindow.setSkipTaskbar(true);
  } catch {
    // 个别 Windows 主题下切换失败不影响已经显示的窗口，下一次 tick 再试。
  }
}

function releaseOrbHitFocus(): void {
  if (!orbHitWindow || orbHitWindow.isDestroyed()) return;
  if (orbHitWindow.isFocused()) orbHitWindow.blur();
  setOrbHitFocusable(false);
}

function hideOrbHitWindow(): void {
  orbHitShapeKey = '';
  if (orbHitWindow && !orbHitWindow.isDestroyed() && orbHitWindow.isVisible()) orbHitWindow.hide();
}

/**
 * 全屏球层只负责绘制、永久鼠标穿透；真正接收点击的是一个铺满屏幕的
 * 透明输入窗，但用 Windows 的原生窗口区域 (setShape) 只保留三/八个球
 * 的圆角矩形。这样球的位置不依赖 40ms 轮询去移动一个小窗口，
 * 光标一到球上就能点，第一下不会再丢。
 */
function syncOrbHitWindow(): void {
  if (!orbVisible || !orbHitLoaded || !orbHitWindow || orbHitWindow.isDestroyed()) {
    hideOrbHitWindow();
    return;
  }
  const bounds = orbHitWindow.getBounds();
  const rects = orbBalls.map((ball) => {
    const size = Math.round(ball.size / 2 + 8);
    return {
      x: Math.round(ball.x) - bounds.x - size,
      y: Math.round(ball.y) - bounds.y - size,
      width: size * 2,
      height: size * 2,
    };
  });
  if (rects.length === 0) {
    hideOrbHitWindow();
    return;
  }
  const shapeKey = rects.map((rect) => `${rect.x},${rect.y},${rect.width},${rect.height}`).join('|');
  if (shapeKey !== orbHitShapeKey) {
    try {
      orbHitWindow.setShape(rects);
      orbHitShapeKey = shapeKey;
    } catch (error) {
      // 区域设置失败时宁可不显示输入窗，也不能让它铺满屏幕挡住整个桌面。
      hideOrbHitWindow();
      void logger?.write('warn', 'orb-hit-shape-failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      return;
    }
  }
  if (!orbHitWindow.isVisible()) {
    orbHitWindow.showInactive();
    orbHitWindow.setAlwaysOnTop(true, 'screen-saver');
    orbHitWindow.moveTop();
    // 重新显示时再兜一次，确保它不进任务栏、不占 Alt-Tab。
    orbHitWindow.setSkipTaskbar(true);
  }
}

function orbHint(action: EfficiencyAction): string {
  switch (action) {
    case 'safe-boost': return `CPU ${Math.round(orbStats.cpuLoad)}% · 内存 ${Math.round(orbStats.memPercent)}% · 单击安全加速`;
    case 'system-boost': return '查看占用高的进程，手动结束';
    case 'search': return '搜索软件、文件、网页和 MC 指令';
    case 'screenshot': return '框选后标注、保存或复制';
    case 'ocr': return '框选截图并识别文字';
    case 'color': return '全屏取色，复制十六进制色值';
    case 'clipboard': return '查看剪贴板记录和固定片段';
    case 'dashboard': return '打开史蒂夫的小屋';
    default: return '';
  }
}

function refreshOrbLayout(pet: Rect, area: Rect): boolean {
  const functions = effectiveOrbFunctions();
  const mode = officeModeActive ? 'head' : 'body';
  const key = `${pet.x},${pet.y},${pet.width},${pet.height}|${area.x},${area.y},${area.width},${area.height}|${mode}|${functions.join(',')}`;
  if (key === orbLayoutKey) return false;
  orbLayoutKey = key;
  orbBalls = computeOrbLayout(pet, functions, area, mode);
  return true;
}

function orbRenderState(): OrbRenderState | undefined {
  if (!orbsWindow || orbsWindow.isDestroyed()) return undefined;
  if (!orbBalls.length && petWindow && !petWindow.isDestroyed() && effectiveOrbEnabled()) {
    const pet = petWindow.getBounds();
    refreshOrbLayout(pet, screen.getDisplayMatching(pet).workArea);
  }
  const bounds = orbsWindow.getBounds();
  const pet = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : undefined;
  // 入场起点放在头部偏上的一点：球从脑后钻出来再散到各自位置。
  const origin = pet
    ? { x: Math.round(pet.x + pet.width / 2 - bounds.x), y: Math.round(pet.y + pet.height * 0.18 - bounds.y) }
    : { x: Math.round(bounds.width / 2), y: Math.round(bounds.height / 2) };
  return {
    enabled: effectiveOrbEnabled(),
    visible: orbVisible,
    origin,
    balls: orbBalls.map((ball) => ({
      ...ball,
      x: Math.round(ball.x - bounds.x),
      y: Math.round(ball.y - bounds.y),
      label: EFFICIENCY_ACTION_LABELS[ball.action],
      hint: orbHint(ball.action),
    })),
    hovered: orbHovered ?? null,
    cpuLoad: Math.round(orbStats.cpuLoad),
    memPercent: Math.round(orbStats.memPercent),
  };
}

function pushOrbState(force = false): void {
  const state = orbRenderState();
  if (!state) return;
  const signature = state.balls.map((ball) => `${ball.action}:${ball.x},${ball.y},${ball.size}`).join('|')
    + `#${state.hovered}#${state.cpuLoad}#${state.memPercent}#${state.enabled}#${state.visible}`;
  if (!force && signature === orbLastSignature) return;
  orbLastSignature = signature;
  if (!orbLoaded) {
    orbPendingState = state;
    return;
  }
  orbsWindow?.webContents.send('orbs:state', state);
}

/**
 * 移动桌宠窗口必须显式带上宽高用 setBounds，不能改用 setPosition：
 * Electron 37.10.3 在 Windows 150% DPI 下对透明无边框、resizable=false 窗口反复 setPosition
 * 会让宽高逐次累积膨胀（最小复现 120 次 208→284px，真实桌宠拖动可从 176 涨到 1756）。
 */
function movePetWindow(x: number, y: number, size: { width: number; height: number }): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  petWindow.setBounds({ x, y, width: size.width, height: size.height }, false);
}

/**
 * 拖动跟随：不再只依赖渲染层的 pointermove（快甩时窗口被甩开、事件断开就停住），
 * 主进程在拖动期间按系统光标 10ms 跟一次，鼠标停在哪史蒂夫就贴到哪。
 */
function applyDragMove(): void {
  if (!dragSession || !petWindow || petWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  if (dragLastCursor && dragLastCursor.x === cursor.x && dragLastCursor.y === cursor.y) return;
  dragLastCursor = cursor;
  const raw = draggedBounds(dragSession.bounds, dragSession.cursor, cursor);
  const workArea = screen.getDisplayNearestPoint(cursor).workArea;
  const next = clampBoundsToWorkArea(raw, workArea);
  // 拖动期间宽高固定取拖动开始时的尺寸，显式 setBounds 防止 Electron 累积放大窗口。
  movePetWindow(next.x, next.y, dragSession.bounds);
}

function startDragFollow(): void {
  stopDragFollow();
  // 渲染层不再逐帧发 updateDrag；主进程按系统光标 10ms 追一次，单一更新源避免重复移动窗口。
  dragPollTimer = setInterval(applyDragMove, 10);
}

function clampPetToCursorWorkArea(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const workArea = screen.getDisplayNearestPoint(cursor).workArea;
  const bounds = petWindow.getBounds();
  const size = petWindowFrameSize();
  const next = clampBoundsToWorkArea({ ...bounds, ...size }, workArea);
  if (next.x !== bounds.x || next.y !== bounds.y || bounds.width !== size.width || bounds.height !== size.height) {
    movePetWindow(next.x, next.y, size);
  }
}

function stopDragFollow(): void {
  if (dragPollTimer) {
    clearInterval(dragPollTimer);
    dragPollTimer = undefined;
  }
  dragLastCursor = undefined;
}

function isOrbToastActive(): boolean {
  return Date.now() < orbToastUntil;
}

/** 把悬浮球当前是否显示同步给宠物窗口：球在时宠物气泡自行隐去，避免盖住球簇。 */
function syncPetOrbsVisible(): void {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:orbs-visible', orbVisible);
}

function hideOrbs(reason = 'unknown'): void {
  // toast 还在展示时不能清掉回压计时器、也不能把宠物窗口抬上来，否则 toast 会被宠物窗口盖住。
  if (orbToastRestoreTimer && !isOrbToastActive()) {
    clearTimeout(orbToastRestoreTimer);
    orbToastRestoreTimer = undefined;
  }
  if (orbVisible) {
    void logger?.write('info', 'efficiency-orb-window', { visible: false, reason, cursor: screen.getCursorScreenPoint() });
  }
  const wasVisible = orbVisible;
  orbHovered = undefined;
  setPetOrbMouseBypass(false);
  hideOrbHitWindow();
  orbVisible = false;
  orbShownAt = 0;
  if (wasVisible) syncPetOrbsVisible();
  if (!orbsWindow || orbsWindow.isDestroyed()) return;
  if (wasVisible) {
    // 先让渲染层把球收回起点（opacity 0），下次浮出才能完整播一遍入场，不会从半空中跳出来。
    pushOrbState(true);
    orbsWindow.setIgnoreMouseEvents(true);
    // 不立刻隐藏窗口：全屏透明窗重新 show 的首帧合成要几十毫秒，来回悬停会反复付这笔钱。
    // 空窗保持在最底层、且完全鼠标穿透，过几秒确定不再用才真正收回。
    if (!isOrbToastActive() && petWindow && !petWindow.isDestroyed()) petWindow.moveTop();
    orbWindowWarm = true;
    scheduleOrbWindowSleep();
  }
}

/**
 * 光标是否落在某个可见窗口里。小屋/搜索面板打开时只在这个窗口上方收球，
 * 别的区域照常显示球——之前"面板一开全局藏球"会让悬浮球像是坏了。
 */
function cursorInWindowAt(cursor: { x: number; y: number }, target?: BrowserWindow): boolean {
  if (!target || target.isDestroyed() || !target.isVisible()) return false;
  const bounds = target.getBounds();
  return cursor.x >= bounds.x && cursor.x < bounds.x + bounds.width
    && cursor.y >= bounds.y && cursor.y < bounds.y + bounds.height;
}

function cursorInWindow(target?: BrowserWindow): boolean {
  if (!target || target.isDestroyed() || !target.isVisible()) return false;
  return cursorInWindowAt(screen.getCursorScreenPoint(), target);
}

/** 光标刚进史蒂夫边界就把球层窗口空着放出来，等真正浮出时首帧已经在合成。 */
function prewarmOrbsWindow(): void {
  if (!orbsWindow || orbsWindow.isDestroyed()) return;
  if (!effectiveOrbEnabled() || orbVisible || orbWindowWarm) return;
  if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible()) return;
  if (captureStarting || captureActive) return;
  if (cursorInWindow(dashboardWindow) && !dashboardPrewarm) return;
  const pet = petWindow.getBounds();
  const area = screen.getDisplayMatching(pet).workArea;
  const current = orbsWindow.getBounds();
  if (current.x !== area.x || current.y !== area.y || current.width !== area.width || current.height !== area.height) {
    orbsWindow.setBounds(area, false);
  }
  orbWindowWarm = true;
  orbWarmAt = Date.now();
  orbsWindow.setIgnoreMouseEvents(true);
  orbsWindow.showInactive();
  orbsWindow.setAlwaysOnTop(true, 'screen-saver');
  // 预热期间球层压在史蒂夫下面（此时内容全透明），免得空窗盖在他脸上。
  if (!isOrbToastActive()) petWindow.moveTop();
  pushOrbState(true);
}

function scheduleOrbWindowSleep(): void {
  if (orbWarmTimer) clearTimeout(orbWarmTimer);
  orbWarmTimer = setTimeout(() => {
    orbWarmTimer = undefined;
    if (orbVisible || !orbWindowWarm) return;
    orbWindowWarm = false;
    orbWarmAt = 0;
    if (orbsWindow && !orbsWindow.isDestroyed()) orbsWindow.hide();
  }, ORB_WARM_IDLE_MS);
}

function showOrbs(): void {
  if (!orbsWindow || orbsWindow.isDestroyed() || !settings.orbEnabled) return;
  if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible()) return;
  if (settings.clickThrough) return;
  if (captureActive) return;
  if (cursorInWindow(dashboardWindow) && !dashboardPrewarm) return;
  const wasVisible = orbVisible;
  if (!wasVisible) {
    if (orbWarmTimer) { clearTimeout(orbWarmTimer); orbWarmTimer = undefined; }
    if (!orbWindowWarm) {
      // 没预热过才走完整的一次建面：定位、显示、置顶、再压回史蒂夫。
      const pet = petWindow.getBounds();
      const area = screen.getDisplayMatching(pet).workArea;
      const current = orbsWindow.getBounds();
      if (current.x !== area.x || current.y !== area.y || current.width !== area.width || current.height !== area.height) {
        orbsWindow.setBounds(area, false);
      }
      orbsWindow.showInactive();
      orbsWindow.setAlwaysOnTop(true, 'screen-saver');
      orbsWindow.moveTop();
      // 球层抬到最上面之后再把史蒂夫压回来：入场动画的起点在他脑后，
      // 只有史蒂夫窗口盖在球层上，球才是“从脑袋后面绕出来”而不是糊在他脸上。
      if (!isOrbToastActive()) petWindow.moveTop();
      orbWindowWarm = true;
    }
    // 预热过的窗口这里只剩“让内容浮出”，不再动任何原生 z 序/尺寸，入场动画不会被打断。
    orbVisible = true;
    orbShownAt = Date.now();
    orbsWindow.setIgnoreMouseEvents(true);
    syncPetOrbsVisible();
    pushOrbState(true);
    void logger?.write('info', 'efficiency-orb-window', { visible: true, cursor: screen.getCursorScreenPoint() });
  }
  // 悬停期间位置/CPU 变化才推，避免每帧重写 DOM 把入场动画打断。
  if (wasVisible) pushOrbState();
  syncOrbHitWindow();
}

function tickOrbs(prefetched?: { cursor: { x: number; y: number }; petBounds: Electron.Rectangle }): void {
  if (!settings || !orbsWindow || orbsWindow.isDestroyed()) return;
  if (effectiveOrbEnabled() && Date.now() - orbLastStatsAt > 3000) {
    orbLastStatsAt = Date.now();
    void readSystemSnapshot().then((snapshot) => {
      orbStats = { cpuLoad: snapshot.cpuLoad, memPercent: snapshot.memPercent };
      if (orbVisible) pushOrbState(true);
    }).catch(() => undefined);
  }
  if (!settings) return;
  if (dragSession || dropAnimating) {
    // 拖动史蒂夫时球层会跟着窗口位置每 40ms 重排、重绘，低配机器上会把拖动拖慢。
    // 拖拽期间直接收起球层，松手后再按光标位置恢复。
    if (orbVisible) hideOrbs('tick-drag');
    else hideOrbHitWindow();
    updatePetHover(false);
    return;
  }
  if (!effectiveOrbEnabled() || settings.clickThrough) { hideOrbs('tick-disabled'); updatePetHover(false); return; }
  if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible()) { hideOrbs('tick-pet-hidden'); updatePetHover(false); return; }
  // 截图准备阶段先保留球层画面（startCaptureWindow 要先抓球层再隐藏），不要让定时器提前把球清掉。
  if (captureStarting) { updatePetHover(false); return; }
  if (captureActive) { hideOrbs('tick-capture'); updatePetHover(false); return; }
  const pet = prefetched?.petBounds ?? petWindow.getBounds();
  const cursor = prefetched?.cursor ?? screen.getCursorScreenPoint();
  if (cursorInWindowAt(cursor, dashboardWindow) && !dashboardPrewarm) { hideOrbs('tick-dashboard'); updatePetHover(false); return; }
  if (settings.dockAutoHideFullscreen && bridgeReady && windowBridge.list.some((item) => item.z === 0 && item.fullscreen)) {
    hideOrbs('tick-fullscreen-guard');
    updatePetHover(false);
    return;
  }
  const area = screen.getDisplayMatching(pet).workArea;
  const layoutChanged = refreshOrbLayout(pet, area);
  const ballAction = hitOrbBall(cursor, orbBalls);
  if (e2eMode) {
    // Playwright 的鼠标事件不移动系统光标，E2E 下保留常显和可点，悬停逻辑由单测覆盖。
    setOrbHitFocusable(Boolean(ballAction));
    if (!ballAction) setPetOrbMouseBypass(false);
    if (!orbVisible) showOrbs();
    if (orbVisible) {
      setPetOrbMouseBypass(Boolean(ballAction));
      syncOrbHitWindow();
      if (orbHovered !== ballAction) {
        orbHovered = ballAction;
        pushOrbState(true);
      } else if (layoutChanged) {
        pushOrbState();
      }
    }
    return;
  }
  if (cursorInWindowAt(cursor, dockWindow)) {
    // 鼠标真的压在搜索面板上才收球，避免球压住面板里的结果；
    // 光标回到史蒂夫身上时照常浮出。
    hideOrbs('tick-dock');
    setOrbHitFocusable(false);
    updatePetHover(false);
    return;
  }
  // 悬浮球只认“光标真的压在史蒂夫身上”（贴身命中）：隐藏的球不接受悬停触发，
  // 只有球已经显示且光标停在球上才继续留住；移开 360ms 后收起。
  // 360ms 是给从史蒂夫移动到头顶球的缓冲，否则球会在半路消失、第一下点击落空。
  const onBall = orbVisible && Boolean(ballAction);
  const bodyHover = petHitActiveAt(cursor, pet);
  const hover = bodyHover || onBall;
  // 光标在史蒂夫窗口范围内（还没压到身体上也算）就先预热球层窗口：
  // 等真的命中身体时，全屏透明窗的首次合成已经做完了。
  if (!hover && !orbVisible) {
    const margin = 12;
    if (cursor.x >= pet.x - margin && cursor.x < pet.x + pet.width + margin
      && cursor.y >= pet.y - margin && cursor.y < pet.y + pet.height + margin) {
      prewarmOrbsWindow();
    }
  }
  // HUD 只跟“史蒂夫本体”走：光标停在头顶的球上不算，否则从球点截图会把血条一起拍进去。
  updatePetHover(onBall ? false : bodyHover);
  setOrbHitFocusable(onBall);
  if (!onBall) setPetOrbMouseBypass(false);
  if (hover) {
    orbHideAt = Date.now() + 360;
    if (!orbVisible) showOrbs();
    if (orbVisible) {
      // 全屏球层永久鼠标穿透，点击交给光标所在球的那一个命中窗。
      setPetOrbMouseBypass(Boolean(ballAction));
      syncOrbHitWindow();
      const nextHover = ballAction;
      if (orbHovered !== nextHover) {
        orbHovered = nextHover;
        pushOrbState(true);
      } else if (layoutChanged) {
        pushOrbState();
      }
      if (nextHover) {
        // 球会压到史蒂夫窗口边缘，必须确保球层在宠物窗口之上。
        // 但入场动画期间（球从脑后绕出）改 z 序会让动画卡一下：等它播完再抬。
        // 不能只在 hover 变化那一次抬：入场期间就已经压到球上时当时还没 settled，
        // 之后 toast 结束把宠物窗口压回来也会让 hover 中的球层落到后面，这里持续兜底。
        const settled = orbShownAt > 0 && Date.now() - orbShownAt > ORB_INTRO_MS;
        if (settled && !isOrbToastActive() && Date.now() - orbRaisedAt > 400) {
          orbRaisedAt = Date.now();
          orbsWindow.setAlwaysOnTop(true, 'screen-saver');
          orbsWindow.moveTop();
        }
      }
    }
    return;
  }
  if (orbVisible && Date.now() >= orbHideAt) hideOrbs('cursor-away');
}

function orbToast(message: string): void {
  if (orbsWindow && !orbsWindow.isDestroyed() && orbVisible) {
    if (orbLoaded) orbsWindow.webContents.send('orbs:toast', message);
    else orbPendingToast = message;
    raiseOrbsForToast();
  }
  efficiencyToast(message);
}

/**
 * 球层平时为了让球从史蒂夫脑后钻出来，被压在宠物窗口下面。
 * toast 出现时临时把球层抬到最上面，等 toast 展示完再恢复；
 * 展示期间宠物窗口的置顶/气泡避让都以这里为准，避免 toast 被宠物窗口或球簇挡住。
 */
function raiseOrbsForToast(durationMs = 3200): void {
  if (!orbsWindow || orbsWindow.isDestroyed() || !orbsWindow.isVisible()) return;
  const span = Math.min(8000, Math.max(600, durationMs));
  orbToastUntil = Math.max(orbToastUntil, Date.now() + span);
  if (orbToastRestoreTimer) clearTimeout(orbToastRestoreTimer);
  orbsWindow.setAlwaysOnTop(true, 'screen-saver');
  orbsWindow.moveTop();
  orbRaisedAt = Date.now();
  const wait = Math.max(0, orbToastUntil - Date.now()) + 80;
  orbToastRestoreTimer = setTimeout(() => {
    orbToastRestoreTimer = undefined;
    if (Date.now() < orbToastUntil) {
      raiseOrbsForToast(orbToastUntil - Date.now());
      return;
    }
    orbToastUntil = 0;
    if (!petWindow || petWindow.isDestroyed()) return;
    const hoveringBall = orbVisible && Boolean(orbHovered) && orbShownAt > 0 && Date.now() - orbShownAt > ORB_INTRO_MS;
    if (!hoveringBall) petWindow.moveTop();
  }, wait);
}

async function performSafeBoost(): Promise<BoostResult> {
  if (Date.now() - safeBoostAt < 3000) throw new Error('刚刚加速过，稍等几秒再试');
  safeBoostAt = Date.now();
  const pids = [process.pid, ...app.getAppMetrics().map((metric) => metric.pid)];
  return boostSafe(pids, async () => {
    await session.defaultSession.clearCache();
    for (const window of [dashboardWindow, reminderWindow, dockWindow, petWindow, orbsWindow]) {
      if (window && !window.isDestroyed()) window.webContents.session.clearCache().catch(() => undefined);
    }
  });
}

function builtinAllowedInCurrentMode(tool: BuiltinTool): boolean {
  if (modeTracker.mode !== 'game') return true;
  const features = settings.gameMode.features;
  if (tool === 'capture') return features.screenshot;
  if (tool === 'ocr') return features.screenshot && features.ocr;
  if (tool === 'color') return features.screenshot && features.colorPick;
  if (tool === 'clipboard') return features.clipboard;
  return true;
}

function filterDisabledBuiltins(results: EfficiencySearchResult[]): EfficiencySearchResult[] {
  return results.filter((result) => !result.builtin || builtinAllowedInCurrentMode(result.builtin));
}

function efficiencyActionBlockedMessage(action: EfficiencyAction): string | null {
  if (modeTracker.mode !== 'game') return null;
  const features = settings.gameMode.features;
  if (action === 'screenshot' && !features.screenshot) return '游戏模式下已关闭截图';
  if (action === 'ocr') {
    if (!features.screenshot) return '游戏模式下已关闭截图（OCR 在截图窗口内使用）';
    if (!features.ocr) return '游戏模式下已关闭 OCR';
  }
  if (action === 'color') {
    if (!features.screenshot) return '游戏模式下已关闭截图（取色依赖截图）';
    if (!features.colorPick) return '游戏模式下已关闭取色';
  }
  if (action === 'clipboard' && !features.clipboard) return '游戏模式下已关闭剪贴板';
  return null;
}

async function runEfficiencyAction(action: EfficiencyAction): Promise<EfficiencyRunResult> {
  const blocked = efficiencyActionBlockedMessage(action);
  if (blocked) return { ok: false, message: blocked };
  switch (action) {
    case 'safe-boost': {
      const result = await performSafeBoost();
      // 结果交给史蒂夫气泡播报 + 被点球原地充能脉冲，不再弹会遮挡气泡/其他球的悬浮球 toast。
      sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 2600, feedback: `🚀 ${result.message}` });
      return { ok: true, message: result.message };
    }
    case 'system-boost':
      if (dockWindow?.isVisible() && dockView === 'boost') {
        hideDock();
        return { ok: true, message: '已关闭系统加速面板' };
      }
      showDock(true, 'boost');
      return { ok: true, message: '已打开系统加速面板' };
    case 'search':
      if (dockWindow?.isVisible() && dockView === 'results') {
        hideDock();
        return { ok: true, message: '已关闭搜索面板' };
      }
      showDock(true, 'results');
      return { ok: true, message: '已打开搜索面板' };
    case 'screenshot':
      return startCapture('screenshot');
    case 'ocr':
      orbToast('框选后点工具栏的 OCR；也可以直接在截图里标注。');
      return startCapture('screenshot');
    case 'color':
      return startCapture('color');
    case 'clipboard':
      if (dockWindow?.isVisible() && dockView === 'clipboard') {
        hideDock();
        return { ok: true, message: '已关闭剪贴板面板' };
      }
      showDock(true, 'clipboard');
      return { ok: true, message: '已打开剪贴板面板' };
    case 'dashboard':
      showDashboard();
      return { ok: true, message: '已打开史蒂夫的小屋' };
    default:
      return { ok: false, message: '未知效率功能' };
  }
}

async function handleOrbAction(action: EfficiencyAction): Promise<EfficiencyRunResult> {
  if (!effectiveOrbFunctions().includes(action)) return { ok: false, message: '这个功能不在悬浮球里' };
  void logger?.write('info', 'efficiency-orb-action', {
    action,
    visible: orbVisible,
    cursor: screen.getCursorScreenPoint(),
    hovered: orbHovered,
    balls: orbBalls,
  });
  return runEfficiencyAction(action);
}

function publicStats(): PetStats {  const liveMs = stats.totalCompanionMs + Math.max(0, Date.now() - sessionStartedAt);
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
  syncDiscovery?.stop();
  syncDiscovery = undefined;
  syncHub?.stop();
  mcMonitor?.stop();
  mcMonitor = undefined;
  typingListener?.stop();
  signalWatcher?.stop();
  companion?.dispose();
  windowBridge.stop();
  if (worldTimer) clearInterval(worldTimer);
  if (maskTimer) clearInterval(maskTimer);
  if (survivalTimer) clearInterval(survivalTimer);
  if (anniversaryTimer) clearInterval(anniversaryTimer);
  if (clipboardTimer) { clearInterval(clipboardTimer); clipboardTimer = undefined; }
  if (officeDetectTimer) { clearInterval(officeDetectTimer); officeDetectTimer = undefined; }
  if (orbPolling) { orbPolling = false; }
  orbPollKick = undefined;
  if (orbPollTimer) { clearTimeout(orbPollTimer); orbPollTimer = undefined; }
  if (dockSaveTimer) { clearTimeout(dockSaveTimer); dockSaveTimer = undefined; }
  if (app.isReady()) globalShortcut.unregisterAll();
  for (const timer of reminderTimers.values()) clearTimeout(timer);
  reminderTimers.clear();
  for (const timer of cardTimers.values()) clearTimeout(timer);
  cardTimers.clear();
  if (quietTimer) clearTimeout(quietTimer);
  quietTimer = undefined;
  if (windowStateTimer) { clearTimeout(windowStateTimer); windowStateTimer = undefined; }
  if (windowStatePollTimer) { clearInterval(windowStatePollTimer); windowStatePollTimer = undefined; }
  if (petWindow && !petWindow.isDestroyed()) {
    const bounds = petWindow.getBounds();
    windowState.pet = { x: bounds.x, y: bounds.y };
  }
  // 兜底：统计落盘如果被文件锁或异常拖住，也必须退出，不能卡在“已关闭菜单但进程还在”。
  const forceExit = (): void => {
    try { app.exit(0); } catch { /* already exiting */ }
  };
  const guard = setTimeout(forceExit, 1400);
  if (!stats) {
    clearTimeout(guard);
    void persistWindowState().finally(forceExit);
    return;
  }
  void Promise.allSettled([persistStats(), persistWindowState()])
    .finally(() => {
      clearTimeout(guard);
      forceExit();
    });
}

function broadcastStats(): void {
  broadcaster.send(['pet', 'reminder', 'dashboard'], 'pet:stats', publicStats());
  notifySyncChanged();
}

/**
 * 血条/饥饿值只在光标真正落在史蒂夫身上时显示。
 * 主进程按系统光标判定并推给宠物窗：窗口在球区临时切成鼠标穿透时，
 * 网页里的 pointerleave 会丢，这就是之前 HUD 常驻的直接原因。
 */
function updatePetHover(hover: boolean): void {
  if (hover === petHover) return;
  petHover = hover;
  void logger?.write('info', 'pet-hover', { hover, cursor: screen.getCursorScreenPoint() });
  if (e2eMode || !petWindow || petWindow.isDestroyed()) return;
  petWindow.webContents.send('pet:hover', hover);
}

function sendActivity(activity: StateActivity): void {
  // 办公模式：史蒂夫不冒泡、不播动作、不说台词，只有用户提醒走卡片。
  if (officeModeActive) return;
  broadcaster.send(['pet'], 'state:activity', activity);
}

function sendReaction(reaction: PetReaction): void {
  broadcaster.send(['pet'], 'pet:reaction', reaction);
}

function sendPetInteraction(event: PetInteractionEvent): void {
  broadcaster.send(['pet'], 'pet:interaction', event);
}

function broadcastInventory(): void {
  if (!inventory) return;
  const armor = inventory.armorSummary();
  survival?.setArmor(armor.points, armor.toughness);
  broadcaster.schedule('inventory', ['pet', 'dashboard'], 'inventory:changed', () => inventory?.snapshot());
  broadcaster.schedule('equipment', ['pet', 'dashboard'], 'equipment:changed', () => inventory?.equipment());
  notifySyncChanged();
}

function broadcastSurvival(): void {
  if (!survival) return;
  broadcaster.schedule('survival', ['pet', 'dashboard'], 'survival:changed', () => survival?.snapshot());
  notifySyncChanged();
}

function broadcastWorld(): void {
  if (!worldEngine) return;
  broadcaster.schedule('world', ['world'], 'world:state', () => worldEngine?.snapshot());
  notifySyncChanged(false);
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
  const start = { ...window.getBounds(), ...petWindowFrameSize() };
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
      movePetWindow(
        Math.round(start.x + (target.x - start.x) * eased),
        Math.round(start.y + (target.y - start.y) * eased),
        start,
      );
      if (t >= 1) {
        resolve();
        return;
      }
      setTimeout(step, 16);
    };
    step();
  });
  if (token !== approachToken || !petWindow || petWindow.isDestroyed()) return false;
  movePetWindow(target.x, target.y, target);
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
  if (kind === 'spawn_egg') {
    const spawnedPet = object.pet;
    const label = spawnedPet ? PET_SPECIES_LABELS[spawnedPet.species] : name.replace('生成蛋', '');
    if (spawnedPet?.species === 'cat') {
      return { ok: true, message: `召唤了一只${catVariantLabel(spawnedPet.variant) || '猫'}，右键可以驯服` };
    }
    if (spawnedPet && isLivestockSpecies(spawnedPet.species)) {
      const feeds = LIVESTOCK_BREED_FOODS[spawnedPet.species].map((id) => ITEM_CATALOG[id]?.name ?? id).join(' / ');
      return { ok: true, message: `召唤了一只${label}：喂${feeds}进入心动期，两只同种成年${label}同排靠近会生幼崽` };
    }
    return { ok: true, message: `召唤了一只${label}，右键可以驯服` };
  }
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

function bucketCore(fluid: 'water' | 'lava' | 'empty', preferredIndex?: number): ActionResult {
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
  const itemId = `${fluid}_bucket`;
  let slot: { index: number; stack: ItemStack } | undefined;
  if (preferredIndex !== undefined) {
    const stack = inventory.snapshot().main[preferredIndex];
    if (stack?.id === itemId) slot = { index: preferredIndex, stack };
  }
  if (!slot) slot = mainSlotForItem(itemId);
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

// 动作时长（v2.1.14）：挖矿连挥 5 下（原版挥臂周期 300ms）；搭方块/放 TNT/倒水只挥 1 下（300ms + 40ms 收势）；
// 进食 3 口、喝药 2 口，手机端与右键菜单共用同一套时长。
const MINE_ANIM_MS = 1500;
const PLACE_ANIM_MS = 340;
const EAT_ANIM_MS = 1800;
const DRINK_ANIM_MS = 1500;

// 单次交互默认只演一次挥臂（原版 setupAttackAnimation 一个周期 300ms，留 40ms 收势就回 idle）。
async function actionWithFeedback(action: ActionResult, visual: string, stateId: string, durationMs = PLACE_ANIM_MS, visualItem?: string): Promise<ActionResult> {
  if (action.ok) sendActivity({ kind: 'action', stateId, visual, durationMs, visualItem, feedback: action.message });
  else sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${action.message}` });
  return { ...action, snapshot: inventory?.snapshot(), survival: survival?.snapshot() };
}

async function actionFeed(itemId?: string, slot?: SlotRef): Promise<ActionResult> {
  if (officeModeActive) return { ok: false, message: '办公模式下已关闭这个功能' };
  const foodId = itemId ?? (slot ? inventory?.snapshot().main[slot.index]?.id : firstFoodStack()?.stack.id);
  return actionWithFeedback(feedCore(itemId, slot), 'eat', 'eat', EAT_ANIM_MS, foodId);
}

async function actionDrink(itemId?: string, slot?: SlotRef): Promise<ActionResult> {
  const potionId = itemId ?? (slot ? inventory?.snapshot().main[slot.index]?.id : firstPotionStack()?.stack.id);
  return actionWithFeedback(drinkCore(itemId, slot), 'drink', 'happy', DRINK_ANIM_MS, potionId);
}

async function actionPlaceBlock(blockId?: string): Promise<ActionResult> {
  if (officeModeActive) return { ok: false, message: '办公模式下已关闭这个功能' };
  if (!blockId) {
    const snapshot = inventory?.snapshot();
    const selected = snapshot ? snapshot.main[snapshot.selected] : undefined;
    if (snapshot && selected && (selected.id === 'water_bucket' || selected.id === 'lava_bucket')) {
      return actionBucket(selected.id === 'water_bucket' ? 'water' : 'lava', snapshot.selected);
    }
  }
  const result = placeBlockCore(blockId);
  if (result.ok) companion?.unlock('first_place');
  return actionWithFeedback(result, 'place', 'place', PLACE_ANIM_MS, inventory?.selectedStack()?.id);
}

async function actionPlaceTnt(): Promise<ActionResult> {
  return actionWithFeedback(placeTntCore(), 'place', 'place', PLACE_ANIM_MS, 'tnt');
}

async function actionSleep(): Promise<ActionResult> {
  return actionWithFeedback(sleepCore(), 'sleep', 'happy', 9000);
}

async function actionWake(): Promise<ActionResult> {
  return actionWithFeedback(wakeCore(), 'wake', 'happy', 1200);
}

async function actionBucket(fluid: 'water' | 'lava' | 'empty', preferredIndex?: number): Promise<ActionResult> {
  const result = await actionWithFeedback(bucketCore(fluid, preferredIndex), 'place', 'place', PLACE_ANIM_MS, fluid === 'empty' ? 'bucket' : `${fluid}_bucket`);
  if (result.ok && fluid === 'empty') companion?.unlock('first_fluid');
  return result;
}

async function igniteNearest(): Promise<ActionResult> {
  const bounds = petBounds();
  if (!worldEngine || !bounds) return { ok: false, message: '世界还没准备好' };
  const count = worldEngine.igniteAllNear(bounds);
  if (!count) return { ok: false, message: '附近没有未点燃的 TNT' };
  return actionWithFeedback({ ok: true, message: `点燃了 ${count} 块 TNT，4 秒后爆炸` }, 'ignite', 'mine', 420);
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
  return actionWithFeedback(action, 'mine', 'mine', MINE_ANIM_MS);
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
  if (officeModeActive) return;
  const action = await mineNearestWithApproach();
  if (action.ok) companion?.unlock('first_mine');
  sendActivity({ kind: 'interaction', stateId: 'mine', durationMs: MINE_ANIM_MS, feedback: action.ok ? action.message : feedback ?? action.message, visualItem: 'diamond_pickaxe' });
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
  // 搭方块只挥 1 下，挖矿连挥 5 下，进食 3 口——与右键菜单同一套时长。
  const durationMs = interaction.stateId === 'place'
    ? PLACE_ANIM_MS
    : interaction.stateId === 'mine' ? MINE_ANIM_MS : interaction.stateId === 'eat' ? EAT_ANIM_MS : interaction.durationMs;
  sendActivity({
    kind: 'interaction',
    stateId: interaction.stateId,
    durationMs,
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
  if (!petWindow || petWindow.isDestroyed()) return;
  if (officeModeActive) {
    // 办公模式只恢复那颗头；世界层保持常驻空白（bare）且鼠标穿透，只补一次显示供右键菜单用。
    petWindow.show();
    worldWindow?.showInactive();
    applyWorldMouse();
    if (petTopmostWanted()) petWindow.moveTop();
    applyPetZOrder();
    orbBalls = [];
    orbLayoutKey = '';
    orbLastSignature = '';
    orbPollKick?.();
    return;
  }
  petWindow.show();
  worldWindow?.showInactive();
  applyWorldMouse();
  if (petTopmostWanted()) petWindow.moveTop();
  applyPetZOrder();
  orbBalls = [];
  orbLayoutKey = '';
  orbLastSignature = '';
  orbPollKick?.();
}

function hidePet(): void {
  closeWorldMenu();
  hideOrbs('hide-pet');
  updatePetHover(false);
  petWindow?.hide();
  worldWindow?.hide();
}

function broadcastCompanion(): void {
  if (!companion) return;
  const snapshot = companion.snapshot();
  for (const window of [dashboardWindow, reminderWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('companion:state', snapshot);
  }
  notifySyncChanged();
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

function setDashboardVisible(visible: boolean): void {
  if (!dashboardWindow || dashboardWindow.isDestroyed() || dashboardWindow.webContents.isDestroyed()) return;
  dashboardWindow.webContents.send('window:dashboard-visible', visible);
}

function showDashboard(tab?: string): void {
  if (!spec.features.dashboard || !dashboardWindow || dashboardWindow.isDestroyed()) return;
  hideDock();
  hideOrbs('show-dashboard');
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
  setDashboardVisible(true);
  broadcastStats();
  if (tab) {
    // 声音中心已经并入设置页，不再单独开页签；带上锚点让小屋滚到声音分组。
    const target = tab === 'audio' ? 'settings#audio' : tab;
    const openTab = () => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      dashboardWindow.webContents.send('dashboard:open-tab', target);
    };
    // 冷启动第一次打开时渲染进程可能还没挂好监听，补发一次即可，成本极低。
    openTab();
    setTimeout(openTab, 260);
  }
}

function showNoticeWindow(notice: PetNotice): void {
  if (!spec.features.reminders || !reminderWindow) return;
  if (!remindersAllowedNow()) return;
  positionAbovePet(reminderWindow);
  // 统一不抢焦点：通知只显示，用户点一下才进窗口。
  reminderWindow.showInactive();
  reminderWindow.webContents.send('notice:show', notice);
  broadcastCards();
}

async function syncDoubaoChannelState(): Promise<void> {
  const channel = await readMonitorChannelState(monitorStatePath(app.getPath('userData')));
  if (!channel.exists) return;
  doubaoMonitorState = {
    ...doubaoMonitorState,
    channelEnabled: channel.enabled,
    channelLastSignalAt: channel.lastSignalAt ?? null,
    ...(channel.lastAgent ? { sourceAgent: channel.lastAgent } : {}),
  };
  broadcastDoubaoMonitorState();
}

async function handleDoubaoSignal(signal: SignalPayload): Promise<void> {
  if (!settings.doubaoMonitor.enabled) {
    void logger?.write('info', 'doubao-monitor-disabled-signal', { kind: signal.kind });
    return;
  }
  doubaoMonitorState = {
    ...applyDoubaoMonitorSignal(doubaoMonitorState, signal),
    channelEnabled: true,
    channelLastSignalAt: new Date().toISOString(),
  };
  broadcastDoubaoMonitorState();
  void logger?.write('info', 'doubao-monitor-signal', {
    kind: signal.kind,
    taskTitle: signal.title ?? '',
    percent: signal.percent,
  });
  await enqueueNotice(signal);
}

/** 本地兜底：未确认的关键节点提醒（等待回复/等待授权/任务完成）在提醒窗被关掉或错过时，隔一会儿再弹一次。 */
function resurfaceCriticalNotice(): void {
  if (!settings.doubaoMonitor.enabled) return;
  const latest = latestUnackCriticalNotice(notices);
  if (!latest) return;
  if (reminderWindow && !reminderWindow.isDestroyed() && reminderWindow.isVisible()) return;
  showNoticeWindow(latest);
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
  notifySyncChanged();
  void logger?.write('info', 'notice-received', { kind: notice.kind, percent: notice.percent });
}

/** 存档监控提醒：写入提醒队列、驱动桌宠反馈并弹出提醒卡（合并文本已由求值器生成）。 */
async function enqueueMcMonitorNotice(alert: McMonitorAlert): Promise<void> {
  if (!settings.mcMonitor.enabled) return;
  const notice: PetNotice = {
    id: randomUUID(),
    kind: 'mc-monitor',
    text: alert.text.slice(0, 80),
    ...(alert.title ? { taskTitle: alert.title.slice(0, 40) } : {}),
    createdAt: new Date().toISOString(),
  };
  notices = [...notices, notice].slice(-20);
  await atomicWriteJson(userFile('notices.json'), notices);
  const body = notice.text.length > 12 ? `${notice.text.slice(0, 12)}…` : notice.text;
  const state = stateForTrigger('reminder:due');
  sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 4000, feedback: `⛏️ ${body}` });
  showNoticeWindow(notice);
  notifySyncChanged();
  void logger?.write('info', 'mc-monitor-notice', {
    monitorId: alert.monitorId,
    repeat: alert.kind === 'repeat',
    world: alert.world,
    text: notice.text,
  });
}

function defaultMcMonitorState(): McMonitorState {
  return {
    enabled: settings.mcMonitor.enabled,
    listening: false,
    connected: false,
    world: '',
    player: '',
    lastSnapshotAt: null,
    repeatMinutes: settings.mcMonitor.repeatMinutes,
    monitors: [],
    mutedIds: [...settings.mcMonitor.muted],
  };
}

/** 桌面面板、手机同步与 IPC 共用的「写入监控规则」入口：校验后发给模组并记录日志。 */
async function updateMcMonitorRules(id: string, rules: McMonitorRuleInput[]): Promise<{ ok: boolean; message?: string }> {
  if (!mcMonitor) return { ok: false, message: '存档监控还没准备好' };
  const result = await mcMonitor.updateRules(id, rules);
  if (result.ok) {
    await logger?.write('info', 'mc-monitor-rules-updated', { monitorId: id, ruleCount: rules.length });
  } else {
    await logger?.write('warn', 'mc-monitor-rules-update-failed', { monitorId: id, message: result.message ?? '' });
  }
  return result;
}

function broadcastMcMonitorState(): void {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send('mc-monitor:state', mcMonitor?.state() ?? defaultMcMonitorState());
  }
  notifySyncChanged();
}

function initMcMonitor(): void {
  mcMonitor = new McMonitorService({
    host: MC_MONITOR_HOST,
    port: MC_MONITOR_PORT,
    getRepeatMinutes: () => settings.mcMonitor.repeatMinutes,
    onState: () => broadcastMcMonitorState(),
    onAlert: (alert) => {
      void enqueueMcMonitorNotice(alert).catch((error) => {
        void logger?.write('error', 'mc-monitor-notice-failed', {
          message: error instanceof Error ? error.message : String(error),
        });
      });
    },
    log: (message, data) => { void logger?.write('info', message, data); },
  });
  mcMonitor.setEnabled(settings.mcMonitor.enabled);
  mcMonitor.setMuted(settings.mcMonitor.muted);
  broadcastMcMonitorState();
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
  notifySyncChanged();
  return before !== notices.length;
}

/** 点提醒窗右上角 × 视为一次性确认当前所有通知，避免待确认通知把窗口反复弹回来。 */
async function ackAllNotices(): Promise<boolean> {
  if (notices.length === 0) {
    hideReminderIfEmpty();
    return false;
  }
  notices = [];
  // 先同步清空界面和落盘前状态，再隐藏窗口；若还有未处理提醒卡，窗口由 hideReminderIfEmpty 决定去留。
  reminderWindow?.webContents.send('notice:cleared');
  hideReminderIfEmpty();
  await atomicWriteJson(userFile('notices.json'), notices);
  notifySyncChanged();
  return true;
}

function performPetAction(actionId: PetActionId): void {
  const action: PetActionSpec | undefined = PET_ACTION_SPECS[actionId];
  if (!action) return;
  sendActivity({
    kind: 'action',
    stateId: 'idle',
    visual: actionId,
    durationMs: action.durationMs,
    ...(action.item ? { visualItem: action.item } : {}),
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
const PET_FOODS: Record<PetSpecies, readonly string[]> = {
  wolf: ['bone', 'beef', 'cooked_beef', 'porkchop', 'cooked_porkchop', 'mutton', 'cooked_mutton', 'chicken', 'cooked_chicken', 'rotten_flesh'],
  cat: ['cod', 'salmon', 'cooked_salmon'],
  cow: LIVESTOCK_BREED_FOODS.cow,
  sheep: LIVESTOCK_BREED_FOODS.sheep,
  chicken: LIVESTOCK_BREED_FOODS.chicken,
  pig: LIVESTOCK_BREED_FOODS.pig,
};
// 野生的只认能驯服的那几样：狼=骨头，猫=生鳕鱼/生鲑鱼。驯服后才吃别的。
const PET_TAME_FOODS: Record<'wolf' | 'cat', readonly string[]> = {
  wolf: ['bone'],
  cat: ['cod', 'salmon'],
};
// 喂食回执里报的是真吃掉的那份食物名，别让"喂肉"最后报成"吃了 1 份肉"。
const FEED_FOOD_NAMES: Record<string, string> = {
  bone: '骨头',
  beef: '生牛肉',
  cooked_beef: '熟牛肉',
  porkchop: '生猪排',
  cooked_porkchop: '熟猪排',
  mutton: '生羊肉',
  cooked_mutton: '熟羊肉',
  chicken: '生鸡肉',
  cooked_chicken: '熟鸡肉',
  rotten_flesh: '腐肉',
  cod: '生鳕鱼',
  salmon: '生鲑鱼',
  cooked_salmon: '熟鲑鱼',
  wheat: '小麦',
  wheat_seeds: '小麦种子',
  beetroot_seeds: '甜菜种子',
  pumpkin_seeds: '南瓜种子',
  melon_seeds: '西瓜种子',
  carrot: '胡萝卜',
  potato: '马铃薯',
  beetroot: '甜菜根',
};
const PET_INTERACTION_MS = { feed: 1500, pet: 1600, carry: 1500, putdown: 1300 } as const;

function carriedPet(): WorldObject | undefined {
  return worldEngine?.snapshot().objects.find((object) => object.kind === 'pet' && object.pet?.interaction === 'carry');
}

/** 宠物互动唯一入口：改世界状态 → 通知 pet 窗口编排双端动作。 */
function runPetInteraction(id: string, action: PetInteractionEvent['action'], itemId?: string): ActionResult {
  if (officeModeActive) return { ok: false, message: '办公模式下已关闭这个功能' };
  if (!worldEngine || !inventory) return { ok: false, message: '世界还没准备好' };
  const object = worldEngine.publicObjectById(id);
  if (object?.kind !== 'pet' || !object.pet) return { ok: false, message: '宠物已经不在了' };
  const species = object.pet.species;
  const speciesName = species === 'cat' ? catVariantLabel(object.pet.variant) : PET_SPECIES_LABELS[species];
  const name = object.pet.name?.trim() || speciesName;
  if (action !== 'feed' && !object.pet.tame) return { ok: false, message: '先驯服它才能互动' };
  if ((action === 'feed' || action === 'pet') && carriedPet()) {
    return { ok: false, message: '先放下怀里的宠物' };
  }

  // 家畜（牛/羊/鸡/猪）：只有喂食繁殖，没有驯服/摸头/抱起的双端前景演出。
  if (isLivestockSpecies(species)) {
    if (action !== 'feed') return { ok: false, message: `${speciesName}不能摸头或抱起` };
    const foods = LIVESTOCK_BREED_FOODS[species];
    const feedNames = foods.map((id) => ITEM_CATALOG[id]?.name ?? id).join(' / ');
    if (itemId && !foods.includes(itemId)) {
      return { ok: false, message: `🍖 ${name}只吃${feedNames}` };
    }
    if (object.pet.baby) return { ok: false, message: `🍼 ${name}还是幼崽，等它长大再喂来繁殖` };
    const ordered = [...(itemId && foods.includes(itemId) ? [itemId] : []), ...foods.filter((food) => food !== itemId)];
    const stock = ordered.map((id) => ({ id, count: inventoryCount(id) })).filter((entry) => entry.count > 0);
    if (stock.length === 0) return { ok: false, message: `背包里没有${feedNames}，${name}只吃这个` };
    const chosen = stock[0]!;
    const fed = worldEngine.feedPet(id, chosen.id, 1);
    if (!fed?.ate) {
      return { ok: false, message: fed?.baby ? `🍼 ${name}还是幼崽，还不能繁殖` : `🍖 ${name}现在不吃` };
    }
    inventory.consumeById(chosen.id, fed.used);
    const foodWord = FEED_FOOD_NAMES[chosen.id] ?? ITEM_CATALOG[chosen.id]?.name ?? chosen.id;
    const afterPet = worldEngine.publicObjectById(id)?.pet;
    const inLove = afterPet?.inLoveUntil !== undefined && afterPet.inLoveUntil > Date.now();
    const feedback = inLove
      ? `❤️ ${name}吃了${foodWord}，进入心动期：让另一只${speciesName}也吃${foodWord}，同排靠近就会生幼崽`
      : `🍖 ${name}吃了${foodWord}，但还在繁殖冷却中`;
    return { ok: true, message: feedback };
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
      return {
        ok: false,
        message: object.pet.tame
          ? `背包里没有${species === 'wolf' ? '骨头或肉' : '鳕鱼/鲑鱼'}`
          : `背包里没有${species === 'wolf' ? '骨头' : '生鳕鱼/生鲑鱼'}，野生的只吃这个`,
      };
    }
    // 野生的喂不驯服的食物等于白喂：直接拒绝，别把肉/鱼浪费掉。
    const tameWord = species === 'wolf' ? '骨头' : '生鳕鱼/生鲑鱼';
    // 玩家点名喂的东西它咬不动时，别偷偷换成背包里的骨头——先说清楚它不吃这个。
    if (!object.pet.tame && itemId && !PET_TAME_FOODS[species].includes(itemId)) {
      return {
        ok: false,
        message: `🍖 ${name}还没驯服，只吃${tameWord}；${FEED_FOOD_NAMES[itemId] ?? (species === 'wolf' ? '肉' : '熟鱼')}它不碰，等驯服后才吃`,
      };
    }
    const usable = object.pet.tame
      ? stock
      : stock.filter((entry) => PET_TAME_FOODS[species].includes(entry.id));
    if (usable.length === 0) {
      return { ok: false, message: `🍖 ${name}还没驯服，只吃${tameWord}；等驯服后才吃别的` };
    }
    foodId = usable[0]!.id;
    // 一次喂到饱：差几点饥饿就吃几份；只差血就补一份；两样都满就不再浪费食物。
    const plan = planFeed(usable, object.pet.hunger, object.pet.health, petMaxHealth(species));
    // 野生的不能按"吃饱了"拦：它一出生饥饿就是满的，拦掉就永远喂不进去、永远驯不服。
    // 已驯服的照旧省粮，吃饱就不再浪费食物。
    if (plan.needed === 0 && object.pet.tame) return { ok: false, message: `🍖 ${name}已经吃得饱饱的` };
    const bites = plan.needed === 0 ? [{ id: foodId!, count: 1 }] : plan.eat;
    // 食物不够一顿就全喂了——喂多少算多少，吃剩下多少它自己饿着。
    for (const bite of bites) {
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
  // 说的话得对上真吃进嘴里的那份：野生狼点「喂牛肉」时可能改吃了背包里的骨头。
  const foodWord = FEED_FOOD_NAMES[foodId ?? ''] ?? (species === 'wolf' ? '肉' : '鱼');
  const justTamed = tamedNow || Boolean(after?.pet?.tame && !object.pet.tame);
  const tameFoodName = species === 'wolf' ? '骨头' : '生鳕鱼/生鲑鱼';
  const fedTameFood = species === 'wolf'
    ? foodId === 'bone'
    : foodId === 'cod' || foodId === 'salmon';
  const feedback = action === 'feed'
    ? (justTamed
      ? `❤️ ${name}被驯服了！`
      : !after?.pet?.tame && !fedTameFood
        ? `🍖 它吃了 ${fedCount} 份，但只有${tameFoodName}能驯服它`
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
    id, species, catVariant: object.pet.variant, action, durationMs: PET_INTERACTION_MS[action],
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
  if (officeModeActive) {
    const inGame = modeTracker.mode === 'game';
    menuAction(items, 'office:search', '⚡ 搜索面板', () => showDock(true, 'results'));
    if (gameFeatureEnabled('screenshot')) {
      menuAction(items, 'office:screenshot', '📷 截图', () => void runEfficiencyAction('screenshot'));
    }
    // 取色和识字已经收进截图工具栏（取色工具 / OCR 按钮），这里不再单列。
    if (gameFeatureEnabled('clipboard')) {
      menuAction(items, 'office:clipboard', '📋 剪贴板', () => void runEfficiencyAction('clipboard'));
    }
    menuAction(items, 'office:dashboard', `🏠 ${currentName()}的小屋`, () => showDashboard());
    menuAction(items, 'office:reminder', '⏰ 添加提醒', () => showReminderComposer());
    menuAction(items, 'office:layer', petLayerPrefersTop() ? '🖥 只留桌面' : '📌 置顶显示', togglePetLayer);
    menuAction(items, 'office:hide', '🙈 隐藏史蒂夫', () => hidePet());
    menuAction(items, 'office:exit', inGame ? '🎮 退出游戏模式' : '💼 退出办公模式', () => { toggleOfficeMode(false); });
    return items;
  }
  const held = carriedPet();
  if (held?.pet) {
    menuAction(items, 'pet:putdown', `🤗 放下${held.pet.species === 'wolf' ? '狼' : '猫'}`, () => {
      const result = runPetInteraction(held.id, 'putdown');
      if (!result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1000, feedback: `⚠️ ${result.message}` });
    });
    items.push({ id: 'pet:held-hint', label: '💡 抱着宠物时无法俯身挖方块/搭方块', enabled: false });
  }

  const actionGroups = new Map<string, WorldMenuItem[]>();
  for (const actionId of Object.keys(PET_ACTION_SPECS) as PetActionId[]) {
    const action = PET_ACTION_SPECS[actionId];
    const group = actionGroups.get(action.group) ?? [];
    menuAction(group, `pet:action:${actionId}`, action.label, () => performPetAction(actionId));
    actionGroups.set(action.group, group);
  }
  const actionItems: WorldMenuItem[] = PET_ACTION_GROUPS
    .filter((group) => actionGroups.has(group))
    .map((group, index) => ({ id: `pet:actions:${index}`, label: group, children: actionGroups.get(group)! }));

  let foodMenu: WorldMenuItem | undefined;
  if (inventory) {
    const snapshot = inventory.snapshot();
    const consumeItems: WorldMenuItem[] = [];
    const food = snapshot.main
      .map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: ItemStack; index: number } => Boolean(entry.stack && ITEM_CATALOG[entry.stack.id]?.kind === 'food'))
      .slice(0, 10);
    for (const entry of food) {
      menuAction(consumeItems, `pet:food:${entry.index}`, `${ITEM_CATALOG[entry.stack.id]?.name ?? entry.stack.id} ×${entry.stack.count}`, () => {
        void actionFeed(entry.stack.id, { area: 'main', index: entry.index }).then((result) => {
          if (!result.ok) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${result.message}` });
        });
      });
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
      consumeItems.push({ id: 'pet:potion', label: '🧪 药水', children: potionItems });
    }
    if (consumeItems.length) foodMenu = { id: 'pet:food', label: '🍎 食物', children: consumeItems };
  }

  menuAction(items, 'pet:mine-block', '⛏️ 挖方块', () => playMiningAction());
  menuAction(items, 'pet:place-block', '🧱 搭方块', () => void actionPlaceBlock());
  if (foodMenu) items.push(foodMenu);
  items.push({ id: 'pet:actions', label: '🎬 动作', children: actionItems });
  if (spec.features.dashboard) {
    menuAction(items, 'pet:dashboard', `🏠 ${currentName()}的小屋`, () => showDashboard());
    menuAction(items, 'pet:efficiency', '⚡ 搜索面板', () => showDock(true, 'results'));
  }
  if (spec.features.filePocket) {
    menuAction(items, 'pet:files', '📁 文件口袋', () => void openPocket());
  }
  if (settings.officeMode.enabled) {
    menuAction(items, 'pet:office', '💼 进入办公模式', () => { toggleOfficeMode(true); });
  }
  menuAction(items, 'pet:click-through', settings.clickThrough ? '🖱️ 关闭鼠标穿透' : '🖱️ 开启鼠标穿透', () => {
    void saveSettings({ ...settings, clickThrough: !settings.clickThrough });
  });
  menuAction(items, 'pet:layer', petLayerPrefersTop() ? '🖥 只留桌面' : '📌 置顶显示', togglePetLayer);
  menuAction(items, 'pet:hide', '🙈 隐藏史蒂夫', () => hidePet());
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
    const maxHealth = petMaxHealth(state.species);
    const health = `${state.health}/${maxHealth}`;
    if (isLivestockSpecies(state.species)) {
      const speciesName = PET_SPECIES_LABELS[state.species];
      const name = state.name?.trim() || speciesName;
      const feeds = LIVESTOCK_BREED_FOODS[state.species].map((id) => ITEM_CATALOG[id]?.name ?? id).join(' / ');
      const now = Date.now();
      const stage = state.baby ? `幼崽（${Math.max(0, Math.ceil(((state.growAt ?? now) - now) / 1000))} 秒后长大）` : '成年';
      const love = state.inLoveUntil && state.inLoveUntil > now ? ' · 心动期' : '';
      const cooldown = !state.baby && state.breedReadyAt && state.breedReadyAt > now
        ? ` · 繁殖冷却 ${Math.ceil((state.breedReadyAt - now) / 1000)} 秒` : '';
      items.push({ id: 'world:pet-info', label: `${stage}${speciesName}${love}${cooldown} · 生命 ${health} · 饥饿 ${state.hunger}/20`, enabled: false });
      items.push({ id: 'world:livestock-hint', label: `💡 喂${feeds}进入心动期；两只同种成年家畜同排靠近会生幼崽（${name}）`, enabled: false });
      if (inRange && !state.baby) {
        for (const food of LIVESTOCK_BREED_FOODS[state.species]) {
          if (!inventoryHasItem(food)) continue;
          menuAction(items, `world:pet-feed:${food}`, `🍖 喂 ${ITEM_CATALOG[food]?.name ?? food} ×${inventoryCount(food)}`, () => {
            const result = runPetInteraction(id, 'feed', food);
            sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 1400, feedback: result.ok ? result.message : `⚠️ ${result.message}` });
          });
        }
      }
      items.push({ id: 'world:livestock-fence-hint', label: '🚧 动物只在当前行水平移动，同排放栅栏即可拦住', enabled: false });
      appendLayerItem(items, object);
      return { title: name, items };
    }
    const speciesName = state.species === 'wolf' ? '狼' : '猫';
    const name = state.name?.trim() || speciesName;
    const tameItem = state.species === 'wolf' ? 'bone' : 'cod';
    items.push({ id: 'world:pet-info', label: `${state.tame ? '已驯服' : '野生'} · ${name} · 生命 ${health} · 饥饿 ${state.hunger}/20`, enabled: false });
    // 互动已经搬到悬停面板（鼠标指到猫狗就出按钮），右键菜单只留信息和一个原地吆喝。
    if (!state.tame && !inventoryHasItem(tameItem)) {
      items.push({ id: 'world:pet-need-food', label: `🔒 需要背包里有${ITEM_CATALOG[tameItem]?.name ?? tameItem}才能驯服`, enabled: false });
    }
    if (state.tame) {
      menuAction(items, 'world:pet-store', '🎒 收回背包', () => {
        const result = worldEngine?.storePet(id);
        if (!result) return;
        sendActivity({
          kind: 'feedback', stateId: 'idle', durationMs: 1200,
          feedback: result.ok ? `🎒 ${result.message}` : `⚠️ ${result.message}`,
        });
      });
      menuAction(items, 'world:pet-rename', '✏️ 改名', () => showDashboard(`inventory#pet:${id}`));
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
        sendActivity({ kind: 'action', stateId: 'mine', visual: 'ignite', durationMs: 420, visualItem: 'flint_and_steel', feedback: '🔥 点燃了 TNT，4 秒后爆炸' });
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
  // 下界传送门方块：不可挖、不可删，只展示说明；拆掉黑曜石框会自动熄灭。
  if (def?.portal) {
    items.push({ id: 'world:portal-info', label: '🌀 下界传送门（只发光，不传送）', enabled: false });
    items.push({ id: 'world:portal-hint', label: '💡 拆掉或挪走任意一块黑曜石，传送门就会熄灭', enabled: false });
    appendLayerItem(items, object);
    return { title: label, items };
  }
  if (object.block === 'obsidian') {
    if (inRange && inventoryHasItem('flint_and_steel')) {
      menuAction(items, 'world:ignite-portal', '🔥 用打火石点燃传送门', () => {
        if (!worldEngine) return;
        const result = worldEngine.igniteNetherPortal(id);
        sendActivity({
          kind: result.ok ? 'action' : 'feedback', stateId: 'idle', visual: result.ok ? 'ignite' : undefined,
          visualItem: result.ok ? 'flint_and_steel' : undefined, durationMs: 520,
          feedback: `${result.ok ? '🔥' : '⚠️'} ${result.message}`,
        });
      });
    } else {
      items.push({
        id: 'world:ignite-portal-locked',
        label: inRange ? '🔒 需要携带打火石才能点燃传送门' : '🔒 需要靠近黑曜石并携带打火石',
        enabled: false,
      });
    }
  }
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
            sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'happy' : 'idle', visual: result.ok ? 'place' : undefined, visualItem: 'bone_meal', durationMs: 340, feedback: result.ok ? `🦴 ${result.message}` : `⚠️ ${result.message}` });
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
            sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'place' : 'idle', visual: result.ok ? 'place' : undefined, durationMs: 340, feedback: result.ok ? `🌱 ${result.message}` : `⚠️ ${result.message}` });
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
        sendActivity({ kind: result.ok ? 'action' : 'feedback', stateId: result.ok ? 'place' : 'idle', visual: result.ok ? 'place' : undefined, durationMs: 340, feedback: result.ok ? `🌱 ${result.message}` : `⚠️ ${result.message}` });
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

// 世界层"藏起来"和"露一下画菜单"共用这块状态：每次 show 都会让还没执行的隐藏作废。
let worldHideSerial = 0;

/**
 * 收起世界层前先把画布清成空白，等它真画空了再隐藏。
 * 隐藏窗口不会跑 rAF，缓冲里若留着猫狗，下次临时亮出来时第一帧就是那些方块 —— 用户看到的就是"闪一下"。
 */
function hideWorldAfterBlank(): void {
  const target = worldWindow;
  if (!target || target.isDestroyed()) return;
  if (!target.isVisible()) {
    target.webContents.send('world:bare', true);
    return;
  }
  const serial = ++worldHideSerial;
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (serial !== worldHideSerial) return;
    if (target.isDestroyed()) return;
    target.hide();
  };
  const timer = setTimeout(finish, 160);
  target.webContents.send('world:bare', true);
  void target.webContents
    .executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    .then(finish)
    .catch(finish);
}

function openWorldMenu(payload: WorldMenuPayload): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  // 办公模式把世界层隐藏了；菜单画在世界层里，不临时显示的话右键看起来完全没反应。
  if (!worldWindow.isVisible()) {
    worldShownForMenu = true;
    // 亮出来之前再确认一次画布是空的，避免缓冲区里还留着上一帧的猫狗。
    worldHideSerial += 1;
    worldWindow.webContents.send('world:bare', true);
    worldWindow.showInactive();
  }
  worldMenuOpen = true;
  // 菜单画在世界层里，而世界层平时压在史蒂夫下面；窗口桥还会每秒把史蒂夫钉回最上层。
  // 打开菜单的这一小段时间先给史蒂夫解钉、把世界层抬到最上面，关掉再恢复。
  unpinPetZOrderForMenu();
  worldWindow.setAlwaysOnTop(true, 'screen-saver');
  worldWindow.moveTop();
  applyWorldMouse();
  // 办公模式下世界层平时是隐藏的，为了画菜单才临时亮出来：这时只画菜单，
  // 不让世界里的猫狗方块跟着一起冒出来（bare 由渲染层解释成"只画菜单"）。
  worldWindow.webContents.send('world:menu', { ...payload, bare: officeModeActive });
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
  if (wasOpen && worldWindow && !worldWindow.isDestroyed()) {
    // 关菜单后世界层要恢复画实体；办公模式下世界层本来就藏着，保持空白。
    worldWindow.webContents.send('world:bare', officeModeActive);
  }
  if (wasOpen && worldWindow && !worldWindow.isDestroyed()) {
    worldWindow.setAlwaysOnTop(false);
    applyPetZOrder();
  }
  if (wasOpen && worldShownForMenu && worldWindow && !worldWindow.isDestroyed()) {
    worldShownForMenu = false;
    hideWorldAfterBlank();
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
    sendActivity({ kind: 'action', stateId: 'place', durationMs: 340, visual: 'place', feedback: result.message });
  } else sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: `⚠️ ${result.message}` });
}

function createTray(): void {
  if (!spec.features.tray) return;
  const trayImage = nativeImage.createFromPath(path.resolve(__dirname, trayIconPath));
  if (trayImage.isEmpty()) throw new Error(`Tray icon is empty: ${path.resolve(__dirname, trayIconPath)}`);
  tray = new Tray(trayImage.resize({ width: 32, height: 32, quality: 'best' }));
  tray.setToolTip(spec.app.name);
  refreshTrayMenu();
  tray.on('click', () => {
    const visible = Boolean(petWindow && !petWindow.isDestroyed() && petWindow.isVisible());
    const action = trayClickAction(visible);
    void logger?.write('info', 'tray-click', { action, visible, officeMode: officeModeActive });
    if (action === 'menu') showTrayMenu();
    else showPet();
  });
  // 不再用系统原生菜单（没法换肤），右键改成在同一个世界层菜单里画一套木牌样式。
  tray.on('right-click', () => showTrayMenu());
}

function buildTrayMenuItems(): WorldMenuItem[] {
  const items: WorldMenuItem[] = [];
  if (officeModeActive) {
    const inGame = modeTracker.mode === 'game';
    menuAction(items, 'office:show-pet', '🐾 显示史蒂夫头', showPet);
    menuAction(items, 'office:search', '⚡ 搜索面板', () => showDock(true, 'results'));
    menuAction(items, 'office:dashboard', `🏠 ${currentName()}的小屋`, () => showDashboard());
    menuAction(items, 'office:reminder', '⏰ 添加提醒', () => showReminderComposer());
    menuAction(items, 'office:layer', petLayerPrefersTop() ? '🖥 只留桌面' : '📌 置顶显示', togglePetLayer);
    menuAction(items, 'office:hide', '🙈 隐藏史蒂夫', hidePet);
    menuAction(items, 'office:exit', inGame ? '🎮 退出游戏模式' : '💼 退出办公模式', () => { toggleOfficeMode(false); });
    menuAction(items, 'office:quit', '🚪 退出', () => requestQuit(), { danger: true });
    return items;
  }
  menuAction(items, 'tray:show-pet', `🐾 显示${currentName()}`, showPet);
  menuAction(items, 'tray:dashboard', `🏠 ${currentName()}的小屋`, showDashboard);
  menuAction(items, 'tray:search', '⚡ 搜索面板', () => showDock(true, 'results'));
  menuAction(items, 'tray:reminder', '⏰ 提醒与专注', () => showDashboard('companion'));
  if (settings.officeMode.enabled) {
    menuAction(items, 'tray:office', '💼 进入办公模式', () => { toggleOfficeMode(true); });
  }
  menuAction(items, 'tray:through', settings.clickThrough ? '🖱️ 关闭鼠标穿透' : '🖱️ 开启鼠标穿透', () => {
    void saveSettings({ ...settings, clickThrough: !settings.clickThrough });
  });
  menuAction(items, 'tray:layer', petLayerPrefersTop() ? '🖥 只留桌面' : '📌 置顶显示', togglePetLayer);
  menuAction(items, 'tray:hide', '🙈 隐藏史蒂夫', hidePet);
  menuAction(items, 'tray:quit', '🚪 退出', () => requestQuit(), { danger: true });
  return items;
}

function showTrayMenu(): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const width = 236;
  const height = 300;
  let x = cursor.x + 2;
  let y = cursor.y + 2;
  if (x + width > area.x + area.width) x = Math.max(area.x + 6, cursor.x - width);
  if (y + height > area.y + area.height) y = Math.max(area.y + 6, cursor.y - height);
  if (!worldWindow.isVisible()) worldWindow.showInactive();
  worldMenuActions.clear();
  worldMenuTargets.clear();
  worldMenuTarget = undefined;
  openWorldMenu({
    source: 'pet',
    title: `${currentName()} · 托盘`,
    x: Math.round(x - worldBounds.x),
    y: Math.round(y - worldBounds.y),
    items: buildTrayMenuItems(),
  });
}

/** 设置变更后刷新托盘提示；菜单每次右键现建，不再需要重建原生菜单。 */
function refreshTrayMenu(): void {
  if (!tray) return;
  tray.setToolTip(`${spec.app.name}${settings.clickThrough ? ' · 鼠标穿透中' : ''}`);
}

async function saveSettings(next: Settings): Promise<Settings> {
  const previous = settings;
  const remindersBefore = remindersAllowedFor(previous, modeTracker.mode);
  settings = next;
  await atomicWriteJson(userFile('settings.json'), settings);
  applyPetSettings();
  syncWorldSelection();
  restartTypingListener();
  applyDockSettings();
  refreshModeFeatures();
  pushActiveSkin();
  if (!remindersBefore && remindersAllowedNow()) scheduleSuppressedReminders();
  if (previous.doubaoMonitor.enabled !== settings.doubaoMonitor.enabled) broadcastDoubaoMonitorState();
  mcMonitor?.setMuted(settings.mcMonitor.muted);
  const mutedChanged = previous.mcMonitor.muted.join('\n') !== settings.mcMonitor.muted.join('\n');
  if (previous.mcMonitor.enabled !== settings.mcMonitor.enabled) {
    mcMonitor?.setEnabled(settings.mcMonitor.enabled);
  } else if (previous.mcMonitor.repeatMinutes !== settings.mcMonitor.repeatMinutes || mutedChanged) {
    mcMonitor?.notifySettingsChanged();
  }
  if (mutedChanged) broadcastMcMonitorState();
  tickOfficeMode();
  return settings;
}

function activeSkinData(): string {
  return settings.skins.find((skin) => skin.id === settings.activeSkin)?.data ?? '';
}

/** 把当前皮肤与表情开关推给桌面史蒂夫渲染层；空串表示原版皮肤。 */
function pushActiveSkin(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  petWindow.webContents.send('pet:skin', { dataUrl: activeSkinData(), faceExpressions: settings.faceExpressions });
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
  notifySyncChanged();
  if (!reminderWindow || reminderWindow.isDestroyed()) return;
  reminderWindow.webContents.send('cards:state', dueCardList());
}

function hideReminderIfEmpty(): void {
  if (!reminderWindow || reminderWindow.isDestroyed()) return;
  if (dueCardList().length === 0 && notices.length === 0) reminderWindow.hide();
}

function surfaceCards(_force = false): void {
  if (!spec.features.reminders || !reminderWindow) return;
  // 办公模式/游戏模式各有独立的提醒弹窗开关：关闭时不弹卡，留在待办里，切回允许的模式后补提示。
  if (!remindersAllowedNow()) return;
  positionAbovePet(reminderWindow);
  // 提醒 2.0：到点只显示、不抢键盘焦点，避免打字被打断。
  // 办公模式下前台可能是全屏游戏：先关掉后台节流再抬到最高层，保证提醒一定画出来、盖在游戏上面。
  reminderWindow.webContents.setBackgroundThrottling(false);
  reminderWindow.setAlwaysOnTop(true, 'screen-saver');
  reminderWindow.moveTop();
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
async function pushCard(card: ReminderCard, options: { force?: boolean } = {}): Promise<ReminderCard | undefined> {
  if (!spec.features.reminders) return undefined;
  if (!options.force) {
    const hit = dedupeHit(cards, card, reminderPrefs.dedupeWindowMinutes);
    if (hit) return hit;
  }
  cards = [...cards, card].slice(-120);
  await persistCards();
  scheduleCardTimer(card);
  if (isDue(card)) {
    if (!options.force && isQuietAt(reminderPrefs, new Date())) {
      if (dueCardList().length > 0) scheduleQuietWake();
    } else {
      surfaceCards(options.force);
    }
    const state = stateForTrigger('reminder:due');
    sendActivity({ kind: 'notify', stateId: state?.id ?? 'notify', durationMs: 2200, feedback: `${card.title}：${card.body.slice(0, 12)}` });
  }
  notifySyncChanged();
  return card;
}

async function handleAlarmFire(event: AlarmFireEvent): Promise<void> {
  const now = new Date().toISOString();
  await pushCard({
    id: randomUUID(),
    kind: event.kind,
    title: event.title,
    body: event.body,
    dueAt: now,
    createdAt: now,
    status: 'pending',
    priority: 2,
    sourceId: event.sourceId,
    sound: event.sound,
    actions: ['complete', 'dismiss'],
  }, { force: true });
  notifySyncChanged();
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

/** 纪念日：按自定义周期（n 年/季/月/周/日）在命中当天弹一张卡，同一天只弹一次。 */
async function checkAnniversaryCards(): Promise<void> {
  if (!spec.features.reminders || !anniversaries) return;
  const now = new Date();
  const todayKey = anniversaryDateKey(now);
  for (const item of anniversaries.list()) {
    const start = anniversaryAnchor(item);
    if (!start) continue;
    if (anniversaryDateKey(nextAnniversary(item, now)) !== todayKey) continue;
    const key = anniversaryKey(item, now);
    if (item.lastRemindedKey === key) continue;
    if (dueCardList().some((card) => card.kind === 'anniversary' && card.sourceId === item.id)) continue;
    const body = [
      item.note,
      anniversaryCycleLabel(item),
      anniversaryOrdinalLabel(item, now),
      `距今已经 ${anniversaryDaysElapsed(item, now)} 天`,
      `起点 ${anniversaryDateLabel(item)}`,
    ].filter((part): part is string => Boolean(part)).join(' · ');
    await pushCard({
      id: randomUUID(),
      kind: 'anniversary',
      title: `纪念日：${item.title}`,
      body,
      dueAt: now.toISOString(),
      createdAt: new Date().toISOString(),
      status: 'pending',
      priority: 0,
      sourceId: item.id,
      actions: ['complete', 'snooze'],
    });
    await anniversaries.markReminded(item.id, key);
  }
}

async function reconcileCompanionCards(): Promise<void> {
  await checkAnniversaryCards();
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
    if (process.platform !== 'win32') return app.getLoginItemSettings().openAtLogin;
    const status = app.getLoginItemSettings({ path: process.execPath, args: [] });
    // executableWillLaunchAtLogin 会忽略注册表值名与参数差异，只看当前 exe 是否真的会被登录启动。
    return Boolean(status.openAtLogin || status.executableWillLaunchAtLogin);
  } catch {
    return false;
  }
}

function setAutoLaunch(enabled: boolean): boolean {
  if (!app.isPackaged) {
    // 开发模式运行的是 node_modules 里的 electron.exe，写系统启动项会污染用户开机项。
    return false;
  }
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      enabled,
      path: process.execPath,
      args: [],
      name: spec.app.appId,
    });
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled });
  }
  const actual = autoLaunchEnabled();
  void logger?.write('info', 'auto-launch', {
    requested: enabled,
    actual,
    exe: process.execPath,
  });
  return actual;
}

const ANNIVERSARY_PHOTO_MAX_BYTES = 4 * 1024 * 1024;

function anniversaryPhotoDir(): string {
  return path.join(app.getPath('userData'), 'anniversary-photos');
}

function parseAnniversaryInput(input: unknown): {
  title: string;
  startDate: string;
  cycleUnit: AnniversaryCycleUnit;
  cycleEvery: number;
  note?: string;
  calendar: 'solar' | 'lunar';
  lunar?: LunarDateParts;
} {
  const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (!title || title.length > 32) throw new TypeError('Invalid anniversary title');
  let start = parseAnniversaryDate(record.startDate);
  const calendar = record.calendar === 'lunar' ? 'lunar' : 'solar';
  let lunar: LunarDateParts | undefined;
  if (calendar === 'lunar') {
    const raw = record.lunar && typeof record.lunar === 'object' ? record.lunar as Record<string, unknown> : {};
    lunar = {
      year: Number(raw.year),
      month: Number(raw.month),
      day: Number(raw.day),
      leap: Boolean(raw.leap),
    };
    if (!isValidLunarDate(lunar)) throw new TypeError('Invalid lunar anniversary date');
    start = lunarToSolar(lunar);
  }
  if (!start) throw new TypeError('Invalid anniversary date');
  if (record.cycleUnit !== 'year' && record.cycleUnit !== 'quarter' && record.cycleUnit !== 'month'
    && record.cycleUnit !== 'week' && record.cycleUnit !== 'day') throw new TypeError('Invalid anniversary cycle');
  const cycleEvery = typeof record.cycleEvery === 'number' && Number.isInteger(record.cycleEvery)
    ? record.cycleEvery
    : 0;
  if (cycleEvery < 1 || cycleEvery > 99) throw new TypeError('Invalid anniversary cycle count');
  const note = typeof record.note === 'string' && record.note.trim() ? record.note.trim().slice(0, 80) : undefined;
  return {
    title, startDate: anniversaryDateKey(start), cycleUnit: record.cycleUnit, cycleEvery,
    calendar,
    ...(lunar ? { lunar } : {}),
    ...(note ? { note } : {}),
  };
}

async function saveAnniversaryPhoto(id: string, dataUrl: unknown): Promise<string> {
  if (typeof dataUrl !== 'string') throw new TypeError('Invalid anniversary photo');
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new TypeError('Invalid anniversary photo');
  const payload = match[2];
  if (!payload) throw new TypeError('Invalid anniversary photo');
  const buffer = Buffer.from(payload, 'base64');
  if (buffer.length < 1 || buffer.length > ANNIVERSARY_PHOTO_MAX_BYTES) throw new TypeError('Invalid anniversary photo size');
  const ext = match[1] === 'png' ? 'png' : 'jpg';
  const stem = createHash('sha1').update(id).digest('hex');
  const relative = `anniversary-photos/${stem}.${ext}`;
  const dir = anniversaryPhotoDir();
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${stem}.${ext}`), buffer);
  for (const other of ['jpg', 'png']) {
    if (other !== ext) await unlink(path.join(dir, `${stem}.${other}`)).catch(() => undefined);
  }
  return relative;
}

async function removeAnniversaryPhotoFile(relative: string | undefined): Promise<void> {
  if (!relative || !relative.startsWith('anniversary-photos/')) return;
  const base = path.basename(relative);
  if (`anniversary-photos/${base}` !== relative) return;
  await unlink(path.join(anniversaryPhotoDir(), base)).catch(() => undefined);
}

async function anniversaryPhotoDataUrl(relative: string | undefined): Promise<string | undefined> {
  if (!relative || !relative.startsWith('anniversary-photos/')) return undefined;
  const base = path.basename(relative);
  if (`anniversary-photos/${base}` !== relative) return undefined;
  try {
    const file = path.join(anniversaryPhotoDir(), base);
    const mime = relative.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${(await readFile(file)).toString('base64')}`;
  } catch {
    return undefined;
  }
}

function efficiencyState(): EfficiencyState {
  return efficiency?.state() ?? { items: [], clipboard: [], minecraftDirs: [] };
}

function broadcastEfficiency(): void {
  const state = efficiencyState();
  for (const window of [dockWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('efficiency:changed', state);
  }
  notifySyncChanged();
}

function efficiencyToast(message: string): void {
  for (const window of [dockWindow, dashboardWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('efficiency:toast', message);
  }
}

function itemByTarget(target: string): boolean {
  return efficiencyState().items.some((item) => item.target.toLowerCase() === target.toLowerCase());
}

async function addEfficiencyItem(input: EfficiencyItemInput): Promise<EfficiencyState> {
  if (!efficiency) throw new Error('效率中心尚未初始化');
  await efficiency.addItem(input);
  const state = efficiencyState();
  broadcastEfficiency();
  return state;
}

/** 按字段渲染 MC 指令并写入电脑剪贴板；桌面与手机（发到电脑剪贴板）共用。 */
async function copyEfficiencyCommand(id: string, values?: Record<string, string>): Promise<EfficiencyRunResult> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const item = efficiency.item(id);
  if (!item || item.category !== 'mc-command') return { ok: false, message: '找不到这条 MC 指令' };
  const filled: Record<string, string> = {};
  if (values !== undefined) {
    for (const [key, raw] of Object.entries(values)) {
      if (typeof raw !== 'string' || raw.length > 200) return { ok: false, message: '字段值过长' };
      filled[key.slice(0, 24)] = raw;
    }
  }
  // 数字超范围、下拉选了表外的值一律拦在门外，别让脏值写进剪贴板；隐藏字段不参与校验。
  const merged = (item.fields ?? []).map((field) => (
    filled[field.name] === undefined ? field : { ...field, value: filled[field.name] ?? '' }
  ));
  const issues = commandFieldIssues(merged);
  if (issues.length) return { ok: false, message: `「${issues[0]!.name}」${issues[0]!.problem}` };
  const command = renderCommandWithFields(item.target, merged);
  clipboard.writeText(command);
  lastClipboardText = command;
  await efficiency.touchItem(item.id);
  // 只记住这次真正显示并参与复制的字段值；被条件隐藏的字段保留上次记住的值。
  const visibility = commandFieldVisibility(merged);
  const remembered: Record<string, string> = {};
  for (const [name, value] of Object.entries(filled)) {
    if (visibility[name]) remembered[name] = value;
  }
  await efficiency.rememberFieldValues(item.id, remembered);
  broadcastEfficiency();
  return { ok: true, message: `已复制指令：${item.name}` };
}

async function runEfficiencyItem(id: string): Promise<EfficiencyRunResult> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const item = efficiency.item(id);
  if (!item) return { ok: false, message: '找不到这个快捷项' };
  try {
    if (item.category === 'mc-command') {
      // 带字段的指令按当前字段值渲染后再复制，不会把 $(字段) 原样塞给游戏。
      const issues = commandFieldIssues(item.fields);
      if (issues.length) return { ok: false, message: `「${issues[0]!.name}」${issues[0]!.problem}` };
      const command = renderCommandWithFields(item.target, item.fields);
      clipboard.writeText(command);
      lastClipboardText = command;
    } else if (item.category === 'web') {
      const url = new URL(item.target);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('网址必须是 http/https');
      await shell.openExternal(url.toString());
    } else {
      if (!existsSync(item.target)) throw new Error('目标文件已不存在，可能被移动或删除');
      if (item.category === 'launch' && item.args?.length && /\.(exe|com)$/i.test(item.target)) {
        const child = spawn(item.target, item.args, {
          cwd: path.dirname(item.target), detached: true, stdio: 'ignore', windowsHide: false,
        });
        child.on('error', () => undefined);
        child.unref();
      } else {
        const failure = await shell.openPath(item.target);
        if (failure) throw new Error(failure);
      }
    }
    await efficiency.touchItem(id);
    const state = efficiencyState();
    broadcastEfficiency();
    return {
      ok: true,
      message: item.category === 'mc-command' ? `已复制指令：${item.name}` : `已打开：${item.name}`,
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function revealEfficiencyItem(id: string): Promise<EfficiencyRunResult> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const item = efficiency.item(id);
  if (!item) return { ok: false, message: '找不到这个快捷项' };
  if (item.category === 'mc-command' || item.category === 'web') {
    return { ok: false, message: '这个快捷项没有可以定位的本地文件' };
  }
  if (!existsSync(item.target)) return { ok: false, message: '目标文件已不存在，可能被移动或删除' };
  if (item.category === 'folder') {
    const failure = await shell.openPath(path.dirname(item.target));
    return failure ? { ok: false, message: failure } : { ok: true, message: `已打开所在位置：${item.name}` };
  }
  shell.showItemInFolder(item.target);
  return { ok: true, message: `已定位到：${path.basename(item.target)}` };
}

async function openWithEfficiencyItem(id: string): Promise<EfficiencyRunResult> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const item = efficiency.item(id);
  if (!item) return { ok: false, message: '找不到这个快捷项' };
  if (item.category !== 'file' && item.category !== 'launch') {
    return { ok: false, message: '这个快捷项不支持选择打开方式' };
  }
  if (!existsSync(item.target)) return { ok: false, message: '目标文件已不存在，可能被移动或删除' };
  try {
    if (process.platform === 'win32') {
      const child = spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', item.target], {
        detached: true, stdio: 'ignore', windowsHide: true,
      });
      child.on('error', () => undefined);
      child.unref();
    } else {
      const failure = await shell.openPath(item.target);
      if (failure) throw new Error(failure);
    }
    await efficiency.touchItem(id);
    broadcastEfficiency();
    return { ok: true, message: `已打开“选择打开方式”：${item.name}` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function pickEfficiency(kind: 'app' | 'file' | 'folder', parent?: BrowserWindow): Promise<{ ok: boolean; item?: ReturnType<EfficiencyStore['state']>['items'][number]; message: string }> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const options: Electron.OpenDialogOptions = {
    title: kind === 'app' ? '选择要快捷启动的程序' : kind === 'folder' ? '选择文件夹' : '选择文件',
    properties: kind === 'folder' ? ['openDirectory'] : ['openFile'],
    filters: kind === 'app' ? [
      { name: '可执行程序', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
      { name: '全部文件', extensions: ['*'] },
    ] : undefined,
  };
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return { ok: false, message: '已取消' };
  const target = result.filePaths[0];
  try {
    const category = kind === 'folder' ? 'folder' : kind === 'app' ? categoryOfFile(target) : 'file';
    const base = path.basename(target, path.extname(target));
    const item = await efficiency.addItem({ name: base || path.basename(target), category, target });
    broadcastEfficiency();
    return { ok: true, item, message: '已添加' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function pickMinecraftDirectory(kind: 'game' | 'launcher'): Promise<{ ok: boolean; item?: ReturnType<EfficiencyStore['state']>['items'][number]; message: string }> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  const options: Electron.OpenDialogOptions = {
    title: kind === 'game' ? '选择 Minecraft 游戏目录（.minecraft）' : '选择 Minecraft 启动器',
    properties: kind === 'game' ? ['openDirectory'] : ['openFile'],
    filters: kind === 'launcher' ? [
      { name: '启动器', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
      { name: '全部文件', extensions: ['*'] },
    ] : undefined,
  };
  const parent = dashboardWindow && !dashboardWindow.isDestroyed() ? dashboardWindow : undefined;
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return { ok: false, message: '已取消' };
  const target = result.filePaths[0];
  try {
    const name = path.basename(target, path.extname(target)) || (kind === 'game' ? 'Minecraft' : '启动器');
    if (!efficiency.state().minecraftDirs.some((dir) => dir.path.toLowerCase() === target.toLowerCase())) {
      await efficiency.addMinecraftDirectory({ name, path: target, kind });
    }
    let item = efficiency.state().items.find((entry) => entry.target.toLowerCase() === target.toLowerCase());
    if (!item) {
      item = await efficiency.addItem({
        name: kind === 'launcher' ? `启动器 · ${name}` : `MC 目录 · ${name}`,
        category: kind === 'launcher' ? 'launch' : 'mc-dir',
        target,
        note: kind === 'launcher' ? 'Minecraft 启动器' : 'Minecraft 游戏目录',
      });
    }
    broadcastEfficiency();
    return { ok: true, item, message: '已添加我的世界目录' };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function scanMinecraftInstallations(): Promise<{ ok: boolean; item?: ReturnType<EfficiencyStore['state']>['items'][number]; message: string }> {
  if (!efficiency) return { ok: false, message: '效率中心尚未初始化' };
  try {
    const found = await scanMinecraft();
    let added = 0;
    for (const launcher of found.launchers) {
      if (!efficiency.state().minecraftDirs.some((dir) => dir.path.toLowerCase() === launcher.path.toLowerCase())) {
        await efficiency.addMinecraftDirectory({ name: launcher.name, path: launcher.path, kind: 'launcher' });
        added += 1;
      }
      if (!itemByTarget(launcher.path)) {
        await efficiency.addItem({
          name: `启动器 · ${launcher.name}`, category: 'launch', target: launcher.path, note: '自动扫描到的 Minecraft 启动器',
        });
      }
    }
    for (const game of found.games) {
      if (!efficiency.state().minecraftDirs.some((dir) => dir.path.toLowerCase() === game.path.toLowerCase())) {
        await efficiency.addMinecraftDirectory({ name: game.name, path: game.path, kind: 'game' });
        added += 1;
      }
      if (!itemByTarget(game.path)) {
        await efficiency.addItem({
          name: `MC 目录 · ${game.name}`, category: 'mc-dir', target: game.path, note: '自动扫描到的 Minecraft 游戏目录',
        });
      }
    }
    broadcastEfficiency();
    return added > 0
      ? { ok: true, message: `扫描完成，新增 ${added} 个目录/启动器` }
      : { ok: true, message: '没有发现新的 Minecraft 目录或启动器' };
  } catch (error) {
    return { ok: false, message: `扫描失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

function startClipboardWatcher(): void {
  if (clipboardTimer) clearInterval(clipboardTimer);
  lastClipboardText = clipboard.readText();
  clipboardTimer = setInterval(() => {
    if (!efficiency) return;
    const text = clipboard.readText();
    if (!text || text === lastClipboardText) return;
    lastClipboardText = text;
    const entry = efficiency.addClipboard(text);
    if (entry) broadcastEfficiency();
  }, 1500);
}

function stopClipboardWatcher(): void {
  if (clipboardTimer) clearInterval(clipboardTimer);
  clipboardTimer = undefined;
}

/** 游戏模式关闭剪贴板功能时停止监听；切回允许的模式再恢复。 */
function syncClipboardWatcher(): void {
  if (!gameFeatureEnabled('clipboard')) {
    stopClipboardWatcher();
    return;
  }
  if (!clipboardTimer) startClipboardWatcher();
}

let registeredHotkeys: string[] = [];

function applyGlobalHotkeys(): void {
  if (!app.isReady()) return;
  for (const accelerator of registeredHotkeys) {
    try { globalShortcut.unregister(accelerator); } catch { /* already gone */ }
  }
  registeredHotkeys = [];
  if (!gameFeatureEnabled('hotkeys')) return;
  const jobs: Array<[string, () => void]> = [];
  const officeAccelerator = normalizeHotkey(settings.officeMode.hotkey);
  // 游戏模式下不能进入办公模式，所以不注册办公模式切换热键。
  if (officeAccelerator && modeTracker.mode !== 'game') {
    jobs.push([officeAccelerator, () => { toggleOfficeMode(); }]);
  }
  for (const action of ORB_ACTIONS) {
    const accelerator = normalizeHotkey(settings.hotkeys[action] ?? '');
    if (!accelerator) continue;
    jobs.push([accelerator, () => {
      void runEfficiencyAction(action).then((result) => {
        if (!result.ok) efficiencyToast(result.message);
      }).catch(() => undefined);
    }]);
  }
  for (const [accelerator, action] of jobs) {
    if (registeredHotkeys.includes(accelerator)) continue;
    try {
      if (globalShortcut.register(accelerator, action)) registeredHotkeys.push(accelerator);
      else void logger?.write('warn', 'efficiency-hotkey-register-failed', { accelerator, reason: 'occupied' });
    } catch (error) {
      void logger?.write('warn', 'efficiency-hotkey-register-failed', {
        accelerator, message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

/** 截图窗空闲回收：5 分钟没截图就销毁，省下常驻渲染进程的内存；下次截图重建（约 +150ms）。 */
const CAPTURE_IDLE_RECYCLE_MS = 5 * 60_000;
let captureIdleTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleCaptureIdleRecycle(): void {
  if (captureIdleTimer) clearTimeout(captureIdleTimer);
  captureIdleTimer = setTimeout(() => {
    captureIdleTimer = undefined;
    if (captureStarting || captureActive) return;
    const window = captureWindow;
    if (!window || window.isDestroyed()) return;
    try { window.webContents.send('efficiency:capture-reset'); } catch { /* ignore */ }
    try { window.destroy(); } catch { /* ignore */ }
    void logger?.write('info', 'capture-window-recycled', { reason: 'idle', afterMs: CAPTURE_IDLE_RECYCLE_MS });
  }, CAPTURE_IDLE_RECYCLE_MS);
}

function cancelCaptureIdleRecycle(): void {
  if (captureIdleTimer) {
    clearTimeout(captureIdleTimer);
    captureIdleTimer = undefined;
  }
}

/**
 * 常驻截图窗口：启动时在后台把页面加载好并藏起来，点击截图只做
 * resize → 推送载荷 → show，省掉每次 300–600ms 的建窗和页面加载。
 */
function ensureCaptureWindow(): Promise<void> {
  cancelCaptureIdleRecycle();
  if (captureWindowReady) return captureWindowReady;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  captureWindowReady = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const window = secureWindow({
    x: 0, y: 0, width: 1, height: 1,
    transparent: false, backgroundColor: '#000000', frame: false, resizable: false,
    movable: false, focusable: true, show: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
  }, 'capture', CAPTURE_WINDOW_PRELOAD_WEBPACK_ENTRY);
  captureWindow = window;
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  window.webContents.once('did-finish-load', () => resolveReady());
  window.webContents.once('did-fail-load', () => {
    // 页面加载失败就别把这个 rejected Promise 留着，否则之后每次截图都直接失败。
    captureWindowReady = undefined;
    rejectReady(new Error('截图页面加载失败'));
  });
  window.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    closeCaptureWindow();
  });
  window.on('closed', () => {
    captureWindow = undefined;
    captureWindowReady = undefined;
  });
  void window.loadURL(CAPTURE_WINDOW_WEBPACK_ENTRY);
  return captureWindowReady;
}

function closeCaptureWindow(): void {
  captureClosing = true;
  captureActive = false;
  const wasOrbsVisible = captureOrbsWereVisible;
  const window = captureWindow;
  capturePayload = undefined;
  captureOrbsWereVisible = false;
  if (window && !window.isDestroyed()) {
    // 不销毁窗口：下次截图还要用它，销毁就把预加载的收益一起扔了。
    try { window.webContents.send('efficiency:capture-reset'); } catch { /* ignore */ }
    try { window.setOpacity(1); } catch { /* ignore */ }
    try { window.hide(); } catch { /* ignore */ }
  }
  captureClosing = false;
  // 关闭截图后不强行把球层顶出来；光标还在史蒂夫身上时 tickOrbs 会自己恢复。
  if (wasOrbsVisible && e2eMode) showOrbs();
  scheduleCaptureIdleRecycle();
}

/** 应用内“截图”要拍到史蒂夫和方块世界，已不再启用内容保护，无需临时切换。 */
function setCaptureContentVisible(_visible: boolean): void {
  // 兼容占位：WDA_EXCLUDEFROMCAPTURE 已彻底移除，系统截图和内置截图都能直接拍到史蒂夫。
}

/**
 * 应用内截图单独抓宠物/世界层，再叠回桌面底图。
 * 用 getBitmap() 拿原始像素：这两层以前各自 toDataURL() 编一次 PNG，开一次截图光编码就多花 100–300ms。
 */
async function captureOverlay(window: BrowserWindow | null | undefined): Promise<CaptureOverlay | undefined> {
  if (!window || window.isDestroyed() || !window.isVisible()) return undefined;
  const layer = await captureWindowLayer(window);
  if (!layer) {
    void logger?.write('warn', 'efficiency-capture-overlay-failed', { reason: 'empty-layer' });
    return undefined;
  }
  return {
    bitmap: layer.bitmap,
    width: layer.width,
    height: layer.height,
    bounds: layer.bounds,
  };
}

/**
 * 从窗口桥取一份“刚刚”的窗口矩形，换算成目标显示器的本地 DIP。
 * 优先用物理像素除以显示器缩放：bridge 自带的 x/y 是按各窗口自身 DPI 归一的，
 * 跨屏窗口会偏几像素。
 */
function captureWindowRects(display: Display): CaptureWindowRect[] {
  const scale = display.scaleFactor > 0 ? display.scaleFactor : 1;
  const area = display.bounds;
  const rects: CaptureWindowRect[] = [];
  for (const item of windowBridge.list) {
    const usePhysical = item.px !== undefined && item.py !== undefined && item.pw && item.ph;
    const x = usePhysical ? (item.px as number) / scale : item.x;
    const y = usePhysical ? (item.py as number) / scale : item.y;
    const w = usePhysical ? (item.pw as number) / scale : item.w;
    const h = usePhysical ? (item.ph as number) / scale : item.h;
    if (!Number.isFinite(x) || !Number.isFinite(y) || w <= 0 || h <= 0) continue;
    const left = Math.max(x, area.x);
    const top = Math.max(y, area.y);
    const right = Math.min(x + w, area.x + area.width);
    const bottom = Math.min(y + h, area.y + area.height);
    if (right - left < 40 || bottom - top < 30) continue;
    rects.push({
      x: Math.round(left),
      y: Math.round(top),
      w: Math.round(right - left),
      h: Math.round(bottom - top),
      ...(item.process ? { process: item.process } : {}),
    });
    if (rects.length >= 24) break;
  }
  return rects;
}

/** 让窗口桥立刻出一次快照；拿不到新的就退回上一份缓存，不让截图等太久。 */
async function freshCaptureWindowRects(display: Display): Promise<CaptureWindowRect[]> {
  if (!bridgeReady) return [];
  const before = windowBridge.snapshotAt;
  windowBridge.requestSnapshot();
  const deadline = Date.now() + 110;
  while (Date.now() < deadline) {
    if (windowBridge.snapshotAt !== before) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return captureWindowRects(display);
}

async function startCapture(mode: 'screenshot' | 'color'): Promise<{ ok: boolean; message: string }> {
  if (mode !== 'screenshot' && mode !== 'color') throw new TypeError('Invalid capture mode');
  if (mode === 'screenshot' && !gameFeatureEnabled('screenshot')) {
    return { ok: false, message: '游戏模式下已关闭截图' };
  }
  if (mode === 'color' && !gameFeatureEnabled('screenshot')) {
    return { ok: false, message: '游戏模式下已关闭截图（取色依赖截图）' };
  }
  if (mode === 'color' && !gameFeatureEnabled('colorPick')) {
    return { ok: false, message: '游戏模式下已关闭取色' };
  }
  if (captureStarting) return { ok: true, message: '截图正在准备中' };
  captureStarting = true;
  try {
    return await startCaptureWindow(mode);
  } finally {
    captureStarting = false;
  }
}

async function startCaptureWindow(mode: 'screenshot' | 'color'): Promise<{ ok: boolean; message: string }> {
  if (captureActive) return { ok: true, message: '截图正在准备中' };
  const ready = ensureCaptureWindow();
  const wasDockVisible = Boolean(dockWindow?.isVisible());
  const wasOrbsVisible = orbVisible;
  captureOrbsWereVisible = wasOrbsVisible;
  // 点“截图”球时悬浮球还挂在史蒂夫头顶，先把球层抓下来当叠加层，再隐藏它。
  // 这样内置截图同样能拍到悬浮球，而不是一刀切把它从画面里抹掉。
  let orbsOverlay: CaptureOverlay | undefined;
  if (mode === 'screenshot' && wasOrbsVisible && orbsWindow && !orbsWindow.isDestroyed() && orbsWindow.isVisible()) {
    orbsOverlay = await captureOverlay(orbsWindow);
  }
  hideDock();
  hideOrbs('start-capture');
  // 点截图球时主进程可能正忙在截屏 IPC 里，tick 来不及把 HUD 收掉；
  // 这里先明确收一次，等一帧让球层淡出，避免它同时出现在底图里。
  updatePetHover(false);
  await new Promise((resolve) => setTimeout(resolve, 32));
  captureActive = true;
  try {
    const captureStartedAt = Date.now();
    // 跟史蒂夫/世界所在的显示器走，不跟鼠标：多屏时鼠标移到副屏也不会截错屏。
    const targetBounds = petWindow && !petWindow.isDestroyed()
      ? petWindow.getBounds()
      : worldWindow && !worldWindow.isDestroyed() ? worldWindow.getBounds() : undefined;
    const display = targetBounds ? screen.getDisplayMatching(targetBounds) : screen.getPrimaryDisplay();
    const area = display.bounds;
    // 窗口吸附数据和抓屏并行跑，不占额外时间。
    const windowsTask = mode === 'screenshot' ? freshCaptureWindowRects(display) : Promise.resolve([]);
    const overlays: CaptureOverlay[] = [];
    const petOpacity = petWindow && !petWindow.isDestroyed() ? petWindow.getOpacity() : 1;
    const worldOpacity = worldWindow && !worldWindow.isDestroyed() ? worldWindow.getOpacity() : 1;
    const dashboardOpacity = dashboardWindow && !dashboardWindow.isDestroyed() ? dashboardWindow.getOpacity() : 1;
    const orbsOpacity = orbsWindow && !orbsWindow.isDestroyed() ? orbsWindow.getOpacity() : 1;
    // 只有本来就在桌面上看得见的世界层才合进截图：办公模式里它是隐身的，
    // 拿它的内容等于把用户根本没看到的地皮贴进截图。
    const layerOnScreen = (window: BrowserWindow | undefined): boolean => Boolean(
      window && !window.isDestroyed() && window.isVisible() && (e2eMode || window.getOpacity() > 0.05),
    );
    // 只有本来就在桌面上看得见的世界层才合进截图：办公模式里它是隐身的，
    // 拿它的内容等于把用户根本没看到的地皮贴进截图。
    const worldShown = layerOnScreen(worldWindow);
    const petShown = layerOnScreen(petWindow);
    const dashboardShown = Boolean(
      mode === 'screenshot' && layerOnScreen(dashboardWindow) && !dashboardPrewarm,
    );
    let worldCaptured = false;
    let petCaptured = false;
    let dashboardCaptured = false;
    const orbsCaptured = Boolean(orbsOverlay);
    if (mode === 'screenshot') {
      // 多层同时抓：以前串行加上各自的 40ms sleep，白白多花一百多毫秒。
      const [worldOverlay, petOverlay, dashboardOverlay] = await Promise.all([
        worldShown ? captureOverlay(worldWindow) : Promise.resolve(undefined),
        petShown ? captureOverlay(petWindow) : Promise.resolve(undefined),
        dashboardShown ? captureOverlay(dashboardWindow) : Promise.resolve(undefined),
      ]);
      // 叠放顺序按屏幕 z 序：世界层（含右键菜单）在最下，其次小屋，再是悬浮球，最上面是史蒂夫。
      if (worldOverlay) { overlays.push(worldOverlay); worldCaptured = true; }
      if (dashboardOverlay) { overlays.push(dashboardOverlay); dashboardCaptured = true; }
      if (orbsOverlay) overlays.push(orbsOverlay);
      if (petOverlay) { overlays.push(petOverlay); petCaptured = true; }
    }
    // 抓到了单独层才把该窗口临时透明，否则底图里会少掉它；没抓到的保留在屏幕上走旧路兜底。
    if (petCaptured && petWindow && !petWindow.isDestroyed()) petWindow.setOpacity(0);
    if (worldCaptured && worldWindow && !worldWindow.isDestroyed()) worldWindow.setOpacity(0);
    if (dashboardCaptured && dashboardWindow && !dashboardWindow.isDestroyed()) dashboardWindow.setOpacity(0);
    if (orbsCaptured && orbsWindow && !orbsWindow.isDestroyed()) orbsWindow.setOpacity(0);
    setCaptureContentVisible(true);
    // 等两帧让透明度真正生效，再抓底图；以前这里固定睡 180ms。
    await new Promise((resolve) => setTimeout(resolve, 32));
    let shot: Awaited<ReturnType<typeof captureDisplay>>;
    try {
      shot = await captureDisplay(display, petWindow ?? null);
    } finally {
      if (petWindow && !petWindow.isDestroyed()) petWindow.setOpacity(petOpacity);
      if (worldWindow && !worldWindow.isDestroyed()) worldWindow.setOpacity(worldOpacity);
      if (dashboardWindow && !dashboardWindow.isDestroyed()) dashboardWindow.setOpacity(dashboardOpacity);
      if (orbsWindow && !orbsWindow.isDestroyed()) orbsWindow.setOpacity(orbsOpacity);
      setCaptureContentVisible(false);
    }
    const windows = await windowsTask.catch(() => [] as CaptureWindowRect[]);
    capturePayload = {
      mode,
      ...(shot.bitmap ? { bitmap: shot.bitmap } : {}),
      ...(shot.dataUrl ? { dataUrl: shot.dataUrl } : {}),
      width: shot.width,
      height: shot.height,
      scaleFactor: display.scaleFactor,
      displayBounds: area,
      features: {
        ocr: gameFeatureEnabled('screenshot') && gameFeatureEnabled('ocr'),
        colorPick: gameFeatureEnabled('screenshot') && gameFeatureEnabled('colorPick'),
      },
      ...(mode === 'screenshot' && overlays.length ? { overlays } : {}),
      ...(mode === 'screenshot' && windows.length ? { windows } : {}),
    };
    const window = await ready.then(() => captureWindow);
    if (!window || window.isDestroyed()) throw new Error('截图窗口不可用');
    window.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height });
    // 先推载荷再显示：第一帧就带画面，避免黑屏闪一下再出图。
    window.webContents.send('efficiency:capture-payload-push', capturePayload);
    window.show();
    window.focus();
    const durationMs = Date.now() - captureStartedAt;
    void logger?.write('info', 'efficiency-capture-ready', {
      mode,
      durationMs,
      width: shot.width,
      height: shot.height,
      backend: shot.backend,
      overlays: overlays.length,
      windows: windows.length,
      byteSize: shot.bitmap ? shot.bitmap.length : 0,
    });
    return { ok: true, message: mode === 'color' ? '点击屏幕任意位置取色' : '选择屏幕区域或窗口截图' };
  } catch (error) {
    const message = `截图失败：${error instanceof Error ? error.message : String(error)}`;
    void logger?.write('error', 'efficiency-capture-failed', { mode, message });
    captureActive = false;
    // 失败时恢复悬浮球，并让错误 toast 出现在仍然可见的悬浮球窗口，避免用户只看到“没反应”。
    if (wasOrbsVisible) showOrbs();
    captureOrbsWereVisible = false;
    if (captureWindow && !captureWindow.isDestroyed()) {
      try { captureWindow.hide(); } catch { /* ignore */ }
    }
    return { ok: false, message };
  }
}

function defaultCaptureName(format: 'png' | 'jpg' = 'png'): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `截图-${stamp}.${format}`;
}

async function saveCapture(request: unknown): Promise<CaptureSaveResult> {
  if (!request || typeof request !== 'object') throw new TypeError('Invalid capture save request');
  const body = request as Partial<CaptureSaveRequest>;
  if (typeof body.dataUrl !== 'string' || !body.dataUrl.startsWith('data:image/') || body.dataUrl.length > 60_000_000) {
    throw new TypeError('Invalid capture image');
  }
  const format: 'png' | 'jpg' = body.format === 'jpg' ? 'jpg' : 'png';
  const raw = body.dataUrl.replace(/^data:image\/(?:png|jpeg|jpg|webp);base64,/i, '');
  if (!raw) throw new TypeError('截图内容为空');
  const image = nativeImage.createFromBuffer(Buffer.from(raw, 'base64'));
  if (image.isEmpty()) throw new Error('截图内容为空');
  let targetPath = typeof body.path === 'string' && path.isAbsolute(body.path) ? body.path : undefined;
  if (targetPath) {
    const ext = path.extname(targetPath).toLowerCase();
    const expected = format === 'jpg' ? ['.jpg', '.jpeg'] : ['.png'];
    if (!expected.includes(ext)) targetPath = `${targetPath.slice(0, targetPath.length - ext.length)}.${format}`;
  }
  if (!targetPath || body.saveAs) {
    const directory = path.join(app.getPath('pictures'), 'StevePet');
    await mkdir(directory, { recursive: true });
    const options: Electron.SaveDialogOptions = {
      title: '保存截图',
      defaultPath: targetPath ?? path.join(directory, defaultCaptureName(format)),
      filters: format === 'jpg'
        ? [{ name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] }]
        : [{ name: 'PNG 图片', extensions: ['png'] }],
    };
    const parent = captureWindow && !captureWindow.isDestroyed() ? captureWindow : undefined;
    const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { ok: false, message: '已取消保存' };
    targetPath = picked.filePath;
    const ext = path.extname(targetPath).toLowerCase();
    const expected = format === 'jpg' ? ['.jpg', '.jpeg'] : ['.png'];
    if (!expected.includes(ext)) targetPath = `${targetPath}.${format}`;
  }
  const buffer = format === 'jpg' ? image.toJPEG(92) : image.toPNG();
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);
  return {
    ok: true,
    message: `已保存：${targetPath}`,
    path: targetPath,
    directory: path.dirname(targetPath),
  };
}

async function finishCapture(finish: CaptureFinish): Promise<EfficiencyRunResult> {
  if (!finish || typeof finish !== 'object') throw new TypeError('Invalid capture result');
  if (finish.mode === 'color') {
    if (typeof finish.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(finish.hex)) throw new TypeError('Invalid color');
    clipboard.writeText(finish.hex);
    lastClipboardText = finish.hex;
    return { ok: true, message: `已复制色值 ${finish.hex.toUpperCase()}` };
  }
  if (finish.mode !== 'copy') throw new TypeError('Invalid capture mode');
  if (typeof finish.dataUrl !== 'string' || !finish.dataUrl.startsWith('data:image/') || finish.dataUrl.length > 50_000_000) {
    throw new TypeError('Invalid capture image');
  }
  const raw = finish.dataUrl.replace(/^data:image\/(?:png|jpeg|jpg|webp);base64,/i, '');
  if (!raw) throw new TypeError('截图内容为空');
  const image = nativeImage.createFromBuffer(Buffer.from(raw, 'base64'));
  if (image.isEmpty()) throw new Error('截图内容为空');
  clipboard.writeImage(image);
  return { ok: true, message: '截图已复制到剪贴板' };
}

function registerIpc(): void {
  if (process.env.PET_E2E === '1') {
    rpcHandle('runtime:e2e-snapshot', (event) => {
      assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
      return (globalThis as typeof globalThis & { __PET_E2E__?: { snapshot: () => unknown } }).__PET_E2E__?.snapshot();
    });
    rpcHandle('runtime:e2e-quit', (event) => {
      assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
      setTimeout(() => { isQuitting = true; app.quit(); }, 0);
    });
  }
  rpcHandle('runtime:renderer-ready', async (event, payload: unknown) => {
    const role = assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
    if (!payload || typeof payload !== 'object' || !('role' in payload) || payload.role !== role || !('bootstrapComplete' in payload) || payload.bootstrapComplete !== true) {
      throw new TypeError('Invalid renderer-ready report');
    }
    runtimeReadyRenderers.add(role);
    if (role === 'pet') petWindow?.webContents.send('pet:office-mode', officeModeActive);
    await commitRuntimeReady();
  });
  rpcHandle('runtime:renderer-failed', async (event, payload: unknown) => {
    const role = assertSender(event, ['pet', 'dashboard', 'reminder', 'world']);
    const message = payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
      ? payload.message.slice(0, 2000)
      : 'Unknown renderer bootstrap failure';
    await fatalExit(`${role}-renderer-bootstrap-failed`, new Error(message), { role });
  });
  rpcHandle('runtime:ready', async (event, report: unknown) => {
    assertSender(event, ['pet']);
    assertRuntimeReadyReport(report);
    const state = spec.states.find((item) => item.id === report.stateId);
    if (!state || !state.frames.includes(report.frame)) throw new Error('Runtime report references an unknown state/frame pair');
    if (report.assetCount !== expectedRuntimeAssets.size) throw new Error(`Runtime asset count mismatch: ${report.assetCount}/${expectedRuntimeAssets.size}`);
    if (report.naturalWidth !== 512 || report.naturalHeight !== 512) throw new Error('Runtime frame must be 512x512');
    runtimeRendererReport = report;
    await commitRuntimeReady();
  });
  rpcHandle('runtime:fail', async (event, report: unknown) => {
    assertSender(event, ['pet']);
    assertRuntimeFailureReport(report);
    await fatalExit('renderer-runtime-failed', new Error(report.message), report as unknown as Record<string, unknown>);
  });
  // 宠物渲染层上报当前动作（含 19 个表情动作与 drink，其余按 idle）：写进同步快照并推给已连手机。
  // durationMs > 0 表示一次性/定长动作；缺省/0 表示循环动作（等下一次上报再切）。
  rpcHandle('runtime:pet-state', (event, stateId: unknown, durationMs?: unknown, itemId?: unknown) => {
    assertSender(event, ['pet']);
    if (typeof stateId !== 'string' || !isMirroredPetState(stateId)) {
      throw new TypeError('Invalid pet state id');
    }
    const duration = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
      ? Math.min(Math.round(durationMs), 10 * 60_000)
      : 0;
    const item = typeof itemId === 'string' && itemId.length > 0 && itemId.length <= 120 && stateId !== 'idle'
      ? itemId
      : '';
    const prev = petLiveState;
    if (prev.stateId === stateId && (prev.durationMs ?? 0) === duration && (prev.itemId ?? '') === item) return;
    petLiveState = {
      stateId: stateId as SyncMirroredPetState,
      ...(duration > 0 ? { durationMs: duration } : {}),
      ...(item ? { itemId: item } : {}),
      updatedAt: Date.now(),
    };
    notifySyncChanged();
  });
  rpcHandle('settings:get', (event) => { assertSender(event, ['pet', 'reminder', 'dashboard']); return settings; });
  rpcHandle('settings:update', async (event, patch: unknown) => {
    assertSender(event, ['dashboard']);
    assertSettingsPatch(patch);
    const merged = parseSettings({ ...settings, ...patch });
    return saveSettings(merged);
  });
  rpcHandle('office:state', (event) => { assertSender(event, ['pet', 'dashboard', 'world', 'reminder', 'orbs', 'dock']); return currentOfficeState(); });
  rpcHandle('doubao-monitor:state', async (event) => {
    assertSender(event, ['dashboard']);
    await syncDoubaoChannelState();
    return doubaoMonitorState;
  });
  rpcHandle('mc-monitor:state', (event) => { assertSender(event, ['dashboard']); return mcMonitor?.state() ?? defaultMcMonitorState(); });
  rpcHandle('mc-monitor:update-rules', async (event, id: unknown, rules: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 120) throw new TypeError('Invalid monitor id');
    const parsed = parseMcMonitorRuleInputs(rules);
    const result = await updateMcMonitorRules(id, parsed);
    if (result.ok) broadcastMcMonitorState();
    return result;
  });
  rpcHandle('mc-monitor:set-muted', async (event, id: unknown, muted: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 120) throw new TypeError('Invalid monitor id');
    if (typeof muted !== 'boolean') throw new TypeError('Invalid muted flag');
    const list = new Set(settings.mcMonitor.muted);
    if (muted) list.add(id);
    else list.delete(id);
    await saveSettings({ ...settings, mcMonitor: { ...settings.mcMonitor, muted: [...list] } });
    broadcastMcMonitorState();
    return mcMonitor?.state() ?? defaultMcMonitorState();
  });
  const extensionIntegrationsRoot = (): string => integrationsRoot(app.isPackaged, process.resourcesPath, app.getAppPath());
  rpcHandle('extensions:status', async (event) => {
    assertSender(event, ['dashboard']);
    return extensionStatus(extensionIntegrationsRoot(), doubaoUserSkillDir());
  });
  rpcHandle('extensions:install-skill', async (event) => {
    assertSender(event, ['dashboard']);
    const result = await installDoubaoSkill(extensionIntegrationsRoot(), doubaoUserSkillDir());
    if (result.ok) await logger?.write('info', 'doubao-skill-installed', { path: result.path });
    else await logger?.write('warn', 'doubao-skill-install-failed', { message: result.message });
    return result;
  });
  rpcHandle('extensions:copy-monitor-prompt', (event) => {
    assertSender(event, ['dashboard']);
    clipboard.writeText(DOUBAO_MONITOR_PROMPT);
    return { ok: true, message: `已复制「${DOUBAO_MONITOR_PROMPT}」` };
  });
  rpcHandle('extensions:download-mod', async (event) => {
    assertSender(event, ['dashboard']);
    const result = await downloadMonitorMod(extensionIntegrationsRoot(), app.getPath('downloads'));
    if (result.ok && result.path) {
      shell.showItemInFolder(result.path);
      result.message = `已下载到 ${result.path}，并打开所在文件夹`;
      await logger?.write('info', 'monitor-mod-downloaded', { path: result.path });
    } else {
      await logger?.write('warn', 'monitor-mod-download-failed', { message: result.message });
    }
    return result;
  });
  rpcHandle('extensions:download-pack', async (event, packId: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof packId !== 'string' || packId.length < 1 || packId.length > 60) throw new TypeError('Invalid pack id');
    const result = await downloadMonitorPack(extensionIntegrationsRoot(), app.getPath('downloads'), packId);
    if (result.ok && result.path) {
      shell.showItemInFolder(result.path);
      result.message = `${result.message}（已存到下载目录 StevePet 文件夹并打开所在位置）`;
      await logger?.write('info', 'monitor-pack-downloaded', { packId, path: result.path });
    } else {
      await logger?.write('warn', 'monitor-pack-download-failed', { packId, message: result.message });
    }
    return result;
  });
  rpcHandle('audio:state', async (event) => {
    assertSender(event, ['dashboard']);
    return audioBridge.snapshot(5000);
  });
  rpcHandle('audio:set-master', async (event, volume: unknown, muted: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 100) {
      throw new TypeError('Invalid audio volume');
    }
    if (typeof muted !== 'boolean') throw new TypeError('Invalid audio mute');
    return audioBridge.setMaster(volume, muted);
  });
  rpcHandle('audio:set-app', async (event, pid: unknown, volume: unknown, muted: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) {
      throw new TypeError('Invalid audio pid');
    }
    if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 100) {
      throw new TypeError('Invalid audio volume');
    }
    if (typeof muted !== 'boolean') throw new TypeError('Invalid audio mute');
    return audioBridge.setApp(pid, volume, muted);
  });
  rpcHandle('audio:set-device', async (event, kind: unknown, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (kind !== 'output' && kind !== 'input') throw new TypeError('Invalid audio device kind');
    if (typeof id !== 'string' || id.length < 1 || id.length > 512) throw new TypeError('Invalid audio device id');
    return audioBridge.setDevice(kind, id);
  });
  rpcHandle('office:toggle', (event, on: unknown) => {
    assertSender(event, ['pet', 'dashboard', 'world', 'reminder', 'orbs', 'dock']);
    if (on !== undefined && typeof on !== 'boolean') throw new TypeError('Invalid office mode value');
    return toggleOfficeMode(on);
  });
  rpcHandle('system:get-auto-launch', (event) => {
    assertSender(event, ['dashboard']);
    return autoLaunchEnabled();
  });
  rpcHandle('system:set-auto-launch', (event, enabled: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid auto launch value');
    return setAutoLaunch(enabled);
  });
  rpcHandle('efficiency:get-state', (event) => {
    assertSender(event, ['dock', 'dashboard']);
    return efficiencyState();
  });
  rpcHandle('efficiency:add-item', async (event, input: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    assertEfficiencyItemInput(input);
    return addEfficiencyItem(input);
  });
  rpcHandle('efficiency:update-item', async (event, id: unknown, input: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    assertEfficiencyItemInput(input);
    if (!efficiency) throw new Error('效率中心尚未初始化');
    await efficiency.updateItem(id, input);
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:remove-item', async (event, id: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    if (!efficiency) throw new Error('效率中心尚未初始化');
    // 快捷项与 MC 目录是同一份东西的两个入口：删一边，另一边同步消失（只删记录，不动磁盘文件）。
    const item = efficiency.state().items.find((entry) => entry.id === id);
    const linked = item && (item.category === 'mc-dir' || item.category === 'launch')
      ? efficiency.state().minecraftDirs.find((dir) => dir.path.toLowerCase() === item.target.toLowerCase())
      : undefined;
    await efficiency.removeItem(id);
    if (linked) await efficiency.removeMinecraftDirectory(linked.id);
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:run-item', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    return runEfficiencyItem(id);
  });
  rpcHandle('efficiency:copy-command', async (event, id: unknown, values: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    if (values !== undefined && (!values || typeof values !== 'object' || Array.isArray(values))) {
      throw new TypeError('Invalid command values');
    }
    return copyEfficiencyCommand(id, values as Record<string, string> | undefined);
  });
  rpcHandle('efficiency:reveal-item', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    return revealEfficiencyItem(id);
  });
  rpcHandle('efficiency:open-with-item', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid efficiency item id');
    return openWithEfficiencyItem(id);
  });
  rpcHandle('efficiency:orb-action', (event, action: unknown) => {
    assertSender(event, ['orbs']);
    if (!isEfficiencyAction(action)) throw new TypeError('Invalid orb action');
    return handleOrbAction(action);
  });
  rpcHandle('efficiency:orb-action-at-cursor', (event) => {
    assertSender(event, ['orbs']);
    // 命中窗只负责"这一下点在球上"，具体动作由主进程按当前光标和球布局现算。
    // 不再依赖异步 executeJavaScript 把 action 写进窗口，避免第一次点击时 action 还是空的。
    const action = hitOrbBall(screen.getCursorScreenPoint(), orbBalls);
    if (!action) {
      releaseOrbHitFocus();
      return { ok: false, message: '光标已离开悬浮球' };
    }
    // 命中窗必须可聚焦才能收到 pointerdown；动作已经拿到后立刻关掉可聚焦，
    // 透明窗不会在点击结束后继续占着前台键盘焦点。下一次 tick 在光标仍在球上时
    // 会重新打开，保证连续点击仍然生效。
    releaseOrbHitFocus();
    return handleOrbAction(action);
  });
  rpcHandle('efficiency:orb-toast-raise', (event, durationMs: unknown) => {
    assertSender(event, ['orbs']);
    // 球层里的 toast（安全加速结果、错误提示等）出现时，把球层窗口抬到宠物窗口之上并保持到 toast 结束。
    const span = typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : 3200;
    raiseOrbsForToast(span);
  });
  rpcHandle('efficiency:search', (event, query: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof query !== 'string' || query.length > 200) throw new TypeError('Invalid search query');
    return filterDisabledBuiltins(searchEfficiency(efficiencyState().items, query, {
      pinyinFull: settings.pinyinFull,
      pinyinInitials: settings.pinyinInitials,
    }));
  });
  rpcHandle('efficiency:search-all', (event, query: unknown) => {
    assertSender(event, ['dock']);
    if (typeof query !== 'string' || query.length > 200) throw new TypeError('Invalid search query');
    const efficiencyResults = filterDisabledBuiltins(searchEfficiency(efficiencyState().items, query, {
      pinyinFull: settings.pinyinFull,
      pinyinInitials: settings.pinyinInitials,
    }, 18));
    const settingsResults = searchSettingsGroups(query, {
      pinyinFull: settings.pinyinFull,
      pinyinInitials: settings.pinyinInitials,
    }).map((group) => ({
      id: `settings:${group.id}`,
      settingsGroup: group.id,
      name: `设置 · ${group.title}`,
      category: 'settings' as const,
      categoryLabel: '设置',
      detail: '打开史蒂夫的小屋，并定位到这个设置分组',
      keywords: `${group.title} ${group.keywords}`,
      useCount: 0,
    }));
    return [...efficiencyResults, ...settingsResults].slice(0, 24);
  });
  rpcHandle('efficiency:default-results', (event) => {
    assertSender(event, ['dock', 'dashboard']);
    return defaultDockResults(efficiencyState().items);
  });
  rpcHandle('efficiency:pick', async (event, kind: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (kind !== 'app' && kind !== 'file' && kind !== 'folder') throw new TypeError('Invalid pick kind');
    const role = roles.get(event.sender.id);
    return pickEfficiency(kind, role === 'dashboard' ? dashboardWindow : undefined);
  });
  rpcHandle('efficiency:add-minecraft-directory', (event, kind: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (kind !== 'game' && kind !== 'launcher') throw new TypeError('Invalid minecraft directory kind');
    return pickMinecraftDirectory(kind);
  });
  rpcHandle('efficiency:remove-minecraft-directory', async (event, id: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid minecraft directory id');
    if (!efficiency) throw new Error('效率中心尚未初始化');
    const dir = efficiency.state().minecraftDirs.find((entry) => entry.id === id);
    await efficiency.removeMinecraftDirectory(id);
    if (dir) {
      // 目录删掉后，它带出来的快捷项一并移除；磁盘上的游戏目录本身完全不动。
      for (const item of efficiency.state().items) {
        if (item.target.toLowerCase() !== dir.path.toLowerCase()) continue;
        if (item.category !== 'mc-dir' && item.category !== 'launch') continue;
        await efficiency.removeItem(item.id);
      }
    }
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:open-minecraft-directory', async (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid minecraft directory id');
    const dir = efficiency?.state().minecraftDirs.find((item) => item.id === id);
    if (!dir) return { ok: false, message: '找不到这个目录' };
    const failure = await shell.openPath(dir.path);
    return failure ? { ok: false, message: failure } : { ok: true, message: `已打开：${dir.name}` };
  });
  rpcHandle('efficiency:scan-minecraft', (event) => {
    assertSender(event, ['dashboard', 'dock']);
    return scanMinecraftInstallations();
  });
  rpcHandle('efficiency:dock-mode', (event, mode: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (mode !== 'bar' && mode !== 'avatar') throw new TypeError('Invalid dock mode');
    return setDockMode(mode);
  });
  rpcHandle('efficiency:dock-visible', (event, visible: unknown) => {
    assertSender(event, ['dashboard', 'dock']);
    if (typeof visible !== 'boolean') throw new TypeError('Invalid dock visibility');
    return setDockVisible(visible);
  });
  rpcHandle('efficiency:dock-resize', (event, height: unknown) => {
    assertSender(event, ['dock']);
    if (typeof height !== 'number' || !Number.isFinite(height)) throw new TypeError('Invalid dock height');
    applyPaletteBounds(Math.round(height));
  });
  rpcHandle('efficiency:dock-drag', (event, phase: unknown) => {
    assertSender(event, ['dock']);
    if (phase !== 'begin' && phase !== 'update' && phase !== 'end') throw new TypeError('Invalid dock drag phase');
    dockDrag(phase);
  });
  rpcHandle('efficiency:run-builtin', (event, tool: unknown) => {
    assertSender(event, ['dock', 'dashboard', 'orbs']);
    const role = roles.get(event.sender.id);
    if (typeof tool !== 'string') throw new TypeError('Invalid builtin tool');
    if (tool === 'capture') {
      return startCapture('screenshot');
    }
    if (tool === 'ocr') {
      const blocked = efficiencyActionBlockedMessage('ocr');
      if (blocked) return { ok: false, message: blocked };
      return startCapture('screenshot');
    }
    if (tool === 'color') {
      return startCapture('color');
    }
    if (tool === 'dashboard') {
      showDashboard();
      return { ok: true, message: '已打开史蒂夫的小屋' };
    }
    if (tool === 'boost') {
      if (role === 'orbs') showDock(true, 'boost');
      return { ok: true, message: '已打开加速面板' };
    }
    if (tool === 'clipboard') {
      const blocked = efficiencyActionBlockedMessage('clipboard');
      if (blocked) return { ok: false, message: blocked };
      if (role === 'orbs') showDock(true, 'clipboard');
      return { ok: true, message: '已打开剪贴板面板' };
    }
    throw new TypeError('Unknown builtin tool');
  });
  rpcHandle('efficiency:clipboard-copy', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid clipboard id');
    const entry = efficiency?.state().clipboard.find((item) => item.id === id);
    if (!entry) return { ok: false, message: '这条剪贴板记录不存在' };
    clipboard.writeText(entry.text);
    lastClipboardText = entry.text;
    return { ok: true, message: '已复制到剪贴板' };
  });
  rpcHandle('efficiency:clipboard-pin', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid clipboard id');
    const updated = efficiency?.toggleClipboardPin(id);
    if (!updated) throw new Error('这条剪贴板记录不存在');
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:clipboard-remove', (event, id: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof id !== 'string' || id.length > 80) throw new TypeError('Invalid clipboard id');
    efficiency?.removeClipboard(id);
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:clipboard-clear', (event) => {
    assertSender(event, ['dock', 'dashboard']);
    efficiency?.clearClipboard(false);
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:clipboard-snippet', (event, text: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (typeof text !== 'string' || !text.trim() || text.length > 30_000) throw new TypeError('Invalid snippet');
    efficiency?.addSnippet(text);
    const state = efficiencyState();
    broadcastEfficiency();
    return state;
  });
  rpcHandle('efficiency:system-snapshot', (event) => {
    assertSender(event, ['dock', 'dashboard']);
    return readSystemSnapshot();
  });
  rpcHandle('efficiency:heavy-processes', (event) => {
    assertSender(event, ['dock', 'dashboard']);
    const ownPids = new Set(app.getAppMetrics().map((metric) => metric.pid));
    ownPids.add(process.pid);
    return listHeavyProcesses(10, ownPids);
  });
  rpcHandle('efficiency:boost-safe', async (event) => {
    assertSender(event, ['dock', 'dashboard']);
    const result = await performSafeBoost();
    efficiencyToast(result.message);
    return result;
  });
  rpcHandle('efficiency:boost-system', async (event, pids: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (!Array.isArray(pids) || pids.length > 10) throw new TypeError('Invalid process list');
    if (Date.now() - systemBoostAt < 3000) throw new Error('刚刚操作过，稍等几秒再试');
    systemBoostAt = Date.now();
    const result = await boostSystem(pids as number[], process.pid);
    efficiencyToast(result.message);
    return result;
  });
  rpcHandle('efficiency:capture-start', (event, mode: unknown) => {
    assertSender(event, ['dock', 'dashboard']);
    if (mode !== 'screenshot' && mode !== 'color') throw new TypeError('Invalid capture mode');
    return startCapture(mode);
  });
  rpcHandle('efficiency:capture-payload', (event) => {
    assertSender(event, ['capture']);
    return capturePayload;
  });
  rpcHandle('efficiency:capture-finish', async (event, finish: unknown) => {
    assertSender(event, ['capture']);
    if (!finish || typeof finish !== 'object') throw new TypeError('Invalid capture result');
    const result = await finishCapture(finish as CaptureFinish);
    efficiencyToast(result.message);
    return result;
  });
  rpcHandle('efficiency:capture-save', async (event, request: unknown) => {
    assertSender(event, ['capture']);
    return saveCapture(request);
  });
  rpcHandle('efficiency:capture-reveal', async (event, target: unknown) => {
    assertSender(event, ['capture']);
    if (typeof target !== 'string' || !path.isAbsolute(target) || target.length > 4096) throw new TypeError('Invalid capture path');
    if (!existsSync(target)) return { ok: false, message: '文件已不存在，可能被移动或删除' };
    shell.showItemInFolder(target);
    return { ok: true, message: `已定位到：${path.basename(target)}` };
  });
  rpcHandle('efficiency:capture-cancel', (event) => {
    assertSender(event, ['capture', 'dock']);
    closeCaptureWindow();
  });
  rpcHandle('efficiency:ocr', (event, dataUrl: unknown) => {
    assertSender(event, ['capture', 'dock', 'dashboard']);
    if (typeof dataUrl !== 'string' || dataUrl.length > 50_000_000) throw new TypeError('Invalid OCR image');
    if (!gameFeatureEnabled('ocr')) return { ok: false, text: '', message: '游戏模式下已关闭 OCR' };
    return recognizeImage(dataUrl);
  });
  rpcHandle('profile:get', (event) => {
    assertSender(event, ['pet', 'reminder', 'dashboard']);
    return profile;
  });
  rpcHandle('profile:update', async (event, input: unknown) => {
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
  rpcHandle('notices:pending', (event) => { assertSender(event, ['reminder', 'dashboard']); return notices; });
  rpcHandle('notices:ack', async (event, id: unknown) => {
    assertSender(event, ['reminder']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid notice id');
    return ackNotice(id);
  });
  rpcHandle('notices:ack-all', async (event) => {
    assertSender(event, ['reminder']);
    return ackAllNotices();
  });
  rpcHandle('companion:get', (event) => {
    assertSender(event, ['dashboard']);
    return companion?.snapshot();
  });
  rpcHandle('companion:start-focus', async (event, minutes: unknown, mode: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > 120) throw new TypeError('Invalid focus minutes');
    if (mode !== undefined && mode !== 'focus' && mode !== 'break') throw new TypeError('Invalid focus mode');
    const snapshot = await companion?.startFocus(minutes, mode ?? 'focus');
    sendActivity(mode === 'break'
      ? { kind: 'action', stateId: 'idle', visual: 'sit', durationMs: 5000, feedback: `☕ 休息 ${Math.round(minutes)} 分钟，史蒂夫坐下等你。` }
      : { kind: 'action', stateId: 'idle', visual: 'mine', durationMs: 0, visualItem: 'diamond_pickaxe', feedback: `⏱️ 专注 ${Math.round(minutes)} 分钟开始。` });
    return snapshot;
  });
  rpcHandle('companion:cancel-focus', async (event) => {
    assertSender(event, ['dashboard', 'reminder']);
    const snapshot = await companion?.cancelFocus();
    if (snapshot) sendActivity({ kind: 'feedback', stateId: 'idle', durationMs: 900, feedback: '⏹️ 这一轮专注已结束。' });
    return snapshot;
  });
  rpcHandle('companion:start-break', async (event) => {
    assertSender(event, ['dashboard', 'reminder']);
    const snapshot = await companion?.startBreak();
    sendActivity({ kind: 'action', stateId: 'idle', visual: 'sit', durationMs: 5000, feedback: '☕ 休息 5 分钟，史蒂夫坐下等你。' });
    return snapshot;
  });
  rpcHandle('reminders:list', (event) => { assertSender(event, ['dashboard', 'reminder']); return reminders; });
  rpcHandle('reminders:save', async (event, input: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    assertReminderInput(input);
    const reminder: Reminder = { id: randomUUID(), text: input.text.trim(), dueAt: new Date(input.dueAt).toISOString(), createdAt: new Date().toISOString() };
    reminders.push(reminder);
    await persistReminders();
    await pushCard(createCustomCard({ id: reminder.id, text: reminder.text, dueAt: reminder.dueAt, createdAt: reminder.createdAt }));
    return reminder;
  });
  rpcHandle('reminders:remove', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid reminder id');
    const oldLength = reminders.length;
    reminders = reminders.filter((item) => item.id !== id);
    clearReminderTimer(id);
    await persistReminders();
    await finishCard(id, 'dismissed');
    return oldLength !== reminders.length;
  });
  rpcHandle('anniversary:list', (event) => {
    assertSender(event, ['dashboard']);
    return anniversaries?.list() ?? [];
  });
  rpcHandle('anniversary:add', async (event, input: unknown) => {
    assertSender(event, ['dashboard']);
    const parsed = parseAnniversaryInput(input);
    const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
    let list = await anniversaries?.add(parsed) ?? [];
    const photoDataUrl = typeof record.photoDataUrl === 'string' ? record.photoDataUrl : undefined;
    const id = list[list.length - 1]?.id;
    if (photoDataUrl && id) {
      let savedPhoto: string | undefined;
      try {
        savedPhoto = await saveAnniversaryPhoto(id, photoDataUrl);
        list = await anniversaries?.setPhoto(id, savedPhoto) ?? list;
      } catch (error) {
        if (savedPhoto) await removeAnniversaryPhotoFile(savedPhoto);
        await anniversaries?.remove(id);
        throw error;
      }
    }
    notifySyncChanged();
    return list;
  });
  rpcHandle('anniversary:update', async (event, id: unknown, input: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid anniversary id');
    const list = await anniversaries?.update(id, parseAnniversaryInput(input)) ?? [];
    notifySyncChanged();
    return list;
  });
  rpcHandle('anniversary:set-photo', async (event, id: unknown, dataUrl: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid anniversary id');
    const item = anniversaries?.find(id);
    if (!item) throw new TypeError('Unknown anniversary');
    const previous = item.photoFile;
    const saved = await saveAnniversaryPhoto(id, dataUrl);
    if (previous && previous !== saved) await removeAnniversaryPhotoFile(previous);
    return anniversaries?.setPhoto(id, saved) ?? [];
  });
  rpcHandle('anniversary:remove-photo', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid anniversary id');
    const item = anniversaries?.find(id);
    if (item?.photoFile) await removeAnniversaryPhotoFile(item.photoFile);
    notifySyncChanged();
    return anniversaries?.setPhoto(id, undefined) ?? [];
  });
  rpcHandle('anniversary:photo', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid anniversary id');
    return anniversaryPhotoDataUrl(anniversaries?.find(id)?.photoFile);
  });
  rpcHandle('anniversary:remove', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid anniversary id');
    const item = anniversaries?.find(id);
    if (item?.photoFile) await removeAnniversaryPhotoFile(item.photoFile);
    const list = await anniversaries?.remove(id) ?? [];
    notifySyncChanged();
    return list;
  });
  rpcHandle('alarms:get', (event) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    return alarmCenter.snapshot();
  });
  rpcHandle('alarms:save', async (event, input: unknown, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (id !== undefined && (typeof id !== 'string' || id.length > 100)) throw new TypeError('Invalid alarm id');
    if (!input || typeof input !== 'object') throw new TypeError('Invalid alarm input');
    const snapshot = await alarmCenter.saveAlarm(input as AlarmInput, typeof id === 'string' ? id : undefined);
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:remove', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid alarm id');
    const snapshot = await alarmCenter.removeAlarm(id);
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:set-enabled', async (event, id: unknown, enabled: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid alarm id');
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid alarm enabled state');
    const snapshot = await alarmCenter.setEnabled(id, enabled);
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:save-sound', async (event, name: unknown, wavBase64: unknown, durationMs: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (typeof name !== 'string' || name.length > 40) throw new TypeError('Invalid sound name');
    if (typeof wavBase64 !== 'string') throw new TypeError('Invalid sound data');
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0 || durationMs > 60_000) {
      throw new TypeError('Invalid sound duration');
    }
    return alarmCenter.saveSound(name, wavBase64, durationMs);
  });
  rpcHandle('alarms:remove-sound', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid sound id');
    return alarmCenter.removeSound(id);
  });
  rpcHandle('alarms:countdown-start', async (event, durationMs: unknown, sound: unknown) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 24 * 60 * 60_000) {
      throw new TypeError('Invalid countdown duration');
    }
    if (!sound || typeof sound !== 'object') throw new TypeError('Invalid countdown sound');
    const snapshot = await alarmCenter.countdownStart(
      durationMs,
      sound as Parameters<AlarmCenter['countdownStart']>[1],
    );
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:countdown-pause', async (event) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    const snapshot = await alarmCenter.countdownPause();
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:countdown-resume', async (event) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    const snapshot = await alarmCenter.countdownResume();
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('alarms:countdown-reset', async (event) => {
    assertSender(event, ['dashboard']);
    if (!alarmCenter) throw new TypeError('Alarm center is not ready');
    const snapshot = await alarmCenter.countdownReset();
    notifySyncChanged();
    return snapshot;
  });
  rpcHandle('cards:list', (event) => { assertSender(event, ['dashboard', 'reminder']); return dueCardList(); });
  rpcHandle('cards:complete', async (event, id: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    return finishCard(id, 'done');
  });
  rpcHandle('cards:dismiss', async (event, id: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    return finishCard(id, 'dismissed');
  });
  rpcHandle('cards:snooze', async (event, id: unknown, minutes: unknown) => {
    assertSender(event, ['reminder', 'dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid card id');
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > 720) throw new TypeError('Invalid snooze minutes');
    return snoozeCardById(id, minutes);
  });
  rpcHandle('prefs:get', (event) => { assertSender(event, ['dashboard', 'reminder']); return reminderPrefs; });
  rpcHandle('prefs:update', async (event, patch: unknown) => {
    assertSender(event, ['dashboard', 'reminder']);
    reminderPrefs = mergeReminderPrefs(reminderPrefs, patch);
    await atomicWriteJson(userFile('reminder-prefs.json'), reminderPrefs);
    for (const card of cards) scheduleCardTimer(card);
    if (dueCardList().length > 0) surfaceCards();
    return reminderPrefs;
  });
  rpcHandle('interactions:list', (event) => { assertSender(event, ['pet', 'dashboard']); return spec.experience.interactions; });
  rpcHandle('interactions:stats', (event) => { assertSender(event, ['pet', 'dashboard']); normalizeStatsDay(); return publicStats(); });
  rpcHandle('interactions:trigger', async (event, id: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    assertInteractionId(id);
    return triggerInteraction(id);
  });
  rpcHandle('survival:get', (event) => { assertSender(event, ['pet', 'dashboard']); return survival?.snapshot(); });
  rpcHandle('inventory:get', (event) => { assertSender(event, ['pet', 'dashboard']); return inventory?.snapshot(); });
  rpcHandle('inventory:equipment', (event) => { assertSender(event, ['pet', 'dashboard']); return inventory?.equipment(); });
  rpcHandle('inventory:creative', (event) => { assertSender(event, ['dashboard']); return ITEM_CATALOG; });
  rpcHandle('inventory:take', (event, ref: unknown): CursorDrop => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    const result = inventory.take(ref);
    return { stack: result.stack, snapshot: result.snapshot };
  });
  rpcHandle('inventory:put', (event, ref: unknown, stack: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    assertItemStack(stack);
    const result = inventory.put(ref, stack);
    return { remaining: result.remaining, snapshot: result.snapshot };
  });
  rpcHandle('inventory:quick-move', (event, ref: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    assertSlotRef(ref);
    return inventory.quickMove(ref);
  });
  rpcHandle('inventory:select', (event, index: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    if (typeof index !== 'number') throw new TypeError('Invalid hotbar index');
    return inventory.select(index);
  });
  rpcHandle('inventory:give', (event, id: unknown, count: unknown) => {
    assertSender(event, ['dashboard']);
    if (!inventory) throw new Error('Inventory not ready');
    if (typeof id !== 'string') throw new TypeError('Invalid item id');
    return inventory.creativeGive(id, typeof count === 'number' ? count : 1);
  });
  rpcHandle('inventory:destroy-cursor', (event, stack: unknown, count: unknown): ItemDestroyResult => {
    assertSender(event, ['dashboard']);
    assertItemStack(stack);
    return destroyCursorCore(stack, typeof count === 'number' ? count : stack.count);
  });
  rpcHandle('inventory:destroy-slot', (event, ref: unknown, count: unknown): ItemDestroyResult => {
    assertSender(event, ['dashboard']);
    assertSlotRef(ref);
    return destroySlotCore(ref, typeof count === 'number' ? count : 1);
  });
  rpcHandle('inventory:drop-cursor', (event, stack: unknown, count: unknown): ItemDropResult => {
    assertSender(event, ['dashboard']);
    assertItemStack(stack);
    return dropCursorCore(stack, typeof count === 'number' ? count : stack.count);
  });
  rpcHandle('inventory:drop-slot', (event, ref: unknown, count: unknown): ItemDropResult => {
    assertSender(event, ['dashboard']);
    assertSlotRef(ref);
    return dropSlotCore(ref, typeof count === 'number' ? count : 1);
  });
  rpcHandle('action:feed', (event, itemId: unknown, slot: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid food id');
    if (slot !== undefined) assertSlotRef(slot);
    return actionFeed(itemId as string | undefined, slot as SlotRef | undefined);
  });
  rpcHandle('action:drink', (event, itemId: unknown, slot: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid potion id');
    if (slot !== undefined) assertSlotRef(slot);
    return actionDrink(itemId as string | undefined, slot as SlotRef | undefined);
  });
  rpcHandle('action:place-block', (event, blockId: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (blockId !== undefined && typeof blockId !== 'string') throw new TypeError('Invalid block id');
    return actionPlaceBlock(blockId as string | undefined);
  });
  rpcHandle('action:place-tnt', (event) => { assertSender(event, ['pet', 'dashboard']); return actionPlaceTnt(); });
  rpcHandle('action:sleep', (event) => { assertSender(event, ['pet', 'dashboard']); return actionSleep(); });
  rpcHandle('action:wake', (event) => { assertSender(event, ['pet', 'dashboard']); return actionWake(); });
  rpcHandle('action:bucket', (event, fluid: unknown) => {
    assertSender(event, ['pet', 'dashboard']);
    if (fluid !== 'water' && fluid !== 'lava' && fluid !== 'empty') throw new TypeError('Invalid bucket fluid');
    return actionBucket(fluid);
  });
  rpcHandle('world:get', (event) => { assertSender(event, ['world', 'dashboard']); return worldEngine?.snapshot(); });
  rpcHandle('world:hover', (event, id: unknown) => {
    assertSender(event, ['world']);
    if (id !== null && typeof id !== 'string') throw new TypeError('Invalid world hover id');
    worldHovered = Boolean(id) && !settings.clickThrough;
    if (!worldMenuOpen) applyWorldMouse();
  });
  rpcHandle('world:context', (event, id: unknown, x: unknown, y: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid world object id');
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x))) throw new TypeError('Invalid menu x');
    if (y !== undefined && (typeof y !== 'number' || !Number.isFinite(y))) throw new TypeError('Invalid menu y');
    if (settings.clickThrough) return;
    showWorldMenu(id, x, y);
  });
  rpcHandle('world:menu-select', async (event, id: unknown) => {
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
  rpcHandle('world:menu-close', (event) => {
    assertSender(event, ['world']);
    closeWorldMenu(false);
  });
  rpcHandle('world:pickup', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || id.length > 100) throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => pickupItemFromContext(id));
  });
  rpcHandle('world:select-cell', (event, col: unknown, row: unknown) => {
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
  rpcHandle('world:clear-selection', (event) => {
    assertSender(event, ['world']);
    precisionCell = undefined;
    syncWorldSelection();
    return worldEngine?.snapshot();
  });
  rpcHandle('world:place-block', async (event, blockId: unknown, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (blockId !== undefined && typeof blockId !== 'string') throw new TypeError('Invalid block id');
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeBlockCore(blockId as string | undefined, parsed);
  });
  rpcHandle('world:place-tnt', async (event, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeTntCore(parsed);
  });
  rpcHandle('world:place-bed', async (event, cell: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    const parsed = parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const bounds = petBounds();
    const target = parsed ?? (bounds ? placementCell(bounds) : undefined);
    if (target && bounds && !await approachCell(target)) return unreachableResult();
    return placeBedCore(parsed);
  });
  rpcHandle('world:hoe', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionHoe(id));
  });
  rpcHandle('world:plant', async (event, id: unknown, seedItemId: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof seedItemId !== 'string') throw new TypeError('Invalid planting request');
    return approachAndRun(id, () => actionPlant(id, seedItemId));
  });
  rpcHandle('world:harvest', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionHarvest(id));
  });
  rpcHandle('world:bone-meal', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionBoneMeal(id));
  });
  rpcHandle('world:work', async (event, id: unknown): Promise<ActionResult> => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    return approachAndRun(id, () => actionWork(id));
  });
  rpcHandle('world:stop-work', (event) => {
    // 桌宠窗口拖动/点击史蒂夫时也会停止工作，这是合法的 UI 操作。
    assertSender(event, ['pet', 'world']);
    if (!activeWork) return { ok: true, message: '史蒂夫现在没有在工作' };
    stopActiveWork(true);
    return { ok: true, message: '史蒂夫停下了手里的工作' };
  });
  rpcHandle('world:move-object', (event, id: unknown, cell: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    const parsed = parseCell(cell);
    if (!parsed) throw new TypeError('Invalid world cell');
    // 拖动物体时如果它正在被使用，先停止工作循环，避免工作计时器继续引用被拖走的方块。
    if (activeWork?.id === id) stopActiveWork(true);
    const moved = worldEngine?.moveToCell(id, parsed);
    return moved ? { ok: true, message: '移动成功' } : { ok: false, message: '目标格被挡住了' };
  });
  rpcHandle('world:delete-object', (event, id: unknown) => {
    assertSender(event, ['world']);
    if (typeof id !== 'string') throw new TypeError('Invalid world object id');
    if (activeWork?.id === id) stopActiveWork(true);
    const deleted = worldEngine?.deleteById(id);
    return deleted ? { ok: true, message: '删除成功' } : { ok: false, message: '这个物体已经不存在了' };
  });
  rpcHandle('world:spawn-pet', (event, species: unknown, cell: unknown): ActionResult => {
    assertSender(event, ['world', 'dashboard']);
    if (!['wolf', 'cat', 'cow', 'sheep', 'chicken', 'pig'].includes(species as string)) throw new TypeError('Invalid pet species');
    const petSpecies = species as PetSpecies;
    const parsed = cell === undefined ? undefined : parseCell(cell);
    if (cell !== undefined && !parsed) throw new TypeError('Invalid world cell');
    const target = parsed ?? (() => {
      const pet = petBounds();
      if (!pet || !worldEngine) return undefined;
      const feet = worldEngine.feetCell(pet);
      return { col: feet.col, row: Math.max(0, feet.row - 1) };
    })();
    if (!target) return { ok: false, message: '史蒂夫还没站到世界里' };
    const spawned = worldEngine?.spawnPet(petSpecies, target);
    if (!spawned) return { ok: false, message: '这一格放不下宠物' };
    if (petSpecies === 'cat') return { ok: true, message: `生成了一只${catVariantLabel(spawned.pet?.variant)}` };
    return { ok: true, message: `生成了一只${PET_SPECIES_LABELS[petSpecies]}` };
  });
  rpcHandle('world:feed-pet', (event, id: unknown, itemId: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof itemId !== 'string') throw new TypeError('Invalid feed arguments');
    const result = worldEngine?.feedPet(id, itemId);
    if (!result) return { ok: false, message: '宠物已经不在了' };
    if (!result.ate) {
      return { ok: false, message: result.baby ? '幼崽还不能繁殖，等它长大' : '它不吃这个' };
    }
    if (result.love !== undefined) {
      return { ok: true, message: result.love ? '进入心动期了：让另一只同种家畜也吃一份，同排靠近就会生幼崽' : '它吃了，但还在繁殖冷却中' };
    }
    return { ok: true, message: result.tamed ? '驯服成功！' : '它吃了，再喂一次试试' };
  });
  rpcHandle('world:sit-pet', (event, id: unknown, sitting: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof sitting !== 'boolean') throw new TypeError('Invalid sit arguments');
    const ok = worldEngine?.setPetSitting(id, sitting);
    return ok ? { ok: true, message: sitting ? '坐下了' : '站起来了' } : { ok: false, message: '只有驯服的宠物会听指令' };
  });
  rpcHandle('world:pet-follow', (event, id: unknown, follow: unknown): ActionResult => {
    assertSender(event, ['world']);
    if (typeof id !== 'string' || typeof follow !== 'boolean') throw new TypeError('Invalid follow arguments');
    const ok = worldEngine?.setPetFollow(id, follow);
    return ok ? { ok: true, message: follow ? '开始跟随' : '改为自己游荡' } : { ok: false, message: '只有驯服的宠物听得懂' };
  });
  rpcHandle('world:pet-layer', (event, id: unknown, layer: unknown): ActionResult => {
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
  rpcHandle('world:store-pet', (event, id: unknown): ActionResult => {
    assertSender(event, ['dashboard', 'world']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet id');
    return worldEngine?.storePet(id) ?? { ok: false, message: '世界还没准备好' };
  });
  rpcHandle('world:release-pet', (event, id: unknown): ActionResult => {
    assertSender(event, ['dashboard', 'world']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet id');
    const result = worldEngine?.releasePet(id);
    if (!result) return { ok: false, message: '世界还没准备好' };
    return { ok: result.ok, message: result.message };
  });
  rpcHandle('world:rename-pet', (event, id: unknown, name: unknown): ActionResult => {
    assertSender(event, ['dashboard', 'world']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet id');
    if (typeof name !== 'string' || name.length > 16) throw new TypeError('Invalid pet name');
    const ok = worldEngine?.renamePet(id, name) ?? false;
    return ok ? { ok: true, message: '名字已保存' } : { ok: false, message: '这只宠物已经不在了' };
  });
  rpcHandle('world:mask-snapshot', (event): DesktopMaskPayload => {
    assertSender(event, ['world', 'dashboard', 'pet']);
    return { rects: desktopMaskRects(), available: bridgeReady };
  });
  rpcHandle('world:pet-interact', (event: IpcMainInvokeEvent, id: unknown, action: unknown, itemId: unknown): ActionResult => {
    assertSender(event, ['world', 'dashboard']);
    if (typeof id !== 'string') throw new TypeError('Invalid pet interaction id');
    if (action !== 'feed' && action !== 'pet' && action !== 'carry' && action !== 'putdown') {
      throw new TypeError('Invalid pet interaction action');
    }
    if (itemId !== undefined && typeof itemId !== 'string') throw new TypeError('Invalid pet interaction item');
    return runPetInteraction(id, action, itemId);
  });
  rpcHandle('files:put', async (event, paths: unknown) => {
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
  rpcHandle('files:open-pocket', async (event) => { assertSender(event, ['pet', 'dashboard']); await openPocket(); });
  rpcHandle('pet:body-hover', (event, over: unknown) => {
    assertSender(event, ['pet']);
    if (typeof over !== 'boolean') throw new TypeError('Invalid body hover flag');
    petBodyHoverReport = over;
    applyPetMouseState();
  });
  rpcHandle('window:drag-begin', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !spec.features.drag) return;
    ensurePetTopmost('drag-begin');
    // 拖动史蒂夫等于打断当前交互：停止工作循环、收起世界菜单、取消寻路；
    // 正躺在床上时被拖动，也按“被唤醒”处理，但窗口交给鼠标继续拖。
    if (sleepingBedId) leaveBed(false, true);
    if (activeWork) stopActiveWork(true);
    closeWorldMenu();
    hideOrbs('drag-begin');
    precisionCell = undefined;
    approachToken += 1;
    // 被拎起来的时候不再"坐在窗口上"，松手后按新位置重新判定。
    cancelSit();
    // 宽高固定取当前模式的标准尺寸，不能用 getBounds()：150% DPI 下取整可能多 1px，
    // 下一次拖动再把它当基准传入 setBounds 就会像滚雪球一样越拖越大。
    const currentBounds = petWindow.getBounds();
    const size = petWindowFrameSize();
    dragSession = {
      bounds: { x: currentBounds.x, y: currentBounds.y, width: size.width, height: size.height },
      cursor: screen.getCursorScreenPoint(),
    };
    startDragFollow();
  });
  rpcHandle('window:drag-update', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !dragSession) return;
    applyDragMove();
  });
  rpcHandle('window:drag-end', (event) => {
    assertSender(event, ['pet']);
    if (!petWindow || !dragSession) return;
    stopDragFollow();
    dragSession = undefined;
    clampPetToCursorWorkArea();
    applyPetMouseState();
    // 松手先看是不是落在某条窗口上沿上；坐上了就不再做贴边吸附。
    if (trySitOnWindow()) {
      trackPetPosition();
      return;
    }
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
    trackPetPosition();
  });
  rpcHandle('window:dashboard-drag-begin', (event) => {
    assertSender(event, ['dashboard']);
    if (!dashboardWindow) return;
    dashboardDragSession = { bounds: dashboardWindow.getBounds(), cursor: screen.getCursorScreenPoint() };
  });
  rpcHandle('window:dashboard-drag-update', (event) => {
    assertSender(event, ['dashboard']);
    if (!dashboardWindow || !dashboardDragSession) return;
    dashboardWindow.setBounds(draggedBounds(dashboardDragSession.bounds, dashboardDragSession.cursor, screen.getCursorScreenPoint()), false);
  });
  rpcHandle('window:dashboard-drag-end', (event) => {
    assertSender(event, ['dashboard']);
    dashboardDragSession = undefined;
  });
  rpcHandle('window:show-context-menu', (event, x: unknown, y: unknown) => {
    assertSender(event, ['pet']);
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x))) throw new TypeError('Invalid menu x');
    if (y !== undefined && (typeof y !== 'number' || !Number.isFinite(y))) throw new TypeError('Invalid menu y');
    showPetMenu(x, y);
  });
  rpcHandle('window:show-reminder', (event) => { assertSender(event, ['pet', 'dashboard']); showReminderComposer(); });
  rpcHandle('window:show-dashboard', (event, target: unknown) => {
    assertSender(event, ['pet', 'dock']);
    if (target !== undefined && (typeof target !== 'string' || target.length > 120)) throw new TypeError('Invalid dashboard target');
    showDashboard(target);
  });
  rpcHandle('window:hide-reminder', (event) => { assertSender(event, ['reminder']); reminderWindow?.hide(); });
  rpcHandle('window:hide-dashboard', (event) => {
    assertSender(event, ['dashboard']);
    dashboardWindow?.hide();
    setDashboardVisible(false);
  });
  rpcHandle('window:set-dashboard-height', (event, height: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 560 || height > 1200) throw new TypeError('Invalid dashboard height');
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
    const bounds = dashboardWindow.getBounds();
    const workArea = screen.getDisplayMatching(bounds).workArea;
    const nextHeight = Math.min(Math.round(height), workArea.height);
    const nextY = Math.min(bounds.y, workArea.y + workArea.height - nextHeight);
    dashboardWindow.setBounds({ x: bounds.x, y: Math.max(workArea.y, nextY), width: bounds.width, height: nextHeight }, false);
  });
  rpcHandle('window:hide-pet', (event) => { assertSender(event, ['pet', 'dashboard']); hidePet(); });
  // ---- 手机同步控制面板 ----
  rpcHandle('sync:get-state', (event) => {
    assertSender(event, ['dashboard']);
    return syncUiState();
  });
  rpcHandle('sync:set-enabled', async (event, enabled: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid sync enabled state');
    if (!syncHub) throw new Error('Sync hub is not ready');
    await syncHub.setEnabled(enabled);
    return syncUiState();
  });
  rpcHandle('sync:regenerate-token', async (event) => {
    assertSender(event, ['dashboard']);
    if (!syncHub) throw new Error('Sync hub is not ready');
    await syncHub.regenerateToken();
    return syncUiState();
  });
  rpcHandle('sync:remove-device', async (event, id: unknown) => {
    assertSender(event, ['dashboard']);
    if (typeof id !== 'string' || id.length < 1 || id.length > 100) throw new TypeError('Invalid device id');
    if (!syncHub) throw new Error('Sync hub is not ready');
    await syncHub.removeDevice(id);
    return syncUiState();
  });
  // 97 个处理器全部登记进 RPC 表后，只向 Electron 注册一个真通道。
  installRpcDispatcher({
    slowMs: 50,
    onSlow: (channel, durationMs) => {
      void logger?.write('warn', 'ipc-slow', { channel, durationMs: Math.round(durationMs) });
    },
  });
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
    // 头模式（办公/游戏）只保留一颗头，世界层隐藏且生存已暂停；退出时下一拍自动恢复。
    if (officeModeActive) return;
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
    if (officeModeActive) return;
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
  // 启动清理：任务板已删除，旧任务卡一并清掉；昨天遗留的「专注完成」卡也不该每次开程序又弹一遍。
  const focusCardCutoff = Date.now() - 10 * 60 * 1000;
  const removableCards = cards.filter((card) => (
    card.kind === 'task'
    || ((card.kind === 'focus' || card.kind === 'break')
      && card.status === 'pending'
      && Date.parse(card.createdAt) < focusCardCutoff)
  ));
  if (removableCards.length > 0) {
    cards = cards.filter((card) => !removableCards.includes(card));
    try {
      await persistCards();
    } catch (error) {
      await logger?.write?.('warn', 'stale-cards-persist-failed', { message: error instanceof Error ? error.message : String(error) });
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
  anniversaries = new AnniversaryStore(anniversaryFilePath(app.getPath('userData')));
  alarmCenter = new AlarmCenter(
    userFile('alarms.json'),
    path.join(app.getPath('userData'), 'alarm-sounds'),
    (event) => { void handleAlarmFire(event); },
  );
  await alarmCenter.load();
  alarmCenter.start();
  efficiency = new EfficiencyStore(efficiencyRoot(app.getPath('userData')));
  await efficiency.load();
  await loadDockState();
  windowState = await readValidatedJson(userFile('window-state.json'), {} as WindowState, parseWindowState);
  companion.events.onChange = () => broadcastCompanion();
  companion.events.onFocusDue = (data) => { void handleFocusDue(data); };
  companion.events.onAchievement = (achievement) => {
    sendActivity({ kind: 'notify', stateId: 'happy', durationMs: 4200, feedback: `🏆 成就解锁：${achievement.title}` });
    const now = new Date().toISOString();
    void pushCard({
      id: randomUUID(),
      kind: 'achievement',
      title: `成就解锁：${achievement.title}`,
      body: `${achievement.desc}（${achievement.category} · ${achievement.rarity}）`,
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
  await anniversaries.load();
  normalizeStatsDay();
  sessionStartedAt = Date.now();
  registerIpc();
  await logger.write('info', 'main-initializing', { platform: process.platform, arch: process.arch, version: spec.app.version, schemaVersion: spec.schemaVersion });
  await logger.write('info', 'auto-launch-state', {
    enabled: autoLaunchEnabled(),
    packaged: app.isPackaged,
    exe: process.execPath,
  });

  const primary = screen.getPrimaryDisplay();
  worldBounds = { ...primary.workArea };
  wireSurvivalAndWorld();
  createWindows();
  createTray();
  startWindowBridge();
  syncClipboardWatcher();
  applyGlobalHotkeys();
  officeDetectTimer = setInterval(() => {
    maybeAutoHideDock();
    tickOfficeMode();
  }, 1000);
  // 房屋小窗开关/拖动由窗口桥事件即时刷新；这里只做 1s 兜底补发（内容没变直接跳过），
  // 每 5 拍强制重发一次，兜住“渲染层晚挂监听”或丢消息的极端情况。
  let maskTick = 0;
  maskTimer = setInterval(() => {
    maskTick += 1;
    broadcastDesktopMask(maskTick % 5 === 0);
  }, 1000);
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
    void handleDoubaoSignal(signal).catch((error) => {
      void logger?.write('error', 'notice-enqueue-failed', { message: error instanceof Error ? error.message : String(error) });
    });
  });
  await signalWatcher.start();
  await syncDoubaoChannelState();
  criticalNoticeTimer = setInterval(resurfaceCriticalNotice, 90_000);
  if (typeof criticalNoticeTimer.unref === 'function') criticalNoticeTimer.unref();
  for (const card of cards) {
    if (card.status === 'pending' || card.status === 'snoozed') scheduleCardTimer(card);
  }
  await reconcileCompanionCards();
  anniversaryTimer = setInterval(() => {
    void checkAnniversaryCards();
  }, 20 * 60_000);
  try {
    await initSyncHub();
  } catch (error) {
    await logger.write('warn', 'sync-init-failed', { message: error instanceof Error ? error.message : String(error) });
  }
  try {
    initMcMonitor();
  } catch (error) {
    await logger.write('warn', 'mc-monitor-init-failed', { message: error instanceof Error ? error.message : String(error) });
  }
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
    if (process.platform === 'win32') app.setAppUserModelId(spec.app.appId);
    if (e2eMode) app.dock?.hide();
    protocol.handle('pet-alarm', async (request) => {
      try {
        const url = new URL(request.url);
        if (url.host !== 'custom') return new Response('Not found', { status: 404 });
        const fileName = path.basename(decodeURIComponent(url.pathname.replace(/^\/+/, '')));
        const target = path.join(app.getPath('userData'), 'alarm-sounds', fileName);
        const data = await readFile(target);
        return new Response(new Uint8Array(data), {
          headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store' },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });
    return initialize().then(() => {
      // 截图窗口提前建好并加载页面：点击截图时只剩 resize + 推送，不再等建窗和页面。
      // 空闲 5 分钟自动回收，真正要用时重建，常驻内存不白占。
      void ensureCaptureWindow()
        .then(() => scheduleCaptureIdleRecycle())
        .catch((error) => {
          void logger?.write('warn', 'capture-window-prewarm-failed', {
            message: error instanceof Error ? error.message : String(error),
          });
        });
    });
  }).catch((error) => { void fatalExit('initialize-failed', error); });
} else {
  app.exit(0);
}

app.on('window-all-closed', () => { /* tray app stays alive */ });
app.on('before-quit', (event) => {
  stopCaptureHelper();
  alarmCenter?.stop();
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



