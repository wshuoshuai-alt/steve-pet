import type {
  EquipmentSnapshot, InventorySnapshot, ItemStack, SurvivalSnapshot, WorldEvent, WorldSnapshot,
} from './mc-catalog';

export type { EquipmentSnapshot, InventorySnapshot, ItemStack, SurvivalSnapshot, WorldEvent, WorldSelection, WorldSnapshot } from './mc-catalog';

export interface PetSpec {
  schemaVersion: number;
  app: { name: string; appId: string; version: string; language: string };
  targets: { windows: { enabled: boolean; arch: string }; macos: { enabled: boolean; arch: string } };
  character: {
    inputType: string;
    coreAsset: string;
    displayName: string;
    archetype: string;
    personality: string[];
    preserveTraits: string[];
    style: string;
    mirrorSafe: boolean;
  };
  assetPipeline: {
    backgroundMode: string;
    segmentationBackend: string;
    subjectKind: string;
    generationBackground: string;
    backgroundTolerance: number;
    edgeFeather: number;
    safeMargin: number;
    targetOccupancy: number;
  };
  experience: {
    theme: { primary: string; accent: string; background: string; surface: string; text: string; muted: string; cornerRadius: number };
    petSizing: { baseWindowPx: number; defaultScale: number };
    interactions: InteractionSpec[];
  };
  motion: {
    breathing: { enabled: boolean; periodMs: number; scaleX: number; scaleY: number };
    squashStretch: { enabled: boolean; durationMs: number; intensity: number };
    idleIntervalMs: { min: number; max: number };
  };
  features: {
    transparentWindow: boolean;
    drag: boolean;
    tray: boolean;
    edgeSnap: boolean;
    reminders: boolean;
    interactions: boolean;
    relationship: boolean;
    filePocket: boolean;
    dashboard: boolean;
    typingReaction: boolean;
    autonomousMovement: boolean;
  };
  states: PetState[];
  storage: { userData: string; filePocket: string };
  build: {
    windows: { arch: string; installer: string; portable: string };
    macos: { arch: string; diskImage: string; portable: string };
    timeoutMinutes: number;
    unsigned: boolean;
  };
}

export interface InteractionSpec {
  id: string;
  emoji: string;
  label: string;
  stateId: string;
  durationMs: number;
  affectionGain: number;
  feedback: string[];
}

export interface PetState {
  id: string;
  triggers: string[];
  frames: string[];
  frameDurationMs: number;
  loop: boolean;
  priority: number;
  interrupt: string;
  cooldownMs: number;
  direction: string;
  anchor: { x: number; y: number };
  mirrorSafe: boolean;
}

export interface PetStats {
  affection: number;
  mood: number;
  todayInteractions: number;
  companionMinutes: number;
  lastInteractionDate: string;
}

export interface Settings {
  edgeSnap: boolean;
  alwaysOnTop: boolean;
  typingReaction: boolean;
  clickThrough: boolean;
  petScale: number;
  precisionPlacement: boolean;
  showPlacementGrid: boolean;
}

export interface WorldClickResult extends ActionResult {
  selected?: { col: number; row: number };
}

/**
 * 桌面层遮罩：这些"别的软件窗口"的矩形在屏幕坐标里盖住了桌面，
 * 世界层要把桌面层（方块、掉落物、默认置底的猫狗）在这些区域裁掉。
 */
export interface DesktopMaskPayload {
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  /** 窗口桥是否可用；不可用时世界层不做裁切，也不做坐窗口。 */
  available: boolean;
}

export interface Reminder {
  id: string;
  text: string;
  dueAt: string;
  createdAt: string;
}

export interface PetProfile {
  displayName: string;
  title: string;
  personality: string[];
}

export type NoticeKind = 'task-done' | 'progress' | 'wait-reply' | 'need-auth' | 'focus';

export interface PetNotice {
  id: string;
  kind: NoticeKind;
  text: string;
  percent?: number;
  createdAt: string;
}

