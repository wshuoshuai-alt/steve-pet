import spec from '../../../pet-spec.json';
import type {
  CompanionSnapshot, CompanionSubtask, CompanionTaskCategory, EquipmentSnapshot, InventorySnapshot, ItemStack, PetProfile, PetSpec, PetStats, Settings,
  SlotRef, SurvivalSnapshot,
} from '../../shared/contracts';
import {
  CREATIVE_CATEGORIES, ITEM_CATALOG, type CreativeCategory, type ItemDef, type SurvivalEffect,
} from '../../shared/mc-catalog';
import { MC_BLOCK_TEXTURES, MC_GUI_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../../shared/mc-assets';
import './index.css';

// 桌宠运行帧仍属于工程素材契约的一部分，这里保留递归导入，确保打包后帧素材齐全。
require.context('../../assets/pet', true, /\.png$/i);

const petSpec = spec as PetSpec;
const api = window.petAPI;

document.title = `${petSpec.character.displayName}的小屋`;

const dirtTexture = MC_GUI_TEXTURES['gui/options_background.png'];
if (dirtTexture) document.documentElement.style.setProperty('--mc-dirt', `url("${dirtTexture}")`);
const oakTexture = MC_BLOCK_TEXTURES['block/oak_planks.png'];
if (oakTexture) document.documentElement.style.setProperty('--mc-oak-planks', `url("${oakTexture}")`);
const spruceTexture = MC_BLOCK_TEXTURES['block/spruce_planks.png'];
if (spruceTexture) document.documentElement.style.setProperty('--mc-spruce-planks', `url("${spruceTexture}")`);
const cobbleTexture = MC_BLOCK_TEXTURES['block/cobblestone.png'];
if (cobbleTexture) document.documentElement.style.setProperty('--mc-cobblestone', `url("${cobbleTexture}")`);
const lanternTexture = MC_BLOCK_TEXTURES['block/lantern.png'];
if (lanternTexture) document.documentElement.style.setProperty('--mc-lantern', `url("${lanternTexture}")`);
const chestTexture = MC_BLOCK_TEXTURES['entity/chest/normal.png'];
if (chestTexture) document.documentElement.style.setProperty('--mc-chest', `url("${chestTexture}")`);
const barrelTexture = MC_BLOCK_TEXTURES['block/barrel_side.png'];
if (barrelTexture) document.documentElement.style.setProperty('--mc-barrel', `url("${barrelTexture}")`);
const inventoryTexture = MC_GUI_TEXTURES['gui/container/inventory.png'];
if (inventoryTexture) document.documentElement.style.setProperty('--mc-inventory', `url("${inventoryTexture}")`);
const slotTexture = MC_GUI_TEXTURES['gui/slot.png'];
if (slotTexture) document.documentElement.style.setProperty('--mc-slot', `url("${slotTexture}")`);
const skinTexture = MC_SKINS['entity/player/wide/steve.png'] ?? Object.values(MC_SKINS)[0];
if (skinTexture) document.documentElement.style.setProperty('--mc-skin', `url("${skinTexture}")`);

function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element;
}

function drawAvatar(): void {
  const canvas = $('avatar') as HTMLCanvasElement;
  const skin = MC_SKINS['entity/player/wide/steve.png'];
  if (!skin) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.imageSmoothingEnabled = false;
  const image = new Image();
  image.onload = () => {
    context.clearRect(0, 0, 64, 64);
    // 原版皮肤头部正面 (8,8) 8×8。
    context.drawImage(image, 8, 8, 8, 8, 0, 0, 64, 64);
  };
  image.src = skin;
}
drawAvatar();

// ---------- 原版 HUD 图标 ----------
const ICON_RECTS: Record<string, [number, number]> = {
  heartEmpty: [16, 0],
  heartFull: [52, 0],
  heartHalf: [61, 0],
  heartAbsorb: [70, 0],
  foodEmpty: [16, 27],
  foodFull: [52, 27],
  foodHalf: [61, 27],
  armorFull: [34, 9],
  armorHalf: [25, 9],
  armorEmpty: [16, 9],
  bubble: [34, 18],
};
const iconCache: Record<string, string> = {};
let iconsReady = false;
const iconsImage = new Image();
iconsImage.onload = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 9;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.imageSmoothingEnabled = false;
  for (const [name, [x, y]] of Object.entries(ICON_RECTS)) {
    context.clearRect(0, 0, 9, 9);
    context.drawImage(iconsImage, x, y, 9, 9, 0, 0, 9, 9);
    iconCache[name] = canvas.toDataURL('image/png');
  }
  iconsReady = true;
  if (lastSurvival) renderSurvival(lastSurvival);
};
iconsImage.src = MC_GUI_TEXTURES['gui/icons.png'] || '';

function iconImage(name: string): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'mc-icon';
  image.alt = '';
  if (iconCache[name]) image.src = iconCache[name];
  return image;
}

function itemTexture(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  const def = ITEM_CATALOG[id];
  if (!def) return undefined;
  const texture = `${def.texture}.png`;
  return MC_ITEM_TEXTURES[texture] ?? MC_BLOCK_TEXTURES[texture] ?? MC_SKINS[texture];
}

function itemName(id: string | null | undefined): string {
  if (!id) return '空';
  return ITEM_CATALOG[id]?.name ?? id;
}

function itemIcon(id: string | null | undefined): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'inv-item';
  image.alt = itemName(id);
  const source = itemTexture(id);
  if (source) image.src = source;
  return image;
}

function effectIcon(effect: SurvivalEffect): string | undefined {
  return MC_SKINS[`${effect.icon}.png`];
}

// ---------- 基本信息 ----------
const petNameEl = $('pet-name');
const petTitleEl = $('pet-title');
const petPersonalityEl = $('pet-personality');
const windowTitle = $('window-title');
const nameInput = $('name-input') as HTMLInputElement;
const titleInput = $('title-input') as HTMLInputElement;
const personalityInput = $('personality-input') as HTMLInputElement;
const profileHint = $('profile-hint');

let currentProfile: PetProfile = {
  displayName: petSpec.character.displayName,
  title: '方块世界居民',
  personality: [...petSpec.character.personality],
};

