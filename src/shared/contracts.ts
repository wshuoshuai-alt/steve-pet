import type {
  CatVariant, EquipmentSnapshot, InventorySnapshot, ItemStack, SurvivalSnapshot, WorldEvent, WorldSnapshot,
} from './mc-catalog';
import type {
  BoostResult, CaptureFinish, CapturePayload, CaptureSaveRequest, CaptureSaveResult, CaptureStartResult,
  ClipboardEntry, EfficiencyAction, EfficiencyDockState, EfficiencyHotkeys, EfficiencyPaletteView,
  EfficiencyItem, EfficiencyItemInput, EfficiencyPickResult, EfficiencyRunResult, EfficiencySearchResult,
  EfficiencyState, HeavyProcess, MinecraftDirectory, OcrResult, SystemSnapshot,
  OrbRenderState,
} from './efficiency';
import { assertEfficiencyHotkeys, assertOrbFunctions } from './efficiency';
import type { McMonitorRuleInput, McMonitorSettings, McMonitorState } from './mc-monitor';
import type { PetActionId } from './pet-actions';

export type { PetActionId };

export type { McMonitorCandidate, McMonitorRuleInput, McMonitorRuleOp, McMonitorRuleSnapshot, McMonitorRuleType, McMonitorSettings, McMonitorState, McMonitorEntry, McSnapshotPayload } from './mc-monitor';

export type { EquipmentSnapshot, InventorySnapshot, ItemStack, StoredPet, SurvivalSnapshot, WorldEvent, WorldSnapshot, WorldSelection } from './mc-catalog';

export type AnniversaryCycleUnit = 'year' | 'quarter' | 'month' | 'week' | 'day';

export interface LunarDateParts {
  year: number;
  /** 1–12；闰月时 leap=true，不在这里用负数。 */
  month: number;
  day: number;
  leap?: boolean;
}

export interface AnniversaryInput {
  title: string;
  startDate: string;
  cycleUnit: AnniversaryCycleUnit;
  cycleEvery: number;
  note?: string;
  calendar?: 'solar' | 'lunar';
  lunar?: LunarDateParts;
}

export interface Anniversary {
  id: string;
  title: string;
  /** 起始日期（YYYY-MM-DD）；后续周期都从这里算。 */
  startDate: string;
  cycleUnit: AnniversaryCycleUnit;
  /** 每个周期跨几个单位，1–99。 */
  cycleEvery: number;
  note?: string;
  /** 日期类型：公历（默认）或农历（阴历）。 */
  calendar?: 'solar' | 'lunar';
  /** 农历原始日期；老数据没有这个字段时按公历处理。 */
  lunar?: LunarDateParts;
  /** 纪念照：userData 下 anniversary-photos/ 的相对文件名。 */
  photoFile?: string;
  /** 已提醒过的周期键（`id:YYYY-MM-DD`），同一周期只弹一次。 */
  lastRemindedKey?: string;
}

export type AlarmRepeat = 'once' | 'daily' | 'weekdays' | 'weekly' | 'yearly';
export type AlarmSoundPreset = 'iphone' | 'vivo' | 'custom';

export interface AlarmSoundConfig {
  preset: AlarmSoundPreset;
  /** preset=custom 时指向自定义铃声资产。 */
  customId?: string;
  /** 0–1。 */
  volume: number;
}

export interface AlarmSoundAsset {
  id: string;
  name: string;
  fileName: string;
  durationMs: number;
  createdAt: string;
}

export interface Alarm {
  id: string;
  label: string;
  /** 24 小时制 HH:MM。 */
  time: string;
  repeat: AlarmRepeat;
  /** 仅 once / yearly 用；公历日期或农历锚点日期。 */
  date?: string;
  calendar?: 'solar' | 'lunar';
  lunar?: LunarDateParts;
  /** 0=周日 … 6=周六；weekly 用第一个。 */
  weekdays?: number[];
  sound: AlarmSoundConfig;
  enabled: boolean;
  createdAt: string;
  lastFiredKey?: string;
}

