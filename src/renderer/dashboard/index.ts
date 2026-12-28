import spec from '../../../pet-spec.json';
import iphoneRadarUrl from '../../assets/alarms/iphone-radar.mp3';
import vivoNewWorldUrl from '../../assets/alarms/vivo-new-world.mp3';
import type {
  Alarm, AlarmInput, AlarmSoundConfig, AlarmsSnapshot, Anniversary, AnniversaryCycleUnit, AnniversaryInput, AudioSnapshot, CompanionSnapshot, CompanionAchievement, CountdownState, DoubaoMonitorState, EquipmentSnapshot, GameModeFeatureSettings, InventorySnapshot, ItemStack, OfficeModeState, PetProfile, PetSpec, PetStats, Settings,
  SlotRef, SurvivalSnapshot, WorldSnapshot,
} from '../../shared/contracts';
import {
  ANNIVERSARY_CYCLE_UNITS,
  anniversaryCycleLabel,
  anniversaryDateLabel,
  anniversaryDaysElapsed,
  anniversaryLabel,
  anniversaryOrdinalLabel,
  daysUntilAnniversary,
} from '../../shared/anniversary';
import {
  ALARM_REPEAT_OPTIONS, PRESET_SOUNDS, WEEKDAY_NAMES, DEFAULT_ALARM_SOUND, describeAlarmRepeat,
  nextAlarmLabel, normalizeAlarmSound, validateAlarmInput,
} from '../../shared/alarms';
import {
  COUNTDOWN_DEFAULT_AMOUNT,
  COUNTDOWN_DEFAULT_UNIT,
  COUNTDOWN_UNITS,
  countdownAmountToMs,
  countdownDurationText,
  countdownPresetLabel,
  countdownUnitSpec,
  formatCountdownClock,
  type CountdownUnit,
} from '../../shared/countdown';
import {
  isValidLunarDate, lunarDateLabel, lunarMonthDays, lunarMonthLabel, lunarMonthsOfYear, lunarToSolar, solarToLunar,
} from '../../shared/lunar';
import {
  CAT_VARIANTS, CREATIVE_CATEGORIES, ITEM_CATALOG, catVariantLabel,
  type CatVariant, type CreativeCategory, type ItemDef, type SurvivalEffect,
} from '../../shared/mc-catalog';
import { MC_BLOCK_ICON_DATA } from '../../shared/mc-block-icons';
import { petMaxHealth } from '../../shared/pet-stats';
import { MC_BLOCK_TEXTURES, MC_GUI_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../../shared/mc-assets';
import coreIp from '../../assets/pet/core-ip.png';
import { PET_HEADS_DATA_URL } from './pet-heads';
import { PetModel } from '../pet/model3d';
import houseMark from '../../assets/mc/item/oak_door.png';
import mcHeartIcon from '../../assets/ui/mc-heart.png';
import mcBookIcon from '../../assets/mc/item/book.png';
import mcPickaxeIcon from '../../assets/mc/item/stone_pickaxe.png';
import mcLanternIcon from '../../assets/mc/block/lantern.png';
import mcAppleIcon from '../../assets/mc/item/golden_apple.png';
import mcShelfIcon from '../../assets/mc/block/bookshelf.png';
import mcTorchIcon from '../../assets/mc/block/torch.png';
import mcNoteIcon from '../../assets/mc/particle/note.png';
import mcBlockGarden from '../../assets/mc/block/hay_block_side.png';
import mcBlockSakura from '../../assets/mc/block/pink_concrete.png';
import mcBlockOcean from '../../assets/mc/block/cyan_concrete.png';
import mcBlockForest from '../../assets/mc/block/green_concrete.png';
import bloomInventory from '../../assets/bloom/inventory.png';
import bloomCrafting from '../../assets/bloom/crafting-table.png';
import bloomFurnace from '../../assets/bloom/furnace.png';
import bloomAnvil from '../../assets/bloom/anvil.png';
import bloomEnchanting from '../../assets/bloom/enchanting-table.png';
import bloomOptions from '../../assets/bloom/options-background.png';
import './index.css';
import '../theme/bloom.css';
import '../theme/bloom-scene.css';
import './bloom.css';
import './efficiency-bloom.css';
import './serenity.css';
import './sync.css';
import { mountSyncPage, refreshSyncPage } from './sync';
import './monitor.css';
import { mountMonitorPage, refreshMonitorPage } from './monitor';
import { mountExtensionsSection } from './extensions';
import { mountEfficiencyPage, refreshEfficiencyPage } from './efficiency';
import { applyCompanionSettings } from './companion-layout';
import {
  applySearchSettings,
  bindSearchSettingsSync,
  bindSettingsActions,
  initSettingsUi,
  isSettingsGroupExpanded,
  revealSettingsGroup,
} from './settings';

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
const ORIGINAL_SKIN = MC_SKINS['entity/player/wide/steve.png'] ?? Object.values(MC_SKINS)[0] ?? '';
let activeSkinUrl = ORIGINAL_SKIN;
const skinTexture = ORIGINAL_SKIN;
if (skinTexture) document.documentElement.style.setProperty('--mc-skin', `url("${skinTexture}")`);
document.documentElement.style.setProperty('--house-mark', `url("${houseMark}")`);
const MC_ICON_VARS: Array<[string, string]> = [
  ['--ico-heart', mcHeartIcon], ['--ico-book', mcBookIcon], ['--ico-pickaxe', mcPickaxeIcon],
  ['--ico-lantern', mcLanternIcon], ['--ico-apple', mcAppleIcon], ['--ico-shelf', mcShelfIcon],
  ['--ico-torch', mcTorchIcon],
  ['--chip-block-garden', mcBlockGarden], ['--chip-block-sakura', mcBlockSakura],
  ['--chip-block-ocean', mcBlockOcean], ['--chip-block-forest', mcBlockForest],
];
for (const [name, value] of MC_ICON_VARS) {
  document.documentElement.style.setProperty(name, `url("${value}")`);
}

function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element;
}

function drawAvatar(): void {
  const canvas = $('avatar') as HTMLCanvasElement;
  const skin = activeSkinUrl;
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

// ---------- 背包人物预览：直接复用桌面史蒂夫的原版 3D 模型 ----------
// 只在“小屋可见 + 背包页”时才创建 WebGL 模型和渲染循环；启动、隐藏到后台
// 或切到其他页签时零开销，等下次回到背包页再按需初始化。
let portraitModel: PetModel | null = null;
let portraitRaf = 0;
// Electron 的 hide() 不会把 Page Visibility 切成 hidden（实测仍是 visible），
// 所以由主进程在小屋显示/隐藏时显式推送，避免隐藏后空转 rAF。
let dashboardWindowVisible = false;

function portraitVisible(): boolean {
  return dashboardWindowVisible && !document.hidden && document.body.dataset.tab === 'inventory';
}

function stopPortraitLoop(): void {
  if (!portraitRaf) return;
  cancelAnimationFrame(portraitRaf);
  portraitRaf = 0;
}

function startPortraitLoop(): void {
  if (portraitRaf || !portraitModel || !portraitVisible()) return;
  const tick = (now: number): void => {
    portraitRaf = 0;
    if (!portraitModel || !portraitVisible()) return;
    portraitModel.update(now);
    portraitRaf = requestAnimationFrame(tick);
  };
  portraitRaf = requestAnimationFrame(tick);
}

function ensurePortraitModel(): PetModel | null {
  if (!portraitVisible()) return null;
  if (!portraitModel) {
    const canvas = document.getElementById('inv-portrait') as HTMLCanvasElement | null;
    if (!canvas) return null;
    try {
      portraitModel = new PetModel(canvas);
    } catch {
      portraitModel = null;
      return null;
    }
    portraitModel.resize(176, 352, 1);
    portraitModel.setState('idle', performance.now());
  }
  return portraitModel;
}

/** 把当前皮肤和护甲同步给预览模型；不可见时只停循环，不创建 WebGL。 */
function syncPortraitModel(): void {
  if (!portraitVisible()) {
    stopPortraitLoop();
    return;
  }
  const model = ensurePortraitModel();
  if (!model) return;
  model.setSkin(activeSkinUrl === ORIGINAL_SKIN ? '' : activeSkinUrl);
  model.setArmor(currentEquipment?.armor ?? []);
  model.update(performance.now());
  startPortraitLoop();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || document.body.dataset.tab !== 'inventory') stopPortraitLoop();
  else syncPortraitModel();
});