function applyProfile(profile: PetProfile): void {
  currentProfile = profile;
  petNameEl.textContent = profile.displayName;
  petTitleEl.textContent = profile.title;
  petPersonalityEl.textContent = profile.personality.join('、');
  windowTitle.textContent = `${profile.displayName}的小屋`;
  document.title = `${profile.displayName}的小屋`;
  if (document.activeElement !== nameInput) nameInput.value = profile.displayName;
  if (document.activeElement !== titleInput) titleInput.value = profile.title;
  if (document.activeElement !== personalityInput) personalityInput.value = profile.personality.join('、');
}

async function loadProfile(): Promise<void> {
  try {
    const profile = await api?.profile.get();
    if (profile) applyProfile(profile);
  } catch (error) {
    console.error('Failed to load profile:', error);
    applyProfile(currentProfile);
  }
}

async function saveProfile(): Promise<void> {
  const displayName = nameInput.value.trim();
  const title = titleInput.value.trim();
  const personality = personalityInput.value
    .split(/[、,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (displayName.length < 1 || displayName.length > 16) {
    profileHint.textContent = '昵称需要 1-16 个字。';
    return;
  }
  if (personality.length > 8 || personality.some((item) => item.length > 12)) {
    profileHint.textContent = '性格最多 8 个词，每个词最多 12 个字。';
    return;
  }
  try {
    const profile = await api?.profile.update({ displayName, title, personality });
    if (profile) {
      applyProfile(profile);
      profileHint.textContent = '基本信息已保存，史蒂夫的台词和气泡会马上使用新资料。';
    }
  } catch (error) {
    console.error('Failed to update profile:', error);
    profileHint.textContent = '保存失败，主进程拒绝了这份资料。';
  }
}
$('save-profile').addEventListener('click', () => void saveProfile());
personalityInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void saveProfile();
});
api?.events.onProfile(applyProfile);

// ---------- 状态与生存 ----------
let lastSurvival: SurvivalSnapshot | null = null;

function buildBar(container: HTMLElement, points: number, maxPoints: number, fullName: string, halfName: string, emptyName: string): void {
  container.replaceChildren();
  const icons = Math.ceil(maxPoints / 2);
  for (let index = 0; index < icons; index += 1) {
    const threshold = index * 2;
    let name = emptyName;
    if (points > threshold + 1) name = fullName;
    else if (points > threshold) name = halfName;
    container.appendChild(iconImage(name));
  }
}

function buildAir(container: HTMLElement, airMs: number, maxAirMs: number): void {
  container.replaceChildren();
  const ratio = maxAirMs > 0 ? Math.max(0, Math.min(1, airMs / maxAirMs)) : 1;
  const bubbles = Math.ceil(ratio * 10);
  for (let index = 0; index < bubbles; index += 1) container.appendChild(iconImage('bubble'));
}

function renderSurvival(snapshot: SurvivalSnapshot): void {
  lastSurvival = snapshot;
  if (!iconsReady) return;

  const healthValue = $('health-value');
  const hungerValue = $('hunger-value');
  const armorValue = $('armor-value');
  const airRow = $('air-row');
  const airValue = $('air-value');

  const hearts = $('hearts');
  buildBar(hearts, snapshot.health, snapshot.maxHealth, 'heartFull', 'heartHalf', 'heartEmpty');
  if (snapshot.absorption > 0) {
    const extra = Math.min(10, Math.ceil(snapshot.absorption / 2));
    for (let index = 0; index < extra; index += 1) hearts.appendChild(iconImage('heartAbsorb'));
  }
  healthValue.textContent = `${Math.max(0, snapshot.health)} / ${snapshot.maxHealth}`;

  buildBar($('hunger'), snapshot.hunger, 20, 'foodFull', 'foodHalf', 'foodEmpty');
  hungerValue.textContent = `${snapshot.hunger} / 20`;

  buildBar($('armor-bar'), snapshot.armorPoints, 20, 'armorFull', 'armorHalf', 'armorEmpty');
  armorValue.textContent = `${snapshot.armorPoints}${snapshot.armorToughness > 0 ? ` / 韧性 ${snapshot.armorToughness}` : ''}`;

  const showAir = snapshot.inWater || snapshot.air < snapshot.maxAir;
  airRow.hidden = !showAir;
  if (showAir) {
    buildAir($('air-bar'), snapshot.air, snapshot.maxAir);
    airValue.textContent = `${(snapshot.air / 1000).toFixed(1)}s`;
  }

  const effects = $('effects');
  effects.replaceChildren();
  if (snapshot.effects.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'mc-hint';
    empty.textContent = '没有药水效果';
    effects.appendChild(empty);
  } else {
    for (const effect of snapshot.effects) {
      const chip = document.createElement('div');
      chip.className = 'mc-effect';
      const image = document.createElement('img');
      image.alt = effect.name;
      const source = effectIcon(effect);
      if (source) image.src = source;
      const label = document.createElement('span');
      label.textContent = `${effect.name}${effect.amplifier > 0 ? ` ${effect.amplifier + 1}` : ''}`;
      const remaining = document.createElement('small');
      const seconds = Math.max(0, Math.round((Date.parse(effect.endsAt) - Date.now()) / 1000));
      remaining.textContent = seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '结束';
      chip.append(image, label, remaining);
      effects.appendChild(chip);
    }
  }
}

// ---------- 统计 ----------
function updateStats(stats: PetStats): void {
  $('affection').textContent = String(stats.affection);
  $('mood').textContent = String(stats.mood);
  $('today-interactions').textContent = String(stats.todayInteractions);
  const minutes = $('companion-minutes');
  const unit = document.createElement('small');
  unit.textContent = '分钟';
  minutes.replaceChildren(String(stats.companionMinutes), unit);
}

async function loadStats(): Promise<void> {
  try {
    const stats = await api?.interactions.stats();
    if (stats) updateStats(stats);
  } catch (error) {
    console.error('Failed to load stats:', error);
  }
}

// ---------- 背包 ----------
let currentInventory: InventorySnapshot | null = null;
let currentEquipment: EquipmentSnapshot | null = null;
let cursorStack: ItemStack | null = null;
const inventorySlots = $('inventory-slots');
const cursorInfo = $('cursor-info');
let actionStatusMessage: string | null = null;
let actionStatusTimer: number | undefined;