/** 提醒卡：提醒窗里一张可操作的卡片（自定义提醒 / 专注 / 成就 / 任务共用）。 */
export type CardKind = 'custom' | 'focus' | 'break' | 'achievement' | 'task';
export type CardStatus = 'pending' | 'snoozed' | 'done' | 'dismissed';
export type CardActionId = 'complete' | 'snooze' | 'dismiss' | 'break5' | 'nextRound';

export interface ReminderCard {
  id: string;
  kind: CardKind;
  title: string;
  body: string;
  /** 该卡出现的时间；到点前不显示。 */
  dueAt: string;
  createdAt: string;
  status: CardStatus;
  /** 0 = 低（成就/自定义），1 = 中（专注/任务），2 = 高（外部信号）。 */
  priority: 0 | 1 | 2;
  percent?: number;
  snoozeUntil?: string;
  snoozeCount?: number;
  sourceId?: string;
  /** 专注卡用：这一轮的分钟数，供「再来一轮」复用。 */
  minutes?: number;
  actions: CardActionId[];
}

export interface ReminderPrefs {
  quietHours: { enabled: boolean; start: string; end: string };
  snoozePresets: number[];
  focusPresets: number[];
  taskLeadMinutes: number;
  maxCardsOnScreen: number;
  dedupeWindowMinutes: number;
  silentWhenFullscreen: boolean;
}

export type PetActionId =
  | 'wave'
  | 'sit'
  | 'heavy_punch'
  | 'no'
  | 'yes'
  | 'cheer'
  | 'clap'
  | 'think'
  | 'point'
  | 'shrug'
  | 'headbang'
  | 'weep'
  | 'facepalm'
  | 'dab'
  | 'tpose'
  | 'dance'
  | 'zombie'
  | 'exorcist'
  | 'jet';

export type CompanionTaskCategory = '生存' | '建造' | '探索' | '生活';

export interface CompanionFocus {
  active: boolean;
  mode: 'focus' | 'break';
  minutes: number;
  startedAt: number;
  endsAt: number;
  completedCount: number;
  streak: number;
  lastCompletedDate: string;
}

export interface CompanionSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface CompanionTask {
  id: string;
  title: string;
  category: CompanionTaskCategory;
  done: boolean;
  createdAt: string;
  completedAt?: string;
  /** 子任务：完成度按「已完成子任务 / 全部子任务」计算。 */
  subtasks?: CompanionSubtask[];
  /** 截止时间（ISO）；有它才会产生到期提醒。 */
  dueAt?: string;
  priority?: 'low' | 'normal' | 'high';
  note?: string;
  /** 已弹过的提醒里程碑（'lead' / 'due' / 逾期日期），避免重复轰炸。 */
  remindedAt?: string[];
}

export interface CompanionAchievement {
  id: string;
  title: string;
  desc: string;
  unlockedAt?: string;
}

export interface CompanionSnapshot {
  focus: CompanionFocus;
  tasks: CompanionTask[];
  achievements: CompanionAchievement[];
  stats: {
    tasksDone: number;
    tasksTotal: number;
    achievementsUnlocked: number;
  };
}

export interface WorldMenuItem {
  id: string;
  label: string;
  enabled?: boolean;
  hint?: string;
  danger?: boolean;
  children?: WorldMenuItem[];
}

export interface WorldMenuPayload {
  source: 'pet' | 'world';
  title: string;
  x: number;
  y: number;
  items: WorldMenuItem[];
}

export interface StateActivity {
  kind: string;
  stateId?: string;
  visual?: string;
  /** 吃东西/喝药/放方块时临时拿在手上的原版物品 id */
  visualItem?: string;
  durationMs?: number;
  feedback?: string;
}

export type PetReactionKind = 'hurt' | 'die' | 'respawn' | 'sleep' | 'wake' | 'drink' | 'eat' | 'ignite' | 'explosion';

export interface PetReaction {
  kind: PetReactionKind;
  source?: string;
  amount?: number;
}

/** 狼/猫互动：主进程只发一次事件，pet 窗口负责编排史蒂夫与前景宠物的双端动作。 */
export type PetInteractionAction = 'feed' | 'pet' | 'carry' | 'putdown';