export interface AlarmInput {
  label: string;
  time: string;
  repeat: AlarmRepeat;
  date?: string;
  calendar?: 'solar' | 'lunar';
  lunar?: LunarDateParts;
  weekdays?: number[];
  sound: AlarmSoundConfig;
}

export type CountdownStatus = 'idle' | 'running' | 'paused' | 'finished';

export interface CountdownState {
  durationMs: number;
  remainingMs: number;
  status: CountdownStatus;
  /** running 时才有。 */
  endsAt?: string;
  updatedAt: string;
  sound: AlarmSoundConfig;
}

export interface AlarmsSnapshot {
  alarms: Alarm[];
  sounds: AlarmSoundAsset[];
  countdown: CountdownState;
}

export interface CardAlarmSound {
  preset: AlarmSoundPreset;
  customUrl?: string;
  volume: number;
}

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
  /** 把史蒂夫从系统截图/录屏里排除；只作用于史蒂夫窗口本身，默认开。 */
  captureHide: boolean;
  petScale: number;
  precisionPlacement: boolean;
  showPlacementGrid: boolean;
  /** 搜索时是否启用拼音全拼；默认开启。 */
  pinyinFull: boolean;
  /** 搜索时是否启用拼音首字母；默认只开中文和全拼。 */
  pinyinInitials: boolean;
  /** 兼容旧版效率坞开关；v3 不再常驻显示，仅保留字段用于迁移。 */
  dockEnabled: boolean;
  /** 全屏程序位于最前时自动收起效率坞/悬浮球。 */
  dockAutoHideFullscreen: boolean;
  /** 鼠标悬停史蒂夫时显示功能球。 */
  orbEnabled: boolean;
  /** 1–8 个不重复的悬浮球功能。 */
  orbFunctions: EfficiencyAction[];
  /** 各效率功能的全局快捷键，默认全部为空；空串表示不注册。 */
  hotkeys: EfficiencyHotkeys;
  /** 旧字段，仅用于迁移到 hotkeys。 */
  hotkeySearch: string;
  hotkeyCapture: string;
  /** 小屋主题预设：日间花园 / 樱花小铺 / 海盐屋 / 林地木屋。 */
  theme: ThemeId;
  /** 当前使用的皮肤 id；空串表示原版史蒂夫。 */
  activeSkin: string;
  /** 用户自己导入的皮肤，随设置一起存本机。 */
  skins: SkinRecord[];
  /** 3D 史蒂夫像素脸动作表情与眨眼；自定义皮肤脸部异常时可关闭，默认开。 */
  faceExpressions: boolean;
  /** 办公模式：只能手动进入，整只史蒂夫缩成一个头。 */
  officeMode: OfficeModeSettings;
  /** 游戏模式：检测到游戏自动进入，功能可独立开关。 */
  gameMode: GameModeSettings;
  /** 豆包工作监控：接收豆包主动上报的任务开始/等待回复/授权/完成/失败信号。 */
  doubaoMonitor: DoubaoMonitorSettings;
  /** Minecraft 存档监控：接收配套模组推送的容器数量快照并提醒。 */
  mcMonitor: McMonitorSettings;
  /** 声音中心：只持久化设备备注，应用音量不记忆。 */
  audio: AudioSettings;
  /** 陪伴页卡片排版：顺序、显隐、半宽/整行。 */
  companionLayout: CompanionCardLayout[];
}

/** 主进程推给桌宠渲染层的皮肤状态：空 dataUrl 表示原版史蒂夫，faceExpressions 控制像素脸表情开关。 */
export interface PetSkinPayload {
  dataUrl: string;
  faceExpressions: boolean;
}

export type CompanionCardId = 'countdown' | 'alarm' | 'anniversary' | 'achievement';

export interface CompanionCardLayout {
  id: CompanionCardId;
  visible: boolean;
  width: 'half' | 'full';
}