function setActionStatus(message: string): void {
  actionStatusMessage = message;
  cursorInfo.textContent = message;
  if (actionStatusTimer !== undefined) window.clearTimeout(actionStatusTimer);
  // 背包广播会在销毁后立刻刷新一次；用两秒状态提示保住“销毁了什么”的反馈。
  actionStatusTimer = window.setTimeout(() => {
    actionStatusMessage = null;
    updateCursor();
  }, 2000);
}

const cursorStackEl = $('cursor-stack');
const cursorIcon = $('cursor-icon') as HTMLImageElement;
const cursorCount = $('cursor-count');

const INV_AREAS: Array<{ area: 'main' | 'armor' | 'offhand'; index: number; left: number; top: number }> = [];
for (let index = 0; index < 4; index += 1) {
  INV_AREAS.push({ area: 'armor', index, left: 16, top: 16 + index * 36 });
}
INV_AREAS.push({ area: 'offhand', index: 0, left: 154, top: 124 });
// 原版 36 格主背包：0–8 是快捷栏，9–35 是 27 格背包。GUI 上 27 格在上面、快捷栏在最下面。
for (let index = 0; index < 27; index += 1) {
  const row = Math.floor(index / 9);
  const column = index % 9;
  INV_AREAS.push({
    area: 'main',
    index: 9 + index,
    left: 16 + column * 36,
    top: 168 + row * 36,
  });
}
for (let index = 0; index < 9; index += 1) {
  INV_AREAS.push({
    area: 'main',
    index,
    left: 16 + index * 36,
    top: 284,
  });
}

function stackAt(ref: SlotRef): ItemStack | null {
  if (!currentInventory) return null;
  if (ref.area === 'offhand') return currentInventory.offhand;
  if (ref.area === 'armor') return currentInventory.armor[ref.index] ?? null;
  return currentInventory.main[ref.index] ?? null;
}

function renderInventory(snapshot: InventorySnapshot): void {
  currentInventory = snapshot;
  inventorySlots.replaceChildren();
  for (const slot of INV_AREAS) {
    const element = document.createElement('div');
    element.className = 'inv-slot';
    element.style.left = `${slot.left}px`;
    element.style.top = `${slot.top}px`;
    element.dataset.area = slot.area;
    element.dataset.index = String(slot.index);
    if (slot.area === 'main' && slot.index < 9 && slot.index === snapshot.selected) {
      element.classList.add('selected');
    }
    const stack = stackAt(slot);
    if (stack) {
      const def = ITEM_CATALOG[stack.id];
      element.appendChild(itemIcon(stack.id));
      if (def?.glint) {
        const glow = document.createElement('span');
        glow.className = 'inv-glow';
        element.appendChild(glow);
      }
      if (stack.count > 1) {
        const count = document.createElement('span');
        count.className = 'inv-count';
        count.textContent = String(stack.count);
        element.appendChild(count);
      }
      element.title = `${def?.name ?? stack.id} × ${stack.count}`;
    }
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (event.button === 2) void clickSlot(slot, true);
      else if (event.button === 0) void clickSlot(slot, false);
    });
    element.addEventListener('contextmenu', (event) => event.preventDefault());
    inventorySlots.appendChild(element);
  }

  const hand = currentEquipment?.mainHand;
  $('hand-summary').textContent = `主手：${hand ? `${itemName(hand.id)} × ${hand.count}` : '空'}`;
  if (currentEquipment) renderEquipment(currentEquipment);
  updateHotbarSelector(snapshot);
  updateCursor();
}

function renderEquipment(equipment: EquipmentSnapshot): void {
  currentEquipment = equipment;
  const container = $('equipment-summary');
  container.replaceChildren();
  const rows: Array<[string, string]> = [
    ['主手', equipment.mainHand ? `${itemName(equipment.mainHand.id)} × ${equipment.mainHand.count}` : '空'],
    ['副手', equipment.offhand ? `${itemName(equipment.offhand.id)} × ${equipment.offhand.count}` : '空'],
    ['头盔', equipment.armor[0] ? itemName(equipment.armor[0]!.id) : '空'],
    ['胸甲', equipment.armor[1] ? itemName(equipment.armor[1]!.id) : '空'],
    ['护腿', equipment.armor[2] ? itemName(equipment.armor[2]!.id) : '空'],
    ['靴子', equipment.armor[3] ? itemName(equipment.armor[3]!.id) : '空'],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement('div');
    row.className = 'mc-equipment-row';
    const strong = document.createElement('strong');
    strong.textContent = label;
    const span = document.createElement('span');
    span.textContent = value;
    row.append(strong, span);
    container.appendChild(row);
  }
  $('hand-summary').textContent = `主手：${equipment.mainHand ? `${itemName(equipment.mainHand.id)} × ${equipment.mainHand.count}` : '空'}`;
}

function updateHotbarSelector(snapshot: InventorySnapshot): void {
  const container = $('hotbar-selector');
  if (!container) return;
  container.replaceChildren();
  for (let index = 0; index < 9; index += 1) {
    const stack = snapshot.main[index];
    const button = document.createElement('button');
    button.className = `hotbar-slot-btn${snapshot.selected === index ? ' active' : ''}`;
    button.textContent = String(index + 1);
    button.title = stack ? itemName(stack.id) : '空';
    button.addEventListener('click', async () => {
      try {
        await api?.inventory.select(index);
      } catch (error) {
        console.error('Failed to select hotbar slot:', error);
      }
    });
    container.appendChild(button);
  }
}

function updateCursor(): void {
  const inventoryPage = document.getElementById('tab-inventory');
  const carrying = Boolean(cursorStack);
  inventoryPage?.classList.toggle('carrying', carrying);
  // 先同步光标上的图标和数量，再决定提示文字。
  // 之前状态提示会提前 return，导致图标仍保持上一次的 hidden 状态，
  // 看起来像“物品消失了但背包还在拿着”。状态提示只影响文字，绝不能影响图标。
  if (cursorStack) {
    const source = itemTexture(cursorStack.id);
    cursorStackEl.hidden = false;
    cursorIcon.src = source ?? '';
    cursorCount.textContent = cursorStack.count > 1 ? String(cursorStack.count) : '';
    if (!actionStatusMessage) cursorInfo.textContent = `${itemName(cursorStack.id)} × ${cursorStack.count} · 点下方空白处销毁整组`;
  } else {
    cursorStackEl.hidden = true;
    if (!actionStatusMessage) cursorInfo.textContent = '空';
  }
  if (actionStatusMessage) cursorInfo.textContent = actionStatusMessage;
}

