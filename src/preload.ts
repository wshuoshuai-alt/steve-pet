import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  ActionResult, CompanionSnapshot, CompanionTaskCategory, CursorDrop, DesktopMaskPayload, EquipmentSnapshot, InventorySnapshot, InteractionResult, InteractionSpec, ItemDestroyResult, ItemDropResult, PetAPI, PetNotice,
  PetInteractionEvent, PetProfile, PetReaction, PetStats, Reminder, ReminderCard, ReminderPrefs, RuntimeFailureReport, RuntimeReadyReport, Settings, SlotRef, StateActivity,
  SurvivalSnapshot, TypingStatus, WorldEvent, WorldMenuPayload, WorldSnapshot,
} from './shared/contracts';
import type { ItemStack } from './shared/mc-catalog';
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
  reminders: {
    list: () => rpcInvoke('reminders:list') as Promise<Reminder[]>,
    save: (input) => rpcInvoke('reminders:save', input) as Promise<Reminder>,
    remove: (id) => rpcInvoke('reminders:remove', id) as Promise<boolean>,
  },
  notices: {
    pending: () => rpcInvoke('notices:pending') as Promise<PetNotice[]>,
    ack: (id) => rpcInvoke('notices:ack', id) as Promise<boolean>,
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
    spawnPet: (species: 'wolf' | 'cat', cell?: { col: number; row: number }) => rpcInvoke('world:spawn-pet', species, cell) as Promise<ActionResult>,
    feedPet: (id: string, itemId: string) => rpcInvoke('world:feed-pet', id, itemId) as Promise<ActionResult>,
    sitPet: (id: string, sitting: boolean) => rpcInvoke('world:sit-pet', id, sitting) as Promise<ActionResult>,
    followPet: (id: string, follow: boolean) => rpcInvoke('world:pet-follow', id, follow) as Promise<ActionResult>,
    setPetLayer: (id: string, layer: 'desktop' | 'top') => rpcInvoke('world:pet-layer', id, layer) as Promise<ActionResult>,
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
    addTask: (title: string, category: CompanionTaskCategory, meta?: { dueAt?: string; priority?: 'low' | 'normal' | 'high'; note?: string }) => rpcInvoke('companion:add-task', title, category, meta) as Promise<CompanionSnapshot>,
    toggleTask: (id: string) => rpcInvoke('companion:toggle-task', id) as Promise<CompanionSnapshot>,
    removeTask: (id: string) => rpcInvoke('companion:remove-task', id) as Promise<CompanionSnapshot>,
    addSubtask: (taskId: string, title: string) => rpcInvoke('companion:add-subtask', taskId, title) as Promise<CompanionSnapshot>,
    toggleSubtask: (taskId: string, subtaskId: string) => rpcInvoke('companion:toggle-subtask', taskId, subtaskId) as Promise<CompanionSnapshot>,
    removeSubtask: (taskId: string, subtaskId: string) => rpcInvoke('companion:remove-subtask', taskId, subtaskId) as Promise<CompanionSnapshot>,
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
    showDashboard: () => rpcInvoke('window:show-dashboard') as Promise<void>,
    hideReminder: () => rpcInvoke('window:hide-reminder') as Promise<void>,
    hideDashboard: () => rpcInvoke('window:hide-dashboard') as Promise<void>,
    setDashboardHeight: (height: number) => rpcInvoke('window:set-dashboard-height', height) as Promise<void>,
    hidePet: () => rpcInvoke('window:hide-pet') as Promise<void>,
  },
  runtime: {
    ready: (report: RuntimeReadyReport) => rpcInvoke('runtime:ready', report) as Promise<void>,
    fail: (report: RuntimeFailureReport) => rpcInvoke('runtime:fail', report) as Promise<void>,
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
    onSurvival: (listener) => subscribe<SurvivalSnapshot>('survival:changed', listener),
    onInventory: (listener) => subscribe<InventorySnapshot>('inventory:changed', listener),
    onEquipment: (listener) => subscribe<EquipmentSnapshot>('equipment:changed', listener),
    onWorld: (listener) => subscribe<WorldSnapshot>('world:state', listener),
    onWorldEvent: (listener) => subscribe<WorldEvent>('world:event', listener),
    onWorldMenu: (listener) => subscribe<WorldMenuPayload>('world:menu', listener),
    onWorldMenuClose: (listener) => subscribe<void>('world:menu-close', listener),
    onClickThrough: (listener) => subscribe<boolean>('settings:click-through', listener),
    onCompanion: (listener) => subscribe<CompanionSnapshot>('companion:state', listener),
    onCompanionFocusDue: (listener) => subscribe<{ mode: 'focus' | 'break'; minutes: number; completedCount: number; streak: number }>('companion:focus-due', listener),
    onReaction: (listener) => subscribe<PetReaction>('pet:reaction', listener),
    onPetInteraction: (listener) => subscribe<PetInteractionEvent>('pet:interaction', listener),
    onDesktopMask: (listener) => subscribe<DesktopMaskPayload>('world:desktop-mask', listener),
  },
};

contextBridge.exposeInMainWorld('petAPI', api);
if (process.env.PET_E2E === '1') {
  contextBridge.exposeInMainWorld('__petE2E', {
    snapshot: () => rpcInvoke('runtime:e2e-snapshot'),
    quit: () => rpcInvoke('runtime:e2e-quit'),
  });
}

function currentRole(): 'pet' | 'dashboard' | 'reminder' | 'world' | undefined {
  const pathname = window.location.pathname;
  if (pathname.includes('/pet_window/')) return 'pet';
  if (pathname.includes('/dashboard_window/')) return 'dashboard';
  if (pathname.includes('/reminder_window/')) return 'reminder';
  if (pathname.includes('/world_window/')) return 'world';
  return undefined;
}

function reportRendererFailure(message: string): void {
  const role = currentRole();
  if (!role) return;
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
  window.setTimeout(() => {
    void rpcInvoke('runtime:renderer-ready', { role, bootstrapComplete: true });
  }, 0);
});