window.petAPI?.events.onDashboardVisibility((visible) => {
  dashboardWindowVisible = visible;
  if (visible) {
    if (document.body.dataset.tab === 'inventory') syncPortraitModel();
  } else {
    stopPortraitLoop();
  }
});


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
  // 所有可放置方块（含楼梯/台阶/栅栏/门以外的工作方块/TNT）统一使用按原版模型生成的等轴测 3D 图标；
  // 门、酿造台、营火与床保持原版 2D 物品贴图，其余物品使用原版平面贴图。
  if (MC_BLOCK_ICON_DATA[id]) return MC_BLOCK_ICON_DATA[id];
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
  if (id && MC_BLOCK_ICON_DATA[id]) image.classList.add('block-3d-icon');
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
    top: 200 + row * 36,
  });
}
for (let index = 0; index < 9; index += 1) {
  INV_AREAS.push({
    area: 'main',
    index,
    left: 16 + index * 36,
    top: 316,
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
  syncPortraitModel();
  updateHotbarSelector(snapshot);
  updateCursor();
}

function renderEquipment(equipment: EquipmentSnapshot): void {
  currentEquipment = equipment;
  syncPortraitModel();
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
const achievementCount = $('achievement-count');
const achievementGrid = $('achievement-grid');
const reminderList = $('reminder-list');
const newReminderButton = $('new-reminder') as HTMLButtonElement;
const anniversaryList = $('anniversary-list');
const anniversaryCount = $('anniversary-count');
const newAnniversaryButton = $('new-anniversary') as HTMLButtonElement;
const anniversaryDialog = $('anniversary-dialog') as HTMLDialogElement;
const anniversaryForm = $('anniversary-form') as HTMLFormElement;
const anniversaryDialogTitle = $('anniversary-dialog-title');
const anniversaryIdInput = $('anniversary-id') as HTMLInputElement;
const anniversaryTitle = $('anniversary-title') as HTMLInputElement;
const anniversaryDate = $('anniversary-date') as HTMLInputElement;
const anniversarySolarField = $('anniversary-solar-field');
const anniversaryLunarField = $('anniversary-lunar-field');
const anniversaryLunarYear = $('anniversary-lunar-year') as HTMLSelectElement;
const anniversaryLunarMonth = $('anniversary-lunar-month') as HTMLSelectElement;
const anniversaryLunarDay = $('anniversary-lunar-day') as HTMLSelectElement;
const anniversaryLunarPreview = $('anniversary-lunar-preview');
const anniversaryCalendarInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="anniversary-calendar"]'));
const anniversaryEvery = $('anniversary-every') as HTMLInputElement;
const anniversaryUnit = $('anniversary-unit') as HTMLSelectElement;
const anniversaryNote = $('anniversary-note') as HTMLInputElement;
const anniversaryPhotoInput = $('anniversary-photo-input') as HTMLInputElement;
const anniversaryPhotoPreview = $('anniversary-photo-preview') as HTMLImageElement;
const anniversaryPhotoRemove = $('anniversary-photo-remove') as HTMLButtonElement;
const anniversaryHint = $('anniversary-hint');
const anniversaryCancel = $('anniversary-cancel') as HTMLButtonElement;
const focusCustom = $('focus-custom') as HTMLInputElement;

const countdownClock = $('countdown-clock');
const countdownStateLabel = $('countdown-state-label');
const countdownProgress = $('countdown-progress');
const countdownUnits = $('countdown-units');
const countdownPresets = $('countdown-presets');
const countdownPicked = $('countdown-picked');
const countdownCustom = $('countdown-custom') as HTMLInputElement;
const countdownCustomUnit = $('countdown-custom-unit');
const countdownStartButton = $('countdown-start') as HTMLButtonElement;
const countdownPauseButton = $('countdown-pause') as HTMLButtonElement;
const countdownResumeButton = $('countdown-resume') as HTMLButtonElement;
const countdownResetButton = $('countdown-reset') as HTMLButtonElement;
const countdownSoundSelect = $('countdown-sound') as HTMLSelectElement;
const countdownSoundAdd = $('countdown-sound-add') as HTMLButtonElement;

const alarmList = $('alarm-list');
const newAlarmButton = $('new-alarm') as HTMLButtonElement;
const alarmDialog = $('alarm-dialog') as HTMLDialogElement;
const alarmForm = $('alarm-form') as HTMLFormElement;
const alarmDialogTitle = $('alarm-dialog-title');
const alarmIdInput = $('alarm-id') as HTMLInputElement;
const alarmLabelInput = $('alarm-label') as HTMLInputElement;
const alarmTimeInput = $('alarm-time') as HTMLInputElement;
const alarmRepeatSelect = $('alarm-repeat') as HTMLSelectElement;
const alarmWeekdayField = $('alarm-weekday-field');
const alarmWeekdaySelect = $('alarm-weekday') as HTMLSelectElement;
const alarmDateField = $('alarm-date-field');
const alarmCalendarField = $('alarm-calendar-field');
const alarmDateInput = $('alarm-date') as HTMLInputElement;
const alarmLunarField = $('alarm-lunar-field');
const alarmLunarYear = $('alarm-lunar-year') as HTMLSelectElement;
const alarmLunarMonth = $('alarm-lunar-month') as HTMLSelectElement;
const alarmLunarDay = $('alarm-lunar-day') as HTMLSelectElement;
const alarmLunarPreview = $('alarm-lunar-preview');
const alarmSoundSelect = $('alarm-sound') as HTMLSelectElement;
const alarmSoundAdd = $('alarm-sound-add') as HTMLButtonElement;
const alarmHint = $('alarm-hint');
const alarmCancel = $('alarm-cancel') as HTMLButtonElement;
const alarmCalendarInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="alarm-calendar"]'));

const soundDialog = $('sound-dialog') as HTMLDialogElement;
const soundForm = $('sound-form') as HTMLFormElement;
const soundFileInput = $('sound-file') as HTMLInputElement;
const soundNameInput = $('sound-name') as HTMLInputElement;
const soundWaveform = $('sound-waveform') as HTMLCanvasElement;
const soundStartInput = $('sound-start') as HTMLInputElement;
const soundEndInput = $('sound-end') as HTMLInputElement;
const soundStartLabel = $('sound-start-label');
const soundEndLabel = $('sound-end-label');
const soundEditorHint = $('sound-editor-hint');
const soundEditorError = $('sound-editor-error');
const soundPreviewButton = $('sound-preview') as HTMLButtonElement;
const soundCancelButton = $('sound-cancel') as HTMLButtonElement;
const soundSaveButton = $('sound-save') as HTMLButtonElement;

let currentCompanion: CompanionSnapshot | null = null;
let currentAlarms: AlarmsSnapshot | null = null;
let selectedCountdownUnit: CountdownUnit = COUNTDOWN_DEFAULT_UNIT;
let selectedCountdownAmount = COUNTDOWN_DEFAULT_AMOUNT;
let previewCountdownAfterFinish = false;
let countdownSound: AlarmSoundConfig = { ...DEFAULT_ALARM_SOUND };
let countdownTimer: number | undefined;
let soundBuffer: AudioBuffer | null = null;
let soundPreviewSource: AudioBufferSourceNode | undefined;
let soundContext: AudioContext | undefined;
let soundFileName = '';
let pendingSoundTarget: 'countdown' | 'alarm' = 'alarm';
let alarmEditingSound: AlarmSoundConfig = { ...DEFAULT_ALARM_SOUND };
let selectedFocusMinutes = 25;
let lastFocusMinutes = 25;
let anniversaryDraftPhoto: string | undefined;
let anniversaryPhotoRemoved = false;
const anniversaryPhotoCache = new Map<string, string | undefined>();

for (const unit of ANNIVERSARY_CYCLE_UNITS) {
  const option = document.createElement('option');
  option.value = unit.value;
  option.textContent = unit.label;
  anniversaryUnit.appendChild(option);
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function soundSelectValue(sound: AlarmSoundConfig): string {
  if (sound.preset === 'custom') return sound.customId ? `custom:${sound.customId}` : 'preset:iphone';
  return `preset:${sound.preset}`;
}

function soundFromValue(value: string, volume: number): AlarmSoundConfig {
  if (value.startsWith('custom:')) {
    return { preset: 'custom', customId: value.slice('custom:'.length), volume };
  }
  return { preset: value === 'preset:vivo' ? 'vivo' : 'iphone', volume };
}

function populateSoundSelect(select: HTMLSelectElement, sound: AlarmSoundConfig): AlarmSoundConfig {
  const selectValue = soundSelectValue(sound);
  select.replaceChildren();
  for (const preset of PRESET_SOUNDS) {
    const option = document.createElement('option');
    option.value = `preset:${preset.id}`;
    option.textContent = preset.name;
    select.appendChild(option);
  }
  for (const asset of currentAlarms?.sounds ?? []) {
    const option = document.createElement('option');
    option.value = `custom:${asset.id}`;
    option.textContent = `自定义：${asset.name}`;
    select.appendChild(option);
  }
  const exists = Array.from(select.options).some((option) => option.value === selectValue);
  select.value = exists ? selectValue : 'preset:iphone';
  return soundFromValue(select.value, sound.volume);
}

function syncSoundSelects(): void {
  countdownSound = populateSoundSelect(countdownSoundSelect, countdownSound);
  alarmEditingSound = populateSoundSelect(alarmSoundSelect, alarmEditingSound);
}

function populateAlarmControls(): void {
  if (alarmRepeatSelect.options.length === 0) {
    for (const option of ALARM_REPEAT_OPTIONS) {
      const element = document.createElement('option');
      element.value = option.value;
      element.textContent = option.label;
      alarmRepeatSelect.appendChild(element);
    }
  }
  if (alarmWeekdaySelect.options.length === 0) {
    WEEKDAY_NAMES.forEach((name, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = name;
      alarmWeekdaySelect.appendChild(option);
    });
  }
  if (alarmLunarYear.options.length > 0) return;
  for (let year = 1926; year <= 2100; year += 1) {
    const option = document.createElement('option');
    option.value = String(year);
    option.textContent = `${year} 年`;
    alarmLunarYear.appendChild(option);
  }
}

function alarmCalendarKind(): 'solar' | 'lunar' {
  return alarmCalendarInputs.find((input) => input.checked)?.value === 'lunar' ? 'lunar' : 'solar';
}

function syncAlarmScheduleFields(): void {
  const repeat = alarmRepeatSelect.value;
  alarmWeekdayField.hidden = repeat !== 'weekly';
  const showsDate = repeat === 'once' || repeat === 'yearly';
  alarmCalendarField.hidden = repeat !== 'yearly';
  const lunarYearly = repeat === 'yearly' && alarmCalendarKind() === 'lunar';
  alarmDateField.hidden = !showsDate || lunarYearly;
  alarmLunarField.hidden = !lunarYearly;
  alarmDateInput.required = repeat === 'once' || (repeat === 'yearly' && !lunarYearly);
  if (lunarYearly) updateAlarmLunarPreview();
}

function rebuildAlarmLunarMonths(preferred?: number): void {
  const year = Number(alarmLunarYear.value) || new Date().getFullYear();
  const previous = preferred ?? (Number(alarmLunarMonth.value) || 1);
  alarmLunarMonth.replaceChildren();
  for (const ref of lunarMonthsOfYear(year)) {
    const option = document.createElement('option');
    option.value = String(ref.leap ? -ref.month : ref.month);
    option.textContent = lunarMonthLabel({ ...ref, day: 1 });
    alarmLunarMonth.appendChild(option);
  }
  const exists = Array.from(alarmLunarMonth.options).some((option) => Number(option.value) === previous);
  alarmLunarMonth.value = String(exists ? previous : 1);
  rebuildAlarmLunarDays();
}

function rebuildAlarmLunarDays(preferred?: number): void {
  const year = Number(alarmLunarYear.value) || new Date().getFullYear();
  const code = Number(alarmLunarMonth.value) || 1;
  const leap = code < 0;
  const month = Math.abs(code);
  const total = lunarMonthDays(year, month, leap);
  const previous = preferred ?? (Number(alarmLunarDay.value) || 1);
  alarmLunarDay.replaceChildren();
  for (let day = 1; day <= total; day += 1) {
    const option = document.createElement('option');
    option.value = String(day);
    const full = lunarDateLabel({ year, month, day, leap }, false);
    option.textContent = full.slice(lunarMonthLabel({ year, month, day, leap }).length);
    alarmLunarDay.appendChild(option);
  }
  alarmLunarDay.value = String(Math.min(Math.max(1, previous), total));
  updateAlarmLunarPreview();
}

function currentAlarmLunarParts(): { year: number; month: number; day: number; leap: boolean } {
  const year = Number(alarmLunarYear.value) || new Date().getFullYear();
  const code = Number(alarmLunarMonth.value) || 1;
  return { year, month: Math.abs(code), day: Number(alarmLunarDay.value) || 1, leap: code < 0 };
}

function updateAlarmLunarPreview(): void {
  const parts = currentAlarmLunarParts();
  const solar = lunarToSolar(parts);
  alarmLunarPreview.textContent = solar
    ? `农历 ${lunarDateLabel(parts)} · 对应公历 ${localDateInputValue(solar)}`
    : '这个农历日期不存在，请重新选择。';
}

function defaultAlarmTime(): string {
  const date = new Date(Date.now() + 60 * 60_000);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function renderAlarmList(): void {
  alarmList.replaceChildren();
  const alarms = currentAlarms?.alarms ?? [];
  if (alarms.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'alarm-empty';
    empty.textContent = '还没有闹钟。点右上角“＋ 新建闹钟”，设一个起床或吃药提醒。';
    alarmList.appendChild(empty);
    return;
  }
  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time));
  for (const alarm of sorted) {
    const row = document.createElement('div');
    row.className = `alarm-row${alarm.enabled ? '' : ' is-off'}`;
    const time = document.createElement('div');
    time.className = 'alarm-row-time';
    time.textContent = alarm.time;

    const body = document.createElement('div');
    body.className = 'alarm-row-body';
    const label = document.createElement('div');
    label.className = 'alarm-row-label';
    label.textContent = alarm.label;
    const meta = document.createElement('div');
    meta.className = 'alarm-row-meta';
    meta.textContent = `${describeAlarmRepeat(alarm)} · ${nextAlarmLabel(alarm)}`;
    body.append(label, meta);

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'alarm-toggle';
    toggle.checked = alarm.enabled;
    toggle.title = alarm.enabled ? '关闭闹钟' : '启用闹钟';
    toggle.addEventListener('change', () => {
      void api?.alarms.setEnabled(alarm.id, toggle.checked).then(applyAlarmsSnapshot).catch((error) => {
        console.error('Failed to toggle alarm:', error);
        toggle.checked = alarm.enabled;
      });
    });

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'anniversary-icon-button';
    edit.title = '编辑闹钟';
    edit.textContent = '✎';
    edit.addEventListener('click', () => openAlarmDialog(alarm));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'anniversary-icon-button danger';
    remove.title = '删除闹钟';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      if (!window.confirm(`删除闹钟「${alarm.label}」？`)) return;
      void api?.alarms.remove(alarm.id).then(applyAlarmsSnapshot).catch((error) => {
        console.error('Failed to remove alarm:', error);
      });
    });

    const actions = document.createElement('div');
    actions.className = 'alarm-row-actions';
    actions.append(toggle, edit, remove);
    row.append(time, body, actions);
    alarmList.appendChild(row);
  }
}

function countdownRemainingMs(state: CountdownState): number {
  if (state.status === 'running' && state.endsAt) return Math.max(0, Date.parse(state.endsAt) - Date.now());
  if (state.status === 'paused') return Math.max(0, state.remainingMs);
  if (state.status === 'finished') return 0;
  return Math.max(0, state.remainingMs || state.durationMs);
}

function countdownCustomAmount(): number | null {
  if (countdownCustom.value.trim() === '') return null;
  const raw = Number(countdownCustom.value);
  return Number.isFinite(raw) ? raw : null;
}

function selectedCountdownMs(): number {
  return countdownAmountToMs(countdownCustomAmount() ?? selectedCountdownAmount, selectedCountdownUnit);
}

function setCountdownClock(ms: number): void {
  const text = formatCountdownClock(ms);
  countdownClock.textContent = text;
  countdownClock.classList.toggle('clock-long', text.length > 5);
}

function markCountdownSelection(): void {
  previewCountdownAfterFinish = currentAlarms?.countdown.status === 'finished';
}

function renderCountdownPresets(): void {
  const spec = countdownUnitSpec(selectedCountdownUnit);
  const customActive = countdownCustom.value.trim() !== '';
  countdownPresets.replaceChildren(...spec.presets.map((amount) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mc-button';
    button.dataset.countdownPreset = String(amount);
    button.textContent = countdownPresetLabel(amount, selectedCountdownUnit);
    button.classList.toggle('active', !customActive && amount === selectedCountdownAmount);
    return button;
  }));
}