export interface PetInteractionEvent {
  id: string;
  species: 'wolf' | 'cat';
  action: PetInteractionAction;
  durationMs: number;
  itemId?: string;
  tamed?: boolean;
  feedback?: string;
  /** 宠物在世界层的真实相对位置：前景层据此决定站哪一侧、用哪只手、朝哪边。 */
  placement?: {
    side: number;
    offsetPx: number;
    facing: 1 | -1;
    sitting: boolean;
  };
}

export interface ActionResult {
  ok: boolean;
  message: string;
  snapshot?: InventorySnapshot;
  survival?: SurvivalSnapshot;
}

export interface RuntimeReadyReport {
  status: string;
  stateId: string;
  frame: string;
  assetCount: number;
  expectedAssetCount: number;
  naturalWidth: number;
  naturalHeight: number;
  petVisible: boolean;
  ipcReady: boolean;
  renderers?: { pet: boolean; dashboard: boolean; reminder: boolean; world: boolean };
}

export interface RuntimeFailureReport { message: string }
export interface InteractionResult { interaction: InteractionSpec; feedback: string; stats: PetStats }
export interface TypingStatus { enabled: boolean; reason: string }

export type RendererRole = 'pet' | 'reminder' | 'dashboard' | 'world';
export type InventoryArea = 'main' | 'armor' | 'offhand';
export interface SlotRef { area: InventoryArea; index: number }
export interface CursorDrop { stack: ItemStack | null; snapshot: InventorySnapshot }
export interface ItemDropResult {
  ok: boolean;
  dropped: number;
  remaining: ItemStack | null;
  message: string;
  snapshot: InventorySnapshot;
}
export interface ItemDestroyResult {
  ok: boolean;
  destroyed: number;
  remaining: ItemStack | null;
  message: string;
  snapshot: InventorySnapshot;
}

