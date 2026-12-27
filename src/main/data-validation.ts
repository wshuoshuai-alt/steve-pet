import type { AudioSettings, DoubaoMonitorSettings, GameModeFeatureSettings, GameModeSettings, McMonitorSettings, OfficeModeSettings, Reminder, Settings } from '../shared/contracts';
import { assertSkinRecords } from '../shared/contracts';
import { clampRepeatMinutes } from '../shared/mc-monitor';
import { normalizeCompanionLayout } from '../shared/companion-layout';
import {
  DEFAULT_ORB_FUNCTIONS, assertEfficiencyHotkeys, assertOrbFunctions, normalizeHotkey, normalizeOrbFunctions,
  type EfficiencyAction, type EfficiencyHotkeys,
} from '../shared/efficiency';

export interface PersistedStats {
  affection: number;
  mood: number;
  todayInteractions: number;
  totalCompanionMs: number;
  lastInteractionDate: string;
}

export const MAX_TIMER_DELAY_MS = 2_147_000_000;
/** 桌宠大小滑条取值范围；0.65/0.8/1/1.2 四档按钮是它的预设值。 */
export const PET_SCALE_MIN = 0.55;
export const PET_SCALE_MAX = 1.35;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`Invalid ${label}`);
  return value as Record<string, unknown>;
}

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseSettings(value: unknown): Settings {
  const obj = record(value, 'settings');
  const expected = new Set([
    'edgeSnap', 'alwaysOnTop', 'typingReaction', 'clickThrough', 'captureHide', 'petScale', 'precisionPlacement',
    'showPlacementGrid',
    'pinyinFull', 'pinyinInitials', 'dockEnabled', 'dockAutoHideFullscreen', 'hotkeySearch', 'hotkeyCapture',
    'orbEnabled', 'orbFunctions', 'hotkeys', 'theme', 'activeSkin', 'skins', 'faceExpressions', 'officeMode', 'gameMode', 'doubaoMonitor', 'mcMonitor', 'audio',
    'companionLayout',
  ]);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown settings field: ${key}`);
  for (const key of ['edgeSnap', 'alwaysOnTop', 'typingReaction', 'clickThrough'] as const) {
    if (typeof obj[key] !== 'boolean') throw new TypeError(`Invalid settings field: ${key}`);
  }
  if (obj.captureHide !== undefined && typeof obj.captureHide !== 'boolean') throw new TypeError('Invalid settings field: captureHide');
  // 截图隐身已取消：旧配置里即使留着 true，也强制按“可被截图”处理，保证 QQ/微信/系统截图能拍到史蒂夫。
  const captureHide = false;
  // 精准放置开关已删除：旧配置里即使留着 true，也强制按普通放置处理。
  const precisionPlacement = false;
  const showPlacementGrid = obj.showPlacementGrid === undefined ? true : obj.showPlacementGrid;
  for (const [key, item] of [['precisionPlacement', precisionPlacement], ['showPlacementGrid', showPlacementGrid]] as const) {
    if (typeof item !== 'boolean') throw new TypeError(`Invalid settings field: ${key}`);
  }
  const pinyinFull = obj.pinyinFull === undefined ? true : obj.pinyinFull;
  const pinyinInitials = obj.pinyinInitials === undefined ? false : obj.pinyinInitials;
  const dockEnabled = obj.dockEnabled === undefined ? true : obj.dockEnabled;
  const dockAutoHideFullscreen = obj.dockAutoHideFullscreen === undefined ? true : obj.dockAutoHideFullscreen;
  const orbEnabled = obj.orbEnabled === undefined ? true : obj.orbEnabled;
  for (const [key, item] of [
    ['pinyinFull', pinyinFull], ['pinyinInitials', pinyinInitials], ['dockEnabled', dockEnabled], ['dockAutoHideFullscreen', dockAutoHideFullscreen],
    ['orbEnabled', orbEnabled],
  ] as const) {
    if (typeof item !== 'boolean') throw new TypeError(`Invalid settings field: ${key}`);
  }
  const hotkeySearch = obj.hotkeySearch === undefined ? '' : obj.hotkeySearch;
  const hotkeyCapture = obj.hotkeyCapture === undefined ? '' : obj.hotkeyCapture;
  for (const [key, item] of [['hotkeySearch', hotkeySearch], ['hotkeyCapture', hotkeyCapture]] as const) {
    if (typeof item !== 'string' || item.length > 80) throw new TypeError(`Invalid settings field: ${key}`);
  }
  const orbFunctions = obj.orbFunctions === undefined
    ? [...DEFAULT_ORB_FUNCTIONS]
    // 旧档里挂着的取色/识字球会在归一时被丢掉（它们只存在于截图窗口里）。
    : normalizeOrbFunctions(obj.orbFunctions);
  assertOrbFunctions(orbFunctions);
  const hotkeys: EfficiencyHotkeys = obj.hotkeys === undefined ? {} : obj.hotkeys as EfficiencyHotkeys;
  assertEfficiencyHotkeys(hotkeys);
  const theme = obj.theme === undefined ? 'garden' : obj.theme;
  if (theme !== 'garden' && theme !== 'sakura' && theme !== 'ocean' && theme !== 'forest') {
    throw new TypeError('Invalid settings field: theme');
  }
  const activeSkin = obj.activeSkin === undefined ? '' : obj.activeSkin;
  if (typeof activeSkin !== 'string' || activeSkin.length > 120) throw new TypeError('Invalid settings field: activeSkin');
  const skins = obj.skins === undefined ? [] : obj.skins;
  assertSkinRecords(skins);
  const faceExpressions = obj.faceExpressions === undefined ? true : obj.faceExpressions;
  if (typeof faceExpressions !== 'boolean') throw new TypeError('Invalid settings field: faceExpressions');
  const normalizedHotkeys: EfficiencyHotkeys = {};
  for (const [action, value] of Object.entries(hotkeys)) {
    const normalized = normalizeHotkey(value);
    if (normalized) normalizedHotkeys[action as EfficiencyAction] = normalized;
  }
  if (typeof obj.petScale !== 'number' || !Number.isFinite(obj.petScale) || obj.petScale < PET_SCALE_MIN || obj.petScale > PET_SCALE_MAX) {
    throw new TypeError('Invalid settings field: petScale');
  }
  const officeMode = parseOfficeModeSettings(obj.officeMode);
  const gameMode = parseGameModeSettings(obj.gameMode, obj.officeMode);
  const doubaoMonitor = parseDoubaoMonitorSettings(obj.doubaoMonitor);
  const mcMonitor = parseMcMonitorSettings(obj.mcMonitor);
  const audio = parseAudioSettings(obj.audio);
  const companionLayout = normalizeCompanionLayout(obj.companionLayout);
  return {
    edgeSnap: obj.edgeSnap as boolean,
    alwaysOnTop: obj.alwaysOnTop as boolean,
    typingReaction: obj.typingReaction as boolean,
    clickThrough: obj.clickThrough as boolean,
    captureHide: captureHide as boolean,
    petScale: obj.petScale,
    precisionPlacement: precisionPlacement as boolean,
    showPlacementGrid: showPlacementGrid as boolean,
    pinyinFull: pinyinFull as boolean,
    pinyinInitials: pinyinInitials as boolean,
    dockEnabled: dockEnabled as boolean,
    dockAutoHideFullscreen: dockAutoHideFullscreen as boolean,
    orbEnabled: orbEnabled as boolean,
    orbFunctions: orbFunctions as Settings['orbFunctions'],
    hotkeys: normalizedHotkeys,
    hotkeySearch: '',
    hotkeyCapture: '',
    theme,
    activeSkin,
    skins,
    faceExpressions,
    officeMode,
    gameMode,
    doubaoMonitor,
    mcMonitor,
    audio,
    companionLayout,
  };
}

/** 存档监控设置：缺省为开启、仅提醒一次（repeatMinutes=0）、无静音监控器。 */
export function parseMcMonitorSettings(value: unknown): McMonitorSettings {
  if (value === undefined) return { enabled: true, repeatMinutes: 0, muted: [] };
  const obj = record(value, 'mcMonitor');
  const expected = new Set(['enabled', 'repeatMinutes', 'muted']);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown mcMonitor field: ${key}`);
  const enabled = obj.enabled === undefined ? true : obj.enabled;
  if (typeof enabled !== 'boolean') throw new TypeError('Invalid mcMonitor field: enabled');
  let repeatMinutes = 0;
  if (obj.repeatMinutes !== undefined) {
    if (typeof obj.repeatMinutes !== 'number' || !Number.isFinite(obj.repeatMinutes)) {
      throw new TypeError('Invalid mcMonitor field: repeatMinutes');
    }
    repeatMinutes = clampRepeatMinutes(obj.repeatMinutes);
  }
  const muted: string[] = [];
  if (obj.muted !== undefined) {
    if (!Array.isArray(obj.muted) || obj.muted.length > 64) throw new TypeError('Invalid mcMonitor field: muted');
    for (const raw of obj.muted) {
      if (typeof raw !== 'string' || raw.length < 1 || raw.length > 120) throw new TypeError('Invalid mcMonitor field: muted');
      if (!muted.includes(raw)) muted.push(raw);
    }
  }
  return { enabled, repeatMinutes, muted };
}