function updateCountdownSelectionUi(): void {
  const ms = selectedCountdownMs();
  const busy = currentAlarms?.countdown.status === 'running' || currentAlarms?.countdown.status === 'paused';
  countdownPicked.textContent = `${busy ? '下一轮预选 ' : '预选 '}${countdownDurationText(ms)}`;
  if (currentAlarms) {
    renderCountdown();
  } else {
    setCountdownClock(ms);
    countdownProgress.style.width = '0%';
  }
}

function syncCountdownPicker(): void {
  const spec = countdownUnitSpec(selectedCountdownUnit);
  for (const button of countdownUnits.querySelectorAll<HTMLButtonElement>('[data-countdown-unit]')) {
    const active = button.dataset.countdownUnit === selectedCountdownUnit;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  countdownCustomUnit.textContent = spec.suffix;
  countdownCustom.max = String(spec.max);
  countdownCustom.placeholder = '输入数字';
  countdownCustom.setAttribute('aria-label', `自定义倒计时${spec.suffix}数`);
  renderCountdownPresets();
  updateCountdownSelectionUi();
}

function renderCountdown(): void {
  if (!currentAlarms) return;
  const state = currentAlarms.countdown;
  const previewing = state.status === 'idle' || (state.status === 'finished' && previewCountdownAfterFinish);
  const remaining = previewing ? selectedCountdownMs() : countdownRemainingMs(state);
  const total = Math.max(1, previewing ? selectedCountdownMs() : state.durationMs);
  const elapsed = Math.min(1, Math.max(0, 1 - remaining / total));
  setCountdownClock(remaining);
  countdownProgress.style.width = `${Math.round(elapsed * 100)}%`;
  countdownStateLabel.textContent = state.status === 'running' ? '运行中'
    : state.status === 'paused' ? '已暂停'
      : state.status === 'finished' ? (previewCountdownAfterFinish ? '待开始' : '已结束') : '未开始';
  countdownStartButton.hidden = state.status === 'running' || state.status === 'paused';
  countdownPauseButton.hidden = state.status !== 'running';
  countdownResumeButton.hidden = state.status !== 'paused';
  countdownResetButton.hidden = state.status === 'idle';
}

function applyAlarmsSnapshot(snapshot: AlarmsSnapshot): void {
  currentAlarms = snapshot;
  countdownSound = { ...snapshot.countdown.sound };
  syncSoundSelects();
  renderAlarmList();
  renderCountdown();
}

async function loadAlarms(): Promise<void> {
  if (!api) return;
  try {
    applyAlarmsSnapshot(await api.alarms.get());
  } catch (error) {
    console.error('Failed to load alarms:', error);
  }
}

async function openAlarmDialog(alarm?: Alarm): Promise<void> {
  populateAlarmControls();
  alarmIdInput.value = alarm?.id ?? '';
  alarmDialogTitle.textContent = alarm ? '编辑闹钟' : '新建闹钟';
  alarmLabelInput.value = alarm?.label ?? '';
  alarmTimeInput.value = alarm?.time ?? defaultAlarmTime();
  alarmRepeatSelect.value = alarm?.repeat ?? 'daily';
  alarmWeekdaySelect.value = String(alarm?.weekdays?.[0] ?? new Date().getDay());
  alarmDateInput.value = alarm?.date ?? localDateInputValue(new Date(Date.now() + 24 * 60 * 60_000));
  const lunar = alarm?.lunar ?? solarToLunar(new Date());
  alarmLunarYear.value = String(lunar.year);
  rebuildAlarmLunarMonths(lunar.leap ? -lunar.month : lunar.month);
  rebuildAlarmLunarDays(lunar.day);
  for (const input of alarmCalendarInputs) {
    input.checked = input.value === (alarm?.calendar === 'lunar' ? 'lunar' : 'solar');
  }
  alarmEditingSound = normalizeAlarmSound(alarm?.sound);
  syncSoundSelects();
  alarmHint.textContent = '';
  syncAlarmScheduleFields();
  alarmDialog.showModal();
  alarmLabelInput.focus();
}

function closeAlarmDialog(): void {
  if (alarmDialog.open) alarmDialog.close();
}

async function saveAlarm(): Promise<void> {
  if (!api) return;
  const repeat = alarmRepeatSelect.value as AlarmInput['repeat'];
  const label = alarmLabelInput.value.trim();
  const time = alarmTimeInput.value;
  const everyWeekday = Number(alarmWeekdaySelect.value);
  let date: string | undefined;
  let lunar: AlarmInput['lunar'];
  let calendar: AlarmInput['calendar'] = 'solar';
  if (repeat === 'once') {
    date = alarmDateInput.value;
    if (!date) {
      alarmHint.textContent = '选一个日期。';
      return;
    }
  }
  if (repeat === 'yearly') {
    calendar = alarmCalendarKind();
    if (calendar === 'lunar') {
      lunar = currentAlarmLunarParts();
      if (!isValidLunarDate(lunar)) {
        alarmHint.textContent = '这个农历日期不存在，请重新选择。';
        return;
      }
    } else {
      date = alarmDateInput.value;
      if (!date) {
        alarmHint.textContent = '选一个日期。';
        return;
      }
    }
  }
  const input: AlarmInput = {
    label,
    time,
    repeat,
    ...(date ? { date } : {}),
    calendar,
    ...(lunar ? { lunar } : {}),
    ...(repeat === 'weekly' ? { weekdays: [everyWeekday] } : {}),
    sound: soundFromValue(alarmSoundSelect.value, alarmEditingSound.volume),
  };
  const error = validateAlarmInput(input);
  if (error) {
    alarmHint.textContent = error;
    return;
  }
  try {
    const id = alarmIdInput.value;
    applyAlarmsSnapshot(await api.alarms.save(input, id || undefined));
    closeAlarmDialog();
  } catch (err) {
    console.error('Failed to save alarm:', err);
    alarmHint.textContent = err instanceof Error ? err.message : '保存失败，请再试一次。';
  }
}

async function startCountdown(): Promise<void> {
  if (!api) return;
  const ms = selectedCountdownMs();
  const spec = countdownUnitSpec(selectedCountdownUnit);
  if (countdownCustom.value.trim() !== '') countdownCustom.value = String(ms / spec.ms);
  previewCountdownAfterFinish = false;
  try {
    applyAlarmsSnapshot(await api.alarms.countdownStart(ms, soundFromValue(countdownSoundSelect.value, countdownSound.volume)));
  } catch (error) {
    console.error('Failed to start countdown:', error);
  }
}

function ensureSoundContext(): AudioContext {
  soundContext ??= new AudioContext();
  if (soundContext.state === 'suspended') void soundContext.resume();
  return soundContext;
}

function drawSoundWave(): void {
  const context = soundWaveform.getContext('2d');
  if (!context) return;
  const cssWidth = Math.max(320, soundWaveform.clientWidth || 600);
  const cssHeight = 120;
  const dpr = window.devicePixelRatio || 1;
  if (soundWaveform.width !== Math.round(cssWidth * dpr)) soundWaveform.width = Math.round(cssWidth * dpr);
  if (soundWaveform.height !== Math.round(cssHeight * dpr)) soundWaveform.height = Math.round(cssHeight * dpr);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.fillStyle = '#1a110a';
  context.fillRect(0, 0, cssWidth, cssHeight);
  context.strokeStyle = '#4a3520';
  context.beginPath();
  context.moveTo(0, cssHeight / 2);
  context.lineTo(cssWidth, cssHeight / 2);
  context.stroke();

  if (!soundBuffer) {
    context.fillStyle = '#b09a78';
    context.font = '14px sans-serif';
    context.textAlign = 'center';
    context.fillText('选择音频后显示波形', cssWidth / 2, cssHeight / 2 - 10);
    return;
  }

  const data = soundBuffer.getChannelData(0);
  const columns = Math.floor(cssWidth);
  const step = Math.max(1, Math.floor(data.length / columns));
  context.fillStyle = '#d8b26a';
  for (let x = 0; x < columns; x += 1) {
    let peak = 0;
    const start = x * step;
    for (let index = start; index < Math.min(data.length, start + step); index += 1) {
      peak = Math.max(peak, Math.abs(data[index] ?? 0));
    }
    const bar = Math.max(1, peak * (cssHeight - 12));
    context.fillRect(x, (cssHeight - bar) / 2, 1, bar);
  }

  const duration = Math.max(0.01, soundBuffer.duration);
  const startX = (Number(soundStartInput.value) / duration) * cssWidth;
  const endX = (Number(soundEndInput.value) / duration) * cssWidth;
  context.fillStyle = 'rgba(105, 180, 96, 0.22)';
  context.fillRect(startX, 0, Math.max(0, endX - startX), cssHeight);
  context.fillStyle = '#69b460';
  context.fillRect(startX, 0, 2, cssHeight);
  context.fillRect(Math.max(0, endX - 2), 0, 2, cssHeight);
}

function syncSoundRange(changed: 'start' | 'end'): void {
  const duration = soundBuffer?.duration ?? 0;
  let start = Number(soundStartInput.value);
  let end = Number(soundEndInput.value);
  if (changed === 'start' && end - start > 60) end = Math.min(duration, start + 60);
  if (changed === 'end' && end - start > 60) start = Math.max(0, end - 60);
  if (end <= start) {
    if (changed === 'start') end = Math.min(duration, start + 0.2);
    else start = Math.max(0, end - 0.2);
  }
  soundStartInput.value = start.toFixed(2);
  soundEndInput.value = end.toFixed(2);
  soundStartLabel.textContent = `${start.toFixed(2)}s`;
  soundEndLabel.textContent = `${end.toFixed(2)}s`;
  const length = end - start;
  soundEditorHint.textContent = length > 0 ? `已截取 ${length.toFixed(2)} 秒（最长 60 秒）。` : '拖动起点和终点，截取最长 60 秒。';
  drawSoundWave();
}

async function loadSoundFile(file: File): Promise<void> {
  if (file.size > 100 * 1024 * 1024) throw new Error('音频文件超过 100 MB。');
  const context = ensureSoundContext();
  const array = await file.arrayBuffer();
  const decoded = await context.decodeAudioData(array.slice(0));
  if (decoded.duration > 20 * 60) throw new Error('音频超过 20 分钟，先剪短再导入。');
  soundBuffer = decoded;
  soundFileName = file.name.replace(/\.[^.]+$/, '').slice(0, 24);
  if (!soundNameInput.value.trim()) soundNameInput.value = soundFileName || '我的铃声';
  const duration = decoded.duration;
  soundStartInput.min = '0';
  soundStartInput.max = duration.toFixed(2);
  soundEndInput.min = '0';
  soundEndInput.max = duration.toFixed(2);
  soundStartInput.value = '0';
  soundEndInput.value = Math.min(duration, 60).toFixed(2);
  soundEditorError.textContent = '';
  requestAnimationFrame(() => {
    syncSoundRange('end');
  });
}

function stopSoundPreview(): void {
  if (soundPreviewSource) {
    try {
      soundPreviewSource.stop();
    } catch {
      // 已经停止。
    }
    soundPreviewSource = undefined;
  }
}

function previewSoundClip(): void {
  if (!soundBuffer) {
    soundEditorError.textContent = '先选择一段音频。';
    return;
  }
  stopSoundPreview();
  const context = ensureSoundContext();
  const start = Number(soundStartInput.value);
  const length = Math.min(60, Number(soundEndInput.value) - start);
  if (length <= 0) return;
  const source = context.createBufferSource();
  source.buffer = soundBuffer;
  source.connect(context.destination);
  source.onended = () => { if (soundPreviewSource === source) soundPreviewSource = undefined; };
  soundPreviewSource = source;
  source.start(0, start, length);
  soundEditorHint.textContent = `正在试听 ${length.toFixed(2)} 秒…`;
}

function encodeWavBase64(buffer: AudioBuffer, start: number, length: number): { base64: string; durationMs: number } {
  const sampleRate = 44100;
  const frameCount = Math.max(1, Math.floor(length * sampleRate));
  const channel = buffer.getChannelData(0);
  const offset = Math.max(0, Math.floor(start * buffer.sampleRate));
  const sourceRate = buffer.sampleRate;
  const data = new Int16Array(frameCount);
  for (let index = 0; index < frameCount; index += 1) {
    const position = Math.min(channel.length - 1, offset + Math.floor(index * sourceRate / sampleRate));
    const sample = Math.max(-1, Math.min(1, channel[position] ?? 0));
    data[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const bytes = new Uint8Array(44 + data.byteLength);
  const view = new DataView(bytes.buffer);
  const writeString = (at: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) bytes[at + index] = text.charCodeAt(index);
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + data.byteLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, data.byteLength, true);
  for (let index = 0; index < data.length; index += 1) view.setInt16(44 + index * 2, data[index] ?? 0, true);
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return { base64: btoa(binary), durationMs: Math.round((data.length / sampleRate) * 1000) };
}

async function saveCustomSound(): Promise<void> {
  if (!api) return;
  if (!soundBuffer) {
    soundEditorError.textContent = '先选择一段音频。';
    return;
  }
  const name = soundNameInput.value.trim();
  if (!name) {
    soundEditorError.textContent = '给铃声起个名字。';
    soundNameInput.focus();
    return;
  }
  const start = Number(soundStartInput.value);
  const length = Number(soundEndInput.value) - start;
  if (length < 0.2 || length > 60) {
    soundEditorError.textContent = '截取长度需要在 0.2–60 秒之间。';
    return;
  }
  const { base64, durationMs } = encodeWavBase64(soundBuffer, start, length);
  const before = new Set((currentAlarms?.sounds ?? []).map((sound) => sound.id));
  soundSaveButton.disabled = true;
  soundEditorError.textContent = '正在保存…';
  try {
    const snapshot = await api.alarms.saveSound(name, base64, durationMs);
    applyAlarmsSnapshot(snapshot);
    const added = snapshot.sounds.find((sound) => !before.has(sound.id));
    if (added) {
      const config: AlarmSoundConfig = { preset: 'custom', customId: added.id, volume: 0.8 };
      if (pendingSoundTarget === 'countdown') countdownSound = config;
      else alarmEditingSound = config;
      syncSoundSelects();
    }
    closeSoundDialog();
  } catch (error) {
    console.error('Failed to save custom sound:', error);
    soundEditorError.textContent = error instanceof Error ? error.message : '保存失败。';
  } finally {
    soundSaveButton.disabled = false;
  }
}

function openSoundDialog(target: 'countdown' | 'alarm'): void {
  pendingSoundTarget = target;
  soundBuffer = null;
  soundFileName = '';
  stopSoundPreview();
  soundFileInput.value = '';
  soundNameInput.value = '';
  soundStartInput.value = '0';
  soundEndInput.value = '0';
  soundStartInput.max = '0';
  soundEndInput.max = '0';
  soundStartLabel.textContent = '0.00s';
  soundEndLabel.textContent = '0.00s';
  soundEditorHint.textContent = '先选择一段音频，然后拖动起点和终点；截取最长 60 秒。';
  soundEditorError.textContent = '';
  soundDialog.showModal();
  requestAnimationFrame(drawSoundWave);
}

function closeSoundDialog(): void {
  stopSoundPreview();
  if (soundDialog.open) soundDialog.close();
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
  companionSummary.textContent = `XP ${snapshot.stats.xp}`;
}

const RARITY_CLASS: Record<CompanionAchievement['rarity'], string> = {
  普通: 'common',
  稀有: 'rare',
  史诗: 'epic',
};

function renderAchievements(snapshot: CompanionSnapshot): void {
  achievementCount.textContent = `${snapshot.stats.achievementsUnlocked} / ${snapshot.achievements.length}`;
  achievementGrid.replaceChildren();
  for (const achievement of snapshot.achievements) {
    const unlocked = Boolean(achievement.unlockedAt);
    const badge = document.createElement('div');
    badge.className = `achievement-badge rarity-${RARITY_CLASS[achievement.rarity]}${unlocked ? ' unlocked' : ''}`;
    badge.title = unlocked
      ? `${achievement.title}：${achievement.desc}（${achievement.rarity}）`
      : `未解锁：${achievement.desc}（${achievement.rarity}）`;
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
    const meta = document.createElement('div');
    meta.className = 'achievement-meta';
    const category = document.createElement('span');
    category.className = 'achievement-chip';
    category.textContent = achievement.category;
    const rarity = document.createElement('span');
    rarity.className = `achievement-chip rarity-chip rarity-${RARITY_CLASS[achievement.rarity]}`;
    rarity.textContent = achievement.rarity;
    meta.append(category, rarity);
    copy.append(name, meta, desc);
    if (!unlocked && achievement.progress !== undefined) {
      const bar = document.createElement('div');
      bar.className = 'achievement-progress';
      const track = document.createElement('div');
      track.className = 'achievement-progress-track';
      const fill = document.createElement('div');
      fill.className = 'achievement-progress-fill';
      fill.style.width = `${Math.max(0, Math.min(100, achievement.progress))}%`;
      track.appendChild(fill);
      const percent = document.createElement('span');
      percent.className = 'achievement-progress-text';
      percent.textContent = `${achievement.progress}%`;
      bar.append(track, percent);
      copy.appendChild(bar);
    }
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
      remove.className = 'reminder-remove';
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

function anniversaryDateText(item: Anniversary): string {
  return anniversaryDateLabel(item);
}

async function loadAnniversaryPhoto(item: Anniversary): Promise<string | undefined> {
  if (!api || !item.photoFile) return undefined;
  if (anniversaryPhotoCache.has(item.id)) return anniversaryPhotoCache.get(item.id);
  try {
    const data = await api.anniversaries.photo(item.id);
    anniversaryPhotoCache.set(item.id, data);
    return data;
  } catch {
    return undefined;
  }
}

async function renderAnniversaries(): Promise<void> {
  if (!api) return;
  try {
    const items = await api.anniversaries.list();
    anniversaryList.replaceChildren();
    anniversaryCount.textContent = items.length > 0 ? `${items.length} 个纪念日` : '0 个纪念日';
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'anniversary-empty';
      const icon = document.createElement('b');
      icon.textContent = '🎂';
      const text = document.createElement('span');
      text.textContent = '橱窗还是空的。把生日、相识日或第一次一起冒险的日子放进来吧。';
      empty.append(icon, text);
      anniversaryList.appendChild(empty);
      return;
    }
    const sorted = [...items].sort((a, b) => daysUntilAnniversary(a) - daysUntilAnniversary(b));
    for (const item of sorted) {
      const countdown = anniversaryLabel(item);
      const isToday = countdown === '今天';
      const card = document.createElement('article');
      card.className = `anniversary-item${isToday ? ' today' : ''}`;
      card.setAttribute('aria-label', `${item.title}，${countdown}`);

      const photo = document.createElement('div');
      photo.className = 'anniversary-photo';
      if (item.photoFile) {
        const image = document.createElement('img');
        image.alt = `${item.title}纪念照`;
        image.loading = 'lazy';
        photo.appendChild(image);
        void loadAnniversaryPhoto(item).then((data) => {
          if (data) image.src = data;
          else image.replaceWith(makeAnniversaryPlaceholder());
        });
      } else {
        photo.appendChild(makeAnniversaryPlaceholder());
      }
      if (isToday) {
        const badge = document.createElement('span');
        badge.className = 'anniversary-badge';
        badge.textContent = '今天';
        photo.appendChild(badge);
      }

      const actions = document.createElement('div');
      actions.className = 'anniversary-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'anniversary-icon-button';
      edit.title = '编辑纪念日';
      edit.textContent = '✎';
      edit.addEventListener('click', () => void openAnniversaryDialog(item));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'anniversary-icon-button danger';
      remove.title = '删除纪念日';
      remove.textContent = '×';
      remove.addEventListener('click', () => void deleteAnniversary(item));
      actions.append(edit, remove);

      const body = document.createElement('div');
      body.className = 'anniversary-card-body';
      const title = document.createElement('div');
      title.className = 'anniversary-title';
      title.textContent = item.title;
      const date = document.createElement('div');
      date.className = 'anniversary-date';
      date.textContent = anniversaryDateText(item);
      const detail = document.createElement('div');
      detail.className = 'anniversary-detail';
      detail.textContent = `${anniversaryCycleLabel(item)} · ${anniversaryOrdinalLabel(item)} · 距今 ${anniversaryDaysElapsed(item)} 天`;
      body.append(title, date, detail);
      if (item.note) {
        const note = document.createElement('div');
        note.className = 'anniversary-note';
        note.textContent = item.note;
        body.appendChild(note);
      }
      const count = document.createElement('span');
      count.className = `anniversary-countdown${isToday ? ' today' : ''}`;
      count.textContent = countdown;
      body.appendChild(count);

      card.append(photo, actions, body);
      anniversaryList.appendChild(card);
    }
  } catch (error) {
    console.error('Failed to load anniversaries:', error);
  }
}

function makeAnniversaryPlaceholder(): HTMLElement {
  const placeholder = document.createElement('div');
  placeholder.className = 'anniversary-photo-placeholder';
  placeholder.textContent = '🎂';
  return placeholder;
}

function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function anniversaryCalendarKind(): 'solar' | 'lunar' {
  return anniversaryCalendarInputs.find((input) => input.checked)?.value === 'lunar' ? 'lunar' : 'solar';
}

function syncAnniversaryCalendarKind(): void {
  const lunar = anniversaryCalendarKind() === 'lunar';
  anniversarySolarField.hidden = lunar;
  anniversaryLunarField.hidden = !lunar;
  anniversaryDate.required = !lunar;
  if (lunar) updateAnniversaryLunarPreview();
}

function populateLunarYears(): void {
  if (anniversaryLunarYear.options.length > 0) return;
  for (let year = 1926; year <= 2100; year += 1) {
    const option = document.createElement('option');
    option.value = String(year);
    option.textContent = `${year} 年`;
    anniversaryLunarYear.appendChild(option);
  }
}

function rebuildLunarMonths(preferred?: number): void {
  populateLunarYears();
  const year = Number(anniversaryLunarYear.value) || new Date().getFullYear();
  const previous = preferred ?? (Number(anniversaryLunarMonth.value) || 1);
  anniversaryLunarMonth.replaceChildren();
  for (const ref of lunarMonthsOfYear(year)) {
    const option = document.createElement('option');
    option.value = String(ref.leap ? -ref.month : ref.month);
    option.textContent = lunarMonthLabel({ ...ref, day: 1 });
    anniversaryLunarMonth.appendChild(option);
  }
  const exists = Array.from(anniversaryLunarMonth.options).some((option) => Number(option.value) === previous);
  anniversaryLunarMonth.value = String(exists ? previous : 1);
  rebuildLunarDays();
}

function rebuildLunarDays(preferred?: number): void {
  const year = Number(anniversaryLunarYear.value) || new Date().getFullYear();
  const code = Number(anniversaryLunarMonth.value) || 1;
  const leap = code < 0;
  const month = Math.abs(code);
  const total = lunarMonthDays(year, month, leap);
  const previous = preferred ?? (Number(anniversaryLunarDay.value) || 1);
  anniversaryLunarDay.replaceChildren();
  for (let day = 1; day <= total; day += 1) {
    const option = document.createElement('option');
    option.value = String(day);
    const full = lunarDateLabel({ year, month, day, leap }, false);
    option.textContent = full.slice(lunarMonthLabel({ year, month, day, leap }).length);
    anniversaryLunarDay.appendChild(option);
  }
  anniversaryLunarDay.value = String(Math.min(Math.max(1, previous), total));
  updateAnniversaryLunarPreview();
}

function currentLunarParts(): { year: number; month: number; day: number; leap: boolean } {
  const year = Number(anniversaryLunarYear.value) || new Date().getFullYear();
  const code = Number(anniversaryLunarMonth.value) || 1;
  return {
    year,
    month: Math.abs(code),
    day: Number(anniversaryLunarDay.value) || 1,
    leap: code < 0,
  };
}

function updateAnniversaryLunarPreview(): void {
  if (!anniversaryLunarPreview) return;
  const parts = currentLunarParts();
  const solar = lunarToSolar(parts);
  anniversaryLunarPreview.textContent = solar
    ? `农历 ${lunarDateLabel(parts)} · 对应公历 ${localDateInputValue(solar)}`
    : '这个农历日期不存在，请重新选择。';
}

async function openAnniversaryDialog(item?: Anniversary): Promise<void> {
  anniversaryIdInput.value = item?.id ?? '';
  anniversaryDialogTitle.textContent = item ? '编辑纪念日' : '新建纪念日';
  anniversaryTitle.value = item?.title ?? '';
  anniversaryDate.value = item?.startDate ?? localDateInputValue();
  const lunarParts = item?.lunar ?? solarToLunar(item?.startDate ? new Date(`${item.startDate}T00:00:00`) : new Date());
  populateLunarYears();
  anniversaryLunarYear.value = String(lunarParts.year);
  rebuildLunarMonths(lunarParts.leap ? -lunarParts.month : lunarParts.month);
  rebuildLunarDays(lunarParts.day);
  for (const input of anniversaryCalendarInputs) {
    input.checked = input.value === (item?.calendar === 'lunar' ? 'lunar' : 'solar');
  }
  syncAnniversaryCalendarKind();
  anniversaryEvery.value = String(item?.cycleEvery ?? 1);
  anniversaryUnit.value = item?.cycleUnit ?? 'year';
  anniversaryNote.value = item?.note ?? '';
  anniversaryDraftPhoto = undefined;
  anniversaryPhotoRemoved = false;
  anniversaryPhotoPreview.hidden = true;
  anniversaryPhotoPreview.removeAttribute('src');
  anniversaryPhotoRemove.hidden = true;
  anniversaryPhotoInput.value = '';
  anniversaryHint.textContent = '';
  anniversaryDialog.showModal();
  anniversaryTitle.focus();
  if (item?.photoFile) {
    const data = await loadAnniversaryPhoto(item);
    if (data) {
      anniversaryPhotoPreview.src = data;
      anniversaryPhotoPreview.hidden = false;
      anniversaryPhotoRemove.hidden = false;
    }
  }
}

function closeAnniversaryDialog(): void {
  if (anniversaryDialog.open) anniversaryDialog.close();
  anniversaryDraftPhoto = undefined;
  anniversaryPhotoRemoved = false;
  anniversaryPhotoInput.value = '';
}

async function compressAnniversaryPhoto(file: File): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw new Error('照片超过 20 MB');
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('只支持 jpg / png / webp 照片');
  const bitmap = await createImageBitmap(file);
  try {
    const maxEdge = 1000;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法处理照片');
    context.fillStyle = '#1a110a';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    bitmap.close();
  }
}

async function saveAnniversary(): Promise<void> {
  if (!api) return;
  const title = anniversaryTitle.value.trim();
  if (!title) {
    anniversaryHint.textContent = '先给这个日子起个名字。';
    anniversaryTitle.focus();
    return;
  }
  const calendar = anniversaryCalendarKind();
  let input: AnniversaryInput;
  if (calendar === 'lunar') {
    const lunar = currentLunarParts();
    const solar = lunarToSolar(lunar);
    if (!isValidLunarDate(lunar) || !solar) {
      anniversaryHint.textContent = '这个农历日期不存在，请重新选择。';
      return;
    }
    input = {
      title,
      startDate: localDateInputValue(solar),
      calendar: 'lunar',
      lunar,
      cycleUnit: anniversaryUnit.value as AnniversaryCycleUnit,
      cycleEvery: Math.max(1, Math.min(99, Math.round(Number(anniversaryEvery.value) || 1))),
      ...(anniversaryNote.value.trim() ? { note: anniversaryNote.value.trim() } : {}),
    };
  } else {
    if (!anniversaryDate.value) {
      anniversaryHint.textContent = '选一个日期。';
      anniversaryDate.focus();
      return;
    }
    input = {
      title,
      startDate: anniversaryDate.value,
      calendar: 'solar',
      cycleUnit: anniversaryUnit.value as AnniversaryCycleUnit,
      cycleEvery: Math.max(1, Math.min(99, Math.round(Number(anniversaryEvery.value) || 1))),
      ...(anniversaryNote.value.trim() ? { note: anniversaryNote.value.trim() } : {}),
    };
  }
  anniversaryEvery.value = String(input.cycleEvery);
  const id = anniversaryIdInput.value;
  try {
    if (id) {
      await api.anniversaries.update(id, input);
      if (anniversaryDraftPhoto !== undefined) await api.anniversaries.setPhoto(id, anniversaryDraftPhoto);
      else if (anniversaryPhotoRemoved) await api.anniversaries.removePhoto(id);
    } else {
      await api.anniversaries.add({ ...input, ...(anniversaryDraftPhoto ? { photoDataUrl: anniversaryDraftPhoto } : {}) });
    }
    if (id) anniversaryPhotoCache.delete(id);
    closeAnniversaryDialog();
    await renderAnniversaries();
  } catch (error) {
    console.error('Failed to save anniversary:', error);
    anniversaryHint.textContent = '保存失败，请再试一次。';
  }
}

async function deleteAnniversary(item: Anniversary): Promise<void> {
  if (!api) return;
  if (!window.confirm(`从橱窗里删除「${item.title}」？纪念照也会一起删掉。`)) return;
  try {
    await api.anniversaries.remove(item.id);
    anniversaryPhotoCache.delete(item.id);
    await renderAnniversaries();
  } catch (error) {
    console.error('Failed to remove anniversary:', error);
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
  renderAchievements(snapshot);
  void renderReminders();
  void renderAnniversaries();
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

focusPresets.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-focus-minutes]');
  if (!target) return;
  selectedFocusMinutes = Number(target.dataset.focusMinutes ?? '25');
  focusCustom.value = '';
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

newReminderButton.addEventListener('click', () => void api?.window.showReminder());

focusCustom.addEventListener('change', () => {
  const raw = Number(focusCustom.value);
  if (!Number.isFinite(raw) || focusCustom.value.trim() === '') {
    focusCustom.value = '';
    return;
  }
  selectedFocusMinutes = Math.max(5, Math.min(120, Math.round(raw)));
  focusCustom.value = String(selectedFocusMinutes);
  for (const button of focusPresets.querySelectorAll<HTMLButtonElement>('[data-focus-minutes]')) {
    button.classList.remove('active');
  }
  if (currentCompanion && !currentCompanion.focus.active) {
    focusStart.textContent = currentCompanion.focus.completedCount > 0
      ? `再来一轮（${selectedFocusMinutes} 分钟）`
      : `开始专注（${selectedFocusMinutes} 分钟）`;
    renderFocusClock(currentCompanion);
  }
});

newAnniversaryButton.addEventListener('click', () => void openAnniversaryDialog());
anniversaryCancel.addEventListener('click', closeAnniversaryDialog);
for (const input of anniversaryCalendarInputs) input.addEventListener('change', syncAnniversaryCalendarKind);
anniversaryLunarYear.addEventListener('change', () => rebuildLunarMonths());
anniversaryLunarMonth.addEventListener('change', () => rebuildLunarDays());
anniversaryLunarDay.addEventListener('change', updateAnniversaryLunarPreview);

countdownUnits.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-countdown-unit]');
  const next = target?.dataset.countdownUnit as CountdownUnit | undefined;
  if (!next || !COUNTDOWN_UNITS.some((unit) => unit.id === next) || next === selectedCountdownUnit) return;
  selectedCountdownUnit = next;
  selectedCountdownAmount = countdownUnitSpec(next).defaultAmount;
  countdownCustom.value = '';
  markCountdownSelection();
  syncCountdownPicker();
});
countdownPresets.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-countdown-preset]');
  if (!target) return;
  selectedCountdownAmount = Number(target.dataset.countdownPreset ?? countdownUnitSpec(selectedCountdownUnit).defaultAmount);
  countdownCustom.value = '';
  markCountdownSelection();
  syncCountdownPicker();
});
countdownCustom.addEventListener('input', () => {
  markCountdownSelection();
  renderCountdownPresets();
  updateCountdownSelectionUi();
});
countdownCustom.addEventListener('change', () => {
  const raw = countdownCustomAmount();
  if (raw === null) {
    countdownCustom.value = '';
    markCountdownSelection();
    syncCountdownPicker();
    return;
  }
  const spec = countdownUnitSpec(selectedCountdownUnit);
  const safe = Math.max(1, Math.min(spec.max, Math.round(raw)));
  countdownCustom.value = String(safe);
  markCountdownSelection();
  syncCountdownPicker();
});
countdownStartButton.addEventListener('click', () => void startCountdown());
countdownPauseButton.addEventListener('click', () => {
  void api?.alarms.countdownPause().then(applyAlarmsSnapshot).catch((error) => console.error('Failed to pause countdown:', error));
});
countdownResumeButton.addEventListener('click', () => {
  void api?.alarms.countdownResume().then(applyAlarmsSnapshot).catch((error) => console.error('Failed to resume countdown:', error));
});
countdownResetButton.addEventListener('click', () => {
  previewCountdownAfterFinish = false;
  void api?.alarms.countdownReset().then(applyAlarmsSnapshot).catch((error) => console.error('Failed to reset countdown:', error));
});
countdownSoundSelect.addEventListener('change', () => {
  countdownSound = soundFromValue(countdownSoundSelect.value, countdownSound.volume);
});
countdownSoundAdd.addEventListener('click', () => openSoundDialog('countdown'));

