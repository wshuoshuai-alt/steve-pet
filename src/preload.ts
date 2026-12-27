import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  ActionResult, AlarmsSnapshot, Anniversary, AudioSnapshot, CompanionSnapshot, CursorDrop, DesktopMaskPayload, DoubaoMonitorState, EquipmentSnapshot, ExtensionActionResult, ExtensionsStatus, InventorySnapshot, InteractionResult, InteractionSpec, ItemDestroyResult, ItemDropResult, OfficeModeState, PetAPI, PetNotice,
  PetInteractionEvent, PetProfile, PetReaction, PetSkinPayload, PetStats, Reminder, ReminderCard, ReminderPrefs, RendererRole, RuntimeFailureReport, RuntimeReadyReport, Settings, SlotRef, StateActivity,
  SurvivalSnapshot, SyncUiState, TypingStatus, WorldEvent, WorldMenuPayload, WorldSnapshot,
} from './shared/contracts';
import type {
  BoostResult, CaptureFinish, CapturePayload, CaptureSaveRequest, CaptureSaveResult, CaptureStartResult,
  EfficiencyAction, EfficiencyDockState, EfficiencyItem, EfficiencyPaletteView,
  EfficiencyItemInput, EfficiencyPickResult, EfficiencyRunResult, EfficiencySearchResult, EfficiencyState,
  HeavyProcess, OcrResult, OrbRenderState, SystemSnapshot,
} from './shared/efficiency';
import type { ItemStack } from './shared/mc-catalog';
import type { McMonitorState } from './shared/mc-monitor';
import type { IpcChannel } from './shared/ipc-channels';