/** 只销毁鼠标光标上拿着的一整组；不再依赖选中快捷栏，也没有按钮。 */
let destroyBusy = false;
let lastDestroyAt = 0;
async function destroyCursorStack(): Promise<boolean> {
  if (!api || !cursorStack || destroyBusy) return false;
  if (Date.now() - lastDestroyAt < 450) return false;
  lastDestroyAt = Date.now();
  destroyBusy = true;
  const stackToDestroy = cursorStack;
  try {
    const result = await api.inventory.destroyCursor(stackToDestroy, stackToDestroy.count);
    cursorStack = result.remaining;
    if (result.snapshot) renderInventory(result.snapshot);
    setActionStatus(result.ok ? `🗑️ ${result.message}` : `⚠️ ${result.message}`);
    return result.ok;
  } catch (error) {
    console.error('Destroy held item failed:', error);
    setActionStatus(error instanceof Error ? `⚠️ ${error.message}` : '⚠️ 销毁失败');
    return false;
  } finally {
    destroyBusy = false;
  }
}

// 鼠标拿起物品后，点击背包面板/创造物品区的空白处即整组销毁。
const inventoryPage = $('tab-inventory');
inventoryPage.addEventListener('click', (event) => {
  if (!cursorStack) return;
  const target = event.target as HTMLElement;
  if (target.closest('.inv-slot, .creative-item, .creative-tab, .hotbar-slot-btn, button, input, .mc-tab')) return;
  const blankZone = target.closest('#inventory-panel, .creative-grid-wrap, #inventory-drop-zone') ?? (target === inventoryPage ? target : null);
  if (!blankZone) return;
  event.preventDefault();
  event.stopPropagation();
  void destroyCursorStack();
});

document.addEventListener('pointermove', (event) => {
  cursorStackEl.style.left = `${event.clientX}px`;
  cursorStackEl.style.top = `${event.clientY}px`;
});

async function clickSlot(slot: { area: 'main' | 'armor' | 'offhand'; index: number }, right: boolean): Promise<void> {
  if (!api) return;
  const ref: SlotRef = { area: slot.area, index: slot.index };
  try {
    if (right) {
      if (cursorStack) {
        const stackInSlot = stackAt(ref);
        if (stackInSlot && stackInSlot.id !== cursorStack.id) return;
        if (!stackInSlot || stackInSlot.count < (ITEM_CATALOG[stackInSlot.id]?.maxStack ?? 64)) {
          const result = await api.inventory.put(ref, { id: cursorStack.id, count: 1 });
          cursorStack = cursorStack.count > 1 ? { id: cursorStack.id, count: cursorStack.count - 1 } : null;
          if (result.remaining) cursorStack = result.remaining;
          if (result.snapshot) renderInventory(result.snapshot);
        }
      } else {
        const stack = stackAt(ref);
        if (!stack || stack.count < 2) return;
        const take = await api.inventory.take(ref);
        if (!take.stack) return;
        const half = Math.ceil(take.stack.count / 2);
        const rest = take.stack.count - half;
        const placed = await api.inventory.put(ref, { id: take.stack.id, count: half });
        cursorStack = rest > 0 ? { id: take.stack.id, count: rest } : null;
        if (placed.snapshot) renderInventory(placed.snapshot);
        updateCursor();
      }
      return;
    }

    if (cursorStack) {
      const result = await api.inventory.put(ref, cursorStack);
      cursorStack = result.remaining;
      if (result.snapshot) renderInventory(result.snapshot);
    } else {
      const result = await api.inventory.take(ref);
      if (result.stack) {
        cursorStack = result.stack;
        if (result.snapshot) renderInventory(result.snapshot);
      }
    }
    updateCursor();
  } catch (error) {
    console.error('Inventory click failed:', error);
    cursorInfo.textContent = error instanceof Error ? error.message : '这个格子放不进去';
  }
}

async function loadInventory(): Promise<void> {
  try {
    const snapshot = await api?.inventory.get();
    if (snapshot) renderInventory(snapshot);
    const equipment = await api?.inventory.equipment();
    if (equipment) renderEquipment(equipment);
  } catch (error) {
    console.error('Failed to load inventory:', error);
  }
}

async function loadSurvival(): Promise<void> {
  try {
    const snapshot = await api?.survival.get();
    if (snapshot) renderSurvival(snapshot);
  } catch (error) {
    console.error('Failed to load survival:', error);
  }
}

api?.events.onSurvival((snapshot) => renderSurvival(snapshot));
api?.events.onInventory((snapshot) => renderInventory(snapshot));
api?.events.onEquipment((snapshot) => renderEquipment(snapshot));

// ---------- 创造背包 ----------
let creativeCategory: CreativeCategory = 'building';
let creativeSearch = '';
const creativeGrid = $('creative-grid');
const creativeTabs = $('creative-tabs');
const creativeDetail = $('creative-detail');
const searchInput = $('creative-search') as HTMLInputElement;

function renderCreativeTabs(): void {
  creativeTabs.replaceChildren();
  for (const category of CREATIVE_CATEGORIES) {
    const button = document.createElement('button');
    button.className = `creative-tab${category.id === creativeCategory ? ' active' : ''}`;
    button.textContent = category.name;
    button.addEventListener('click', () => {
      creativeCategory = category.id;
      creativeSearch = '';
      searchInput.value = '';
      renderCreativeTabs();
      renderCreativeGrid();
    });
    creativeTabs.appendChild(button);
  }
}

function creativeItems(): ItemDef[] {
  const query = creativeSearch.trim().toLowerCase();
  return Object.values(ITEM_CATALOG).filter((item) => {
    if (!query && item.category !== creativeCategory) return false;
    if (!query) return true;
    return item.name.toLowerCase().includes(query) || item.id.toLowerCase().includes(query);
  });
}