newAlarmButton.addEventListener('click', () => void openAlarmDialog());
alarmCancel.addEventListener('click', closeAlarmDialog);
alarmRepeatSelect.addEventListener('change', syncAlarmScheduleFields);
for (const input of alarmCalendarInputs) input.addEventListener('change', syncAlarmScheduleFields);
alarmLunarYear.addEventListener('change', () => rebuildAlarmLunarMonths());
alarmLunarMonth.addEventListener('change', () => rebuildAlarmLunarDays());
alarmLunarDay.addEventListener('change', updateAlarmLunarPreview);
alarmSoundAdd.addEventListener('click', () => openSoundDialog('alarm'));
alarmDialog.addEventListener('click', (event) => {
  if (event.target === alarmDialog) closeAlarmDialog();
});
alarmForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void saveAlarm();
});

soundFileInput.addEventListener('change', () => {
  const file = soundFileInput.files?.[0];
  if (!file) return;
  soundEditorError.textContent = '正在读取音频…';
  void loadSoundFile(file).then(() => {
    soundEditorError.textContent = '';
  }).catch((error: unknown) => {
    console.error('Failed to decode sound file:', error);
    soundEditorError.textContent = error instanceof Error ? error.message : '这个音频文件打不开。';
    soundFileInput.value = '';
  });
});
soundStartInput.addEventListener('input', () => syncSoundRange('start'));
soundEndInput.addEventListener('input', () => syncSoundRange('end'));
soundPreviewButton.addEventListener('click', previewSoundClip);
soundCancelButton.addEventListener('click', closeSoundDialog);
soundSaveButton.addEventListener('click', () => void saveCustomSound());
soundDialog.addEventListener('click', (event) => {
  if (event.target === soundDialog) closeSoundDialog();
});
window.addEventListener('resize', () => {
  if (soundDialog.open) drawSoundWave();
});
window.setInterval(() => {
  if (currentAlarms) renderCountdown();
}, 500);

