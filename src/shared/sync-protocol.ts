// 手机端 ↔ 桌面端同步协议（v1）：所有类型与命令校验都在这里，主进程 / preload / 测试共用。
// 设计口径：电脑端是唯一权威端，手机发命令、收快照；规则只在电脑端执行一份。
import type {
  AlarmInput, AlarmSoundConfig, AlarmsSnapshot, Anniversary, AnniversaryInput, CompanionSnapshot,
  EquipmentSnapshot, InteractionSpec, InventorySnapshot, PetProfile, PetStats, Reminder, ReminderCard,
  SlotRef, SurvivalSnapshot,
} from './contracts';
import type { ClipboardEntry } from './efficiency';
import type { PetState } from './mc-catalog';

export const SYNC_PROTOCOL_VERSION = 1;
export const SYNC_DEFAULT_PORT = 39527;
export const SYNC_PORT_TRIES = 24;
/** WebSocket 单条消息上限：剪贴板固定片段最长 30k 字，留足余量。 */
export const SYNC_MAX_PAYLOAD = 4 * 1024 * 1024;
export const SYNC_MAX_CMD_ID = 100;
export const SYNC_DEVICE_NAME_MAX = 40;

/** 二维码里放的配对信息；hosts 是电脑候选局域网 IP，按优先级排列。 */
export interface SyncPairingPayload {
  v: 1;
  name: string;
  hosts: string[];
  port: number;
  token: string;
}

/** 手机端展示的宠物条目：在世界里（stored=false）或收回背包（stored=true）。 */
export interface SyncPetEntry {
  id: string;
  pet: PetState;
  stored: boolean;
}

/**
 * 桌面端史蒂夫当前动作（手机端拿它镜像播放同名动画）。
 * stateId 只会是手机端有帧的 7 种之一：idle / eat / happy / mine / notify / peek / place；
 * 桌面端其他状态（走路、坐、拖拽、睡觉、表情动作…）上报时按 idle 处理，手机端统一回落待机。
 */
export const SYNC_MIRRORED_PET_STATES = ['idle', 'eat', 'happy', 'mine', 'notify', 'peek', 'place'] as const;
export type SyncMirroredPetState = typeof SYNC_MIRRORED_PET_STATES[number];

export interface SyncPetLiveState {
  stateId: SyncMirroredPetState;
  updatedAt: number;
}

/** 同步快照的业务内容（rev / generatedAt / protocol 由 SyncHub 统一补充）。 */
export interface SyncSnapshotData {
  serverName: string;
  serverVersion: string;
  profile: PetProfile;
  stats: PetStats;
  pet: SyncPetLiveState;
  survival: SurvivalSnapshot | null;
  inventory: InventorySnapshot | null;
  equipment: EquipmentSnapshot | null;
  pets: SyncPetEntry[];
  companion: CompanionSnapshot | null;
  alarms: AlarmsSnapshot | null;
  anniversaries: Anniversary[];
  reminders: Reminder[];
  cards: ReminderCard[];
  clipboard: ClipboardEntry[];
  interactions: InteractionSpec[];
}

export interface SyncSnapshot extends SyncSnapshotData {
  protocol: typeof SYNC_PROTOCOL_VERSION;
  rev: number;
  generatedAt: string;
}

export type SyncCardAction = 'complete' | 'snooze' | 'dismiss';

export type SyncCommand =
  | { op: 'interact'; id: string }
  | { op: 'feed'; itemId?: string; slot?: SlotRef }
  | { op: 'drink'; itemId?: string; slot?: SlotRef }
  | { op: 'profile-update'; displayName: string; title?: string; personality?: string[] }
  | { op: 'inv-move'; from: SlotRef; to: SlotRef }
  | { op: 'inv-quick-move'; ref: SlotRef }
  | { op: 'inv-select'; index: number }
  | { op: 'inv-give'; itemId: string; count?: number }
  | { op: 'inv-drop'; ref: SlotRef; count?: number }
  | { op: 'inv-destroy'; ref: SlotRef; count?: number }
  | { op: 'pet-interact'; id: string; action: 'feed' | 'pet' | 'carry' | 'putdown'; itemId?: string }
  | { op: 'pet-sit'; id: string; sitting: boolean }
  | { op: 'pet-follow'; id: string; follow: boolean }
  | { op: 'pet-rename'; id: string; name: string }
  | { op: 'pet-store'; id: string }
  | { op: 'pet-release'; id: string }
  | { op: 'alarm-save'; input: AlarmInput; id?: string }
  | { op: 'alarm-remove'; id: string }
  | { op: 'alarm-toggle'; id: string; enabled: boolean }
  | { op: 'countdown-start'; durationMs: number; sound: AlarmSoundConfig }
  | { op: 'countdown-pause' }
  | { op: 'countdown-resume' }
  | { op: 'countdown-reset' }
  | { op: 'anniversary-add'; input: AnniversaryInput }
  | { op: 'anniversary-update'; id: string; input: AnniversaryInput }
  | { op: 'anniversary-remove'; id: string }
  | { op: 'reminder-add'; text: string; dueAt: string }
  | { op: 'reminder-remove'; id: string }
  | { op: 'card-action'; id: string; action: SyncCardAction; minutes?: number }
  | { op: 'focus-start'; minutes: number; mode?: 'focus' | 'break' }
  | { op: 'focus-cancel' }
  | { op: 'clip-add'; text: string }
  | { op: 'clip-pin'; id: string }
  | { op: 'clip-remove'; id: string }
  | { op: 'clip-clear' };