export interface PetAPI {
  profile: {
    get: () => Promise<PetProfile>;
    update: (input: { displayName: string; title?: string; personality?: string[] }) => Promise<PetProfile>;
  };
  settings: {
    get: () => Promise<Settings>;
    update: (patch: Partial<Settings>) => Promise<Settings>;
  };
  system: {
    getAutoLaunch: () => Promise<boolean>;
    setAutoLaunch: (enabled: boolean) => Promise<boolean>;
  };
  reminders: {
    list: () => Promise<Reminder[]>;
    save: (input: { text: string; dueAt: string }) => Promise<Reminder>;
    remove: (id: string) => Promise<boolean>;
  };
  notices: {
    pending: () => Promise<PetNotice[]>;
    ack: (id: string) => Promise<boolean>;
  };
  cards: {
    list: () => Promise<ReminderCard[]>;
    complete: (id: string) => Promise<boolean>;
    snooze: (id: string, minutes: number) => Promise<boolean>;
    dismiss: (id: string) => Promise<boolean>;
  };
  prefs: {
    get: () => Promise<ReminderPrefs>;
    update: (patch: Partial<ReminderPrefs>) => Promise<ReminderPrefs>;
  };
  interactions: {
    list: () => Promise<InteractionSpec[]>;
    trigger: (id: string) => Promise<InteractionResult>;
    stats: () => Promise<PetStats>;
  };
  survival: {
    get: () => Promise<SurvivalSnapshot>;
  };
  inventory: {
    get: () => Promise<InventorySnapshot>;
    equipment: () => Promise<EquipmentSnapshot>;
    creative: () => Promise<ItemStack[] | unknown>;
    take: (ref: SlotRef) => Promise<CursorDrop>;
    put: (ref: SlotRef, stack: ItemStack) => Promise<{ remaining: ItemStack | null; snapshot: InventorySnapshot }>;
    quickMove: (ref: SlotRef) => Promise<InventorySnapshot>;
    select: (index: number) => Promise<InventorySnapshot>;
    give: (id: string, count?: number) => Promise<InventorySnapshot>;
    dropCursor: (stack: ItemStack, count?: number) => Promise<ItemDropResult>;
    dropSlot: (ref: SlotRef, count?: number) => Promise<ItemDropResult>;
    destroyCursor: (stack: ItemStack, count?: number) => Promise<ItemDestroyResult>;
    destroySlot: (ref: SlotRef, count?: number) => Promise<ItemDestroyResult>;
  };
  actions: {
    feed: (itemId: string, slot?: SlotRef) => Promise<ActionResult>;
    drink: (itemId: string, slot?: SlotRef) => Promise<ActionResult>;
    placeBlock: (blockId?: string) => Promise<ActionResult>;
    placeTnt: () => Promise<ActionResult>;
    sleep: () => Promise<ActionResult>;
    wake: () => Promise<ActionResult>;
    useBucket: (fluid: 'water' | 'lava' | 'empty') => Promise<ActionResult>;
  };
  world: {
    get: () => Promise<WorldSnapshot>;
    hover: (id: string | null) => Promise<void>;
    contextMenu: (id: string, x?: number, y?: number) => Promise<void>;
    menuSelect: (id: string) => Promise<void>;
    menuClose: () => Promise<void>;
    pickup: (id: string) => Promise<ActionResult>;
    state: () => Promise<WorldSnapshot>;
    selectCell: (col: number, row: number) => Promise<WorldSnapshot>;
    clearSelection: () => Promise<WorldSnapshot>;
    placeBlock: (blockId: string | undefined, cell?: { col: number; row: number }) => Promise<WorldClickResult>;
    placeTnt: (cell?: { col: number; row: number }) => Promise<WorldClickResult>;
    placeBed: (cell?: { col: number; row: number }) => Promise<WorldClickResult>;
    hoe: (id: string) => Promise<ActionResult>;
    plant: (id: string, seedItemId: string) => Promise<ActionResult>;
    harvest: (id: string) => Promise<ActionResult>;
    boneMeal: (id: string) => Promise<ActionResult>;
    work: (id: string) => Promise<ActionResult>;
    stopWork: () => Promise<ActionResult>;
    moveObject: (id: string, cell: { col: number; row: number }) => Promise<ActionResult>;
    deleteObject: (id: string) => Promise<ActionResult>;
    /** 宠物：生成 / 喂食 / 坐下站起。 */
    spawnPet: (species: 'wolf' | 'cat', cell?: { col: number; row: number }) => Promise<ActionResult>;
    feedPet: (id: string, itemId: string) => Promise<ActionResult>;
    sitPet: (id: string, sitting: boolean) => Promise<ActionResult>;
    /** 跟随开关：开=站立时跟着史蒂夫；关=站立时在附近自己游荡。坐姿不受影响。 */
    followPet: (id: string, follow: boolean) => Promise<ActionResult>;
    /** 逐只切换猫狗所在层级：桌面层（被窗口盖住）/ 置顶层（浮在窗口上）。 */
    setPetLayer: (id: string, layer: 'desktop' | 'top') => Promise<ActionResult>;
    /** 狼/猫互动：喂食 / 摸头 / 抱起 / 放下。 */
    petInteract: (id: string, action: PetInteractionAction, itemId?: string) => Promise<ActionResult>;
    /** 诊断用：当前桌面遮罩（别的窗口占住的位置）与窗口桥是否可用。 */
    maskSnapshot: () => Promise<DesktopMaskPayload>;
  };
  files: {
    getPathForFile: (file: File) => string;
    put: (paths: string[]) => Promise<{ copied: string[]; failed: Array<{ source: string; reason: string }> }>;
    openPocket: () => Promise<void>;
  };
  companion: {
    get: () => Promise<CompanionSnapshot>;
    startFocus: (minutes: number, mode?: CompanionFocus['mode']) => Promise<CompanionSnapshot>;
    cancelFocus: () => Promise<CompanionSnapshot>;
    startBreak: () => Promise<CompanionSnapshot>;
    addTask: (title: string, category: CompanionTaskCategory, meta?: { dueAt?: string; priority?: 'low' | 'normal' | 'high'; note?: string }) => Promise<CompanionSnapshot>;
    toggleTask: (id: string) => Promise<CompanionSnapshot>;
    removeTask: (id: string) => Promise<CompanionSnapshot>;
    addSubtask: (taskId: string, title: string) => Promise<CompanionSnapshot>;
    toggleSubtask: (taskId: string, subtaskId: string) => Promise<CompanionSnapshot>;
    removeSubtask: (taskId: string, subtaskId: string) => Promise<CompanionSnapshot>;
  };
  window: {
    beginDrag: () => Promise<void>;
    updateDrag: () => Promise<void>;
    endDrag: () => Promise<void>;
    dashboardDragBegin: () => Promise<void>;
    dashboardDragUpdate: () => Promise<void>;
    dashboardDragEnd: () => Promise<void>;
    showContextMenu: (x?: number, y?: number) => Promise<void>;
    showReminder: () => Promise<void>;
    showDashboard: () => Promise<void>;
    hideReminder: () => Promise<void>;
    hideDashboard: () => Promise<void>;
    setDashboardHeight: (height: number) => Promise<void>;
    hidePet: () => Promise<void>;
  };
  runtime: {
    ready: (report: RuntimeReadyReport) => Promise<void>;
    fail: (report: RuntimeFailureReport) => Promise<void>;
  };
  events: {
    onStateActivity: (listener: (activity: StateActivity) => void) => () => void;
    onReminder: (listener: (reminder: Reminder) => void) => () => void;
    onReminderCompose: (listener: () => void) => () => void;
    onNotice: (listener: (notice: PetNotice) => void) => () => void;
    onNoticeCleared: (listener: () => void) => () => void;
    /** 提醒卡队列变化（自定义提醒 / 专注卡）。 */
    onCards: (listener: (cards: ReminderCard[]) => void) => () => void;
    onStats: (listener: (stats: PetStats) => void) => () => void;
    onTypingStatus: (listener: (status: TypingStatus) => void) => () => void;
    onProfile: (listener: (profile: PetProfile) => void) => () => void;
    onSurvival: (listener: (snapshot: SurvivalSnapshot) => void) => () => void;
    onInventory: (listener: (snapshot: InventorySnapshot) => void) => () => void;
    onEquipment: (listener: (snapshot: EquipmentSnapshot) => void) => () => void;
    onWorld: (listener: (snapshot: WorldSnapshot) => void) => () => void;
    onWorldEvent: (listener: (event: WorldEvent) => void) => () => void;
    onWorldMenu: (listener: (menu: WorldMenuPayload) => void) => () => void;
    onWorldMenuClose: (listener: () => void) => () => void;
    /** 鼠标穿透开关（和史蒂夫窗口同一份设置）：世界层据此停止响应鼠标。 */
    onClickThrough: (listener: (clickThrough: boolean) => void) => () => void;
    onCompanion: (listener: (snapshot: CompanionSnapshot) => void) => () => void;
    onCompanionFocusDue: (listener: (data: { mode: CompanionFocus['mode']; minutes: number; completedCount: number; streak: number }) => void) => () => void;
    onReaction: (listener: (reaction: PetReaction) => void) => () => void;
    onPetInteraction: (listener: (event: PetInteractionEvent) => void) => () => void;
    /** 别的软件窗口盖住了桌面的矩形；世界层据此裁掉桌面层物体。 */
    onDesktopMask: (listener: (payload: DesktopMaskPayload) => void) => () => void;
  };
}