anniversaryPhotoRemove.addEventListener('click', () => {
  anniversaryDraftPhoto = undefined;
  anniversaryPhotoRemoved = true;
  anniversaryPhotoPreview.hidden = true;
  anniversaryPhotoPreview.removeAttribute('src');
  anniversaryPhotoInput.value = '';
  anniversaryPhotoRemove.hidden = true;
});
anniversaryPhotoInput.addEventListener('change', () => {
  const file = anniversaryPhotoInput.files?.[0];
  if (!file) return;
  void compressAnniversaryPhoto(file).then((dataUrl) => {
    anniversaryDraftPhoto = dataUrl;
    anniversaryPhotoRemoved = false;
    anniversaryPhotoPreview.src = dataUrl;
    anniversaryPhotoPreview.hidden = false;
    anniversaryPhotoRemove.hidden = false;
    anniversaryHint.textContent = '';
  }).catch((error: unknown) => {
    anniversaryPhotoInput.value = '';
    anniversaryHint.textContent = error instanceof Error ? error.message : '这张照片打不开。';
  });
});
anniversaryDialog.addEventListener('click', (event) => {
  if (event.target === anniversaryDialog) closeAnniversaryDialog();
});
anniversaryForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void saveAnniversary();
});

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
const toggleCaptureHide = document.getElementById('toggle-capture-hide') as HTMLButtonElement | null;
const toggleAutoLaunch = $('toggle-auto-launch') as HTMLButtonElement;
const togglePlacementGrid = $('toggle-placement-grid') as HTMLButtonElement;
const toggleFaceExpressions = document.getElementById('toggle-face-expressions') as HTMLButtonElement | null;
const sizeSelector = $('size-selector');
const sizeSlider = $('size-slider') as HTMLInputElement | null;
const sizeSliderValue = $('size-slider-value');
let currentSettings: Settings | null = null;
let autoLaunchEnabled = false;
const officeToggleEnabled = $('office-toggle-enabled') as HTMLButtonElement | null;
const officeToggleReminderInterrupt = $('office-toggle-reminder-interrupt') as HTMLButtonElement | null;
const officeHotkeyInput = $('office-hotkey') as HTMLInputElement | null;
const officeHotkeyClear = $('office-hotkey-clear') as HTMLButtonElement | null;
const officeStatusLine = $('office-status-line');
const gameToggleEnabled = $('game-toggle-enabled') as HTMLButtonElement | null;
const doubaoToggleEnabled = $('doubao-toggle-enabled') as HTMLButtonElement | null;
const doubaoMonitorStatus = $('doubao-monitor-status');
const doubaoMonitorDetail = $('doubao-monitor-detail');
const gameFeatureToggles: Array<[keyof GameModeFeatureSettings, HTMLButtonElement | null]> = [
  ['hotkeys', $('game-toggle-hotkeys') as HTMLButtonElement | null],
  ['screenshot', $('game-toggle-screenshot') as HTMLButtonElement | null],
  ['ocr', $('game-toggle-ocr') as HTMLButtonElement | null],
  ['colorPick', $('game-toggle-color-pick') as HTMLButtonElement | null],
  ['clipboard', $('game-toggle-clipboard') as HTMLButtonElement | null],
  ['reminderPopup', $('game-toggle-reminder-popup') as HTMLButtonElement | null],
  ['orb', $('game-toggle-orb') as HTMLButtonElement | null],
];