// 所有业务调用走唯一真通道 'rpc:call'，通道名由 IpcChannel 约束；
// 主进程侧仍逐个处理器 assertSender，所以这里不做来源判断。
function rpcInvoke<T = unknown>(channel: IpcChannel, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke('rpc:call', channel, args) as Promise<T>;
}

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: PetAPI = {
  profile: {
    get: () => rpcInvoke('profile:get') as Promise<PetProfile>,
    update: (input) => rpcInvoke('profile:update', input) as Promise<PetProfile>,
  },
  settings: {
    get: () => rpcInvoke('settings:get') as Promise<Settings>,
    update: (patch) => rpcInvoke('settings:update', patch) as Promise<Settings>,
  },
  system: {
    getAutoLaunch: () => rpcInvoke('system:get-auto-launch') as Promise<boolean>,
    setAutoLaunch: (enabled) => rpcInvoke('system:set-auto-launch', enabled) as Promise<boolean>,
  },
  efficiency: {
    getState: () => rpcInvoke('efficiency:get-state') as Promise<EfficiencyState>,
    addItem: (input) => rpcInvoke('efficiency:add-item', input) as Promise<EfficiencyState>,
    updateItem: (id, input) => rpcInvoke('efficiency:update-item', id, input) as Promise<EfficiencyState>,
    removeItem: (id) => rpcInvoke('efficiency:remove-item', id) as Promise<EfficiencyState>,
    runItem: (id) => rpcInvoke('efficiency:run-item', id) as Promise<EfficiencyRunResult>,
    copyCommand: (id, values) => rpcInvoke('efficiency:copy-command', id, values) as Promise<EfficiencyRunResult>,
    revealItem: (id) => rpcInvoke('efficiency:reveal-item', id) as Promise<EfficiencyRunResult>,
    openWithItem: (id) => rpcInvoke('efficiency:open-with-item', id) as Promise<EfficiencyRunResult>,
    search: (query) => rpcInvoke('efficiency:search', query) as Promise<EfficiencySearchResult[]>,
    searchAll: (query) => rpcInvoke('efficiency:search-all', query) as Promise<EfficiencySearchResult[]>,
    defaultResults: () => rpcInvoke('efficiency:default-results') as Promise<EfficiencySearchResult[]>,
    pick: (kind) => rpcInvoke('efficiency:pick', kind) as Promise<EfficiencyPickResult>,
    addMinecraftDirectory: (kind) => rpcInvoke('efficiency:add-minecraft-directory', kind) as Promise<EfficiencyPickResult>,
    removeMinecraftDirectory: (id) => rpcInvoke('efficiency:remove-minecraft-directory', id) as Promise<EfficiencyState>,
    openMinecraftDirectory: (id) => rpcInvoke('efficiency:open-minecraft-directory', id) as Promise<EfficiencyRunResult>,
    scanMinecraft: () => rpcInvoke('efficiency:scan-minecraft') as Promise<EfficiencyPickResult>,
    setDockMode: (mode) => rpcInvoke('efficiency:dock-mode', mode) as Promise<EfficiencyDockState>,
    setDockVisible: (visible) => rpcInvoke('efficiency:dock-visible', visible) as Promise<EfficiencyDockState>,
    resizeDock: (height) => rpcInvoke('efficiency:dock-resize', height) as Promise<void>,
    dockDrag: (phase) => rpcInvoke('efficiency:dock-drag', phase) as Promise<void>,
    runBuiltin: (tool) => rpcInvoke('efficiency:run-builtin', tool) as Promise<EfficiencyRunResult>,
    orbAction: (action: EfficiencyAction) => rpcInvoke('efficiency:orb-action', action) as Promise<EfficiencyRunResult>,
    orbActionAtCursor: () => rpcInvoke('efficiency:orb-action-at-cursor') as Promise<EfficiencyRunResult>,
    raiseOrbToast: (durationMs: number) => rpcInvoke('efficiency:orb-toast-raise', durationMs) as Promise<void>,
    clipboardCopy: (id) => rpcInvoke('efficiency:clipboard-copy', id) as Promise<EfficiencyRunResult>,
    clipboardPin: (id) => rpcInvoke('efficiency:clipboard-pin', id) as Promise<EfficiencyState>,
    clipboardRemove: (id) => rpcInvoke('efficiency:clipboard-remove', id) as Promise<EfficiencyState>,
    clipboardClear: () => rpcInvoke('efficiency:clipboard-clear') as Promise<EfficiencyState>,
    clipboardSnippet: (text) => rpcInvoke('efficiency:clipboard-snippet', text) as Promise<EfficiencyState>,
    systemSnapshot: () => rpcInvoke('efficiency:system-snapshot') as Promise<SystemSnapshot>,
    heavyProcesses: () => rpcInvoke('efficiency:heavy-processes') as Promise<HeavyProcess[]>,
    boostSafe: () => rpcInvoke('efficiency:boost-safe') as Promise<BoostResult>,
    boostSystem: (pids) => rpcInvoke('efficiency:boost-system', pids) as Promise<BoostResult>,
    captureStart: (mode) => rpcInvoke('efficiency:capture-start', mode) as Promise<CaptureStartResult>,
    capturePayload: () => rpcInvoke('efficiency:capture-payload') as Promise<CapturePayload | undefined>,
    onCapturePayload: (listener) => subscribe<CapturePayload>('efficiency:capture-payload-push', listener),
    onCaptureReset: (listener) => subscribe<void>('efficiency:capture-reset', () => listener()),
    captureFinish: (finish) => rpcInvoke('efficiency:capture-finish', finish) as Promise<EfficiencyRunResult>,
    captureSave: (request: CaptureSaveRequest) => rpcInvoke('efficiency:capture-save', request) as Promise<CaptureSaveResult>,
    captureReveal: (path) => rpcInvoke('efficiency:capture-reveal', path) as Promise<EfficiencyRunResult>,
    captureCancel: () => rpcInvoke('efficiency:capture-cancel') as Promise<void>,
    ocr: (dataUrl) => rpcInvoke('efficiency:ocr', dataUrl) as Promise<OcrResult>,
  },
  reminders: {
    list: () => rpcInvoke('reminders:list') as Promise<Reminder[]>,
    save: (input) => rpcInvoke('reminders:save', input) as Promise<Reminder>,
    remove: (id) => rpcInvoke('reminders:remove', id) as Promise<boolean>,
  },
  anniversaries: {
    list: () => rpcInvoke('anniversary:list') as Promise<Anniversary[]>,
    add: (input) => rpcInvoke('anniversary:add', input) as Promise<Anniversary[]>,
    update: (id, input) => rpcInvoke('anniversary:update', id, input) as Promise<Anniversary[]>,
    setPhoto: (id, dataUrl) => rpcInvoke('anniversary:set-photo', id, dataUrl) as Promise<Anniversary[]>,
    removePhoto: (id) => rpcInvoke('anniversary:remove-photo', id) as Promise<Anniversary[]>,
    photo: (id) => rpcInvoke('anniversary:photo', id) as Promise<string | undefined>,
    remove: (id) => rpcInvoke('anniversary:remove', id) as Promise<Anniversary[]>,
  },
  alarms: {
    get: () => rpcInvoke('alarms:get') as Promise<AlarmsSnapshot>,
    save: (input, id) => rpcInvoke('alarms:save', input, id) as Promise<AlarmsSnapshot>,
    remove: (id) => rpcInvoke('alarms:remove', id) as Promise<AlarmsSnapshot>,
    setEnabled: (id, enabled) => rpcInvoke('alarms:set-enabled', id, enabled) as Promise<AlarmsSnapshot>,
    saveSound: (name, wavBase64, durationMs) => rpcInvoke('alarms:save-sound', name, wavBase64, durationMs) as Promise<AlarmsSnapshot>,
    removeSound: (id) => rpcInvoke('alarms:remove-sound', id) as Promise<AlarmsSnapshot>,
    countdownStart: (durationMs, sound) => rpcInvoke('alarms:countdown-start', durationMs, sound) as Promise<AlarmsSnapshot>,
    countdownPause: () => rpcInvoke('alarms:countdown-pause') as Promise<AlarmsSnapshot>,
    countdownResume: () => rpcInvoke('alarms:countdown-resume') as Promise<AlarmsSnapshot>,
    countdownReset: () => rpcInvoke('alarms:countdown-reset') as Promise<AlarmsSnapshot>,
  },
  notices: {
    pending: () => rpcInvoke('notices:pending') as Promise<PetNotice[]>,
    ack: (id) => rpcInvoke('notices:ack', id) as Promise<boolean>,
    ackAll: () => rpcInvoke('notices:ack-all') as Promise<boolean>,
  },
  doubaoMonitor: {
    state: () => rpcInvoke('doubao-monitor:state') as Promise<DoubaoMonitorState>,
  },
  mcMonitor: {
    state: () => rpcInvoke('mc-monitor:state') as Promise<McMonitorState>,
    updateRules: (id, rules) => rpcInvoke('mc-monitor:update-rules', id, rules) as Promise<{ ok: boolean; message?: string }>,
    setMuted: (id, muted) => rpcInvoke('mc-monitor:set-muted', id, muted) as Promise<McMonitorState>,
  },
  extensions: {
    status: () => rpcInvoke('extensions:status') as Promise<ExtensionsStatus>,
    installSkill: () => rpcInvoke('extensions:install-skill') as Promise<ExtensionActionResult>,
    copyMonitorPrompt: () => rpcInvoke('extensions:copy-monitor-prompt') as Promise<ExtensionActionResult>,
    downloadMod: () => rpcInvoke('extensions:download-mod') as Promise<ExtensionActionResult>,
    downloadPack: (packId) => rpcInvoke('extensions:download-pack', packId) as Promise<ExtensionActionResult>,
  },
  cards: {
    list: () => rpcInvoke('cards:list') as Promise<ReminderCard[]>,
    complete: (id) => rpcInvoke('cards:complete', id) as Promise<boolean>,
    snooze: (id, minutes) => rpcInvoke('cards:snooze', id, minutes) as Promise<boolean>,
    dismiss: (id) => rpcInvoke('cards:dismiss', id) as Promise<boolean>,
  },
  prefs: {
    get: () => rpcInvoke('prefs:get') as Promise<ReminderPrefs>,
    update: (patch) => rpcInvoke('prefs:update', patch) as Promise<ReminderPrefs>,
  },
  interactions: {
    list: () => rpcInvoke('interactions:list') as Promise<InteractionSpec[]>,
    trigger: (id) => rpcInvoke('interactions:trigger', id) as Promise<InteractionResult>,
    stats: () => rpcInvoke('interactions:stats') as Promise<PetStats>,
  },
  survival: {
    get: () => rpcInvoke('survival:get') as Promise<SurvivalSnapshot>,
  },
  inventory: {
    get: () => rpcInvoke('inventory:get') as Promise<InventorySnapshot>,
    equipment: () => rpcInvoke('inventory:equipment') as Promise<EquipmentSnapshot>,
    creative: () => rpcInvoke('inventory:creative') as Promise<unknown>,
    take: (ref: SlotRef) => rpcInvoke('inventory:take', ref) as Promise<CursorDrop>,
    put: (ref: SlotRef, stack: ItemStack) => rpcInvoke('inventory:put', ref, stack) as Promise<{ remaining: ItemStack | null; snapshot: InventorySnapshot }>,
    quickMove: (ref: SlotRef) => rpcInvoke('inventory:quick-move', ref) as Promise<InventorySnapshot>,
    select: (index: number) => rpcInvoke('inventory:select', index) as Promise<InventorySnapshot>,
    give: (id: string, count?: number) => rpcInvoke('inventory:give', id, count) as Promise<InventorySnapshot>,
    dropCursor: (stack: ItemStack, count?: number) => rpcInvoke('inventory:drop-cursor', stack, count) as Promise<ItemDropResult>,
    dropSlot: (ref: SlotRef, count?: number) => rpcInvoke('inventory:drop-slot', ref, count) as Promise<ItemDropResult>,
    destroyCursor: (stack: ItemStack, count?: number) => rpcInvoke('inventory:destroy-cursor', stack, count) as Promise<ItemDestroyResult>,
    destroySlot: (ref: SlotRef, count?: number) => rpcInvoke('inventory:destroy-slot', ref, count) as Promise<ItemDestroyResult>,
  },
  actions: {
    feed: (itemId: string, slot?: SlotRef) => rpcInvoke('action:feed', itemId, slot) as Promise<ActionResult>,
    drink: (itemId: string, slot?: SlotRef) => rpcInvoke('action:drink', itemId, slot) as Promise<ActionResult>,
    placeBlock: (blockId?: string) => rpcInvoke('action:place-block', blockId) as Promise<ActionResult>,
    placeTnt: () => rpcInvoke('action:place-tnt') as Promise<ActionResult>,
    sleep: () => rpcInvoke('action:sleep') as Promise<ActionResult>,
    wake: () => rpcInvoke('action:wake') as Promise<ActionResult>,
    useBucket: (fluid: 'water' | 'lava' | 'empty') => rpcInvoke('action:bucket', fluid) as Promise<ActionResult>,
  },
  world: {
    get: () => rpcInvoke('world:get') as Promise<WorldSnapshot>,
    hover: (id: string | null) => rpcInvoke('world:hover', id) as Promise<void>,
    contextMenu: (id: string, x?: number, y?: number) => rpcInvoke('world:context', id, x, y) as Promise<void>,
    menuSelect: (id: string) => rpcInvoke('world:menu-select', id) as Promise<void>,
    menuClose: () => rpcInvoke('world:menu-close') as Promise<void>,
    pickup: (id: string) => rpcInvoke('world:pickup', id) as Promise<ActionResult>,
    state: () => rpcInvoke('world:get') as Promise<WorldSnapshot>,
    selectCell: (col: number, row: number) => rpcInvoke('world:select-cell', col, row) as Promise<WorldSnapshot>,
    clearSelection: () => rpcInvoke('world:clear-selection') as Promise<WorldSnapshot>,
    placeBlock: (blockId: string | undefined, cell?: { col: number; row: number }) => rpcInvoke('world:place-block', blockId, cell) as Promise<ActionResult>,
    placeTnt: (cell?: { col: number; row: number }) => rpcInvoke('world:place-tnt', cell) as Promise<ActionResult>,
    placeBed: (cell?: { col: number; row: number }) => rpcInvoke('world:place-bed', cell) as Promise<ActionResult>,
    hoe: (id: string) => rpcInvoke('world:hoe', id) as Promise<ActionResult>,
    plant: (id: string, seedItemId: string) => rpcInvoke('world:plant', id, seedItemId) as Promise<ActionResult>,
    harvest: (id: string) => rpcInvoke('world:harvest', id) as Promise<ActionResult>,
    boneMeal: (id: string) => rpcInvoke('world:bone-meal', id) as Promise<ActionResult>,
    work: (id: string) => rpcInvoke('world:work', id) as Promise<ActionResult>,
    stopWork: () => rpcInvoke('world:stop-work') as Promise<ActionResult>,
    moveObject: (id: string, cell: { col: number; row: number }) => rpcInvoke('world:move-object', id, cell) as Promise<ActionResult>,
    deleteObject: (id: string) => rpcInvoke('world:delete-object', id) as Promise<ActionResult>,
    spawnPet: (species: 'wolf' | 'cat' | 'cow' | 'sheep' | 'chicken' | 'pig', cell?: { col: number; row: number }) => rpcInvoke('world:spawn-pet', species, cell) as Promise<ActionResult>,
    feedPet: (id: string, itemId: string) => rpcInvoke('world:feed-pet', id, itemId) as Promise<ActionResult>,
    sitPet: (id: string, sitting: boolean) => rpcInvoke('world:sit-pet', id, sitting) as Promise<ActionResult>,
    followPet: (id: string, follow: boolean) => rpcInvoke('world:pet-follow', id, follow) as Promise<ActionResult>,
    setPetLayer: (id: string, layer: 'desktop' | 'top') => rpcInvoke('world:pet-layer', id, layer) as Promise<ActionResult>,
    storePet: (id: string) => rpcInvoke('world:store-pet', id) as Promise<ActionResult>,
    releasePet: (id: string) => rpcInvoke('world:release-pet', id) as Promise<ActionResult>,
    renamePet: (id: string, name: string) => rpcInvoke('world:rename-pet', id, name) as Promise<ActionResult>,
    petInteract: (id: string, action: 'feed' | 'pet' | 'carry' | 'putdown', itemId?: string) =>
      rpcInvoke('world:pet-interact', id, action, itemId) as Promise<ActionResult>,
    maskSnapshot: () => rpcInvoke('world:mask-snapshot') as Promise<DesktopMaskPayload>,
  },
  files: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
    put: (paths) => rpcInvoke('files:put', paths),
    openPocket: () => rpcInvoke('files:open-pocket') as Promise<void>,
  },
  companion: {
    get: () => rpcInvoke('companion:get') as Promise<CompanionSnapshot>,
    startFocus: (minutes: number, mode?: 'focus' | 'break') => rpcInvoke('companion:start-focus', minutes, mode) as Promise<CompanionSnapshot>,
    cancelFocus: () => rpcInvoke('companion:cancel-focus') as Promise<CompanionSnapshot>,
    startBreak: () => rpcInvoke('companion:start-break') as Promise<CompanionSnapshot>,
  },
  office: {
    state: () => rpcInvoke('office:state') as Promise<OfficeModeState>,
    toggle: (on?: boolean) => rpcInvoke('office:toggle', on) as Promise<OfficeModeState>,
  },
  audio: {
    state: () => rpcInvoke('audio:state') as Promise<AudioSnapshot>,
    setMaster: (volume: number, muted: boolean) => rpcInvoke('audio:set-master', volume, muted) as Promise<AudioSnapshot>,
    setApp: (pid: number, volume: number, muted: boolean) => rpcInvoke('audio:set-app', pid, volume, muted) as Promise<AudioSnapshot>,
    setDevice: (kind: 'output' | 'input', id: string) => rpcInvoke('audio:set-device', kind, id) as Promise<AudioSnapshot>,
  },
  window: {
    beginDrag: () => rpcInvoke('window:drag-begin') as Promise<void>,
    updateDrag: () => rpcInvoke('window:drag-update') as Promise<void>,
    endDrag: () => rpcInvoke('window:drag-end') as Promise<void>,
    dashboardDragBegin: () => rpcInvoke('window:dashboard-drag-begin') as Promise<void>,
    dashboardDragUpdate: () => rpcInvoke('window:dashboard-drag-update') as Promise<void>,
    dashboardDragEnd: () => rpcInvoke('window:dashboard-drag-end') as Promise<void>,
    showContextMenu: (x?: number, y?: number) => rpcInvoke('window:show-context-menu', x, y) as Promise<void>,
    showReminder: () => rpcInvoke('window:show-reminder') as Promise<void>,
    showDashboard: (target) => rpcInvoke('window:show-dashboard', target) as Promise<void>,
    hideReminder: () => rpcInvoke('window:hide-reminder') as Promise<void>,
    hideDashboard: () => rpcInvoke('window:hide-dashboard') as Promise<void>,
    setDashboardHeight: (height: number) => rpcInvoke('window:set-dashboard-height', height) as Promise<void>,
    hidePet: () => rpcInvoke('window:hide-pet') as Promise<void>,
    bodyHover: (over: boolean) => rpcInvoke('pet:body-hover', over) as Promise<void>,
  },
  runtime: {
    ready: (report: RuntimeReadyReport) => rpcInvoke('runtime:ready', report) as Promise<void>,
    fail: (report: RuntimeFailureReport) => rpcInvoke('runtime:fail', report) as Promise<void>,
    reportState: (stateId: string, durationMs?: number, itemId?: string) => rpcInvoke('runtime:pet-state', stateId, durationMs, itemId) as Promise<void>,
  },
  sync: {
    state: () => rpcInvoke('sync:get-state') as Promise<SyncUiState>,
    setEnabled: (enabled) => rpcInvoke('sync:set-enabled', enabled) as Promise<SyncUiState>,
    regenerateToken: () => rpcInvoke('sync:regenerate-token') as Promise<SyncUiState>,
    removeDevice: (id) => rpcInvoke('sync:remove-device', id) as Promise<SyncUiState>,
  },
  events: {
    onStateActivity: (listener) => subscribe<StateActivity>('state:activity', listener),
    onReminder: (listener) => subscribe<Reminder>('reminder:due', listener),
    onReminderCompose: (listener) => subscribe<void>('reminder:compose', listener),
    onNotice: (listener) => subscribe<PetNotice>('notice:show', listener),
    onNoticeCleared: (listener) => subscribe<void>('notice:cleared', listener),
    onCards: (listener) => subscribe<ReminderCard[]>('cards:state', listener),
    onStats: (listener) => subscribe<PetStats>('pet:stats', listener),
    onTypingStatus: (listener) => subscribe<TypingStatus>('typing:status', listener),
    onProfile: (listener) => subscribe<PetProfile>('profile:changed', listener),
    onSkinChanged: (listener) => subscribe<PetSkinPayload>('pet:skin', listener),
    onOfficeMode: (listener) => subscribe<boolean>('pet:office-mode', listener),
    onOfficeState: (listener) => subscribe<OfficeModeState>('office:state', listener),
    onDoubaoMonitorState: (listener) => subscribe<DoubaoMonitorState>('doubao-monitor:state', listener),
    onMcMonitorState: (listener) => subscribe<McMonitorState>('mc-monitor:state', listener),
    onDashboardTab: (listener) => subscribe<string>('dashboard:open-tab', listener),
    onDashboardVisibility: (listener) => subscribe<boolean>('window:dashboard-visible', listener),
    onSurvival: (listener) => subscribe<SurvivalSnapshot>('survival:changed', listener),
    onInventory: (listener) => subscribe<InventorySnapshot>('inventory:changed', listener),
    onEquipment: (listener) => subscribe<EquipmentSnapshot>('equipment:changed', listener),
    onWorld: (listener) => subscribe<WorldSnapshot>('world:state', listener),
    onWorldEvent: (listener) => subscribe<WorldEvent>('world:event', listener),
    onWorldMenu: (listener) => subscribe<WorldMenuPayload>('world:menu', listener),
    onWorldMenuClose: (listener) => subscribe<void>('world:menu-close', listener),
    onWorldBare: (listener) => subscribe<boolean>('world:bare', listener),
    onClickThrough: (listener) => subscribe<boolean>('settings:click-through', listener),
    onCompanion: (listener) => subscribe<CompanionSnapshot>('companion:state', listener),
    onCompanionFocusDue: (listener) => subscribe<{ mode: 'focus' | 'break'; minutes: number; completedCount: number; streak: number }>('companion:focus-due', listener),
    onReaction: (listener) => subscribe<PetReaction>('pet:reaction', listener),
    onPetInteraction: (listener) => subscribe<PetInteractionEvent>('pet:interaction', listener),
    onPetHover: (listener) => subscribe<boolean>('pet:hover', listener),
    onDesktopMask: (listener) => subscribe<DesktopMaskPayload>('world:desktop-mask', listener),
    onEfficiencyChanged: (listener) => subscribe<EfficiencyState>('efficiency:changed', listener),
    onEfficiencyToast: (listener) => subscribe<string>('efficiency:toast', listener),
    onEfficiencyFocusSearch: (listener) => subscribe<void>('efficiency:focus-search', listener),
    onEfficiencyPalette: (listener) => subscribe<EfficiencyPaletteView>('efficiency:palette-open', listener),
    onOrbsState: (listener) => subscribe<OrbRenderState>('orbs:state', listener),
    onOrbsToast: (listener) => subscribe<string>('orbs:toast', listener),
    onOrbsVisible: (listener) => subscribe<boolean>('pet:orbs-visible', listener),
    onSyncChanged: (listener) => subscribe<SyncUiState>('sync:changed', listener),
  },
};