/** 声音中心设置：只存设备备注，应用音量不持久化。 */
export function parseAudioSettings(value: unknown): AudioSettings {
  if (value === undefined) return { deviceAliases: {} };
  const obj = record(value, 'audio');
  const expected = new Set(['deviceAliases']);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown audio field: ${key}`);
  const raw = obj.deviceAliases === undefined ? {} : record(obj.deviceAliases, 'audio.deviceAliases');
  const keys = Object.keys(raw);
  if (keys.length > 200) throw new TypeError('Too many audio aliases');
  const deviceAliases: Record<string, string> = {};
  for (const key of keys) {
    if (key.length < 1 || key.length > 512) throw new TypeError('Invalid audio endpoint id');
    const alias = raw[key];
    if (typeof alias !== 'string' || alias.length > 40) throw new TypeError('Invalid audio alias');
    const trimmed = alias.trim();
    if (trimmed) deviceAliases[key] = trimmed;
  }
  return { deviceAliases };
}

/** 办公模式设置：只能手动进入；旧存档里的自动检测字段会被迁移到 gameMode。 */
const DEFAULT_OFFICE_MODE: OfficeModeSettings = {
  enabled: true,
  reminderInterrupt: true,
  hotkey: '',
};

const DEFAULT_GAME_FEATURES: GameModeFeatureSettings = {
  hotkeys: true,
  screenshot: true,
  ocr: true,
  colorPick: true,
  clipboard: true,
  reminderPopup: true,
  orb: true,
};

const GAME_FEATURE_KEYS = ['hotkeys', 'screenshot', 'ocr', 'colorPick', 'clipboard', 'reminderPopup', 'orb'] as const;

export function parseOfficeModeSettings(value: unknown): OfficeModeSettings {
  if (value === undefined) return { ...DEFAULT_OFFICE_MODE };
  const obj = record(value, 'officeMode');
  const expected = new Set(['enabled', 'reminderInterrupt', 'hotkey', 'autoDetect', 'detectMode', 'windowedTopmost']);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown officeMode field: ${key}`);
  const enabled = obj.enabled === undefined ? true : obj.enabled;
  const reminderInterrupt = obj.reminderInterrupt === undefined ? true : obj.reminderInterrupt;
  for (const [key, item] of [
    ['enabled', enabled], ['reminderInterrupt', reminderInterrupt],
    ['autoDetect', obj.autoDetect === undefined ? true : obj.autoDetect],
    ['windowedTopmost', obj.windowedTopmost === undefined ? true : obj.windowedTopmost],
  ] as const) {
    if (typeof item !== 'boolean') throw new TypeError(`Invalid officeMode field: ${key}`);
  }
  // 旧配置可能残留任何全屏模式，统一迁移为只按游戏进程识别。
  const legacyDetect = obj.detectMode === undefined ? 'whitelist' : obj.detectMode;
  if (legacyDetect !== 'whitelist' && legacyDetect !== 'anyFullscreen') {
    throw new TypeError('Invalid officeMode field: detectMode');
  }
  const rawHotkey = obj.hotkey === undefined ? '' : obj.hotkey;
  if (typeof rawHotkey !== 'string' || rawHotkey.length > 80) throw new TypeError('Invalid officeMode field: hotkey');
  return {
    enabled: enabled as boolean,
    reminderInterrupt: reminderInterrupt as boolean,
    hotkey: normalizeHotkey(rawHotkey) ?? '',
  };
}