export interface AudioSettings {
  /** endpoint id -> 用户起的备注名；空串等于清除备注。 */
  deviceAliases: Record<string, string>;
}

export interface OfficeModeSettings {
  /** 办公模式开关；关掉后手动入口失效。 */
  enabled: boolean;
  /** 办公模式下，用户自己设的提醒是否照常弹出来打扰；关掉则只记日志、退出后再提示。 */
  reminderInterrupt: boolean;
  /** 切换办公模式的全局快捷键；游戏模式下不会触发进入办公模式。空串表示未绑定。 */
  hotkey: string;
}

export interface GameModeFeatureSettings {
  /** 游戏模式下是否启用全局快捷键（办公模式切换热键在游戏模式下不生效）。 */
  hotkeys: boolean;
  /** 游戏模式下是否允许打开截图工具。 */
  screenshot: boolean;
  /** 游戏模式下截图窗口内是否可用 OCR 识字。 */
  ocr: boolean;
  /** 游戏模式下是否可用取色（截图工具栏取色与独立取色）。 */
  colorPick: boolean;
  /** 游戏模式下是否启用剪贴板历史面板与监听。 */
  clipboard: boolean;
  /** 游戏模式下是否弹出提醒卡片/通知。 */
  reminderPopup: boolean;
  /** 游戏模式下是否启用悬浮球。 */
  orb: boolean;
}

export interface GameModeSettings {
  /** 检测到游戏运行时自动进入游戏模式。 */
  enabled: boolean;
  /** 自动检测范围：只按游戏进程识别（窗口化、最大化、全屏都算），不再支持“任何全屏”。 */
  detectMode: 'whitelist';
  features: GameModeFeatureSettings;
}

export interface DoubaoMonitorSettings {
  /** 接收豆包工作模式主动上报的信号并更新监控状态、触发提醒卡。 */
  enabled: boolean;
}

export type DoubaoMonitorStatus = 'idle' | 'working' | 'waiting-reply' | 'need-auth' | 'done' | 'failed';

export interface DoubaoMonitorState {
  status: DoubaoMonitorStatus;
  /** 当前任务标题；信号里没带时沿用上一次标题。 */
  taskTitle: string;
  /** 最近一次事件的简短说明。 */
  detail: string;
  percent?: number;
  updatedAt: string | null;
  /** 最近一次信号的来源 Agent（doubao / claude-code / codex / workbuddy / dsh / generic）。 */
  sourceAgent?: string;
  /** 本机 CLI / 插件是否开启监控通道；undefined 表示还没有写过状态文件。 */
  channelEnabled?: boolean;
  /** 本机通道最近一次上报时间（不等同于桌宠上次处理的信号时间）。 */
  channelLastSignalAt?: string | null;
}

export interface ExtensionActionResult {
  ok: boolean;
  message: string;
  path?: string;
}

export interface MonitorPackInfo {
  id: string;
  name: string;
  badge: string;
  description: string;
  fileName: string;
  size: number;
  /** 通用安装目录模板（不含真实用户名/绝对本机路径）。 */
  installPath: string;
  installPathNote: string;
  hookNote: string;
}

export interface ExtensionsStatus {
  skill: {
    id: string;
    installed: boolean;
    bundled: boolean;
    path: string;
  };
  /** 可下载的跨 AI Agent 监控技能包（可交给对应 Agent 自行安装）。 */
  packs: MonitorPackInfo[];
  mod: {
    version: string;
    fileName: string;
    available: boolean;
    size: number;
    path: string;
  };
  prompt: string;
}

export interface AudioDeviceState {
  id: string;
  name: string;
  default: boolean;
}

export interface AudioSessionState {
  pid: number;
  name: string;
  volume: number;
  muted: boolean;
  state: number;
}

export interface AudioSnapshot {
  master: { volume: number; muted: boolean };
  outputs: AudioDeviceState[];
  inputs: AudioDeviceState[];
  sessions: AudioSessionState[];
}