declare global {
  interface Window {
    petAPI?: PetAPI;
    __petE2E?: {
      snapshot: () => Promise<{
        tray: boolean;
        roles: Array<{ role: RendererRole; visible: boolean; destroyed: boolean }>;
        quitting: boolean;
      }>;
      quit: () => Promise<void>;
    };
  }
}

export function assertStringArray(value: unknown): asserts value is string[] {
  if (!Array.isArray(value)) throw new TypeError('Expected string array');
  for (const item of value) if (typeof item !== 'string') throw new TypeError('Expected string array');
}

export function assertInteractionId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length > 100) throw new TypeError('Invalid interaction id');
}

export function assertSettingsPatch(value: unknown): asserts value is Partial<Settings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid settings patch');
  const obj = value as Record<string, unknown>;
  const booleanKeys = new Set(['edgeSnap', 'alwaysOnTop', 'typingReaction', 'clickThrough', 'precisionPlacement', 'showPlacementGrid']);
  const allowedKeys = new Set([...booleanKeys, 'petScale']);
  for (const [key, item] of Object.entries(obj)) {
    if (!allowedKeys.has(key)) throw new TypeError(`Unknown settings field: ${key}`);
    if (booleanKeys.has(key) && typeof item !== 'boolean') throw new TypeError(`Invalid settings field: ${key}`);
    if (key === 'petScale' && (typeof item !== 'number' || !Number.isFinite(item) || ![0.65, 0.8, 1, 1.2].includes(item))) {
      throw new TypeError('Invalid settings field: petScale');
    }
  }
}