export interface SyncCommandResult {
  ok: boolean;
  message?: string;
}

export type SyncClientMessage =
  | { type: 'cmd'; id: string; cmd: unknown }
  | { type: 'ping'; t?: number };

export type SyncServerMessage =
  | { type: 'welcome'; protocol: typeof SYNC_PROTOCOL_VERSION; rev: number; snapshot: SyncSnapshot }
  | { type: 'snapshot'; rev: number; snapshot: SyncSnapshot }
  | { type: 'cmdResult'; id: string; ok: boolean; message?: string; rev?: number; snapshot?: SyncSnapshot }
  | { type: 'pong'; t?: number }
  | { type: 'error'; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function needString(value: unknown, name: string, maxLength = 200): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new TypeError(`Invalid ${name}`);
  }
  return value;
}

function optionalString(value: unknown, name: string, maxLength = 200): string | undefined {
  if (value === undefined) return undefined;
  return needString(value, name, maxLength);
}

function needBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new TypeError(`Invalid ${name}`);
  return value;
}

function optionalNumber(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new TypeError(`Invalid ${name}`);
  }
  return value;
}

function needNumber(value: unknown, name: string, min: number, max: number): number {
  const parsed = optionalNumber(value, name, min, max);
  if (parsed === undefined) throw new TypeError(`Invalid ${name}`);
  return parsed;
}

function parseSlotRef(value: unknown): SlotRef {
  if (!isRecord(value)) throw new TypeError('Invalid slot ref');
  const area = value.area;
  const index = value.index;
  if (area !== 'main' && area !== 'armor' && area !== 'offhand') throw new TypeError('Invalid slot area');
  if (typeof index !== 'number' || !Number.isInteger(index)) throw new TypeError('Invalid slot index');
  if (area === 'main' && (index < 0 || index > 35)) throw new TypeError('Invalid slot index');
  if (area === 'armor' && (index < 0 || index > 3)) throw new TypeError('Invalid slot index');
  if (area === 'offhand' && index !== 0) throw new TypeError('Invalid slot index');
  return { area, index };
}

