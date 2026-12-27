// 手机端 ↔ 桌面端同步协议（v1）：所有类型与命令校验都在这里，主进程 / preload / 测试共用。
// 设计口径：电脑端是唯一权威端，手机发命令、收快照；规则只在电脑端执行一份。
import type {
  AlarmInput, AlarmSoundConfig, AlarmsSnapshot, Anniversary, AnniversaryInput, CompanionSnapshot,
  EquipmentSnapshot, InteractionSpec, InventorySnapshot, PetNotice, PetProfile, PetStats, Reminder, ReminderCard,
  SlotRef, SurvivalSnapshot,
} from './contracts';
import type { ClipboardEntry, EfficiencyCategory, EfficiencyItem, EfficiencyItemInput } from './efficiency';
import { isEfficiencyCategory } from './efficiency';
import type { McMonitorEntry, McMonitorRuleInput } from './mc-monitor';
import { parseMcMonitorRuleInputs } from './mc-monitor';
import { PET_ACTION_IDS, type PetActionId } from './pet-actions';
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

/** 桌面端「动作」菜单里的 32 个动作 id（与 shared/pet-actions.ts / model3d STATES 一一对应）。 */
export const SYNC_PET_ACTION_IDS: readonly PetActionId[] = PET_ACTION_IDS;
export type SyncPetActionId = PetActionId;

/** 手机端「动作」菜单条目（从桌面 PET_ACTION_SPECS 导出，手机端不写死）。 */
export interface SyncPetActionSpec {
  id: SyncPetActionId;
  label: string;
  group: string;
  durationMs: number;
}

/** 桌面端当前模式（默认 / 办公 / 游戏），手机端据此渲染模式开关与办公只留头形态。 */
export interface SyncOfficeState {
  mode: 'default' | 'office' | 'game';
  active: boolean;
}

/**
 * 桌面端史蒂夫当前动作（手机端 3D 渲染器实时镜像播放同名动画）。
 * v2.1.14 起扩展到：待机/短状态 7 种 + drink + 19 个表情动作；
 * v2.1.29 起动作菜单扩到 32 个，并新增点击随机反馈 click_hop / click_nod（眨眼与待机小动作不同步）。
 * durationMs 为 0/缺省表示循环播放直到下一次上报；桌面端其他状态上报时按 idle 处理。
 */
export const SYNC_MIRRORED_PET_STATES = [
  'idle', 'eat', 'happy', 'mine', 'notify', 'peek', 'place', 'drink', 'click_hop', 'click_nod', ...SYNC_PET_ACTION_IDS,
] as const;
export type SyncMirroredPetState = typeof SYNC_MIRRORED_PET_STATES[number];

export function isMirroredPetState(value: unknown): value is SyncMirroredPetState {
  return typeof value === 'string' && (SYNC_MIRRORED_PET_STATES as readonly string[]).includes(value);
}

export interface SyncPetLiveState {
  stateId: SyncMirroredPetState;
  /** 一次性/定长动作的总时长（ms）；缺省或 0 表示循环动作。 */
  durationMs?: number;
  /** 动作期间临时举在手里的物品（如吃苹果时的 apple、挖矿时的钻石镐），手机端渲染器用它当手持物。 */
  itemId?: string;
  updatedAt: number;
}

/** 同步给手机端的存档监控状态（与桌面面板同一份数据，含可编辑候选与静音列表）。 */
export interface SyncMcMonitorState {
  enabled: boolean;
  listening: boolean;
  connected: boolean;
  world: string;
  player: string;
  lastSnapshotAt: string | null;
  repeatMinutes: number;
  monitors: McMonitorEntry[];
  mutedIds: string[];
  error?: string;
}

/** 同步给手机端的效率模块条目（剪贴板仍走 clipboard 字段，避免快照重复）。 */
export interface SyncEfficiencyState {
  items: EfficiencyItem[];
}

/** 手机端允许新增/编辑/删除的快捷入口分类（MC 指令、MC 目录、快捷启动不在手机端改）。 */
export const SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES: readonly EfficiencyCategory[] = ['file', 'folder', 'web'];

/** 同步快照的业务内容（rev / generatedAt / protocol 由 SyncHub 统一补充）。 */
export interface SyncSnapshotData {
  serverName: string;
  serverVersion: string;
  /** 电脑端每次启动随机生成；手机端据此判断是否发生过电脑重启。 */
  serverBootId: string;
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
  /** 桌面端外部提醒消息（豆包工作监控、存档监控等），手机端据此弹同步通知。 */
  notices: PetNotice[];
  clipboard: ClipboardEntry[];
  /** 效率模块快捷入口与 MC 指令（手机端效率页使用）。 */
  efficiency: SyncEfficiencyState;
  interactions: InteractionSpec[];
  /** 桌面「动作」菜单全量条目（32 个动作，按 group 分组展示）。 */
  actions: SyncPetActionSpec[];
  /** 桌面当前模式（默认 / 办公 / 游戏）。 */
  office: SyncOfficeState;
  /** 存档监控（模组快照 + 开关/重复提醒/静音）。 */
  mcMonitor: SyncMcMonitorState;
}