function syncOfficeUi(settings: Settings): void {
  const office = settings.officeMode;
  const game = settings.gameMode;
  if (officeToggleEnabled) syncToggle(officeToggleEnabled, office.enabled);
  if (officeToggleReminderInterrupt) syncToggle(officeToggleReminderInterrupt, office.reminderInterrupt);
  if (officeHotkeyInput) officeHotkeyInput.value = office.hotkey || '';
  if (gameToggleEnabled) syncToggle(gameToggleEnabled, game.enabled);
  if (doubaoToggleEnabled) syncToggle(doubaoToggleEnabled, settings.doubaoMonitor.enabled);
  for (const [key, button] of gameFeatureToggles) {
    if (!button) continue;
    syncToggle(button, game.features[key]);
    const dependsOnScreenshot = key === 'ocr' || key === 'colorPick';
    const disabled = dependsOnScreenshot && !game.features.screenshot;
    button.disabled = disabled;
    button.title = disabled ? '需先开启截图' : '';
  }
}

function renderOfficeState(state: OfficeModeState): void {
  if (!officeStatusLine) return;
  const label = state.mode === 'game' ? '游戏模式' : state.mode === 'office' ? '办公模式' : '默认模式';
  officeStatusLine.textContent = state.mode === 'default'
    ? '当前：默认模式'
    : `当前：${label}${state.reason ? ` · ${state.reason}` : ''}`;
}

async function refreshOfficeState(): Promise<void> {
  try { const state = await api?.office.state(); if (state) renderOfficeState(state); } catch { /* ignore */ }
}

async function patchOfficeMode(patch: Partial<Settings['officeMode']>): Promise<void> {
  if (!currentSettings || !api) return;
  const settings = await api.settings.update({ officeMode: { ...currentSettings.officeMode, ...patch } });
  applySettings(settings);
}

type GameModePatch = Partial<Omit<Settings['gameMode'], 'features'>> & { features?: Partial<GameModeFeatureSettings> };

async function patchGameMode(patch: GameModePatch): Promise<void> {
  if (!currentSettings || !api) return;
  const current = currentSettings.gameMode;
  const next = {
    ...current,
    ...patch,
    features: { ...current.features, ...(patch.features ?? {}) },
  };
  const settings = await api.settings.update({ gameMode: next });
  applySettings(settings);
}

const DOUBAO_STATUS_LABEL: Record<DoubaoMonitorState['status'], string> = {
  idle: '空闲',
  working: '工作中',
  'waiting-reply': '等待回复',
  'need-auth': '等待授权',
  done: '已完成',
  failed: '失败',
};

const AGENT_SOURCE_LABELS: Record<string, string> = {
  doubao: '豆包',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  workbuddy: 'WorkBuddy',
  dsh: 'DeepSeek Harness',
  generic: '通用 Agent',
};

function agentSourceLabel(id: string | undefined): string {
  if (!id) return '';
  return AGENT_SOURCE_LABELS[id] ?? id;
}