/** 把手机发来的未知 JSON 收敛成合法命令；不合法直接抛 TypeError（由调用方转成 ok:false）。 */
export function parseSyncCommand(value: unknown): SyncCommand {
  if (!isRecord(value)) throw new TypeError('Invalid sync command');
  const op = value.op;
  switch (op) {
    case 'interact':
      return { op, id: needString(value.id, 'interaction id', 80) };
    case 'feed':
    case 'drink': {
      const itemId = optionalString(value.itemId, 'item id', 120);
      return {
        op,
        ...(itemId === undefined ? {} : { itemId }),
        ...(value.slot === undefined ? {} : { slot: parseSlotRef(value.slot) }),
      };
    }
    case 'profile-update': {
      const displayName = needString(value.displayName, 'displayName', 32);
      if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 48)) throw new TypeError('Invalid title');
      if (value.personality !== undefined) {
        if (!Array.isArray(value.personality) || value.personality.length > 16
          || value.personality.some((entry: unknown) => typeof entry !== 'string' || entry.length > 40)) {
          throw new TypeError('Invalid personality');
        }
      }
      return {
        op,
        displayName,
        ...(typeof value.title === 'string' ? { title: value.title } : {}),
        ...(Array.isArray(value.personality) ? { personality: value.personality as string[] } : {}),
      };
    }
    case 'inv-move':
      return { op, from: parseSlotRef(value.from), to: parseSlotRef(value.to) };
    case 'inv-quick-move':
      return { op, ref: parseSlotRef(value.ref) };
    case 'inv-select':
      return { op, index: needNumber(value.index, 'hotbar index', 0, 8) };
    case 'inv-give':
      return {
        op,
        itemId: needString(value.itemId, 'item id', 120),
        ...(value.count === undefined ? {} : { count: needNumber(value.count, 'item count', 1, 64) }),
      };
    case 'inv-drop':
    case 'inv-destroy':
      return {
        op,
        ref: parseSlotRef(value.ref),
        ...(value.count === undefined ? {} : { count: needNumber(value.count, 'item count', 1, 64) }),
      };
    case 'pet-interact': {
      const action = value.action;
      if (action !== 'feed' && action !== 'pet' && action !== 'carry' && action !== 'putdown') {
        throw new TypeError('Invalid pet action');
      }
      const itemId = optionalString(value.itemId, 'item id', 120);
      return { op, id: needString(value.id, 'pet id', 120), action, ...(itemId === undefined ? {} : { itemId }) };
    }
    case 'pet-sit':
      return { op, id: needString(value.id, 'pet id', 120), sitting: needBoolean(value.sitting, 'sitting') };
    case 'pet-follow':
      return { op, id: needString(value.id, 'pet id', 120), follow: needBoolean(value.follow, 'follow') };
    case 'pet-rename':
      if (typeof value.name !== 'string' || value.name.length > 32) throw new TypeError('Invalid pet name');
      return { op, id: needString(value.id, 'pet id', 120), name: value.name };
    case 'pet-store':
    case 'pet-release':
      return { op, id: needString(value.id, 'pet id', 120) };
    case 'alarm-save': {
      if (!isRecord(value.input)) throw new TypeError('Invalid alarm input');
      return {
        op,
        input: value.input as unknown as AlarmInput,
        ...(value.id === undefined ? {} : { id: needString(value.id, 'alarm id', 100) }),
      };
    }
    case 'alarm-remove':
      return { op, id: needString(value.id, 'alarm id', 100) };
    case 'alarm-toggle':
      return { op, id: needString(value.id, 'alarm id', 100), enabled: needBoolean(value.enabled, 'enabled') };
    case 'countdown-start': {
      if (!isRecord(value.sound)) throw new TypeError('Invalid countdown sound');
      return {
        op,
        durationMs: needNumber(value.durationMs, 'countdown duration', 1000, 24 * 60 * 60_000),
        sound: value.sound as unknown as AlarmSoundConfig,
      };
    }
    case 'countdown-pause':
    case 'countdown-resume':
    case 'countdown-reset':
    case 'focus-cancel':
    case 'clip-clear':
      return { op };
    case 'anniversary-add':
      if (!isRecord(value.input)) throw new TypeError('Invalid anniversary input');
      return { op, input: value.input as unknown as AnniversaryInput };
    case 'anniversary-update':
      if (!isRecord(value.input)) throw new TypeError('Invalid anniversary input');
      return { op, id: needString(value.id, 'anniversary id', 100), input: value.input as unknown as AnniversaryInput };
    case 'anniversary-remove':
      return { op, id: needString(value.id, 'anniversary id', 100) };
    case 'reminder-add':
      return {
        op,
        text: needString(value.text, 'reminder text', 200),
        dueAt: needString(value.dueAt, 'reminder due time', 60),
      };
    case 'reminder-remove':
      return { op, id: needString(value.id, 'reminder id', 100) };
    case 'card-action': {
      const action = value.action;
      if (action !== 'complete' && action !== 'snooze' && action !== 'dismiss') throw new TypeError('Invalid card action');
      const minutes = action === 'snooze' ? needNumber(value.minutes, 'snooze minutes', 1, 720) : undefined;
      return {
        op,
        id: needString(value.id, 'card id', 100),
        action,
        ...(minutes === undefined ? {} : { minutes }),
      };
    }
    case 'focus-start': {
      const minutes = needNumber(value.minutes, 'focus minutes', 1, 120);
      const mode = value.mode;
      if (mode !== undefined && mode !== 'focus' && mode !== 'break') throw new TypeError('Invalid focus mode');
      return { op, minutes, ...(mode === undefined ? {} : { mode }) };
    }
    case 'clip-add':
      return { op, text: needString(value.text, 'clipboard text', 30_000) };
    case 'clip-pin':
    case 'clip-remove':
      return { op, id: needString(value.id, 'clipboard id', 80) };
    default:
      throw new TypeError('Unknown sync command');
  }
}

export function isSyncCommand(value: unknown): value is SyncCommand {
  try {
    parseSyncCommand(value);
    return true;
  } catch {
    return false;
  }
}