export function parseGameModeSettings(value: unknown, legacyOffice?: unknown): GameModeSettings {
  if (value === undefined) {
    let legacyEnabled = true;
    let legacyAutoDetect = true;
    let legacyDetectMode: GameModeSettings['detectMode'] = 'whitelist';
    if (legacyOffice && typeof legacyOffice === 'object' && !Array.isArray(legacyOffice)) {
      const legacy = legacyOffice as Record<string, unknown>;
      if (typeof legacy.enabled === 'boolean') legacyEnabled = legacy.enabled;
      if (typeof legacy.autoDetect === 'boolean') legacyAutoDetect = legacy.autoDetect;
      // 任何全屏已废弃，旧设置统一回到游戏进程识别。
      legacyDetectMode = 'whitelist';
    }
    return {
      enabled: legacyEnabled && legacyAutoDetect,
      detectMode: legacyDetectMode,
      features: { ...DEFAULT_GAME_FEATURES },
    };
  }
  const obj = record(value, 'gameMode');
  const expected = new Set(['enabled', 'detectMode', 'features']);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown gameMode field: ${key}`);
  const enabled = obj.enabled === undefined ? true : obj.enabled;
  if (typeof enabled !== 'boolean') throw new TypeError('Invalid gameMode field: enabled');
  const rawDetectMode = obj.detectMode === undefined ? 'whitelist' : obj.detectMode;
  if (rawDetectMode !== 'whitelist' && rawDetectMode !== 'anyFullscreen') {
    throw new TypeError('Invalid gameMode field: detectMode');
  }
  const detectMode: GameModeSettings['detectMode'] = 'whitelist';
  const features: GameModeFeatureSettings = { ...DEFAULT_GAME_FEATURES };
  if (obj.features !== undefined) {
    const raw = record(obj.features, 'gameMode.features');
    const allowed = new Set<string>(GAME_FEATURE_KEYS);
    for (const key of Object.keys(raw)) if (!allowed.has(key)) throw new TypeError(`Unknown gameMode feature: ${key}`);
    for (const key of GAME_FEATURE_KEYS) {
      const item = raw[key] === undefined ? true : raw[key];
      if (typeof item !== 'boolean') throw new TypeError(`Invalid gameMode feature: ${key}`);
      features[key] = item;
    }
  }
  // 截图是 OCR 与取色的前提：截图关闭时两者强制关闭，旧配置同样自动修正。
  if (!features.screenshot) {
    features.ocr = false;
    features.colorPick = false;
  }
  return { enabled, detectMode, features };
}

const DEFAULT_DOUBAO_MONITOR: DoubaoMonitorSettings = { enabled: true };

export function parseDoubaoMonitorSettings(value: unknown): DoubaoMonitorSettings {
  if (value === undefined) return { ...DEFAULT_DOUBAO_MONITOR };
  const obj = record(value, 'doubaoMonitor');
  const expected = new Set(['enabled']);
  for (const key of Object.keys(obj)) if (!expected.has(key)) throw new TypeError(`Unknown doubaoMonitor field: ${key}`);
  const enabled = obj.enabled === undefined ? true : obj.enabled;
  if (typeof enabled !== 'boolean') throw new TypeError('Invalid doubaoMonitor field: enabled');
  return { enabled };
}

export function parsePersistedStats(value: unknown): PersistedStats {
  const obj = record(value, 'stats');
  const finite = (key: keyof PersistedStats, min: number, max = Number.MAX_SAFE_INTEGER) => {
    const item = obj[key];
    if (typeof item !== 'number' || !Number.isFinite(item) || item < min || item > max) throw new TypeError(`Invalid stats field: ${key}`);
    return item;
  };
  const lastInteractionDate = obj.lastInteractionDate;
  if (typeof lastInteractionDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lastInteractionDate)) {
    throw new TypeError('Invalid stats field: lastInteractionDate');
  }
  const todayInteractions = finite('todayInteractions', 0);
  if (!Number.isInteger(todayInteractions)) throw new TypeError('Invalid stats field: todayInteractions');
  return {
    affection: finite('affection', 0, 300),
    mood: finite('mood', 0, 100),
    todayInteractions,
    totalCompanionMs: finite('totalCompanionMs', 0),
    lastInteractionDate,
  };
}

export function parseReminders(value: unknown): Reminder[] {
  if (!Array.isArray(value)) throw new TypeError('Invalid reminders');
  return value.map((item) => {
    const obj = record(item, 'reminder');
    if (typeof obj.id !== 'string' || obj.id.length < 1 || obj.id.length > 100) throw new TypeError('Invalid reminder id');
    if (typeof obj.text !== 'string' || obj.text.trim().length < 1 || obj.text.length > 500) throw new TypeError('Invalid reminder text');
    if (typeof obj.dueAt !== 'string' || !Number.isFinite(Date.parse(obj.dueAt))) throw new TypeError('Invalid reminder dueAt');
    if (typeof obj.createdAt !== 'string' || !Number.isFinite(Date.parse(obj.createdAt))) throw new TypeError('Invalid reminder createdAt');
    return { id: obj.id, text: obj.text, dueAt: obj.dueAt, createdAt: obj.createdAt };
  });
}

export function nextReminderDelay(dueAt: string, now = Date.now()): number {
  return Math.min(MAX_TIMER_DELAY_MS, Math.max(0, Date.parse(dueAt) - now));
}