export function assertProfileInput(value: unknown): asserts value is { displayName: string; title?: string; personality?: string[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid profile input');
  const obj = value as Record<string, unknown>;
  if (typeof obj.displayName !== 'string') throw new TypeError('Invalid displayName');
  const name = obj.displayName.trim();
  if (name.length < 1 || name.length > 16) throw new TypeError('Display name must be 1-16 characters');
  if (obj.title !== undefined && (typeof obj.title !== 'string' || obj.title.trim().length > 24)) throw new TypeError('Invalid title');
  if (obj.personality !== undefined) {
    if (!Array.isArray(obj.personality) || obj.personality.length > 8) throw new TypeError('Invalid personality');
    for (const item of obj.personality) {
      if (typeof item !== 'string' || item.trim().length < 1 || item.trim().length > 12) throw new TypeError('Invalid personality item');
    }
  }
}

export function assertReminderInput(value: unknown): asserts value is { text: string; dueAt: string } {
  if (!value || typeof value !== 'object') throw new TypeError('Invalid reminder input');
  const obj = value as Record<string, unknown>;
  if (typeof obj.text !== 'string' || obj.text.length > 500) throw new TypeError('Invalid reminder text');
  if (typeof obj.dueAt !== 'string' || isNaN(Date.parse(obj.dueAt))) throw new TypeError('Invalid reminder dueAt');
}

export function assertRuntimeReadyReport(value: unknown): asserts value is RuntimeReadyReport {
  if (!value || typeof value !== 'object') throw new TypeError('Invalid runtime ready report');
  const obj = value as Record<string, unknown>;
  if (typeof obj.stateId !== 'string') throw new TypeError('Invalid stateId');
  if (typeof obj.frame !== 'string') throw new TypeError('Invalid frame');
  if (typeof obj.assetCount !== 'number') throw new TypeError('Invalid assetCount');
  if (typeof obj.naturalWidth !== 'number') throw new TypeError('Invalid naturalWidth');
  if (typeof obj.naturalHeight !== 'number') throw new TypeError('Invalid naturalHeight');
}

export function assertRuntimeFailureReport(value: unknown): asserts value is RuntimeFailureReport {
  if (!value || typeof value !== 'object') throw new TypeError('Invalid runtime failure report');
  if (typeof (value as Record<string, unknown>).message !== 'string') throw new TypeError('Invalid message');
}

export function assertSlotRef(value: unknown): asserts value is SlotRef {
  if (!value || typeof value !== 'object') throw new TypeError('Invalid slot reference');
  const ref = value as Record<string, unknown>;
  if (ref.area !== 'main' && ref.area !== 'armor' && ref.area !== 'offhand') throw new TypeError('Invalid slot area');
  if (typeof ref.index !== 'number' || !Number.isInteger(ref.index)) throw new TypeError('Invalid slot index');
}

export function assertItemStack(value: unknown): asserts value is ItemStack {
  if (!value || typeof value !== 'object') throw new TypeError('Invalid item stack');
  const stack = value as Record<string, unknown>;
  if (typeof stack.id !== 'string' || stack.id.length > 100) throw new TypeError('Invalid item id');
  if (typeof stack.count !== 'number' || !Number.isInteger(stack.count) || stack.count < 1 || stack.count > 64) throw new TypeError('Invalid item count');
}