function pickCreativeItem(item: ItemDef, count: number): void {
  if (cursorStack) {
    creativeDetail.textContent = '光标上已经有物品了：先放进背包，或点空白处销毁整组，再来拿新的。';
    return;
  }
  cursorStack = { id: item.id, count: Math.min(item.maxStack, Math.max(1, count)) };
  updateCursor();
  creativeDetail.textContent = `拿起了 ${item.name} × ${cursorStack.count}`;
}

function renderCreativeGrid(): void {
  const items = creativeItems();
  creativeGrid.replaceChildren();
  for (const item of items) {
    const slot = document.createElement('button');
    slot.className = 'creative-item';
    slot.title = `${item.name}（${item.id}）`;
    const icon = itemIcon(item.id);
    slot.appendChild(icon);
    if (item.glint) {
      const glow = document.createElement('span');
      glow.className = 'inv-glow';
      slot.appendChild(glow);
    }
    slot.addEventListener('mouseenter', () => {
      creativeDetail.textContent = `${item.name} · ${CREATIVE_CATEGORIES.find((entry) => entry.id === item.category)?.name ?? item.category}${item.maxStack > 1 ? ` · 最大堆叠 ${item.maxStack}` : ''}`;
    });
    slot.addEventListener('click', () => pickCreativeItem(item, item.maxStack));
    slot.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      pickCreativeItem(item, 1);
    });
    creativeGrid.appendChild(slot);
  }
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'mc-hint';
    empty.textContent = '这个分类或搜索没有物品。';
    creativeGrid.appendChild(empty);
  }
}

searchInput.addEventListener('input', () => {
  creativeSearch = searchInput.value;
  if (creativeSearch.trim()) {
    creativeCategory = 'building';
  }
  renderCreativeGrid();
});

// ---------- 陪伴：专注、任务、成就、自定义提醒 ----------
const companionSummary = $('companion-summary');
const focusModeLabel = $('focus-mode-label');
const focusClock = $('focus-clock');
const focusSub = $('focus-sub');
const focusProgress = $('focus-progress');
const focusStart = $('focus-start') as HTMLButtonElement;
const focusBreak = $('focus-break') as HTMLButtonElement;
const focusCancel = $('focus-cancel') as HTMLButtonElement;
const focusPresets = $('focus-presets');
const focusCount = $('focus-count');
const focusStreak = $('focus-streak');
const taskForm = $('task-form') as HTMLFormElement;
const taskInput = $('task-input') as HTMLInputElement;
const taskCategory = $('task-category') as HTMLSelectElement;
const taskProgressLabel = $('task-progress-label');
const taskProgress = $('task-progress');
const taskList = $('task-list');
const taskSuggestions = $('task-suggestions');
const taskDueInput = $('task-due') as HTMLInputElement;
const taskPriorityInput = $('task-priority') as HTMLSelectElement;
const taskNoteInput = $('task-note') as HTMLInputElement;
const taskTabs = $('task-tabs') as HTMLDivElement;
let taskFilter: 'all' | 'today' | 'done' = 'all';
const achievementCount = $('achievement-count');
const achievementGrid = $('achievement-grid');
const reminderList = $('reminder-list');
const newReminderButton = $('new-reminder') as HTMLButtonElement;

let currentCompanion: CompanionSnapshot | null = null;
let selectedFocusMinutes = 25;
let lastFocusMinutes = 25;

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function renderFocusClock(snapshot: CompanionSnapshot): void {
  const focus = snapshot.focus;
  const label = focus.active
    ? (focus.mode === 'break' ? `休息中 · ${focus.minutes} 分钟` : `专注中 · ${focus.minutes} 分钟`)
    : `${selectedFocusMinutes} 分钟一轮`;
  focusModeLabel.textContent = label;
  if (focus.active) {
    const total = Math.max(1, focus.minutes * 60_000);
    const remaining = Math.max(0, focus.endsAt - Date.now());
    focusClock.textContent = formatClock(remaining);
    focusProgress.style.width = `${Math.min(100, Math.max(0, ((total - remaining) / total) * 100))}%`;
    focusSub.textContent = focus.mode === 'break'
      ? '休息一下，史蒂夫会坐着等你回来。'
      : '史蒂夫正在工作，结束后会举着提醒站到你面前。';
  } else {
    focusClock.textContent = formatClock(selectedFocusMinutes * 60_000);
    focusProgress.style.width = '0%';
    const count = focus.completedCount;
    focusSub.textContent = count > 0
      ? `上一轮已完成。累计 ${count} 轮，连续 ${focus.streak} 天，继续吗？`
      : '史蒂夫会进入工作状态，结束后常驻提醒你。';
  }
  focusCount.textContent = String(focus.completedCount);
  focusStreak.textContent = String(focus.streak);
  companionSummary.textContent = `已完成 ${focus.completedCount} 轮 · 连续 ${focus.streak} 天`;
}

const TASK_SUGGESTIONS: Array<{ title: string; category: CompanionTaskCategory }> = [
  { title: '挖 64 块铁', category: '生存' },
  { title: '搭一间木屋', category: '建造' },
  { title: '去下界看看', category: '探索' },
  { title: '收一桶水', category: '生活' },
];

function renderTaskSuggestions(): void {
  taskSuggestions.replaceChildren();
  for (const suggestion of TASK_SUGGESTIONS) {
    const button = document.createElement('button');
    button.className = 'task-suggestion';
    button.type = 'button';
    button.textContent = `+ ${suggestion.title}`;
    button.title = `添加到${suggestion.category}任务`;
    button.addEventListener('click', async () => {
      if (!api) return;
      try {
        renderCompanion(await api.companion.addTask(suggestion.title, suggestion.category));
      } catch (error) {
        console.error('Failed to add suggested task:', error);
      }
    });
    taskSuggestions.appendChild(button);
  }
}

function sameDay(iso: string | undefined): boolean {
  if (!iso) return false;
  const target = new Date(iso);
  const now = new Date();
  return target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth() && target.getDate() === now.getDate();
}