contextBridge.exposeInMainWorld('petAPI', api);
if (process.env.PET_E2E === '1') {
  contextBridge.exposeInMainWorld('__petE2E', {
    snapshot: () => rpcInvoke('runtime:e2e-snapshot'),
    quit: () => rpcInvoke('runtime:e2e-quit'),
  });
}

function currentRole(): RendererRole | undefined {
  const pathname = window.location.pathname;
  if (pathname.includes('/pet_window/')) return 'pet';
  if (pathname.includes('/dashboard_window/')) return 'dashboard';
  if (pathname.includes('/reminder_window/')) return 'reminder';
  if (pathname.includes('/world_window/')) return 'world';
  if (pathname.includes('/dock_window/')) return 'dock';
  if (pathname.includes('/capture_window/')) return 'capture';
  if (pathname.includes('/orbs_window/')) return 'orbs';
  return undefined;
}

/** 只有这四个窗口参与首屏运行时门禁；坞/截图/悬浮球是纯辅助窗口。 */
function isBootstrapRole(role: string | undefined): boolean {
  return role === 'pet' || role === 'dashboard' || role === 'reminder' || role === 'world';
}

function reportRendererFailure(message: string): void {
  const role = currentRole();
  if (!role || !isBootstrapRole(role)) return;
  void rpcInvoke('runtime:renderer-failed', { role, message });
}

window.addEventListener('error', (event) => {
  reportRendererFailure(event.error instanceof Error ? event.error.stack || event.error.message : event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  reportRendererFailure(event.reason instanceof Error ? event.reason.stack || event.reason.message : String(event.reason));
});
window.addEventListener('DOMContentLoaded', () => {
  const role = currentRole();
  if (!role) {
    reportRendererFailure(`Cannot resolve renderer role from ${window.location.pathname}`);
    return;
  }
  if (!isBootstrapRole(role)) return;
  window.setTimeout(() => {
    void rpcInvoke('runtime:renderer-ready', { role, bootstrapComplete: true });
  }, 0);
});