export interface SyncSnapshot extends SyncSnapshotData {
  protocol: typeof SYNC_PROTOCOL_VERSION;
  rev: number;
  generatedAt: string;
}

export type SyncCardAction = 'complete' | 'snooze' | 'dismiss';

export type SyncCommand =
  | { op: 'interact'; id: string }
  | { op: 'pet-action'; id: string }
  | { op: 'office-mode'; active: boolean }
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
  | { op: 'clip-clear' }
  | { op: 'mc-monitor-config'; enabled?: boolean; repeatMinutes?: number }
  | { op: 'mc-monitor-rules'; id: string; rules: McMonitorRuleInput[] }
  | { op: 'mc-monitor-mute'; id: string; muted: boolean }
  | { op: 'eff-item-save'; id?: string; input: EfficiencyItemInput }
  | { op: 'eff-item-remove'; id: string }
  | { op: 'eff-item-open'; id: string }
  | { op: 'eff-command-copy'; id: string; values?: Record<string, string> };

export interface SyncCommandResult {
  ok: boolean;
  message?: string;
}

export type SyncClientMessage =
  | { type: 'cmd'; id: string; cmd: unknown }
  | { type: 'ping'; t?: number };

export type SyncServerMessage =
  | {
      type: 'welcome';
      protocol: typeof SYNC_PROTOCOL_VERSION;
      rev: number;
      snapshot: SyncSnapshot;
      /** 服务端合并稳定设备后返回的权威设备 ID；手机端应保存并在后续连接使用。 */
      deviceId?: string;
      /** 首次配对、重新扫码或旧版迁移时下发的长期设备密钥，仅本次 welcome 出现。 */
      deviceSecret?: string;
    }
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
    case 'pet-action': {
      const id = needString(value.id, 'pet action id', 40);
      if (!(SYNC_PET_ACTION_IDS as readonly string[]).includes(id)) throw new TypeError('Unknown pet action');
      return { op, id };
    }
    case 'office-mode':
      return { op, active: needBoolean(value.active, 'office active') };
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
    case 'mc-monitor-config': {
      const enabled = value.enabled === undefined ? undefined : needBoolean(value.enabled, 'monitor enabled');
      let repeatMinutes: number | undefined;
      if (value.repeatMinutes !== undefined) {
        if (typeof value.repeatMinutes !== 'number' || !Number.isInteger(value.repeatMinutes) || value.repeatMinutes < 0 || value.repeatMinutes > 1440) {
          throw new TypeError('Invalid monitor repeatMinutes');
        }
        repeatMinutes = value.repeatMinutes;
      }
      if (enabled === undefined && repeatMinutes === undefined) throw new TypeError('Empty monitor config');
      return {
        op,
        ...(enabled === undefined ? {} : { enabled }),
        ...(repeatMinutes === undefined ? {} : { repeatMinutes }),
      };
    }
    case 'mc-monitor-rules':
      return {
        op,
        id: needString(value.id, 'monitor id', 120),
        rules: parseMcMonitorRuleInputs(value.rules),
      };
    case 'mc-monitor-mute':
      return { op, id: needString(value.id, 'monitor id', 120), muted: needBoolean(value.muted, 'muted') };
    case 'eff-item-save': {
      if (!isRecord(value.input)) throw new TypeError('Invalid efficiency item');
      const input = value.input;
      const category = input.category;
      if (!isEfficiencyCategory(category) || !SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES.includes(category)) {
        throw new TypeError('手机端只能编辑文件与网页快捷入口');
      }
      if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 40) {
        throw new TypeError('快捷项名称需要 1–40 个字符');
      }
      if (typeof input.target !== 'string' || input.target.trim().length < 1 || input.target.length > 4096) {
        throw new TypeError('快捷项目标为空或过长');
      }
      if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 200)) {
        throw new TypeError('备注不能超过 200 个字符');
      }
      if (input.icon !== undefined && (typeof input.icon !== 'string' || input.icon.length > 180_000)) {
        throw new TypeError('自定义图标不合法或过大');
      }
      return {
        op,
        ...(value.id === undefined ? {} : { id: needString(value.id, 'efficiency item id', 80) }),
        input: {
          name: input.name,
          category,
          target: input.target,
          ...(typeof input.note === 'string' ? { note: input.note } : {}),
          ...(typeof input.icon === 'string' && input.icon ? { icon: input.icon } : {}),
        },
      };
    }
    case 'eff-item-remove':
    case 'eff-item-open':
      return { op, id: needString(value.id, 'efficiency item id', 80) };
    case 'eff-command-copy': {
      if (value.values === undefined) return { op, id: needString(value.id, 'efficiency item id', 80) };
      if (!isRecord(value.values)) throw new TypeError('Invalid command values');
      const values: Record<string, string> = {};
      let count = 0;
      for (const [key, raw] of Object.entries(value.values)) {
        count += 1;
        if (count > 32 || key.length < 1 || key.length > 24) throw new TypeError('Invalid command field name');
        if (typeof raw !== 'string' || raw.length > 200) throw new TypeError('字段值过长');
        values[key] = raw;
      }
      return { op, id: needString(value.id, 'efficiency item id', 80), values };
    }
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