export interface OfficeModeState {
  /** 当前完整模式：default 默认 / office 手动办公 / game 自动游戏。 */
  mode: 'default' | 'office' | 'game';
  /** 是否处于只剩头的模式（office 或 game）。 */
  active: boolean;
  /** 谁开的：auto 表示游戏自动进入，manual 表示用户手动进入办公，null 表示默认模式。 */
  origin: 'auto' | 'manual' | null;
  /** 当前命中原因，展示用，如「全屏 · javaw.exe」。 */
  reason: string;
}

export type ThemeId = 'garden' | 'sakura' | 'ocean' | 'forest';

export interface SkinRecord {
  id: string;
  name: string;
  /** data:image/png;base64,... 的 64×64 皮肤整图。 */
  data: string;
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

export type NoticeKind = 'task-done' | 'task-failed' | 'progress' | 'wait-reply' | 'need-auth' | 'focus' | 'mc-monitor';

export interface PetNotice {
  id: string;
  kind: NoticeKind;
  text: string;
  /** 豆包工作监控信号携带的任务标题（可选）。 */
  taskTitle?: string;
  percent?: number;
  createdAt: string;
}

/** 提醒卡：提醒窗里一张可操作的卡片（自定义提醒 / 专注 / 成就 / 任务共用）。 */
export type CardKind = 'custom' | 'focus' | 'break' | 'achievement' | 'task' | 'anniversary' | 'alarm' | 'countdown';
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
  /** 闹钟/倒计时卡用：到点自动循环播放的铃声。 */
  sound?: CardAlarmSound;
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

export type CompanionAchievementCategory = '专注' | '世界';
export type CompanionAchievementRarity = '普通' | '稀有' | '史诗';

export interface CompanionAchievement {
  id: string;
  title: string;
  desc: string;
  category: CompanionAchievementCategory;
  rarity: CompanionAchievementRarity;
  /** 0–100；无进度概念的成就留空（只显示解锁 / 未解锁）。 */
  progress?: number;
  unlockedAt?: string;
}

export interface CompanionSnapshot {
  focus: CompanionFocus;
  achievements: CompanionAchievement[];
  stats: {
    achievementsUnlocked: number;
    /** 历史积累的经验值，只用于展示，不影响玩法数值。 */
    xp: number;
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
  /** 只画菜单、不画世界实体（办公模式下世界层是临时亮出来画菜单的，别把猫狗一起带出来）。 */
  bare?: boolean;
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
  catVariant?: CatVariant;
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

/** 已配对的手机设备（手机同步）。 */
export interface SyncDeviceInfo {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
}

/**
 * 电脑端记录的一条手机同步连接事件（连上/断开），用于「什么时候断的、为什么断的」追溯。
 * reason 为机器码，界面按 code 映射中文说明。
 */
export interface SyncConnectionEvent {
  at: string;
  kind: 'connected' | 'disconnected' | 'note';
  deviceId?: string;
  deviceName?: string;
  /** connected | client-closed | client-left | heartbeat-timeout | server-stop | token-rotated | device-removed | connection-error | system-resume | port-changed | close-<code> | note */
  reason?: string;
  detail?: string;
  durationMs?: number;
  closeCode?: number;
}

/** 「手机同步」页签用的状态汇总。 */
export interface SyncUiState {
  enabled: boolean;
  running: boolean;
  port: number | null;
  hosts: string[];
  token: string;
  /** 配对二维码（data:image/svg+xml;base64,...）。 */
  qr: string | null;
  /** 二维码里的原始文本，供手动复制。 */
  pairingText: string;
  devices: SyncDeviceInfo[];
  connected: number;
  error?: string;
  /** 最近 50 条连接事件（新的在后）。 */
  history: SyncConnectionEvent[];
  updatedAt: string;
}

export type RendererRole = 'pet' | 'reminder' | 'dashboard' | 'world' | 'dock' | 'capture' | 'orbs';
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
  efficiency: {
    getState: () => Promise<EfficiencyState>;
    addItem: (input: EfficiencyItemInput) => Promise<EfficiencyState>;
    updateItem: (id: string, input: EfficiencyItemInput) => Promise<EfficiencyState>;
    removeItem: (id: string) => Promise<EfficiencyState>;
    runItem: (id: string) => Promise<EfficiencyRunResult>;
    /** MC 指令：填入字段值后渲染并复制，同时记住这次的值。 */
    copyCommand: (id: string, values: Record<string, string>) => Promise<EfficiencyRunResult>;
    revealItem: (id: string) => Promise<EfficiencyRunResult>;
    openWithItem: (id: string) => Promise<EfficiencyRunResult>;
    search: (query: string) => Promise<EfficiencySearchResult[]>;
    /** 菜单/悬浮球的全局搜索：提效项 + 设置分组。 */
    searchAll: (query: string) => Promise<EfficiencySearchResult[]>;
    defaultResults: () => Promise<EfficiencySearchResult[]>;
    pick: (kind: 'app' | 'file' | 'folder') => Promise<EfficiencyPickResult>;
    addMinecraftDirectory: (kind: 'game' | 'launcher') => Promise<EfficiencyPickResult>;
    removeMinecraftDirectory: (id: string) => Promise<EfficiencyState>;
    openMinecraftDirectory: (id: string) => Promise<EfficiencyRunResult>;
    scanMinecraft: () => Promise<EfficiencyPickResult>;
    setDockMode: (mode: 'bar' | 'avatar') => Promise<EfficiencyDockState>;
    setDockVisible: (visible: boolean) => Promise<EfficiencyDockState>;
    resizeDock: (height: number) => Promise<void>;
    dockDrag: (phase: 'begin' | 'update' | 'end') => Promise<void>;
    runBuiltin: (tool: 'boost' | 'capture' | 'ocr' | 'color' | 'dashboard' | 'clipboard') => Promise<EfficiencyRunResult>;
    orbAction: (action: EfficiencyAction) => Promise<EfficiencyRunResult>;
    orbActionAtCursor: () => Promise<EfficiencyRunResult>;
    raiseOrbToast: (durationMs: number) => Promise<void>;
    clipboardCopy: (id: string) => Promise<EfficiencyRunResult>;
    clipboardPin: (id: string) => Promise<EfficiencyState>;
    clipboardRemove: (id: string) => Promise<EfficiencyState>;
    clipboardClear: () => Promise<EfficiencyState>;
    clipboardSnippet: (text: string) => Promise<EfficiencyState>;
    systemSnapshot: () => Promise<SystemSnapshot>;
    heavyProcesses: () => Promise<HeavyProcess[]>;
    boostSafe: () => Promise<BoostResult>;
    boostSystem: (pids: number[]) => Promise<BoostResult>;
    captureStart: (mode: 'screenshot' | 'color') => Promise<CaptureStartResult>;
    capturePayload: () => Promise<CapturePayload | undefined>;
    /** 常驻截图窗：主进程直接把载荷推给已经加载好的页面。 */
    onCapturePayload: (listener: (payload: CapturePayload) => void) => () => void;
    /** 关闭截图后让页面释放画布和图层。 */
    onCaptureReset: (listener: () => void) => () => void;
    captureFinish: (finish: CaptureFinish) => Promise<EfficiencyRunResult>;
    captureSave: (request: CaptureSaveRequest) => Promise<CaptureSaveResult>;
    captureReveal: (path: string) => Promise<EfficiencyRunResult>;
    captureCancel: () => Promise<void>;
    ocr: (dataUrl: string) => Promise<OcrResult>;
  };
  reminders: {
    list: () => Promise<Reminder[]>;
    save: (input: { text: string; dueAt: string }) => Promise<Reminder>;
    remove: (id: string) => Promise<boolean>;
  };
  anniversaries: {
    list: () => Promise<Anniversary[]>;
    add: (input: AnniversaryInput & { photoDataUrl?: string }) => Promise<Anniversary[]>;
    update: (id: string, input: AnniversaryInput) => Promise<Anniversary[]>;
    setPhoto: (id: string, dataUrl: string) => Promise<Anniversary[]>;
    removePhoto: (id: string) => Promise<Anniversary[]>;
    photo: (id: string) => Promise<string | undefined>;
    remove: (id: string) => Promise<Anniversary[]>;
  };
  alarms: {
    get: () => Promise<AlarmsSnapshot>;
    save: (input: AlarmInput, id?: string) => Promise<AlarmsSnapshot>;
    remove: (id: string) => Promise<AlarmsSnapshot>;
    setEnabled: (id: string, enabled: boolean) => Promise<AlarmsSnapshot>;
    saveSound: (name: string, wavBase64: string, durationMs: number) => Promise<AlarmsSnapshot>;
    removeSound: (id: string) => Promise<AlarmsSnapshot>;
    countdownStart: (durationMs: number, sound: AlarmSoundConfig) => Promise<AlarmsSnapshot>;
    countdownPause: () => Promise<AlarmsSnapshot>;
    countdownResume: () => Promise<AlarmsSnapshot>;
    countdownReset: () => Promise<AlarmsSnapshot>;
  };
  notices: {
    pending: () => Promise<PetNotice[]>;
    ack: (id: string) => Promise<boolean>;
    ackAll: () => Promise<boolean>;
  };
  doubaoMonitor: {
    state: () => Promise<DoubaoMonitorState>;
  };
  mcMonitor: {
    state: () => Promise<McMonitorState>;
    updateRules: (id: string, rules: McMonitorRuleInput[]) => Promise<{ ok: boolean; message?: string }>;
    setMuted: (id: string, muted: boolean) => Promise<McMonitorState>;
  };
  extensions: {
    status: () => Promise<ExtensionsStatus>;
    installSkill: () => Promise<ExtensionActionResult>;
    copyMonitorPrompt: () => Promise<ExtensionActionResult>;
    downloadMod: () => Promise<ExtensionActionResult>;
    downloadPack: (packId: string) => Promise<ExtensionActionResult>;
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
    /** 已驯服猫狗：收回背包 / 从背包放下 / 单独改名。 */
    storePet: (id: string) => Promise<ActionResult>;
    releasePet: (id: string) => Promise<ActionResult>;
    renamePet: (id: string, name: string) => Promise<ActionResult>;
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
  };
  office: {
    state: () => Promise<OfficeModeState>;
    toggle: (on?: boolean) => Promise<OfficeModeState>;
  };
  audio: {
    state: () => Promise<AudioSnapshot>;
    setMaster: (volume: number, muted: boolean) => Promise<AudioSnapshot>;
    setApp: (pid: number, volume: number, muted: boolean) => Promise<AudioSnapshot>;
    setDevice: (kind: 'output' | 'input', id: string) => Promise<AudioSnapshot>;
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
    showDashboard: (target?: string) => Promise<void>;
    hideReminder: () => Promise<void>;
    hideDashboard: () => Promise<void>;
    setDashboardHeight: (height: number) => Promise<void>;
    hidePet: () => Promise<void>;
    /** 贴身命中：宠物窗上报光标是否真的压在史蒂夫身体像素上。 */
    bodyHover: (over: boolean) => Promise<void>;
  };
  runtime: {
    ready: (report: RuntimeReadyReport) => Promise<void>;
    fail: (report: RuntimeFailureReport) => Promise<void>;
    /** 上报史蒂夫当前动作（手机端 3D 渲染器实时镜像用）；durationMs>0 表示定长动作，itemId 为动作期间临时手持物。 */
    reportState: (stateId: string, durationMs?: number, itemId?: string) => Promise<void>;
  };
  sync: {
    state: () => Promise<SyncUiState>;
    setEnabled: (enabled: boolean) => Promise<SyncUiState>;
    regenerateToken: () => Promise<SyncUiState>;
    removeDevice: (id: string) => Promise<SyncUiState>;
  };
  events: {
    onStateActivity: (listener: (activity: StateActivity) => void) => () => void;
    onReminder: (listener: (reminder: Reminder) => void) => () => void;
    onReminderCompose: (listener: () => void) => () => void;
    onNotice: (listener: (notice: PetNotice) => void) => () => void;
    onNoticeCleared: (listener: () => void) => () => void;
    onDoubaoMonitorState: (listener: (state: DoubaoMonitorState) => void) => () => void;
    onMcMonitorState: (listener: (state: McMonitorState) => void) => () => void;
    /** 提醒卡队列变化（自定义提醒 / 专注卡）。 */
    onCards: (listener: (cards: ReminderCard[]) => void) => () => void;
    onStats: (listener: (stats: PetStats) => void) => () => void;
    onTypingStatus: (listener: (status: TypingStatus) => void) => () => void;
    onProfile: (listener: (profile: PetProfile) => void) => () => void;
    /** 皮肤与像素脸表情开关：dataUrl 空串表示切回原版史蒂夫；兼容旧版纯字符串载荷。 */
    onSkinChanged: (listener: (payload: PetSkinPayload | string) => void) => () => void;
    /** 办公模式开关：true 时宠物渲染层只画一个头，并停掉气泡/台词。 */
    onOfficeMode: (listener: (on: boolean) => void) => () => void;
    /** 主进程要求小屋切到指定页签（右键/托盘的「声音中心」用）。 */
    onDashboardTab: (listener: (tab: string) => void) => () => void;
    /** 小屋窗口真实显示/隐藏：Electron 隐藏窗口时 Page Visibility 仍可能报 visible，用它精确门控渲染循环。 */
    onDashboardVisibility: (listener: (visible: boolean) => void) => () => void;
    onOfficeState: (listener: (state: OfficeModeState) => void) => () => void;
    onSurvival: (listener: (snapshot: SurvivalSnapshot) => void) => () => void;
    onInventory: (listener: (snapshot: InventorySnapshot) => void) => () => void;
    onEquipment: (listener: (snapshot: EquipmentSnapshot) => void) => () => void;
    onWorld: (listener: (snapshot: WorldSnapshot) => void) => () => void;
    onWorldEvent: (listener: (event: WorldEvent) => void) => () => void;
    onWorldMenu: (listener: (menu: WorldMenuPayload) => void) => () => void;
    onWorldMenuClose: (listener: () => void) => () => void;
    /** 世界层只留空画布（办公模式收起时用），true 之后不再画猫狗方块。 */
    onWorldBare: (listener: (enabled: boolean) => void) => () => void;
    /** 鼠标穿透开关（和史蒂夫窗口同一份设置）：世界层据此停止响应鼠标。 */
    onClickThrough: (listener: (clickThrough: boolean) => void) => () => void;
    onCompanion: (listener: (snapshot: CompanionSnapshot) => void) => () => void;
    onCompanionFocusDue: (listener: (data: { mode: CompanionFocus['mode']; minutes: number; completedCount: number; streak: number }) => void) => () => void;
    onReaction: (listener: (reaction: PetReaction) => void) => () => void;
    onPetInteraction: (listener: (event: PetInteractionEvent) => void) => () => void;
    /** 主进程按系统光标判定“鼠标是否在史蒂夫身上”，用于可靠地收起 HUD。 */
    onPetHover: (listener: (hover: boolean) => void) => () => void;
    /** 别的软件窗口盖住了桌面的矩形；世界层据此裁掉桌面层物体。 */
    onDesktopMask: (listener: (payload: DesktopMaskPayload) => void) => () => void;
    onEfficiencyChanged: (listener: (state: EfficiencyState) => void) => () => void;
    onEfficiencyToast: (listener: (message: string) => void) => () => void;
    onEfficiencyFocusSearch: (listener: () => void) => () => void;
    onEfficiencyPalette: (listener: (view: EfficiencyPaletteView) => void) => () => void;
    onOrbsState: (listener: (state: OrbRenderState) => void) => () => void;
    onOrbsToast: (listener: (message: string) => void) => () => void;
    onOrbsVisible: (listener: (visible: boolean) => void) => () => void;
    onSyncChanged: (listener: (state: SyncUiState) => void) => () => void;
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

export function assertSkinRecords(value: unknown): asserts value is SkinRecord[] {
  if (!Array.isArray(value) || value.length > 10) throw new TypeError('Invalid skins');
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('Invalid skin');
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(record.id)) throw new TypeError('Invalid skin id');
    if (typeof record.name !== 'string' || record.name.trim().length < 1 || record.name.length > 24) {
      throw new TypeError('Invalid skin name');
    }
    if (typeof record.data !== 'string' || !record.data.startsWith('data:image/png;base64,') || record.data.length > 400000) {
      throw new TypeError('Invalid skin data');
    }
  }
}

export function assertSettingsPatch(value: unknown): asserts value is Partial<Settings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid settings patch');
  const obj = value as Record<string, unknown>;
  const booleanKeys = new Set([
    'edgeSnap', 'alwaysOnTop', 'typingReaction', 'clickThrough', 'captureHide', 'precisionPlacement', 'showPlacementGrid',
    'pinyinFull', 'pinyinInitials', 'dockEnabled', 'dockAutoHideFullscreen', 'orbEnabled', 'faceExpressions',
  ]);
  const stringKeys = new Set(['hotkeySearch', 'hotkeyCapture', 'activeSkin']);
  const allowedKeys = new Set([...booleanKeys, ...stringKeys, 'petScale', 'orbFunctions', 'hotkeys', 'theme', 'skins', 'officeMode', 'gameMode', 'doubaoMonitor', 'mcMonitor', 'audio', 'companionLayout']);
  for (const [key, item] of Object.entries(obj)) {
    if (!allowedKeys.has(key)) throw new TypeError(`Unknown settings field: ${key}`);
    if (booleanKeys.has(key) && typeof item !== 'boolean') throw new TypeError(`Invalid settings field: ${key}`);
    if (stringKeys.has(key) && (typeof item !== 'string' || item.length > 120)) throw new TypeError(`Invalid settings field: ${key}`);
    if (key === 'theme' && item !== 'garden' && item !== 'sakura' && item !== 'ocean' && item !== 'forest') {
      throw new TypeError('Invalid settings field: theme');
    }
    if (key === 'skins') assertSkinRecords(item);
    if (key === 'petScale' && (typeof item !== 'number' || !Number.isFinite(item) || item < 0.55 || item > 1.35)) {
      throw new TypeError('Invalid settings field: petScale');
    }
    if (key === 'orbFunctions') assertOrbFunctions(item);
    if (key === 'hotkeys') assertEfficiencyHotkeys(item);
    if (key === 'mcMonitor') {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('Invalid settings field: mcMonitor');
      const monitor = item as Record<string, unknown>;
      if (typeof monitor.enabled !== 'boolean') throw new TypeError('Invalid settings field: mcMonitor.enabled');
      if (typeof monitor.repeatMinutes !== 'number' || !Number.isInteger(monitor.repeatMinutes) || monitor.repeatMinutes < 0 || monitor.repeatMinutes > 1440) {
        throw new TypeError('Invalid settings field: mcMonitor.repeatMinutes');
      }
      if (monitor.muted !== undefined) {
        if (!Array.isArray(monitor.muted) || monitor.muted.length > 64
          || monitor.muted.some((id: unknown) => typeof id !== 'string' || id.length < 1 || id.length > 120)) {
          throw new TypeError('Invalid settings field: mcMonitor.muted');
        }
      }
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