function formatDue(iso: string): string {
  const due = new Date(iso);
  const month = String(due.getMonth() + 1).padStart(2, '0');
  const day = String(due.getDate()).padStart(2, '0');
  const hours = String(due.getHours()).padStart(2, '0');
  const minutes = String(due.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hours}:${minutes}`;
}

async function toggleSubtask(taskId: string, subtaskId: string): Promise<void> {
  if (!api) return;
  try {
    renderCompanion(await api.companion.toggleSubtask(taskId, subtaskId));
  } catch (error) {
    console.error('Failed to toggle subtask:', error);
  }
}

async function removeSubtask(taskId: string, subtaskId: string): Promise<void> {
  if (!api) return;
  try {
    renderCompanion(await api.companion.removeSubtask(taskId, subtaskId));
  } catch (error) {
    console.error('Failed to remove subtask:', error);
  }
}

function buildSubtaskRow(taskId: string, subtask: CompanionSubtask): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'subtask-row';
  const check = document.createElement('button');
  check.type = 'button';
  check.className = `subtask-check${subtask.done ? ' done' : ''}`;
  check.textContent = subtask.done ? '✓' : '';
  check.title = subtask.done ? '标为未完成' : '标为完成';
  check.addEventListener('click', () => void toggleSubtask(taskId, subtask.id));
  const title = document.createElement('span');
  title.className = `subtask-title${subtask.done ? ' done' : ''}`;
  title.textContent = subtask.title;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'subtask-remove';
  remove.textContent = '×';
  remove.title = '删除子任务';
  remove.addEventListener('click', () => void removeSubtask(taskId, subtask.id));
  row.append(check, title, remove);
  return row;
}

function renderTasks(snapshot: CompanionSnapshot): void {
  const { tasks, stats } = snapshot;
  const done = stats.tasksDone;
  const total = stats.tasksTotal;
  taskProgressLabel.textContent = `${done} / ${total}`;
  taskProgress.style.width = total > 0 ? `${(done / total) * 100}%` : '0%';
  taskList.replaceChildren();

  const filtered = tasks.filter((task) => {
    if (taskFilter === 'done') return task.done;
    if (taskFilter === 'today') return !task.done && sameDay(task.dueAt);
    return !task.done;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'mc-hint';
    empty.textContent = taskFilter === 'done'
      ? '还没有已完成的任务。'
      : taskFilter === 'today'
        ? '今天没有带截止时间的任务。'
        : '还没有任务。先加一个“今晚挖 64 块铁”之类的目标。';
    taskList.appendChild(empty);
    return;
  }

  for (const task of filtered) {
    const item = document.createElement('div');
    item.className = `task-item${task.priority === 'high' ? ' high' : ''}`;

    const row = document.createElement('div');
    row.className = 'task-row';
    const check = document.createElement('button');
    check.className = `task-check${task.done ? ' done' : ''}`;
    check.type = 'button';
    check.textContent = task.done ? '✓' : '';
    check.title = task.done ? '标记为未完成' : '标记为完成';
    check.addEventListener('click', () => void toggleTask(task.id));
    const title = document.createElement('span');
    title.className = `task-title${task.done ? ' done' : ''}`;
    title.textContent = task.title;
    const tag = document.createElement('span');
    tag.className = 'task-tag';
    tag.textContent = task.category;
    const remove = document.createElement('button');
    remove.className = 'task-remove';
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = '删除任务';
    remove.addEventListener('click', () => void removeTask(task.id));
    row.append(check, title, tag, remove);
    item.appendChild(row);

    const subtasks = task.subtasks ?? [];
    const meta = document.createElement('div');
    meta.className = 'task-meta';
    if (task.dueAt) {
      const due = document.createElement('span');
      due.className = `task-due${Date.parse(task.dueAt) < Date.now() && !task.done ? ' overdue' : ''}`;
      due.textContent = `⏰ ${formatDue(task.dueAt)}`;
      meta.appendChild(due);
    }
    if (task.priority === 'high' || task.priority === 'low') {
      const badge = document.createElement('span');
      badge.className = `task-priority-badge ${task.priority}`;
      badge.textContent = task.priority === 'high' ? '高优先' : '低优先';
      meta.appendChild(badge);
    }
    if (subtasks.length > 0) {
      const count = document.createElement('span');
      count.className = 'task-sub-progress';
      count.textContent = `子任务 ${subtasks.filter((sub) => sub.done).length}/${subtasks.length}`;
      meta.appendChild(count);
    }
    if (task.note) {
      const note = document.createElement('span');
      note.className = 'task-note';
      note.textContent = task.note;
      meta.appendChild(note);
    }
    if (meta.childElementCount > 0) item.appendChild(meta);

    for (const subtask of subtasks) item.appendChild(buildSubtaskRow(task.id, subtask));

    if (!task.done) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'subtask-add';
      add.textContent = '＋ 子任务';
      add.addEventListener('click', () => {
        const input = document.createElement('input');
        input.className = 'mc-input subtask-input';
        input.maxLength = 48;
        input.placeholder = '子任务内容，回车确认';
        const commit = async (): Promise<void> => {
          const value = input.value.trim();
          if (!value || !api) return;
          try {
            renderCompanion(await api.companion.addSubtask(task.id, value));
          } catch (error) {
            console.error('Failed to add subtask:', error);
          }
        };
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void commit();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            input.value = '';
            input.blur();
          }
        });
        input.addEventListener('blur', () => void commit());
        add.replaceWith(input);
        input.focus();
      });
      item.appendChild(add);
    }

    taskList.appendChild(item);
  }
}

function renderAchievements(snapshot: CompanionSnapshot): void {
  achievementCount.textContent = `${snapshot.stats.achievementsUnlocked} / ${snapshot.achievements.length}`;
  achievementGrid.replaceChildren();
  for (const achievement of snapshot.achievements) {
    const unlocked = Boolean(achievement.unlockedAt);
    const badge = document.createElement('div');
    badge.className = `achievement-badge${unlocked ? ' unlocked' : ''}`;
    badge.title = unlocked ? `${achievement.title}：${achievement.desc}` : `未解锁：${achievement.desc}`;
    const icon = document.createElement('span');
    icon.className = 'achievement-icon';
    icon.textContent = unlocked ? '★' : '?';
    const copy = document.createElement('div');
    copy.className = 'achievement-copy';
    const name = document.createElement('div');
    name.className = 'achievement-name';
    name.textContent = unlocked ? achievement.title : '未解锁';
    const desc = document.createElement('div');
    desc.className = 'achievement-desc';
    desc.textContent = achievement.desc;
    copy.append(name, desc);
    badge.append(icon, copy);
    achievementGrid.appendChild(badge);
  }
}

async function renderReminders(): Promise<void> {
  if (!api) return;
  try {
    const reminders = await api.reminders.list();
    reminderList.replaceChildren();
    if (reminders.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mc-hint';
      empty.textContent = '暂时没有自定义提醒。';
      reminderList.appendChild(empty);
      return;
    }
    const sorted = [...reminders].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
    for (const reminder of sorted.slice(0, 8)) {
      const row = document.createElement('div');
      row.className = 'reminder-row';
      const time = document.createElement('time');
      time.dateTime = reminder.dueAt;
      time.textContent = new Date(reminder.dueAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      const text = document.createElement('span');
      text.textContent = reminder.text;
      const remove = document.createElement('button');
      remove.className = 'task-remove';
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = '删除提醒';
      remove.addEventListener('click', async () => {
        await api?.reminders.remove(reminder.id);
        await renderReminders();
      });
      row.append(time, text, remove);
      reminderList.appendChild(row);
    }
  } catch (error) {
    console.error('Failed to load reminders:', error);
  }
}

function renderCompanion(snapshot: CompanionSnapshot): void {
  const wasEmpty = currentCompanion === null;
  currentCompanion = snapshot;
  const focus = snapshot.focus;
  lastFocusMinutes = focus.minutes || lastFocusMinutes;
  if (!focus.active && wasEmpty) selectedFocusMinutes = lastFocusMinutes;
  focusStart.textContent = focus.active
    ? '专注进行中'
    : (focus.completedCount > 0 ? `再来一轮（${selectedFocusMinutes} 分钟）` : `开始专注（${selectedFocusMinutes} 分钟）`);
  focusStart.disabled = focus.active;
  focusCancel.hidden = !focus.active;
  focusCancel.textContent = focus.mode === 'break' ? '结束休息' : '结束这一轮';
  focusBreak.hidden = focus.active || focus.completedCount === 0;
  for (const button of focusPresets.querySelectorAll<HTMLButtonElement>('[data-focus-minutes]')) {
    button.classList.toggle('active', Number(button.dataset.focusMinutes) === selectedFocusMinutes);
  }
  renderFocusClock(snapshot);
  renderTasks(snapshot);
  renderAchievements(snapshot);
  void renderReminders();
}

async function startFocus(minutes: number): Promise<void> {
  if (!api) return;
  selectedFocusMinutes = minutes;
  lastFocusMinutes = minutes;
  try {
    renderCompanion(await api.companion.startFocus(minutes, 'focus'));
  } catch (error) {
    console.error('Failed to start focus:', error);
  }
}

async function toggleTask(id: string): Promise<void> {
  if (!api) return;
  try {
    const snapshot = await api.companion.toggleTask(id);
    if (snapshot) renderCompanion(snapshot);
  } catch (error) {
    console.error('Failed to toggle task:', error);
  }
}

async function removeTask(id: string): Promise<void> {
  if (!api) return;
  try {
    const snapshot = await api.companion.removeTask(id);
    if (snapshot) renderCompanion(snapshot);
  } catch (error) {
    console.error('Failed to remove task:', error);
  }
}

focusPresets.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-focus-minutes]');
  if (!target) return;
  selectedFocusMinutes = Number(target.dataset.focusMinutes ?? '25');
  for (const button of focusPresets.querySelectorAll<HTMLButtonElement>('[data-focus-minutes]')) {
    button.classList.toggle('active', button === target);
  }
  if (!currentCompanion?.focus.active) {
    focusStart.textContent = currentCompanion && currentCompanion.focus.completedCount > 0
      ? `再来一轮（${selectedFocusMinutes} 分钟）`
      : `开始专注（${selectedFocusMinutes} 分钟）`;
  }
});

focusStart.addEventListener('click', () => void startFocus(selectedFocusMinutes));
focusCancel.addEventListener('click', async () => {
  if (!api) return;
  try {
    renderCompanion(await api.companion.cancelFocus());
  } catch (error) {
    console.error('Failed to cancel focus:', error);
  }
});
focusBreak.addEventListener('click', async () => {
  if (!api) return;
  try {
    renderCompanion(await api.companion.startBreak());
  } catch (error) {
    console.error('Failed to start break:', error);
  }
});

taskForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!api) return;
  const title = taskInput.value.trim();
  if (!title) return;
  const dueValue = taskDueInput.value;
  const priority = taskPriorityInput.value as 'low' | 'normal' | 'high';
  const note = taskNoteInput.value.trim();
  try {
    const snapshot = await api.companion.addTask(title, taskCategory.value as CompanionTaskCategory, {
      ...(dueValue ? { dueAt: new Date(dueValue).toISOString() } : {}),
      priority,
      ...(note ? { note } : {}),
    });
    taskInput.value = '';
    taskDueInput.value = '';
    taskNoteInput.value = '';
    if (snapshot) renderCompanion(snapshot);
  } catch (error) {
    console.error('Failed to add task:', error);
  }
});

taskTabs.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  const filter = target.dataset.filter;
  if (filter !== 'all' && filter !== 'today' && filter !== 'done') return;
  taskFilter = filter;
  for (const tab of taskTabs.querySelectorAll<HTMLButtonElement>('.task-tab')) {
    tab.classList.toggle('active', tab.dataset.filter === filter);
  }
  if (currentCompanion) renderTasks(currentCompanion);
});

newReminderButton.addEventListener('click', () => void api?.window.showReminder());

window.setInterval(() => {
  if (currentCompanion?.focus.active) renderFocusClock(currentCompanion);
}, 500);

async function loadCompanion(): Promise<void> {
  if (!api) return;
  try {
    const snapshot = await api.companion.get();
    if (snapshot) renderCompanion(snapshot);
  } catch (error) {
    console.error('Failed to load companion:', error);
  }
}

api?.events.onCompanion((snapshot) => renderCompanion(snapshot));
api?.events.onCompanionFocusDue((data) => {
  actionStatusMessage = data.mode === 'break' ? '☕ 休息结束，回来继续吧。' : `⏱️ 专注 ${data.minutes} 分钟完成，连续 ${data.streak} 天。`;
  updateCursor();
  void loadCompanion();
});

// ---------- 窗口与设置 ----------
const closeBtn = $('close-btn') as HTMLButtonElement;
const toggleAlwaysOnTop = $('toggle-always-on-top') as HTMLButtonElement;
const toggleClickThrough = $('toggle-click-through') as HTMLButtonElement;
const toggleAutoLaunch = $('toggle-auto-launch') as HTMLButtonElement;
const togglePrecisionPlacement = $('toggle-precision-placement') as HTMLButtonElement;
const togglePlacementGrid = $('toggle-placement-grid') as HTMLButtonElement;
const sizeSelector = $('size-selector');
let currentSettings: Settings | null = null;
let autoLaunchEnabled = false;

function syncToggle(button: HTMLButtonElement, active: boolean): void {
  button.classList.toggle('active', active);
  button.textContent = active ? '开' : '关';
}

function applySettings(settings: Settings): void {
  currentSettings = settings;
  syncToggle(toggleAlwaysOnTop, settings.alwaysOnTop);
  syncToggle(toggleClickThrough, settings.clickThrough);
  syncToggle(togglePrecisionPlacement, settings.precisionPlacement);
  syncToggle(togglePlacementGrid, settings.showPlacementGrid);
  for (const button of sizeSelector.querySelectorAll<HTMLButtonElement>('.size-btn')) {
    const scale = Number(button.dataset.scale ?? '1');
    button.classList.toggle('active', Math.abs(scale - settings.petScale) < 0.01);
  }
}

async function loadSettings(): Promise<void> {
  try {
    const settings = await api?.settings.get();
    if (settings) applySettings(settings);
  } catch (error) {
    console.error('Failed to load settings:', error);
  }
}

async function loadAutoLaunch(): Promise<void> {
  try {
    autoLaunchEnabled = Boolean(await api?.system.getAutoLaunch());
  } catch (error) {
    console.error('Failed to read auto launch:', error);
    autoLaunchEnabled = false;
  }
  syncToggle(toggleAutoLaunch, autoLaunchEnabled);
}

closeBtn.addEventListener('click', () => void api?.window.hideDashboard());

toggleAutoLaunch.addEventListener('click', async () => {
  if (!api?.system) return;
  try {
    autoLaunchEnabled = await api.system.setAutoLaunch(!autoLaunchEnabled);
    syncToggle(toggleAutoLaunch, autoLaunchEnabled);
  } catch (error) {
    console.error('Failed to update auto launch:', error);
  }
});

toggleAlwaysOnTop.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  const next = !currentSettings.alwaysOnTop;
  try {
    const settings = await api.settings.update({ alwaysOnTop: next });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update setting:', error);
  }
});

toggleClickThrough.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  const next = !currentSettings.clickThrough;
  try {
    const settings = await api.settings.update({ clickThrough: next });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update setting:', error);
  }
});

togglePrecisionPlacement.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  try {
    const settings = await api.settings.update({ precisionPlacement: !currentSettings.precisionPlacement });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update precision placement:', error);
  }
});

togglePlacementGrid.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  try {
    const settings = await api.settings.update({ showPlacementGrid: !currentSettings.showPlacementGrid });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update placement grid:', error);
  }
});

sizeSelector.addEventListener('click', async (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('.size-btn');
  if (!target || !currentSettings || !api) return;
  const scale = Number(target.dataset.scale ?? '1');
  try {
    const settings = await api.settings.update({ petScale: scale });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update pet scale:', error);
  }
});

// 手动拖动小屋，不再依赖 -webkit-app-region。
const dragBar = $('drag-bar');
let dragging = false;
dragBar.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if ((event.target as HTMLElement).closest('button, input, select, textarea')) return;
  dragging = true;
  dragBar.setPointerCapture?.(event.pointerId);
  void api?.window.dashboardDragBegin();
});
window.addEventListener('pointermove', () => {
  if (!dragging) return;
  void api?.window.dashboardDragUpdate();
});
window.addEventListener('pointerup', () => {
  if (!dragging) return;
  dragging = false;
  void api?.window.dashboardDragEnd();
});
window.addEventListener('pointercancel', () => {
  if (!dragging) return;
  dragging = false;
  void api?.window.dashboardDragEnd();
});

// ---------- 标签页 ----------
const tabs = $('tabs');
tabs.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('.mc-tab');
  if (!target) return;
  const tab = target.dataset.tab;
  if (!tab) return;
  for (const button of tabs.querySelectorAll<HTMLButtonElement>('.mc-tab')) {
    button.classList.toggle('active', button === target);
  }
  for (const page of document.querySelectorAll<HTMLElement>('.mc-tab-page')) {
    page.hidden = page.id !== `tab-${tab}`;
  }
  if (tab === 'inventory') {
    ensureCreativeGrid();
    void loadInventory();
  }
  if (tab === 'companion') void loadCompanion();
  const height = tab === 'inventory' ? 880 : tab === 'companion' ? 690 : 800;
  void api?.window.setDashboardHeight(height);
});

// ---------- 初始化 ----------
let creativeGridDirty = true;
function ensureCreativeGrid(): void {
  if (!creativeGridDirty) return;
  creativeGridDirty = false;
  // 创造物品有上百个按钮，是打开小屋时最重的一次性 DOM 构建。
  // 延迟到真正切到背包页再做，首次打开小屋只渲染状态页。
  if (document.getElementById('tab-inventory')?.hidden === false) renderCreativeGrid();
}

async function init(): Promise<void> {
  applyProfile(currentProfile);
  renderCreativeTabs();
  renderTaskSuggestions();
  // 首次打开默认显示“状态”页；背包和创造栏按需加载，避免隐藏窗口启动时
  // 先构建几百个物品按钮、再在首次 show 时抢主线程。
  await Promise.all([loadProfile(), loadSettings(), loadAutoLaunch(), loadStats(), loadSurvival(), loadCompanion()]);
}
void init();

api?.events.onStats(updateStats);

