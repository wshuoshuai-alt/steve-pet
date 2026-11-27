import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  ActionResult, CompanionSnapshot, CompanionTaskCategory, CursorDrop, DesktopMaskPayload, EquipmentSnapshot, InventorySnapshot, InteractionResult, InteractionSpec, ItemDestroyResult, ItemDropResult, PetAPI, PetNotice,
  PetInteractionEvent, PetProfile, PetReaction, PetStats, Reminder, ReminderCard, ReminderPrefs, RuntimeFailureReport, RuntimeReadyReport, Settings, SlotRef, StateActivity,
  SurvivalSnapshot, TypingStatus, WorldEvent, WorldMenuPayload, WorldSnapshot,
} from './shared/contracts';
import type { ItemStack } from './shared/mc-catalog';

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: PetAPI = {
  profile: {
    get: () => ipcRenderer.invoke('profile:get') as Promise<PetProfile>,
    update: (input) => ipcRenderer.invoke('profile:update', input) as Promise<PetProfile>,
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<Settings>,
    update: (patch) => ipcRenderer.invoke('settings:update', patch) as Promise<Settings>,
  },
  system: {
    getAutoLaunch: () => ipcRenderer.invoke('system:get-auto-launch') as Promise<boolean>,
    setAutoLaunch: (enabled) => ipcRenderer.invoke('system:set-auto-launch', enabled) as Promise<boolean>,
  },
  reminders: {
    list: () => ipcRenderer.invoke('reminders:list') as Promise<Reminder[]>,
    save: (input) => ipcRenderer.invoke('reminders:save', input) as Promise<Reminder>,
    remove: (id) => ipcRenderer.invoke('reminders:remove', id) as Promise<boolean>,
  },
  notices: {
    pending: () => ipcRenderer.invoke('notices:pending') as Promise<PetNotice[]>,
    ack: (id) => ipcRenderer.invoke('notices:ack', id) as Promise<boolean>,
  },
  cards: {
    list: () => ipcRenderer.invoke('cards:list') as Promise<ReminderCard[]>,
    complete: (id) => ipcRenderer.invoke('cards:complete', id) as Promise<boolean>,
    snooze: (id, minutes) => ipcRenderer.invoke('cards:snooze', id, minutes) as Promise<boolean>,
    dismiss: (id) => ipcRenderer.invoke('cards:dismiss', id) as Promise<boolean>,
  },
  prefs: {
    get: () => ipcRenderer.invoke('prefs:get') as Promise<ReminderPrefs>,
    update: (patch) => ipcRenderer.invoke('prefs:update', patch) as Promise<ReminderPrefs>,
  },
  interactions: {
    list: () => ipcRenderer.invoke('interactions:list') as Promise<InteractionSpec[]>,
    trigger: (id) => ipcRenderer.invoke('interactions:trigger', id) as Promise<InteractionResult>,
    stats: () => ipcRenderer.invoke('interactions:stats') as Promise<PetStats>,
  },
  survival: {
    get: () => ipcRenderer.invoke('survival:get') as Promise<SurvivalSnapshot>,
  },
  inventory: {
    get: () => ipcRenderer.invoke('inventory:get') as Promise<InventorySnapshot>,
    equipment: () => ipcRenderer.invoke('inventory:equipment') as Promise<EquipmentSnapshot>,
    creative: () => ipcRenderer.invoke('inventory:creative') as Promise<unknown>,
    take: (ref: SlotRef) => ipcRenderer.invoke('inventory:take', ref) as Promise<CursorDrop>,
    put: (ref: SlotRef, stack: ItemStack) => ipcRenderer.invoke('inventory:put', ref, stack) as Promise<{ remaining: ItemStack | null; snapshot: InventorySnapshot }>,
    quickMove: (ref: SlotRef) => ipcRenderer.invoke('inventory:quick-move', ref) as Promise<InventorySnapshot>,
    select: (index: number) => ipcRenderer.invoke('inventory:select', index) as Promise<InventorySnapshot>,
    give: (id: string, count?: number) => ipcRenderer.invoke('inventory:give', id, count) as Promise<InventorySnapshot>,
    dropCursor: (stack: ItemStack, count?: number) => ipcRenderer.invoke('inventory:drop-cursor', stack, count) as Promise<ItemDropResult>,
    dropSlot: (ref: SlotRef, count?: number) => ipcRenderer.invoke('inventory:drop-slot', ref, count) as Promise<ItemDropResult>,
    destroyCursor: (stack: ItemStack, count?: number) => ipcRenderer.invoke('inventory:destroy-cursor', stack, count) as Promise<ItemDestroyResult>,
    destroySlot: (ref: SlotRef, count?: number) => ipcRenderer.invoke('inventory:destroy-slot', ref, count) as Promise<ItemDestroyResult>,
  },
  actions: {
    feed: (itemId: string, slot?: SlotRef) => ipcRenderer.invoke('action:feed', itemId, slot) as Promise<ActionResult>,
    drink: (itemId: string, slot?: SlotRef) => ipcRenderer.invoke('action:drink', itemId, slot) as Promise<ActionResult>,
    placeBlock: (blockId?: string) => ipcRenderer.invoke('action:place-block', blockId) as Promise<ActionResult>,
    placeTnt: () => ipcRenderer.invoke('action:place-tnt') as Promise<ActionResult>,
    sleep: () => ipcRenderer.invoke('action:sleep') as Promise<ActionResult>,
    wake: () => ipcRenderer.invoke('action:wake') as Promise<ActionResult>,
    useBucket: (fluid: 'water' | 'lava' | 'empty') => ipcRenderer.invoke('action:bucket', fluid) as Promise<ActionResult>,
  },
  world: {
    get: () => ipcRenderer.invoke('world:get') as Promise<WorldSnapshot>,
    hover: (id: string | null) => ipcRenderer.invoke('world:hover', id) as Promise<void>,
    contextMenu: (id: string, x?: number, y?: number) => ipcRenderer.invoke('world:context', id, x, y) as Promise<void>,
    menuSelect: (id: string) => ipcRenderer.invoke('world:menu-select', id) as Promise<void>,
    menuClose: () => ipcRenderer.invoke('world:menu-close') as Promise<void>,
    pickup: (id: string) => ipcRenderer.invoke('world:pickup', id) as Promise<ActionResult>,
    state: () => ipcRenderer.invoke('world:get') as Promise<WorldSnapshot>,
    selectCell: (col: number, row: number) => ipcRenderer.invoke('world:select-cell', col, row) as Promise<WorldSnapshot>,
    clearSelection: () => ipcRenderer.invoke('world:clear-selection') as Promise<WorldSnapshot>,
    placeBlock: (blockId: string | undefined, cell?: { col: number; row: number }) => ipcRenderer.invoke('world:place-block', blockId, cell) as Promise<ActionResult>,
    placeTnt: (cell?: { col: number; row: number }) => ipcRenderer.invoke('world:place-tnt', cell) as Promise<ActionResult>,
    placeBed: (cell?: { col: number; row: number }) => ipcRenderer.invoke('world:place-bed', cell) as Promise<ActionResult>,
    hoe: (id: string) => ipcRenderer.invoke('world:hoe', id) as Promise<ActionResult>,
    plant: (id: string, seedItemId: string) => ipcRenderer.invoke('world:plant', id, seedItemId) as Promise<ActionResult>,
    harvest: (id: string) => ipcRenderer.invoke('world:harvest', id) as Promise<ActionResult>,
    boneMeal: (id: string) => ipcRenderer.invoke('world:bone-meal', id) as Promise<ActionResult>,
    work: (id: string) => ipcRenderer.invoke('world:work', id) as Promise<ActionResult>,
    stopWork: () => ipcRenderer.invoke('world:stop-work') as Promise<ActionResult>,
    moveObject: (id: string, cell: { col: number; row: number }) => ipcRenderer.invoke('world:move-object', id, cell) as Promise<ActionResult>,
    deleteObject: (id: string) => ipcRenderer.invoke('world:delete-object', id) as Promise<ActionResult>,
    spawnPet: (species: 'wolf' | 'cat', cell?: { col: number; row: number }) => ipcRenderer.invoke('world:spawn-pet', species, cell) as Promise<ActionResult>,
    feedPet: (id: string, itemId: string) => ipcRenderer.invoke('world:feed-pet', id, itemId) as Promise<ActionResult>,
    sitPet: (id: string, sitting: boolean) => ipcRenderer.invoke('world:sit-pet', id, sitting) as Promise<ActionResult>,
    followPet: (id: string, follow: boolean) => ipcRenderer.invoke('world:pet-follow', id, follow) as Promise<ActionResult>,
    setPetLayer: (id: string, layer: 'desktop' | 'top') => ipcRenderer.invoke('world:pet-layer', id, layer) as Promise<ActionResult>,
    petInteract: (id: string, action: 'feed' | 'pet' | 'carry' | 'putdown', itemId?: string) =>
      ipcRenderer.invoke('world:pet-interact', id, action, itemId) as Promise<ActionResult>,
    maskSnapshot: () => ipcRenderer.invoke('world:mask-snapshot') as Promise<DesktopMaskPayload>,
  },
  files: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
    put: (paths) => ipcRenderer.invoke('files:put', paths),
    openPocket: () => ipcRenderer.invoke('files:open-pocket') as Promise<void>,
  },
  companion: {
    get: () => ipcRenderer.invoke('companion:get') as Promise<CompanionSnapshot>,
    startFocus: (minutes: number, mode?: 'focus' | 'break') => ipcRenderer.invoke('companion:start-focus', minutes, mode) as Promise<CompanionSnapshot>,
    cancelFocus: () => ipcRenderer.invoke('companion:cancel-focus') as Promise<CompanionSnapshot>,
    startBreak: () => ipcRenderer.invoke('companion:start-break') as Promise<CompanionSnapshot>,
    addTask: (title: string, category: CompanionTaskCategory, meta?: { dueAt?: string; priority?: 'low' | 'normal' | 'high'; note?: string }) => ipcRenderer.invoke('companion:add-task', title, category, meta) as Promise<CompanionSnapshot>,
    toggleTask: (id: string) => ipcRenderer.invoke('companion:toggle-task', id) as Promise<CompanionSnapshot>,
    removeTask: (id: string) => ipcRenderer.invoke('companion:remove-task', id) as Promise<CompanionSnapshot>,
    addSubtask: (taskId: string, title: string) => ipcRenderer.invoke('companion:add-subtask', taskId, title) as Promise<CompanionSnapshot>,
    toggleSubtask: (taskId: string, subtaskId: string) => ipcRenderer.invoke('companion:toggle-subtask', taskId, subtaskId) as Promise<CompanionSnapshot>,
    removeSubtask: (taskId: string, subtaskId: string) => ipcRenderer.invoke('companion:remove-subtask', taskId, subtaskId) as Promise<CompanionSnapshot>,
  },
  window: {
    beginDrag: () => ipcRenderer.invoke('window:drag-begin') as Promise<void>,
    updateDrag: () => ipcRenderer.invoke('window:drag-update') as Promise<void>,
    endDrag: () => ipcRenderer.invoke('window:drag-end') as Promise<void>,
    dashboardDragBegin: () => ipcRenderer.invoke('window:dashboard-drag-begin') as Promise<void>,
    dashboardDragUpdate: () => ipcRenderer.invoke('window:dashboard-drag-update') as Promise<void>,
    dashboardDragEnd: () => ipcRenderer.invoke('window:dashboard-drag-end') as Promise<void>,
    showContextMenu: (x?: number, y?: number) => ipcRenderer.invoke('window:show-context-menu', x, y) as Promise<void>,
    showReminder: () => ipcRenderer.invoke('window:show-reminder') as Promise<void>,
    showDashboard: () => ipcRenderer.invoke('window:show-dashboard') as Promise<void>,
    hideReminder: () => ipcRenderer.invoke('window:hide-reminder') as Promise<void>,
    hideDashboard: () => ipcRenderer.invoke('window:hide-dashboard') as Promise<void>,
    setDashboardHeight: (height: number) => ipcRenderer.invoke('window:set-dashboard-height', height) as Promise<void>,
    hidePet: () => ipcRenderer.invoke('window:hide-pet') as Promise<void>,
  },
  runtime: {
    ready: (report: RuntimeReadyReport) => ipcRenderer.invoke('runtime:ready', report) as Promise<void>,
    fail: (report: RuntimeFailureReport) => ipcRenderer.invoke('runtime:fail', report) as Promise<void>,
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
    snapshot: () => ipcRenderer.invoke('runtime:e2e-snapshot'),
    quit: () => ipcRenderer.invoke('runtime:e2e-quit'),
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
  void ipcRenderer.invoke('runtime:renderer-failed', { role, message });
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
    void ipcRenderer.invoke('runtime:renderer-ready', { role, bootstrapComplete: true });
  }, 0);
});