function renderDoubaoMonitorState(state: DoubaoMonitorState): void {
  if (!doubaoMonitorStatus || !doubaoMonitorDetail) return;
  const label = DOUBAO_STATUS_LABEL[state.status] ?? '空闲';
  const disabled = currentSettings && !currentSettings.doubaoMonitor.enabled;
  const sourceLabel = agentSourceLabel(state.sourceAgent);
  const channelNote = state.channelEnabled === true ? ' · 通道已开启' : '';
  doubaoMonitorStatus.textContent = `${label}${state.taskTitle ? ` · ${state.taskTitle}` : ''}${channelNote}${disabled ? '（监控已关闭）' : ''}`;
  if (state.status === 'idle') {
    if (state.channelEnabled === true) {
      const last = state.channelLastSignalAt
        ? ` · 最近上报 ${new Date(state.channelLastSignalAt).toLocaleTimeString('zh-CN', { hour12: false })}`
        : '';
      doubaoMonitorDetail.textContent = `监控通道已开启${last}${sourceLabel ? ` · 来源 ${sourceLabel}` : ''}；需要你回答、需要确认授权、任务完成时会同步到这里`;
    } else if (state.channelEnabled === false) {
      doubaoMonitorDetail.textContent = '监控通道已关闭；在对应 AI Agent 里重新启用「史蒂夫桌宠监控」即可重新开启';
    } else {
      doubaoMonitorDetail.textContent = '还没有收到 AI Agent 上报；到状态页底部「AI Agent 监控接入」下载对应技能包并交给该 Agent 安装，关键节点会自动同步到这里';
    }
    return;
  }
  const time = state.updatedAt ? new Date(state.updatedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '';
  const percent = state.percent === undefined ? '' : ` · ${state.percent}%`;
  const source = sourceLabel ? ` · 来源 ${sourceLabel}` : '';
  doubaoMonitorDetail.textContent = `${state.detail || label}${percent}${source}${time ? ` · ${time} 更新` : ''}`;
}

async function refreshDoubaoMonitorState(): Promise<void> {
  try { const state = await api?.doubaoMonitor.state(); if (state) renderDoubaoMonitorState(state); } catch { /* ignore */ }
}

function acceleratorFromEvent(event: KeyboardEvent): string {
  const key = event.key;
  if (!key || key === 'Control' || key === 'Alt' || key === 'Shift' || key === 'Meta') return '';
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Super');
  const named: Record<string, string> = { ' ': 'Space', Escape: 'Escape', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
  const main = named[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  if (!parts.length && !/^F\d{1,2}$/.test(main)) return '';
  return [...parts, main].join('+');
}

function syncToggle(button: HTMLButtonElement, active: boolean): void {
  button.classList.toggle('active', active);
  button.textContent = active ? '开' : '关';
}

function applySettings(settings: Settings): void {
  currentSettings = settings;
  document.body.dataset.theme = settings.theme ?? 'garden';
  renderThemeChips(settings.theme ?? 'garden');
  renderSkinGrid(settings);
  applyActiveSkin(settings);
  syncToggle(toggleAlwaysOnTop, settings.alwaysOnTop);
  syncToggle(toggleClickThrough, settings.clickThrough);
  if (toggleCaptureHide) syncToggle(toggleCaptureHide, settings.captureHide !== false);
  applySearchSettings(settings);
  applyCompanionSettings(settings);
  syncToggle(togglePlacementGrid, settings.showPlacementGrid);
  if (toggleFaceExpressions) syncToggle(toggleFaceExpressions, settings.faceExpressions !== false);
  syncOfficeUi(settings);
  for (const button of sizeSelector.querySelectorAll<HTMLButtonElement>('.size-btn')) {
    const scale = Number(button.dataset.scale ?? '1');
    button.classList.toggle('active', Math.abs(scale - settings.petScale) < 0.01);
  }
  // 拖动滑条时不回写，避免和手指下的值打架。
  if (sizeSlider && document.activeElement !== sizeSlider) sizeSlider.value = String(settings.petScale);
  if (sizeSliderValue) sizeSliderValue.textContent = `${Math.round(settings.petScale * 100)}%`;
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

toggleCaptureHide?.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  try {
    const settings = await api.settings.update({ captureHide: !(currentSettings.captureHide !== false) });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update capture hide:', error);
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

toggleFaceExpressions?.addEventListener('click', async () => {
  if (!currentSettings || !api) return;
  try {
    const settings = await api.settings.update({ faceExpressions: !(currentSettings.faceExpressions !== false) });
    applySettings(settings);
  } catch (error) {
    console.error('Failed to update face expressions:', error);
  }
});

officeToggleEnabled?.addEventListener('click', () => {
  if (!currentSettings) return;
  void patchOfficeMode({ enabled: !currentSettings.officeMode.enabled }).catch((error) => console.error('Failed to update office mode:', error));
});
officeToggleReminderInterrupt?.addEventListener('click', () => {
  if (!currentSettings) return;
  void patchOfficeMode({ reminderInterrupt: !currentSettings.officeMode.reminderInterrupt }).catch((error) => console.error('Failed to update office reminder setting:', error));
});
gameToggleEnabled?.addEventListener('click', () => {
  if (!currentSettings) return;
  void patchGameMode({ enabled: !currentSettings.gameMode.enabled }).catch((error) => console.error('Failed to update game mode:', error));
});
doubaoToggleEnabled?.addEventListener('click', () => {
  if (!currentSettings || !api) return;
  const enabled = !currentSettings.doubaoMonitor.enabled;
  void api.settings.update({ doubaoMonitor: { ...currentSettings.doubaoMonitor, enabled } })
    .then((settings) => { applySettings(settings); return refreshDoubaoMonitorState(); })
    .catch((error) => console.error('Failed to update doubao monitor:', error));
});
for (const [key, button] of gameFeatureToggles) {
  button?.addEventListener('click', () => {
    if (!currentSettings) return;
    const features = currentSettings.gameMode.features;
    if ((key === 'ocr' || key === 'colorPick') && !features.screenshot) return;
    const patch = key === 'screenshot' && features.screenshot
      ? { screenshot: false, ocr: false, colorPick: false }
      : { [key]: !features[key] };
    void patchGameMode({ features: patch })
      .catch((error) => console.error(`Failed to update game feature ${key}:`, error));
  });
}
officeHotkeyInput?.addEventListener('keydown', (event) => {
  event.preventDefault();
  const accelerator = acceleratorFromEvent(event);
  if (!accelerator) return;
  officeHotkeyInput.value = accelerator;
  void patchOfficeMode({ hotkey: accelerator }).catch((error) => console.error('Failed to update office hotkey:', error));
});
officeHotkeyInput?.addEventListener('focus', () => { if (officeHotkeyInput) officeHotkeyInput.value = ''; });
officeHotkeyClear?.addEventListener('click', () => {
  void patchOfficeMode({ hotkey: '' }).catch((error) => console.error('Failed to clear office hotkey:', error));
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

// 滑条微调：松手/停顿 150ms 后写一次，拖动过程中不打断手感。
let sizeSliderTimer: ReturnType<typeof setTimeout> | undefined;
sizeSlider?.addEventListener('input', () => {
  const scale = Math.round(Number(sizeSlider.value) * 100) / 100;
  if (sizeSliderValue) sizeSliderValue.textContent = `${Math.round(scale * 100)}%`;
  if (sizeSliderTimer) clearTimeout(sizeSliderTimer);
  sizeSliderTimer = setTimeout(() => {
    void (async () => {
      if (!api) return;
      try {
        const settings = await api.settings.update({ petScale: scale });
        applySettings(settings);
      } catch (error) {
        console.error('Failed to update pet scale:', error);
      }
    })();
  }, 150);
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
const SERENITY_TEXTURES: Record<string, string> = {
  'scene-status': bloomFurnace,
  'scene-companion': bloomCrafting,
  'scene-efficiency': bloomAnvil,
  'scene-settings': bloomEnchanting,
  'tex-inventory': bloomInventory,
  'tex-options': bloomOptions,
  'pet-portrait': coreIp,
  // 标题栏角落里的小徽标用史蒂夫头部（皮肤 8×8 头区）裁出来，替换原来的灯笼图标
  'steve-skin': MC_SKINS['entity/player/wide/steve.png'] ?? '',
};
for (const [name, url] of Object.entries(SERENITY_TEXTURES)) {
  document.documentElement.style.setProperty(`--${name}`, `url("${url}")`);
}
document.body.classList.add('serenity-ui');
document.body.dataset.tab = 'status';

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
  document.body.dataset.tab = tab;
  if (tab === 'inventory') {
    syncPortraitModel();
    ensureCreativeGrid();
    void loadInventory();
    void loadPetRoster();
  } else {
    stopPortraitLoop();
  }
  if (tab === 'companion') void loadCompanion();
  if (tab === 'efficiency') void refreshEfficiencyPage();
  if (tab === 'settings') {
    void refreshSyncPage();
    void refreshMonitorPage();
    void activateAudioTab();
  } else stopAudioPolling();
  const height = tab === 'inventory' ? 960 : tab === 'efficiency' ? 700 : tab === 'companion' ? 690 : 820;
  void api?.window.setDashboardHeight(height);
});


// ---------- 声音中心 ----------
let audioTimer: number | undefined;
let audioBusy = false;
let audioLast: AudioSnapshot | null = null;
let audioHoldUntil = 0;
let audioMasterTimer: number | undefined;
let audioBound = false;
let audioAppsSig = '';
let audioOutputSig = '';
let audioInputSig = '';

function audioMessage(text: string, tone: 'hint' | 'error' = 'hint'): void {
  const status = document.getElementById('audio-status');
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('is-error', tone === 'error');
}

function audioAliasFor(deviceId: string, deviceName: string): string {
  return currentSettings?.audio.deviceAliases[deviceId] ?? deviceName;
}

function audioPercent(value: number): string {
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`;
}

function bindAudioPage(): void {
  if (audioBound) return;
  audioBound = true;
  const note = document.getElementById('audio-note-icon') as HTMLImageElement | null;
  if (note) note.src = mcNoteIcon;
  const masterRange = document.getElementById('audio-master-range') as HTMLInputElement | null;
  const masterValue = document.getElementById('audio-master-value');
  const masterMute = document.getElementById('audio-master-mute') as HTMLButtonElement | null;
  if (masterRange && masterValue && masterMute) {
    masterRange.addEventListener('input', () => {
      masterValue.textContent = audioPercent(Number(masterRange.value));
      audioHoldUntil = Date.now() + 1400;
      if (audioMasterTimer) window.clearTimeout(audioMasterTimer);
      audioMasterTimer = window.setTimeout(() => {
        if (!api?.audio) return;
        const muted = masterMute.classList.contains('is-on');
        void api.audio.setMaster(Number(masterRange.value), muted)
          .then((snapshot) => { audioLast = snapshot; renderAudioState(snapshot, false); })
          .catch((error) => audioMessage(error instanceof MessageEvent ? String(error) : '总音量没调成功，稍后再试。', 'error'));
      }, 160);
    });
    masterRange.addEventListener('change', () => {
      audioHoldUntil = Date.now() + 1200;
    });
    masterMute.addEventListener('click', () => {
      if (!api?.audio || !audioLast) return;
      const nextMuted = !audioLast.master.muted;
      masterMute.classList.toggle('is-on', nextMuted);
      masterMute.textContent = nextMuted ? '取消静音' : '静音';
      void api.audio.setMaster(audioLast.master.volume, nextMuted)
        .then((snapshot) => { audioLast = snapshot; renderAudioState(snapshot, false); })
        .catch(() => audioMessage('静音没切成，稍后再试。', 'error'));
    });
  }
}

function renderAudioSummary(state: AudioSnapshot | null): void {
  const summary = document.getElementById('settings-audio-summary');
  if (!summary) return;
  if (!state) {
    summary.textContent = '系统音量 — · 点击展开';
    return;
  }
  const activeApps = state.sessions.filter((session) => session.state !== 0).length;
  const mute = state.master.muted ? '（静音）' : '';
  summary.textContent = `系统音量 ${audioPercent(state.master.volume)}${mute}${activeApps ? ` · ${activeApps} 个应用` : ' · 暂无应用出声'}`;
}

function renderAudioState(state: AudioSnapshot, preserveFocus = true): void {
  audioLast = state;
  renderAudioSummary(state);
  const masterRange = document.getElementById('audio-master-range') as HTMLInputElement | null;
  const masterValue = document.getElementById('audio-master-value');
  const masterMute = document.getElementById('audio-master-mute') as HTMLButtonElement | null;
  const focusInside = preserveFocus && document.activeElement?.closest('#tab-audio');
  if (masterRange && masterValue && masterMute && !(focusInside && document.activeElement === masterRange)) {
    masterRange.value = String(state.master.volume);
    masterValue.textContent = audioPercent(state.master.volume);
    masterMute.classList.toggle('is-on', state.master.muted);
    masterMute.textContent = state.master.muted ? '取消静音' : '静音';
  }
  const activeAppInput = document.activeElement?.closest('#audio-app-list');
  if (!activeAppInput) {
    const sig = JSON.stringify(state.sessions.filter((session) => session.state !== 0));
    if (sig !== audioAppsSig) { audioAppsSig = sig; renderAudioApps(state.sessions); }
  }
  const activeDeviceInput = document.activeElement?.closest('.audio-device-list');
  if (!activeDeviceInput) {
    const outputSig = JSON.stringify(state.outputs);
    if (outputSig !== audioOutputSig) { audioOutputSig = outputSig; renderAudioDevices('output', state.outputs); }
    const inputSig = JSON.stringify(state.inputs);
    if (inputSig !== audioInputSig) { audioInputSig = inputSig; renderAudioDevices('input', state.inputs); }
  }
}

function renderAudioApps(sessions: AudioSnapshot['sessions']): void {
  const list = document.getElementById('audio-app-list');
  const count = document.getElementById('audio-app-count');
  if (!list) return;
  const sorted = sessions.filter((session) => session.state !== 0).sort((a, b) => {
    const playing = Number(b.state === 1) - Number(a.state === 1);
    return playing || a.name.localeCompare(b.name, 'zh-CN');
  });
  if (count) count.textContent = sorted.length ? `${sorted.length} 个应用可单独调音量` : '';
  if (!sorted.length) {
    list.innerHTML = '<div class="audio-empty">现在没有应用在出声。播放音乐或视频后会自动出现。</div>';
    return;
  }
  list.replaceChildren(...sorted.map((session) => audioAppRow(session)));
}

function audioAppRow(session: AudioSnapshot['sessions'][number]): HTMLElement {
  const row = document.createElement('div');
  row.className = `audio-row${session.state === 1 ? ' is-playing' : ''}`;
  const name = document.createElement('div');
  name.className = 'audio-row-name';
  name.title = `${session.name}（PID ${session.pid}）`;
  name.textContent = session.name || `PID ${session.pid}`;
  const pid = document.createElement('small');
  pid.textContent = `#${session.pid}`;
  name.append(pid);

  const range = document.createElement('input');
  range.className = 'audio-range';
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = String(session.volume);
  range.setAttribute('aria-label', `${session.name} 的音量`);

  const value = document.createElement('span');
  value.className = 'audio-value';
  value.textContent = audioPercent(session.volume);

  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'mc-button mc-button-quiet audio-mute';
  mute.classList.toggle('is-on', session.muted);
  mute.textContent = session.muted ? '取消静音' : '静音';

  range.addEventListener('input', () => {
    value.textContent = audioPercent(Number(range.value));
    audioHoldUntil = Date.now() + 1400;
  });
  range.addEventListener('change', () => {
    if (!api?.audio) return;
    audioHoldUntil = Date.now() + 1400;
    void api.audio.setApp(session.pid, Number(range.value), mute.classList.contains('is-on'))
      .then((snapshot) => renderAudioState(snapshot))
      .catch(() => audioMessage(`${session.name} 的音量没调成功。`, 'error'));
  });
  mute.addEventListener('click', () => {
    if (!api?.audio) return;
    const nextMuted = !mute.classList.contains('is-on');
    mute.classList.toggle('is-on', nextMuted);
    mute.textContent = nextMuted ? '取消静音' : '静音';
    void api.audio.setApp(session.pid, Number(range.value), nextMuted)
      .then((snapshot) => renderAudioState(snapshot))
      .catch(() => audioMessage(`${session.name} 的静音没切成。`, 'error'));
  });

  row.append(name, range, value, mute);
  return row;
}

function renderAudioDevices(kind: 'output' | 'input', devices: AudioSnapshot['outputs']): void {
  const list = document.getElementById(kind === 'output' ? 'audio-output-list' : 'audio-input-list');
  if (!list) return;
  if (!devices.length) {
    list.innerHTML = '<div class="audio-empty">没有找到可用设备。</div>';
    return;
  }
  list.replaceChildren(...devices.map((device) => audioDeviceRow(kind, device)));
}

function audioDeviceRow(kind: 'output' | 'input', device: AudioSnapshot['outputs'][number]): HTMLElement {
  const row = document.createElement('div');
  row.className = `audio-device${device.default ? ' is-default' : ''}`;

  const main = document.createElement('div');
  main.className = 'audio-device-main';
  const name = document.createElement('div');
  name.className = 'audio-device-name';
  name.textContent = audioAliasFor(device.id, device.name);
  name.title = device.name;
  const id = document.createElement('div');
  id.className = 'audio-device-id';
  id.textContent = device.id;
  main.append(name, id);

  const alias = document.createElement('input');
  alias.className = 'mc-input';
  alias.type = 'text';
  alias.maxLength = 40;
  alias.placeholder = '起个名字（留空恢复原名）';
  alias.value = currentSettings?.audio.deviceAliases[device.id] ?? '';
  alias.setAttribute('aria-label', `${device.name} 的备注名`);

  const saveAlias = () => {
    if (!api || !currentSettings) return;
    const aliases = { ...currentSettings.audio.deviceAliases };
    const trimmed = alias.value.trim();
    if (trimmed) aliases[device.id] = trimmed; else delete aliases[device.id];
    void api.settings.update({ audio: { deviceAliases: aliases } })
      .then((settings) => { currentSettings = settings; name.textContent = audioAliasFor(device.id, device.name); })
      .catch(() => audioMessage('备注没保存成功，稍后再试。', 'error'));
  };
  alias.addEventListener('change', saveAlias);
  alias.addEventListener('keydown', (event) => { if (event.key === 'Enter') alias.blur(); });

  const use = document.createElement('button');
  use.type = 'button';
  use.className = 'mc-button mc-button-quiet audio-device-use';
  use.textContent = device.default ? '已默认' : '设为默认';
  use.disabled = device.default;
  use.addEventListener('click', () => {
    if (!api?.audio) return;
    use.disabled = true;
    use.textContent = '切换中…';
    audioMessage('正在切换默认设备…');
    void api.audio.setDevice(kind, device.id)
      .then((snapshot) => {
        renderAudioState(snapshot);
        audioMessage(kind === 'output' ? '默认扬声器已切换。' : '默认麦克风已切换。');
      })
      .catch(() => {
        use.disabled = false;
        use.textContent = '设为默认';
        audioMessage('切换失败，设备可能被别的程序占用。', 'error');
      });
  });

  row.append(main, alias, use);
  return row;
}

async function refreshAudio(): Promise<void> {
  if (!api?.audio) { audioMessage('当前版本没有声音服务。', 'error'); return; }
  if (audioBusy || Date.now() < audioHoldUntil) return;
  if (document.activeElement?.matches('#tab-audio input')) return;
  audioBusy = true;
  try {
    const snapshot = await api.audio.state();
    renderAudioState(snapshot);
    audioMessage('已连接系统音频 · 调完即时生效');
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const summary = document.getElementById('settings-audio-summary');
    if (summary && !audioLast) summary.textContent = /timeout|超时/i.test(text) ? '音频服务响应慢…' : '音频服务不可用';
    audioMessage(/timeout|超时/i.test(text) ? '音频服务响应慢，正在重试…' : '音频服务不可用，稍后会重试。', 'error');
  } finally {
    audioBusy = false;
  }
}

async function activateAudioTab(): Promise<void> {
  bindAudioPage();
  await refreshAudio();
  if (audioTimer) window.clearInterval(audioTimer);
  audioTimer = window.setInterval(() => {
    if (document.body.dataset.tab !== 'settings' || document.hidden) return;
    // 声音中心折叠为摘要行时不轮询，展开后再恢复每秒刷新。
    if (!isSettingsGroupExpanded('audio')) return;
    void refreshAudio();
  }, 900);
}

function stopAudioPolling(): void {
  if (audioTimer) { window.clearInterval(audioTimer); audioTimer = undefined; }
}

// ---------- 初始化 ----------
let creativeGridDirty = true;
function ensureCreativeGrid(): void {
  if (!creativeGridDirty) return;
  creativeGridDirty = false;
  // 创造物品有上百个按钮，是打开小屋时最重的一次性 DOM 构建。
  // 延迟到真正切到背包页再做，首次打开小屋只渲染状态页。
  if (document.getElementById('tab-inventory')?.hidden === false) renderCreativeGrid();
}

// ---------- 伙伴名册（背包页） ----------
let lastPetRoster: WorldSnapshot | null = null;

function petFallbackName(species: 'wolf' | 'cat'): string {
  return species === 'wolf' ? '小狼' : '小猫';
}

function petDisplayName(pet: { species: 'wolf' | 'cat'; name?: string }): string {
  return pet.name?.trim() || petFallbackName(pet.species);
}

/** 背包卡片头像：用原版实体纹理裁出的 8×8 正脸，排成一张 12 格精灵表。 */
function petHeadStyle(species: 'wolf' | 'cat', variant?: CatVariant): string {
  const index = species === 'wolf' ? 0 : 1 + Math.max(0, CAT_VARIANTS.indexOf(variant ?? 'red'));
  return `background-image:url(${PET_HEADS_DATA_URL});background-position:-${index * 28}px 0`;
}

function makePetCard(input: {
  id: string;
  species: 'wolf' | 'cat';
  catVariant?: CatVariant;
  name?: string;
  health: number;
  hunger: number;
  affinity: number;
  stored: boolean;
  carried: boolean;
}): HTMLElement {
  const card = document.createElement('div');
  card.className = 'pet-card';
  card.dataset.petId = input.id;

  const top = document.createElement('div');
  top.className = 'pet-card-top';
  const avatar = document.createElement('span');
  avatar.className = 'pet-card-avatar';
  avatar.style.cssText = petHeadStyle(input.species, input.catVariant);
  const species = document.createElement('span');
  species.className = 'pet-card-species';
  species.textContent = input.species === 'wolf' ? '狼' : catVariantLabel(input.catVariant);
  const identity = document.createElement('span');
  identity.className = 'pet-card-identity';
  identity.append(avatar, species);
  const badge = document.createElement('span');
  badge.className = `pet-card-badge ${input.stored ? 'is-stored' : 'is-here'}`;
  badge.textContent = input.stored ? '背包中' : input.carried ? '被抱着' : '陪伴中';
  top.append(identity, badge);

  const nameRow = document.createElement('label');
  nameRow.className = 'pet-card-name';
  const nameLabel = document.createElement('span');
  nameLabel.textContent = '名字';
  const nameInput = document.createElement('input');
  nameInput.className = 'mc-input';
  nameInput.maxLength = 16;
  nameInput.value = input.name ?? '';
  nameInput.placeholder = petFallbackName(input.species);
  nameInput.dataset.petName = input.id;
  nameRow.append(nameLabel, nameInput);

  const stats = document.createElement('div');
  stats.className = 'pet-card-stats';
  const maxHealth = petMaxHealth(input.species);
  stats.textContent = `❤ ${input.health}/${maxHealth} · 🍖 ${input.hunger}/20 · 💞 ${input.affinity}/100`;

  const actions = document.createElement('div');
  actions.className = 'pet-card-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mc-button';
  if (input.stored) {
    button.dataset.petAction = 'release';
    button.dataset.petId = input.id;
    button.textContent = '放下';
  } else {
    button.dataset.petAction = 'store';
    button.dataset.petId = input.id;
    button.textContent = '收回背包';
    button.disabled = input.carried;
    if (input.carried) button.title = '先把它放下，再收回背包';
  }
  actions.append(button);

  card.append(top, nameRow, stats, actions);
  return card;
}

function renderPetRoster(snapshot: WorldSnapshot | null): void {
  const list = $('pet-roster');
  const count = $('pet-roster-count');
  if (!list) return;
  lastPetRoster = snapshot;
  if (!list.dataset.bound) {
    list.dataset.bound = '1';
    list.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pet-action]');
      if (!button || !api) return;
      const id = button.dataset.petId ?? '';
      const action = button.dataset.petAction;
      button.disabled = true;
      const request = action === 'store' ? api.world.storePet(id) : api.world.releasePet(id);
      void request.then((result) => {
        if (!result.ok) {
          button.disabled = false;
          if (count) count.textContent = `⚠ ${result.message}`;
          return;
        }
        void loadPetRoster();
      }).catch(() => { button.disabled = false; });
    });
    list.addEventListener('change', (event) => {
      const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-pet-name]');
      if (!input || !api) return;
      const id = input.dataset.petName ?? '';
      void api.world.renamePet(id, input.value).then((result) => {
        if (!result.ok && count) count.textContent = `⚠ ${result.message}`;
        else void loadPetRoster();
      }).catch(() => undefined);
    });
  }
  list.textContent = '';
  if (!snapshot) {
    if (count) count.textContent = '正在读取…';
    return;
  }
  // 陪伴页只收驯服的猫狗；家畜属于世界里的养殖动物，不占陪伴卡。
  const worldPets = snapshot.objects.flatMap((object) => {
    const pet = object.pet;
    if (object.kind !== 'pet' || !pet?.tame || (pet.species !== 'wolf' && pet.species !== 'cat')) return [];
    return [makePetCard({
      id: object.id,
      species: pet.species,
      catVariant: pet.variant,
      name: pet.name,
      health: pet.health,
      hunger: pet.hunger,
      affinity: pet.affinity,
      stored: false,
      carried: pet.interaction === 'carry',
    })];
  });
  const storedPets = (snapshot.storedPets ?? []).flatMap((entry) => {
    const species = entry.pet.species;
    if (species !== 'wolf' && species !== 'cat') return [];
    return [makePetCard({
      id: entry.id,
      species,
      catVariant: entry.pet.variant,
      name: entry.pet.name,
      health: entry.pet.health,
      hunger: entry.pet.hunger,
      affinity: entry.pet.affinity,
      stored: true,
      carried: false,
    })];
  });
  const cards = [...worldPets, ...storedPets];
  if (count) count.textContent = cards.length ? `${cards.length} 只 · 名字会随存档保存` : '还没有驯服的猫狗';
  if (!cards.length) {
    const empty = document.createElement('div');
    empty.className = 'pet-roster-empty';
    empty.textContent = '还没有驯服的猫狗。先在世界里用骨头或鱼把它们驯服吧。';
    list.append(empty);
    return;
  }
  list.append(...cards);
}

async function loadPetRoster(): Promise<void> {
  const snapshot = await api?.world.state().catch(() => null);
  renderPetRoster(snapshot ?? null);
}

function focusPetRow(id: string): void {
  const card = document.querySelector<HTMLElement>(`[data-pet-id="${id.replace(/"/g, '\\"')}"]`);
  if (!card) return;
  card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const input = card.querySelector<HTMLInputElement>('[data-pet-name]');
  input?.focus();
  input?.select();
}

function focusSettingsGroup(id: string): void {
  const group = revealSettingsGroup(id);
  if (!group) return;
  group.scrollIntoView({ block: 'start', behavior: 'smooth' });
  group.classList.add('is-focus-flash');
  window.setTimeout(() => group.classList.remove('is-focus-flash'), 1400);
}

api?.events.onDashboardTab((target) => {
  if (!target) return;
  const [tab, anchor] = target.split('#');
  const button = document.querySelector<HTMLButtonElement>(`.mc-tab[data-tab="${tab}"]`);
  button?.click();
  if (!anchor) return;
  if (anchor.startsWith('pet:')) {
    window.setTimeout(() => { void loadPetRoster().then(() => focusPetRow(anchor.slice(4))); }, 650);
    return;
  }
  window.setTimeout(() => focusSettingsGroup(anchor), 650);
});

async function init(): Promise<void> {
  applyProfile(currentProfile);
  renderCreativeTabs();
  initSettingsUi();
  const aboutVersion = document.getElementById('settings-about-version');
  if (aboutVersion) aboutVersion.textContent = `v${petSpec.app.version}`;
  // 声音模块展开时立刻刷新一次；收起期间由折叠状态停止轮询。
  document.addEventListener('settings:group-toggle', (event) => {
    const detail = (event as CustomEvent<{ groupId?: string; expanded?: boolean }>).detail;
    if (detail?.groupId === 'audio' && detail.expanded) void refreshAudio();
  });
  bindSearchSettingsSync((settings) => { currentSettings = settings; });
  bindSettingsActions();
  syncCountdownPicker();
  await mountEfficiencyPage();
  mountSyncPage();
  mountMonitorPage();
  mountExtensionsSection();
    // 首次打开默认显示“状态”页；背包和创造栏按需加载，避免隐藏窗口启动时
  // 先构建几百个物品按钮、再在首次 show 时抢主线程。
  await Promise.all([loadProfile(), loadSettings(), loadAutoLaunch(), loadStats(), loadSurvival(), loadCompanion(), loadAlarms()]);
  void refreshOfficeState();
  void refreshDoubaoMonitorState();
  api?.events.onOfficeState?.((state) => renderOfficeState(state));
  api?.events.onDoubaoMonitorState?.((state) => renderDoubaoMonitorState(state));
}
void init();

api?.events.onStats(updateStats);


// ---------- 主题与皮肤 ----------
const themeRow = document.getElementById('theme-row');
const skinGrid = document.getElementById('skin-grid');
const skinUpload = document.getElementById('skin-upload') as HTMLButtonElement | null;
const skinFile = document.getElementById('skin-file') as HTMLInputElement | null;
const skinHint = document.getElementById('skin-hint');

function renderThemeChips(theme: string): void {
  if (!themeRow) return;
  for (const chip of themeRow.querySelectorAll<HTMLButtonElement>('.theme-chip')) {
    chip.classList.toggle('active', chip.dataset.theme === theme);
  }
}

function applyActiveSkin(settings: Settings): void {
  const active = settings.skins.find((skin) => skin.id === settings.activeSkin);
  activeSkinUrl = active?.data ?? ORIGINAL_SKIN;
  drawAvatar();
  syncPortraitModel();
  if (skinHint) skinHint.textContent = active ? `当前：${active.name}` : '当前：原版史蒂夫';
}

function renderSkinGrid(settings: Settings): void {
  if (!skinGrid) return;
  skinGrid.textContent = '';
  const cards: Array<{ id: string; name: string; data: string }> = [
    { id: '', name: '原版史蒂夫', data: ORIGINAL_SKIN },
    ...settings.skins,
  ];
  for (const skin of cards) {
    const card = document.createElement('div');
    card.className = `skin-card${skin.id === settings.activeSkin ? ' active' : ''}`;
    const face = document.createElement('div');
    face.className = 'skin-face';
    face.style.backgroundImage = `url("${skin.data}")`;
    const name = document.createElement('b');
    name.textContent = skin.name;
    name.title = skin.name;
    card.append(face, name);
    if (skin.id) {
      const actions = document.createElement('div');
      actions.className = 'skin-card-actions';
      const remove = document.createElement('button');
      remove.className = 'mc-button mc-button-danger';
      remove.type = 'button';
      remove.textContent = '删除';
      remove.addEventListener('click', async () => {
        if (!currentSettings || !api) return;
        const nextSkins = currentSettings.skins.filter((item) => item.id !== skin.id);
        const nextActive = currentSettings.activeSkin === skin.id ? '' : currentSettings.activeSkin;
        try {
          applySettings(await api.settings.update({ skins: nextSkins, activeSkin: nextActive }));
        } catch (error) {
          console.error('Failed to remove skin:', error);
        }
      });
      actions.append(remove);
      card.append(actions);
    }
    card.addEventListener('click', async (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      if (!api || !currentSettings || currentSettings.activeSkin === skin.id) return;
      try {
        applySettings(await api.settings.update({ activeSkin: skin.id }));
      } catch (error) {
        console.error('Failed to apply skin:', error);
      }
    });
    skinGrid.append(card);
  }
}

themeRow?.addEventListener('click', async (event) => {
  const chip = (event.target as HTMLElement).closest<HTMLButtonElement>('.theme-chip');
  if (!chip || !api) return;
  const theme = chip.dataset.theme;
  if (theme !== 'garden' && theme !== 'sakura' && theme !== 'ocean' && theme !== 'forest') return;
  try {
    applySettings(await api.settings.update({ theme }));
  } catch (error) {
    console.error('Failed to switch theme:', error);
  }
});

skinUpload?.addEventListener('click', () => skinFile?.click());

skinFile?.addEventListener('change', () => {
  const file = skinFile.files?.[0];
  skinFile.value = '';
  if (!file || !api) return;
  if (!file.name.toLowerCase().endsWith('.png')) {
    window.alert('皮肤请用 64×64 的 PNG 文件');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = async () => {
      if (image.naturalWidth !== 64 || image.naturalHeight !== 64) {
        window.alert(`这张图是 ${image.naturalWidth}×${image.naturalHeight}，需要 64×64 的皮肤`);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.imageSmoothingEnabled = false;
      context.drawImage(image, 0, 0, 64, 64);
      const data = canvas.toDataURL('image/png');
      const base = file.name.replace(/\.png$/i, '').trim().slice(0, 24) || '我的皮肤';
      const id = `s${Date.now().toString(36)}`;
      const current = currentSettings?.skins ?? [];
      if (current.length >= 8) {
        window.alert('最多存 8 套皮肤，先删一套再上传');
        return;
      }
      try {
        applySettings(await api.settings.update({
          skins: [...current, { id, name: base, data }], activeSkin: id,
        }));
      } catch (error) {
        console.error('Failed to import skin:', error);
        window.alert('皮肤保存失败，文件是不是太大了？');
      }
    };
    image.src = String(reader.result ?? '');
  };
  reader.readAsDataURL(file);
});
