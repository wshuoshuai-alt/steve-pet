import { MC_BLOCK_TEXTURES, MC_GUI_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../../shared/mc-assets';
import { BLOCK_BY_ID, ITEM_CATALOG, type WorldEvent, type WorldObject, type WorldSnapshot } from '../../shared/mc-catalog';
import type { WorldMenuItem, WorldMenuPayload } from '../../shared/contracts';
import { cropTexture, CROP_DEFS } from '../../shared/farming';
import { drawFluidGroup as drawVanillaFluidGroup } from './fluid';
import { drawBed as drawVanillaBed } from './bed';
import { drawSpecialBlock } from './shapes';
import { renderPetSprite, prunePetSprites, petSpriteHitBox } from './pet-sprite';
import { PetHud, type PetHudAction } from './pet-hud';
import { FrameScheduler, type FrameCadence } from './frame-scheduler';
import { StaticLayer } from './static-layer';
import { partitionWorldObjects, type WorldPartition } from './world-partition';
import { walkLagPx, walkProgress } from '../../shared/pet-walk';
import './index.css';
import '../theme/bloom.css';
import './bloom.css';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const images = new Map<string, HTMLImageElement>();
let snapshot: WorldSnapshot | null = null;
let hoverId: string | null = null;
let dpr = 1;
let width = 0;
let height = 0;
let menuOpen = false;
/** 菜单期间只画菜单、不画世界实体（办公模式临时亮出世界层时的防穿帮）。 */
let bareWorld = false;
type DragState = {
  id: string;
  pointerId: number;
  grabX: number;
  grabY: number;
  startX: number;
  startY: number;
  cell: { col: number; row: number } | null;
  moved: boolean;
};
let dragState: DragState | null = null;
let suppressClickUntil = 0;

type Texture = HTMLImageElement | HTMLCanvasElement;
type Particle = {
  x: number; y: number; vx: number; vy: number; life: number; age: number;
  texture?: string; color?: string; size: number; gravity: number;
};

const particles: Particle[] = [];
let lastPetPruneVersion = -1;
/** 贴图异步加载完成会 +1：静态层缓存靠它失效，否则首帧加载前画的方块会一直缺贴图。 */
let textureEpoch = 0;

/**
 * 别的软件窗口盖住桌面的矩形（屏幕坐标）。
 * 桌面层物体（方块、掉落物、默认置底的猫狗）在这些区域既不绘制也不响应鼠标，
 * 视觉效果等于"在窗口后面"，窗口挪开就重新露出来。
 */
let desktopMask: Array<{ x: number; y: number; w: number; h: number }> = [];
let frameMask: Array<{ x: number; y: number; w: number; h: number }> = [];

window.petAPI?.events.onDesktopMask?.((payload) => {
  desktopMask = Array.isArray(payload?.rects) ? payload.rects : [];
  markDirty();
});
// 主进程只在遮罩内容变化时才推送；窗口一直不动的会话里首帧可能在监听挂上之前就发完了，
// 这里启动时主动要一次，避免整局都拿不到遮罩（方块就会浮在所有窗口上面）。
void window.petAPI?.world.maskSnapshot?.().then((payload) => {
  desktopMask = Array.isArray(payload?.rects) ? payload.rects : [];
  markDirty();
}).catch(() => {});

async function loadTexture(key: string, wake = true): Promise<HTMLImageElement | undefined> {
  const normalized = key.endsWith('.png') ? key : `${key}.png`;
  if (images.has(normalized)) return images.get(normalized);
  const source = MC_BLOCK_TEXTURES[normalized] ?? MC_GUI_TEXTURES[normalized] ?? MC_ITEM_TEXTURES[normalized] ?? MC_SKINS[normalized];
  if (!source) return undefined;
  const image = new Image();
  images.set(normalized, image);
  images.set(key, image);
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`Failed to load ${normalized}`));
      image.src = source;
    });
  } catch {
    images.delete(normalized);
    images.delete(key);
    return undefined;
  }
  textureEpoch += 1;
  // 后台预热不算“画面事件”：否则连续加载几百张贴图会把空闲的渲染器反复叫醒。
  if (wake) markDirty();
  return image;
}

/** 全量贴图清单：只用于首屏后的空闲分批预热，不再在启动时一次性解码。 */
function allPreloadKeys(): Set<string> {
  const keys = new Set<string>();
  for (const block of Object.values(BLOCK_BY_ID)) {
    keys.add(block.top);
    keys.add(block.side);
    keys.add(block.bottom);
    if (block.doorTop) keys.add(block.doorTop);
    if (block.doorBottom) keys.add(block.doorBottom);
  }
  for (const def of Object.values(CROP_DEFS)) {
    for (let stage = 0; stage <= def.maxStage; stage += 1) keys.add(def.texture(stage));
  }
  for (const item of Object.values(ITEM_CATALOG)) keys.add(item.texture);
  for (const key of ['block/tnt_top', 'block/tnt_side', 'block/tnt_bottom', 'block/water_still', 'block/water_flow', 'block/lava_still', 'block/lava_flow', 'entity/bed/red.png']) keys.add(key);
  for (const key of ['block/farmland', 'block/farmland_moist', 'block/campfire_log', 'block/campfire_fire', 'particle/explosion_0', 'particle/flame', 'particle/lava', 'particle/bubble', 'particle/heart', 'particle/happy_villager']) keys.add(key);
  for (let index = 0; index < 16; index += 1) keys.add(`particle/explosion_${index}`);
  return keys;
}

/** 当前存档真正要显示的方块/物品/作物/流体贴图：启动时只等这一小批。 */
function snapshotTextureKeys(objects: WorldObject[]): Set<string> {
  const keys = new Set<string>();
  const add = (key?: string): void => { if (key) keys.add(key); };
  for (const object of objects) {
    if (object.kind === 'item' && object.item) add(itemTextureKey(object.item));
    if (object.kind === 'tnt') {
      add('block/tnt_top'); add('block/tnt_side'); add('block/tnt_bottom');
    }
    if (object.kind === 'bed') add('entity/bed/red.png');
    if (object.kind === 'fluid') {
      if (object.fluid === 'lava') { add('block/lava_still'); add('block/lava_flow'); }
      else { add('block/water_still'); add('block/water_flow'); }
    }
    if (object.kind !== 'block' || !object.block) continue;
    const def = BLOCK_BY_ID[object.block];
    if (def) {
      add(def.top); add(def.side); add(def.bottom);
      add(def.doorTop); add(def.doorBottom);
    }
    if (object.crop) add(cropTexture(object.crop.kind, object.crop.stage));
    if (object.block === 'campfire') { add('block/campfire_log'); add('block/campfire_fire'); }
    if (object.block === 'farmland' || object.block === 'farmland_moist') {
      add('block/farmland'); add('block/farmland_moist');
    }
  }
  return keys;
}

let idlePreloadStarted = false;

/** 首屏出图后再按浏览器空闲时间分批预热其余贴图，避免启动卡顿和持久解码峰值。 */
function scheduleIdleTexturePreload(): void {
  if (idlePreloadStarted) return;
  idlePreloadStarted = true;
  const pending = [...allPreloadKeys()].filter((key) => !images.has(key.endsWith('.png') ? key : `${key}.png`));
  let index = 0;
  function queue(): void {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(() => run(), 100);
    }
  }
  function run(deadline?: { timeRemaining(): number }): void {
    let batch = 0;
    while (index < pending.length && batch < 8) {
      if (deadline && batch > 0 && deadline.timeRemaining() < 2) break;
      const key = pending[index];
      if (!key) break;
      void loadTexture(key, false);
      index += 1;
      batch += 1;
    }
    if (index < pending.length) queue();
  }
  queue();
}

const FLAT_TEXTURE_OVERRIDES: Record<string, string> = {
  crafting_table: 'block/crafting_table_front',
  furnace: 'block/furnace_front',
};

function blockDisplayTexture(block: string | undefined): string {
  if (!block) return 'block/stone';
  const def = BLOCK_BY_ID[block];
  if (!def) return 'block/stone';
  // 2D 平铺时保留“当初那样”的整面贴图：大多数方块用侧面，工作台/熔炉用可辨认的正面。
  return FLAT_TEXTURE_OVERRIDES[block] ?? def.side;
}

const fluidFrameCache = new Map<string, HTMLCanvasElement>();

/** 取原版流体动画中的一帧，并按原版水色染色。纹理本身是 16/32px 的像素图。 */
function fluidFrame(
  key: string,
  image: HTMLImageElement,
  frameWidth: number,
  frameHeight: number,
  frameMs: number,
  now: number,
  tint?: string,
): HTMLCanvasElement | undefined {
  const frameCount = Math.max(1, Math.floor(image.height / frameHeight));
  const index = Math.floor(now / frameMs) % frameCount;
  const cacheKey = `${key}:${index}:${tint ?? 'none'}`;
  const cached = fluidFrameCache.get(cacheKey);
  if (cached) return cached;
  const frame = document.createElement('canvas');
  frame.width = frameWidth;
  frame.height = frameHeight;
  const frameCtx = frame.getContext('2d');
  if (!frameCtx) return undefined;
  frameCtx.imageSmoothingEnabled = false;
  frameCtx.drawImage(image, 0, index * frameHeight, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
  if (tint) {
    frameCtx.globalCompositeOperation = 'multiply';
    frameCtx.fillStyle = tint;
    frameCtx.fillRect(0, 0, frameWidth, frameHeight);
    frameCtx.globalCompositeOperation = 'source-over';
  }
  fluidFrameCache.set(cacheKey, frame);
  return frame;
}

function resize(): void {
  dpr = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  staticLayer.resize(width, height, dpr);
  markDirty();
}

function localObject(object: WorldObject): WorldObject {
  if (!snapshot) return object;
  return { ...object, x: object.x - snapshot.originX, y: object.y - snapshot.originY };
}

function tileInset(): number { return 0; }

function tileRect(x: number, y: number, cells = 1): { left: number; top: number; width: number; height: number } {
  const cell = snapshot?.cell ?? 64;
  const inset = tileInset();
  return {
    left: x + inset,
    top: y + inset,
    width: cells * cell - inset * 2,
    height: cell - inset * 2,
  };
}

function drawFlatTexture(
  target: CanvasRenderingContext2D,
  texture: Texture | undefined,
  rect: { left: number; top: number; width: number; height: number },
  alpha = 1,
  hover = false,
): void {
  if (!texture || rect.width <= 0 || rect.height <= 0) return;
  const ctx = target;
  ctx.save();
  // 方块是网格贴边铺开的：不画内缩、投影和逐格描边，否则相邻 64px 方块之间会出现缝。
  // hover 才画一圈白色高亮，方便右键时确认目标。
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(texture, rect.left, rect.top, rect.width, rect.height);
  if (hover) {
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.strokeRect(rect.left + 1, rect.top + 1, rect.width - 2, rect.height - 2);
  }
  ctx.restore();
}

function drawFlatBlock(
  target: CanvasRenderingContext2D,
  block: string | undefined,
  x: number,
  y: number,
  options: { alpha?: number; hover?: boolean; texture?: string } = {},
): void {
  const textureKey = options.texture ?? blockDisplayTexture(block);
  const image = images.get(textureKey);
  if (!image) {
    if (!images.has(textureKey)) void loadTexture(textureKey);
    return;
  }
  const def = block ? BLOCK_BY_ID[block] : undefined;
  const alpha = options.alpha ?? (def?.transparent ? 0.72 : 1);
  drawFlatTexture(target, image, tileRect(x, y), alpha, options.hover);
}

function fluidGroups(objects: WorldObject[]): WorldObject[][] {
  const cell = snapshot?.cell ?? 64;
  const fluids = objects.filter((object) => object.kind === 'fluid');
  const visited = new Set<string>();
  const groups: WorldObject[][] = [];
  for (const fluid of fluids) {
    if (visited.has(fluid.id)) continue;
    const group: WorldObject[] = [];
    const queue = [fluid];
    visited.add(fluid.id);
    while (queue.length > 0) {
      const current = queue.pop()!;
      group.push(current);
      for (const candidate of fluids) {
        if (visited.has(candidate.id) || candidate.fluid !== current.fluid) continue;
        // 同一行且横向相邻的水/岩浆合并成一条连续水面，避免每格一个菱形碎片。
        if (candidate.y !== current.y) continue;
        if (Math.abs(candidate.x - current.x) > cell + 1) continue;
        visited.add(candidate.id);
        queue.push(candidate);
      }
    }
    groups.push(group);
  }
  return groups;
}

function drawTnt(target: CanvasRenderingContext2D, object: WorldObject, now: number, hover: boolean): void {
  const local = localObject(object);
  drawFlatBlock(target, 'tnt', local.x, local.y, { texture: 'block/tnt_side', hover });
  if (object.primedAt) {
    const pulse = Math.floor((now - object.primedAt) / 500) % 2 === 0 ? 0.5 : 0.12;
    const rect = tileRect(local.x, local.y);
    target.save();
    target.globalAlpha = pulse;
    target.fillStyle = '#fff';
    target.fillRect(rect.left, rect.top, rect.width, rect.height);
    target.restore();
  }
}

function itemTextureKey(itemId: string): string | undefined {
  const def = ITEM_CATALOG[itemId];
  return def ? `${def.texture}.png` : undefined;
}

function drawItem(target: CanvasRenderingContext2D, object: WorldObject, hover: boolean): void {
  const local = localObject(object);
  const itemId = object.item;
  if (!itemId) return;
  const key = itemTextureKey(itemId);
  const image = key ? images.get(key) : undefined;
  if (!image) {
    if (key) void loadTexture(key);
    return;
  }
  const ctx = target;
  const cell = snapshot?.cell ?? 64;
  const icon = 42;
  const cx = local.x + cell / 2;
  const cy = local.y + cell / 2 - 4;
  ctx.save();
  // 桌面没有地面，用一圈很淡的桌面色阴影让掉落物有一点“落地”感，而不是完全漂着。
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(cx, local.y + cell - 9, icon / 2.8, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.drawImage(image, cx - icon / 2, cy - icon / 2, icon, icon);
  if (object.count && object.count > 1) {
    ctx.font = 'bold 12px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.strokeText(String(object.count), local.x + cell - 4, local.y + cell - 3);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(object.count), local.x + cell - 4, local.y + cell - 3);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 8, local.y + 8, cell - 16, cell - 16);
  }
  ctx.restore();
}

/** 宠物的绘制位置：主进程每步改的是格子坐标，这里按 moveStartedAt 把 64px 的跳步补成连续移动。
 *  没有步态信息（老存档/刚生成）就直接用格子中心，不会跳到别处。 */
function petDrawPos(object: WorldObject): { x: number; y: number } {
  const pet = object.pet;
  const cell = snapshot?.cell ?? 64;
  if (!pet || pet.moveFromCol === undefined || pet.moveStartedAt === undefined) return { x: object.x, y: object.y };
  const col = Math.round((object.x - (snapshot?.originX ?? 0)) / cell);
  const row = Math.round((object.y - (snapshot?.originY ?? 0)) / cell);
  const fromRow = pet.moveFromRow ?? row;
  // 斜着走一步跨 √2 格，补间时长也要跟着放大，不然斜步看起来比直步快。
  const diagonal = pet.moveFromCol !== col && fromRow !== row;
  const progress = walkProgress(pet.moveStartedAt, pet.species, Date.now(), diagonal);
  return {
    x: object.x - walkLagPx(pet.moveFromCol, col, cell, progress),
    y: object.y - walkLagPx(fromRow, row, cell, progress),
  };
}

function drawObject(target: CanvasRenderingContext2D, object: WorldObject, now: number): void {
  const hover = object.id === hoverId;
  if (object.kind === 'tnt') { drawTnt(target, object, now, hover); return; }
  if (object.kind === 'fluid') { return; }
  if (object.kind === 'bed') { drawVanillaBed(target, localObject(object), snapshot, images, hover); return; }
  if (object.kind === 'item') { drawItem(target, object, hover); return; }
  if (object.kind === 'pet' && object.pet) {
    // 互动期间宠物在 pet 窗口的前景层演出，世界层必须让位，否则会出现两只。
    if (object.pet.interaction) return;
    const pos = petDrawPos(object);
    const sprite = renderPetSprite(object.id, object.pet, now, pos);
    if (sprite) {
      // 宠物与方块共用同一坐标系：snapshot.objects 的 x/y 已是屏幕绝对坐标，
      // 与 drawSelectionGrid 的 originX/originY + col*cell 对齐；不能再减 origin。
      const bottomY = pos.y + (snapshot?.cell ?? 64);
      target.save();
      if (hover) {
        target.shadowColor = 'rgba(110,255,85,0.9)';
        target.shadowBlur = 14;
      }
      target.drawImage(sprite, pos.x - 32, bottomY - 128, 128, 128);
      target.restore();
      return;
    }
  }
  const def = object.block ? BLOCK_BY_ID[object.block] : undefined;
  const local = localObject(object);
  if (!def) { drawFlatBlock(target, 'stone', local.x, local.y, { hover }); return; }
  if (snapshot && drawSpecialBlock(target, object, snapshot, (key) => images.get(key), hover)) return;
  drawFlatBlock(target, object.block, local.x, local.y, {
    alpha: def.transparent ? 0.72 : 1,
    hover,
  });
}

function drawSelectionGrid(): void {
  if (!snapshot?.selection?.visible) return;
  const selection = snapshot.selection;
  const cell = snapshot.cell;
  const centerX = snapshot.originX + selection.centerCol * cell;
  const centerY = snapshot.originY + selection.centerRow * cell;
  const halfCols = Math.floor(selection.columns / 2);
  const halfRows = Math.floor(selection.rows / 2);
  const left = centerX - halfCols * cell;
  const top = centerY - halfRows * cell;
  const width = (halfCols * 2 + 1) * cell;
  const height = (halfRows * 2 + 1) * cell;
  ctx.save();
  // 只画 9×5 外框和当前锚点。逐格网格即使很淡也会把桌面切成表格，
  // 精准放置的落点由锚点格单独提示，不再铺满 45 条格线。
  const accent = selection.mode === 'precision' ? '#6dff55' : '#ffd451';
  // 9×5 外框：深色打底 + 单色细边，在白色桌面上也有轮廓但不抢方块。
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(8, 12, 16, 0.35)';
  ctx.strokeRect(left + 2, top + 2, width - 4, height - 4);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = selection.mode === 'precision' ? 'rgba(109, 255, 85, 0.9)' : 'rgba(255, 212, 81, 0.82)';
  ctx.strokeRect(left + 2, top + 2, width - 4, height - 4);
  // 四角加粗括号，标出整个可放置区域。
  const bracket = Math.min(12, cell * 0.3);
  ctx.lineWidth = 3;
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.moveTo(left + 3, top + 3 + bracket); ctx.lineTo(left + 3, top + 3); ctx.lineTo(left + 3 + bracket, top + 3);
  ctx.moveTo(left + width - 3 - bracket, top + 3); ctx.lineTo(left + width - 3, top + 3); ctx.lineTo(left + width - 3, top + 3 + bracket);
  ctx.moveTo(left + 3, top + height - 3 - bracket); ctx.lineTo(left + 3, top + height - 3); ctx.lineTo(left + 3 + bracket, top + height - 3);
  ctx.moveTo(left + width - 3 - bracket, top + height - 3); ctx.lineTo(left + width - 3, top + height - 3); ctx.lineTo(left + width - 3, top + height - 3 - bracket);
  ctx.stroke();

  // 锚点格：普通模式是脚下默认格，精准模式是当前精确定位格。
  const anchorX = centerX + (selection.anchorCol - selection.centerCol) * cell;
  const anchorY = centerY + (selection.anchorRow - selection.centerRow) * cell;
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = accent;
  ctx.fillRect(anchorX + 2, anchorY + 2, cell - 4, cell - 4);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accent;
  ctx.strokeRect(anchorX + 2, anchorY + 2, cell - 4, cell - 4);
  ctx.restore();
}

function drawHoverLabel(): void {
  // 不画文字：桌面层保持 Minecraft 的干净方块感，右键菜单会说明操作。
}

function explosionParticles(x: number, y: number, underwater = false): void {
  for (let index = 0; index < 18; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 160;
    particles.push({
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 20,
      life: 0.65 + Math.random() * 0.55, age: 0, gravity: 80,
      texture: `particle/explosion_${Math.min(15, Math.floor(Math.random() * 16))}`,
      size: 24 + Math.random() * 28,
    });
  }
  for (let index = 0; index < 10; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 15 + Math.random() * 55;
    particles.push({
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 70,
      life: 1.0 + Math.random() * 0.7, age: 0, gravity: -30,
      texture: 'particle/flame', size: 9 + Math.random() * 12,
    });
  }
  if (underwater) {
    for (let index = 0; index < 10; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      particles.push({
        x, y, vx: Math.cos(angle) * 40, vy: Math.sin(angle) * 30 - 30,
        life: 0.8 + Math.random() * 0.4, age: 0, gravity: -20,
        texture: 'particle/bubble', size: 8 + Math.random() * 8,
      });
    }
  }
}

function flameParticles(x: number, y: number): void {
  for (let index = 0; index < 5; index += 1) {
    particles.push({
      x: x + (Math.random() * 24 - 12), y: y + (Math.random() * 20 - 10),
      vx: Math.random() * 20 - 10, vy: -30 - Math.random() * 20,
      life: 0.4 + Math.random() * 0.4, age: 0, gravity: -10,
      texture: 'particle/flame', size: 8 + Math.random() * 10,
    });
  }
}

function splashParticles(x: number, y: number): void {
  for (let index = 0; index < 8; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    particles.push({
      x, y, vx: Math.cos(angle) * 30, vy: Math.sin(angle) * 20 - 40,
      life: 0.45 + Math.random() * 0.3, age: 0, gravity: 60,
      texture: 'particle/bubble', size: 4 + Math.random() * 8,
    });
  }
}

function workParticles(x: number, y: number, kind: string): void {
  const palette: Record<string, string> = {
    sawdust: '#c99a5b',
    smoke: '#6d6d6d',
    spark: '#ffd45c',
    enchant: '#b175ff',
    paper: '#e6e0c8',
    bubble: '#b6ecff',
    fiber: '#ececec',
    fire: '#ff8a29',
  };
  const color = palette[kind] ?? '#d8d8d8';
  for (let index = 0; index < 3; index += 1) {
    particles.push({
      x: x + (Math.random() * 28 - 14), y: y + (Math.random() * 20 - 10),
      vx: Math.random() * 22 - 11, vy: -18 - Math.random() * 26,
      life: 0.45 + Math.random() * 0.45, age: 0, gravity: -8,
      color, size: 5 + Math.random() * 6,
    });
  }
}

function drawParticles(target: CanvasRenderingContext2D, dt: number): void {
  for (const particle of particles) {
    particle.age += dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += particle.gravity * dt;
  }
  for (let index = particles.length - 1; index >= 0; index -= 1) {
    if (particles[index]!.age >= particles[index]!.life) particles.splice(index, 1);
  }
  const ctx = target;
  for (const particle of particles) {
    const alpha = Math.max(0, 1 - particle.age / particle.life);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (particle.color) {
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
    } else {
      const image = particle.texture ? images.get(particle.texture) : undefined;
      if (image) ctx.drawImage(image, particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
    }
    ctx.restore();
  }
  if (particles.length > 0) {
    // 粒子已经推进过；下一帧还要继续消费 dt，不能在这里清空。
  }
}

let lastFrame = performance.now();

/** 屏幕坐标的遮罩矩形转成画布坐标（世界窗口铺满工作区，减去 origin 即可）。 */
function maskRectsClient(): Array<{ x: number; y: number; w: number; h: number }> {
  if (!snapshot || desktopMask.length === 0) return [];
  const originX = snapshot.originX;
  const originY = snapshot.originY;
  return desktopMask.map((rect) => ({ x: rect.x - originX, y: rect.y - originY, w: rect.w, h: rect.h }));
}

function maskAt(clientX: number, clientY: number): boolean {
  for (const rect of frameMask) {
    if (clientX >= rect.x && clientX <= rect.x + rect.w && clientY >= rect.y && clientY <= rect.y + rect.h) return true;
  }
  return false;
}

/** 桌面层这一遍画完，把被窗口盖住的矩形整片擦掉。
 *  用 clearRect 而不是 clip：别人的窗口经常互相叠（最大化窗口上再放一个小窗），
 *  evenodd 裁剪在重叠处会把洞重新填上，逐块擦才是真的"后面"。 */
function clearMasked(target: CanvasRenderingContext2D, rects: Array<{ x: number; y: number; w: number; h: number }>): void {
  for (const rect of rects) {
    if (rect.w <= 0 || rect.h <= 0) continue;
    target.clearRect(rect.x, rect.y, rect.w, rect.h);
  }
}

function drawObjectLayer(target: CanvasRenderingContext2D, objects: WorldObject[], now: number): void {
  if (objects.length === 0) return;
  for (const group of fluidGroups(objects)) {
    drawVanillaFluidGroup(target, group, snapshot!, images, now, group.some((object) => object.id === hoverId));
  }
  for (const object of objects) {
    if (object.kind === 'fluid') continue;
    drawObject(target, object, now);
  }
}

/** 排序结果按 snapshot.version 缓存：宠物每迈一步版本才变（约 3Hz），
 *  不必在 60/20fps 的每帧里都对上百个物件重排。 */
let cachedSortVersion = -1;
let sortedAll: WorldObject[] = [];
let sortedDepth: WorldObject[] = [];

function ensureSorted(): void {
  if (!snapshot || cachedSortVersion === snapshot.version) return;
  cachedSortVersion = snapshot.version;
  sortedAll = [...snapshot.objects].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  sortedDepth = [...snapshot.objects].sort((a, b) => (b.y - a.y) || (b.x - a.x));
}

let partitionKey = '';
let partition: WorldPartition = {
  top: [], fluids: [], staticObjects: [], dynamic: [],
  minPetY: Number.POSITIVE_INFINITY, hasPet: false, hasPrimedTnt: false,
};

function ensurePartition(): WorldPartition {
  ensureSorted();
  const key = `${snapshot?.version ?? -1}`;
  if (key === partitionKey) return partition;
  partitionKey = key;
  partition = partitionWorldObjects(sortedAll);
  return partition;
}

function staticSignature(): string {
  const part = ensurePartition();
  const chunks: Array<string | number> = [width, height, dpr, textureEpoch, hoverId ?? '-'];
  for (const object of part.staticObjects) {
    chunks.push(
      object.id, object.x, object.y, object.size,
      object.block ?? '', object.item ?? '', object.count ?? 0,
      object.open ? 1 : 0, object.crop?.stage ?? -1,
      object.facing ?? 0, object.shape ?? '', object.wet ? 1 : 0,
      object.burningAt ?? 0, object.distance ?? 0, object.originId ?? '',
      object.layer ?? '', object.heightCells ?? 1,
    );
  }
  return chunks.join(',');
}

function targetCadence(): FrameCadence {
  if (dragState || particles.length > 0) return 'smooth';
  const part = ensurePartition();
  if (part.hasPrimedTnt) return 'smooth';
  // 宠物正在迈步时按 60fps 画：walkProgress 是按真实时间插值的，
  // 但 20fps 采样会把连续位移切成明显台阶，看起来就是"走起来卡"。
  const walking = part.dynamic.some((object) =>
    object.kind === 'pet' && object.pet?.moveStartedAt && Date.now() - object.pet.moveStartedAt < 800);
  if (walking) return 'smooth';
  // 流体逐帧换动画、悬停 HUD 要及时跟随指针，保持 50ms。
  if (part.fluids.length > 0 || hoverId !== null) return 'active';
  // 宠物待机呼吸/摇尾的帧相位约 150ms 才变一次，100ms 采样足够，不再按 20fps 重绘整屏。
  if (part.hasPet) return 'ambient';
  return 'idle';
}

/** 仅在 localStorage.petWorldPerf === '1' 时开启，默认零开销（只多一次布尔判断）。 */
const perfEnabled = (() => {
  try { return window.localStorage.getItem('petWorldPerf') === '1'; } catch { return false; }
})();
const perfState = { frames: 0, lastMs: 0, windowFrames: 0, windowTotalMs: 0, avgMs: 0 };
if (perfEnabled) (window as unknown as Record<string, unknown>).__worldPerf = perfState;

function recordFrameCost(startedAt: number): void {
  if (!perfEnabled) return;
  const cost = performance.now() - startedAt;
  perfState.frames += 1;
  perfState.lastMs = cost;
  perfState.windowFrames += 1;
  perfState.windowTotalMs += cost;
  perfState.avgMs = perfState.windowTotalMs / perfState.windowFrames;
  if (perfState.windowFrames >= 100) {
    console.info(`[world] ${perfState.windowFrames} frames, avg ${perfState.avgMs.toFixed(2)}ms`);
    perfState.windowFrames = 0;
    perfState.windowTotalMs = 0;
  }
}

const legacyRender = (() => {
  try { return window.localStorage.getItem('petWorldRender') === 'legacy'; } catch { return false; }
})();
/** 安静但有宠物/流体时按 20fps 画（原版节奏）；petWorldActiveMs=33 可整体提到 30fps。 */
const activeIntervalMs = (() => {
  try {
    const value = Number(window.localStorage.getItem('petWorldActiveMs'));
    return Number.isFinite(value) && value >= 16 && value <= 100 ? value : 50;
  } catch { return 50; }
})();
/** 诊断开关：petWorldStatic=0 时跳过静态层，逐帧全量排序绘制，用于和缓存路径做像素对比。 */
const staticDisabled = (() => {
  try { return window.localStorage.getItem('petWorldStatic') === '0'; } catch { return false; }
})();

const staticLayer = new StaticLayer();

/** 回退开关下的原始行为：每帧全量排序、无静态缓存，用于 A/B 对比和出问题时兜底。 */
function drawLegacyFrame(now: number, deltaMs: number): void {
  const dt = Math.min(0.05, deltaMs / 1000);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!snapshot) return;
  frameMask = maskRectsClient();
  const objects = [...snapshot.objects].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  drawObjectLayer(ctx, objects.filter((object) => object.layer !== 'top'), now);
  clearMasked(ctx, frameMask);
  drawSelectionGrid();
  clearMasked(ctx, frameMask);
  drawObjectLayer(ctx, objects.filter((object) => object.layer === 'top'), now);
  drawHoverLabel();
  updatePetHud();
  drawParticles(ctx, dt);
  if (lastPetPruneVersion !== snapshot.version) {
    lastPetPruneVersion = snapshot.version;
    prunePetSprites(new Set(objects.filter((object) => object.kind === 'pet').map((object) => object.id)));
  }
}

function drawFrame(now: number, deltaMs: number): void {
  const startedAt = performance.now();
  if (legacyRender) {
    drawLegacyFrame(now, deltaMs);
    recordFrameCost(startedAt);
    return;
  }
  const dt = Math.min(0.05, deltaMs / 1000);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  // 只画菜单：办公模式把世界层临时亮出来时，画布保持空白，别把猫狗和方块带出来。
  if (bareWorld) {
    recordFrameCost(startedAt);
    return;
  }
  if (!snapshot) {
    recordFrameCost(startedAt);
    return;
  }
  frameMask = maskRectsClient();
  ensureSorted();
  const part = ensurePartition();
  // 1) 流体：原逻辑就先把所有流体组铺在非流体对象之下。
  if (part.fluids.length > 0) drawObjectLayer(ctx, part.fluids, now);
  if (staticDisabled) {
    // 诊断路径：和旧版一样整屏 y 排序，不经过静态层。
    const merged = [...part.staticObjects, ...part.dynamic].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    drawObjectLayer(ctx, merged, now);
  } else {
    // 2) 静态层：y 在所有宠物之上的方块，缓存命中时只是一次 drawImage。
    const cached = staticLayer.render(staticSignature(), (layerCtx) => {
      drawObjectLayer(layerCtx, part.staticObjects, now);
    });
    if (cached) ctx.drawImage(cached, 0, 0, width, height);
    // 3) 动态层：宠物、被宠物压住的方块、点燃的 TNT，仍按 y 排序逐帧绘制。
    drawObjectLayer(ctx, part.dynamic, now);
  }
  // 桌面层先画，随后擦掉被窗口盖住的部分（视觉上等于"在窗口后面"）；置顶层后画，永远压在最上面。
  clearMasked(ctx, frameMask);
  drawSelectionGrid();
  clearMasked(ctx, frameMask);
  drawObjectLayer(ctx, part.top, now);
  drawHoverLabel();
  updatePetHud();
  drawParticles(ctx, dt);
  // 版本变化时才检查，避免每帧遍历。
  if (lastPetPruneVersion !== snapshot.version) {
    lastPetPruneVersion = snapshot.version;
    prunePetSprites(new Set(snapshot.objects.filter((object) => object.kind === 'pet').map((object) => object.id)));
  }
  recordFrameCost(startedAt);
}

const scheduler = new FrameScheduler(drawFrame, targetCadence, {
  smooth: 16,
  active: activeIntervalMs,
  ambient: 100,
  idle: 250,
});

function markDirty(): void {
  scheduler.markDirty();
}

/** 隐藏窗口或办公模式“只留空画布”时停掉 rAF，画面本身已经清过一次，不再空刷整屏。 */
function syncWorldRunning(): void {
  if (document.hidden || bareWorld) {
    scheduler.stop();
    return;
  }
  scheduler.start();
  markDirty();
}

document.addEventListener('visibilitychange', syncWorldRunning);

function hitTest(clientX: number, clientY: number): WorldObject | null {
  if (bareWorld || !snapshot) return null;
  const masked = maskAt(clientX, clientY);
  ensureSorted();
  for (const object of sortedDepth) {
    // 被窗口盖住的桌面上，桌面层物体看不见也点不到，指针直接穿给下面的窗口。
    if (masked && object.layer !== 'top') continue;
    const height = snapshot.cell * Math.max(1, object.heightCells ?? 1);
    const x = object.x - snapshot.originX;
    const y = object.y - snapshot.originY - (height - snapshot.cell);
    const w = object.kind === 'bed' ? snapshot.cell * 2 : snapshot.cell;
    if (clientX >= x && clientX <= x + w && clientY >= y && clientY <= y + height) return object;
  }
  return null;
}

let hoverPending = false;
let lastHoverSent = -1;

/** 宠物实际画出来的矩形（画布 128×128 里只有一部分有像素；缩小体型后命中框要跟着缩）。
 *  返回屏幕绝对坐标；origin 非 0 时再给一份减去 origin 的兜底框。 */
function petSpriteBox(object: WorldObject): { left: number; top: number; width: number; height: number }[] {
  const cell = snapshot?.cell ?? 64;
  const hit = petSpriteHitBox(object.id) ?? { left: 0, top: 0, width: 128, height: 128 };
  const pos = petDrawPos(object);
  const left = pos.x - 32 + hit.left;
  const top = pos.y + cell - 128 + hit.top;
  const boxes = [{ left, top, width: hit.width, height: hit.height }];
  if (snapshot && (snapshot.originX !== 0 || snapshot.originY !== 0)) {
    boxes.push({ left: left - snapshot.originX, top: top - snapshot.originY, width: hit.width, height: hit.height });
  }
  return boxes;
}

/** 面板和宠物之间还有几像素空隙——必须并成一个大矩形，否则指针从头顶移向按钮时穿过空隙，
 *  hoverId 一断，主进程立刻把世界窗口改成鼠标穿透，面板就消失、按钮永远点不到。 */
function petHitTest(clientX: number, clientY: number): WorldObject | null {
  if (bareWorld || !snapshot) return null;
  const panel = petHud.box();
  if (panel && hoverId) {
    const hovered = snapshot.objects.find((item) => item.id === hoverId);
    if (hovered?.kind === 'pet' && hovered.pet && !hovered.pet.interaction) {
      // 宠物本身和它头顶的面板各自算命中区（各留 8px 边），两个矩形之间那点空隙正好被盖住，
      // 但不要并成一个大外接矩形——那样面板左右两侧的空白也会误判成"还在宠物身上"。
      for (const box of petSpriteBox(hovered)) {
        if (clientX >= box.left - 8 && clientX <= box.left + box.width + 8
          && clientY >= box.top - 8 && clientY <= box.top + box.height + 8) return hovered;
      }
      if (clientX >= panel.left - 8 && clientX <= panel.left + panel.width + 8
        && clientY >= panel.top - 8 && clientY <= panel.top + panel.height + 8) return hovered;
    }
  }
  const masked = maskAt(clientX, clientY);
  ensureSorted();
  for (const object of sortedDepth) {
    if (object.kind !== 'pet' || !object.pet || object.pet.interaction) continue;
    if (masked && object.layer !== 'top') continue;
    for (const box of petSpriteBox(object)) {
      if (clientX >= box.left && clientX <= box.left + box.width && clientY >= box.top && clientY <= box.top + box.height) return object;
    }
  }
  return null;
}

let lastPointer = { x: -99999, y: -99999, known: false };

/** 鼠标穿透：和史蒂夫窗口共用同一份设置。开着的时候世界层（含猫狗）完全不响应鼠标。 */
let clickThrough = false;

function setClickThrough(value: boolean): void {
  if (clickThrough === value) return;
  clickThrough = value;
  if (!value) return;
  // 刚打开穿透：手上的悬停/面板/菜单都要立刻收掉，否则鼠标已经穿到桌面上了，面板还挂在屏上。
  closeMenu();
  petHud.hide();
  (window as unknown as { __debugWorldHover?: string | null }).__debugWorldHover = null;
  if (hoverId) {
    hoverId = null;
    lastHoverSent = 0;
    markDirty();
    void window.petAPI?.world.hover(null);
  }
}

function updateHover(clientX: number, clientY: number): void {
  // 穿透状态下连悬停都不算：鼠标事件可能被转发进来，但这里一律当没看见。
  if (clickThrough) {
    if (hoverId) {
      hoverId = null;
      lastHoverSent = 0;
      markDirty();
      void window.petAPI?.world.hover(null);
    }
    return;
  }
  lastPointer = { x: clientX, y: clientY, known: true };
  const object = petHitTest(clientX, clientY) ?? hitTest(clientX, clientY);
  (window as unknown as { __debugWorldHit?: unknown }).__debugWorldHit = {
    clientX, clientY, id: object?.id ?? null,
    petBox: object?.kind === 'pet' ? petSpriteBox(object)[0] ?? null : null,
    originX: snapshot?.originX ?? 0, originY: snapshot?.originY ?? 0, cell: snapshot?.cell ?? 64,
    objects: snapshot?.objects.map((o) => ({ id: o.id, kind: o.kind, x: o.x, y: o.y })),
  };
  const next = object?.id ?? null;
  if (next === hoverId) return;
  hoverId = next;
  markDirty();
  (window as unknown as { __debugWorldHover?: string | null }).__debugWorldHover = hoverId;
  if (hoverPending) return;
  hoverPending = true;
  requestAnimationFrame(() => {
    hoverPending = false;
    if (lastHoverSent === (hoverId ? 1 : 0)) return;
    lastHoverSent = hoverId ? 1 : 0;
    void window.petAPI?.world.hover(hoverId);
  });
}

// 悬停面板：鼠标指到猫狗就在头顶显示生命/饥饿和四个互动按钮，不再依赖右键菜单。
const petHud = new PetHud({
  interact: async (id: string, action: PetHudAction) => {
    const result = await window.petAPI?.world.petInteract(id, action);
    return result ?? undefined;
  },
  sit: async (id: string, sitting: boolean) => {
    const result = await window.petAPI?.world.sitPet(id, sitting);
    return result ?? undefined;
  },
  follow: async (id: string, follow: boolean) => {
    const result = await window.petAPI?.world.followPet(id, follow);
    return result ?? undefined;
  },
  layer: async (id: string, layer: 'desktop' | 'top') => {
    const result = await window.petAPI?.world.setPetLayer(id, layer);
    return result ?? undefined;
  },
});

function updatePetHud(): void {
  if (!snapshot || menuOpen || clickThrough || !hoverId) {
    petHud.hide();
    return;
  }
  const object = snapshot.objects.find((item) => item.id === hoverId);
  if (!object || object.kind !== 'pet' || !object.pet || object.pet.interaction) {
    petHud.hide();
    return;
  }
  // 面板贴在宠物"实际有像素"的那块上边，缩小体型后不会飘在半空。
  const box = petSpriteBox(object)[0]!;
  // 宠物走开、或者指针已经离开"宠物+面板"范围（面板自己吃鼠标时收不到 pointermove），就收起。
  if (lastPointer.known && !insidePetZone(lastPointer.x, lastPointer.y, box)) {
    petHud.hide();
    return;
  }
  petHud.update(object.id, object.pet, box, object.layer === 'top' ? 'top' : 'desktop');
}

function insidePetZone(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }): boolean {
  const inSprite = clientX >= box.left - 8 && clientX <= box.left + box.width + 8
    && clientY >= box.top - 8 && clientY <= box.top + box.height + 8;
  if (inSprite) return true;
  const panel = petHud.box();
  if (!panel) return false;
  return clientX >= panel.left - 8 && clientX <= panel.left + panel.width + 8
    && clientY >= panel.top - 8 && clientY <= panel.top + panel.height + 8;
}

/** 生物也能直接拖走；只有被抱在怀里或正在互动时才锁住，避免和抱持动画抢位置。 */
function isDraggable(object: WorldObject): boolean {
  if (object.kind === 'pet') return !object.pet?.interaction;
  return object.kind === 'block' || object.kind === 'bed' || object.kind === 'tnt' || object.kind === 'fluid';
}

/** 拖拽时保持抓住物体时的相对落点，床这类两格宽也不会跳一下。 */
function dragCellAt(clientX: number, clientY: number, drag: DragState): { col: number; row: number } | null {
  if (!snapshot) return null;
  const cell = snapshot.cell;
  const left = clientX - drag.grabX;
  const bottom = clientY - drag.grabY;
  return {
    col: Math.floor(left / cell),
    row: Math.floor(bottom / cell) - 1,
  };
}

function commitDragCell(drag: DragState, clientX: number, clientY: number): void {
  const next = dragCellAt(clientX, clientY, drag);
  if (!next) return;
  if (drag.cell && drag.cell.col === next.col && drag.cell.row === next.row) return;
  drag.cell = next;
  void window.petAPI?.world.moveObject(drag.id, next);
}

function endDrag(pointerId?: number): void {
  if (!dragState) return;
  const drag = dragState;
  dragState = null;
  canvas.style.cursor = '';
  if (pointerId !== undefined && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  if (drag.moved) {
    suppressClickUntil = performance.now() + 160;
    // 最后一次指针位置可能还没跨过格线，松手时补一次吸附提交。
    const final = drag.cell;
    if (final) void window.petAPI?.world.moveObject(drag.id, final);
  }
}

canvas.addEventListener('pointerdown', (event) => {
  if (menuOpen || event.button !== 0 || !snapshot) return;
  // 生物优先：精灵比格子高，抓头顶也能直接拖走，不会被脚下的方块抢走。
  const object = petHitTest(event.clientX, event.clientY) ?? hitTest(event.clientX, event.clientY);
  if (!object || !isDraggable(object)) return;
  const cell = snapshot.cell;
  dragState = {
    id: object.id,
    pointerId: event.pointerId,
    grabX: event.clientX - (object.x - snapshot.originX),
    grabY: event.clientY - (object.y - snapshot.originY + cell),
    startX: event.clientX,
    startY: event.clientY,
    cell: null,
    moved: false,
  };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', (event) => {
  if (dragState && event.pointerId === dragState.pointerId) {
    if (!dragState.moved) {
      if (Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY) < 5) return;
      dragState.moved = true;
      canvas.style.cursor = 'grabbing';
      closeMenu();
      void window.petAPI?.world.hover(dragState.id);
    }
    event.preventDefault();
    commitDragCell(dragState, event.clientX, event.clientY);
    return;
  }
  updateHover(event.clientX, event.clientY);
});

canvas.addEventListener('pointerup', (event) => {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  const moved = dragState.moved;
  if (moved) commitDragCell(dragState, event.clientX, event.clientY);
  endDrag(event.pointerId);
  if (moved) updateHover(event.clientX, event.clientY);
});
canvas.addEventListener('pointercancel', (event) => {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  endDrag(event.pointerId);
});
window.addEventListener('mousemove', (event) => {
  if (!dragState) updateHover(event.clientX, event.clientY);
});
window.addEventListener('mouseout', (event) => {
  // mouseout 会冒泡：指针从画布挪到悬停面板上时也会触发一次（relatedTarget 是面板）。
  // 只有 relatedTarget 为空才是真的离开整个窗口，那种情况才清悬停，否则面板一碰就消失。
  if (event.relatedTarget) return;
  if (hoverId) {
    hoverId = null;
    lastHoverSent = 0;
    markDirty();
    void window.petAPI?.world.hover(null);
  }
});
window.addEventListener('click', (event) => {
  if (menuOpen || performance.now() < suppressClickUntil) return;
  const object = hitTest(event.clientX, event.clientY);
  if (object?.kind === 'item') {
    void window.petAPI?.world.pickup(object.id);
    return;
  }
  if (!object && snapshot?.selection?.mode === 'precision') {
    const col = snapshot.selection.centerCol + Math.floor((event.clientX - (snapshot.originX + snapshot.selection.centerCol * snapshot.cell)) / snapshot.cell);
    const row = snapshot.selection.centerRow + Math.floor((event.clientY - (snapshot.originY + snapshot.selection.centerRow * snapshot.cell)) / snapshot.cell);
    void window.petAPI?.world.selectCell(col, row);
  }
});
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (dragState) return;
  const object = hitTest(event.clientX, event.clientY);
  if (object) void window.petAPI?.world.contextMenu(object.id, event.clientX, event.clientY);
});
window.addEventListener('resize', resize);

const contextMenu = document.createElement('div');
contextMenu.id = 'mc-context-menu';
contextMenu.hidden = true;
document.body.appendChild(contextMenu);




function closeMenu(notify = true): void {
  if (!menuOpen) return;
  menuOpen = false;
  // bareWorld 交给 onWorldBare 管：办公模式下关菜单后仍是空白画布，这里擅自恢复绘制会闪出猫狗。
  contextMenu.hidden = true;
  markDirty();
  if (notify) void window.petAPI?.world.menuClose();
}

/** 收起一个子菜单面板，连同它下面已经展开的层级。 */
function closeSubmenu(element: HTMLElement): void {
  for (const open of element.querySelectorAll<HTMLElement>('.mc-menu-item.open')) {
    open.classList.remove('open', 'pinned');
    const panel = open.querySelector<HTMLElement>(':scope > .mc-menu-sub');
    if (panel) {
      panel.style.display = '';
      panel.style.visibility = '';
    }
  }
  element.classList.remove('open', 'pinned');
  const submenu = element.querySelector<HTMLElement>(':scope > .mc-menu-sub');
  if (submenu) {
    submenu.style.display = '';
    submenu.style.visibility = '';
  }
}

function closeSiblingSubmenus(element: HTMLElement): void {
  const parent = element.parentElement;
  if (!parent) return;
  for (const sibling of [...parent.children]) {
    if (sibling === element || !(sibling instanceof HTMLElement) || !sibling.classList.contains('has-sub')) continue;
    closeSubmenu(sibling);
  }
}

/**
 * 一次性摆好子菜单：先隐藏排版量尺寸、算好往右还是往左，再落位显示。
 * 旧写法是在 rAF 里才测量修正，肉眼会看到子菜单先按默认位置闪一下再跳过去。
 */
function placeSubmenu(element: HTMLElement, submenu: HTMLElement): void {
  submenu.style.display = 'block';
  submenu.style.visibility = 'hidden';
  submenu.style.left = '0px';
  submenu.style.top = '0px';
  submenu.style.right = 'auto';
  const submenuRect = submenu.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const margin = 6;
  // 默认挂在右侧；右边放不下翻到左侧；两边都放不下（窗口太窄）就贴右边界。
  let left = elementRect.right - 2;
  if (left + submenuRect.width > width - margin) left = elementRect.left - submenuRect.width + 2;
  if (left < margin) left = Math.max(margin, width - margin - submenuRect.width);
  let top = elementRect.top - 3;
  if (top + submenuRect.height > height - margin) top = height - margin - submenuRect.height;
  if (top < margin) top = margin;
  submenu.style.left = `${Math.round(left - elementRect.left)}px`;
  submenu.style.top = `${Math.round(top - elementRect.top)}px`;
  submenu.style.visibility = '';
}

function openSubmenu(element: HTMLElement, pinned: boolean): void {
  closeSiblingSubmenus(element);
  element.classList.add('open');
  if (pinned) element.classList.add('pinned');
  const submenu = element.querySelector<HTMLElement>(':scope > .mc-menu-sub');
  if (submenu) placeSubmenu(element, submenu);
}

function menuElement(item: WorldMenuItem, depth = 0, parentSubmenu?: HTMLElement): HTMLElement {
  if (!item.label) {
    const separator = document.createElement('div');
    separator.className = 'mc-menu-sep';
    return separator;
  }
  const element = document.createElement('div');
  element.className = 'mc-menu-item';
  if (item.danger) element.classList.add('danger');
  if (item.children?.length) element.classList.add('has-sub');
  if (item.enabled === false) element.classList.add('disabled');
  const label = document.createElement('span');
  label.className = 'mc-menu-label';
  label.textContent = item.label;
  element.appendChild(label);
  if (item.children?.length) {
    const arrow = document.createElement('span');
    arrow.className = 'mc-menu-arrow';
    arrow.textContent = '▸';
    element.appendChild(arrow);
    // 每一层都能继续往右展开（一级分组和二级分组都是），不再把二级塞回同一块面板。
    const submenu = document.createElement('div');
    submenu.className = 'mc-menu-sub';
    for (const child of item.children) submenu.appendChild(menuElement(child, depth + 1, submenu));
    element.appendChild(submenu);
    if (item.enabled !== false) {
      // 悬停展开；点击钉住或收起。一级给 140ms 防手滑，深层缩短一点，点进去更快。
      let hoverTimer: ReturnType<typeof setTimeout> | undefined;
      element.addEventListener('mouseenter', () => {
        closeSiblingSubmenus(element);
        if (hoverTimer) clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => openSubmenu(element, false), depth === 0 ? 140 : 90);
      });
      element.addEventListener('mouseleave', () => {
        if (hoverTimer) clearTimeout(hoverTimer);
      });
      element.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (element.classList.contains('pinned')) {
          closeSubmenu(element);
        } else {
          openSubmenu(element, true);
        }
      });
    }
  }
  if (item.hint) {
    const hint = document.createElement('div');
    hint.className = 'mc-menu-hint';
    hint.textContent = item.hint;
    element.appendChild(hint);
  }
  element.addEventListener('mouseenter', () => closeSiblingSubmenus(element));
  if (item.enabled !== false && !item.children?.length) {
    element.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (item.id.startsWith('world:delete:')) {
        // 删除是桌宠对世界的直接操作，不是史蒂夫走近后的交互。
        // 先发删除，再关闭菜单，避免 closeMenu 抢先清空主进程的动作表。
        const targetId = item.id.slice('world:delete:'.length);
        void window.petAPI?.world.deleteObject(targetId);
        closeMenu();
      } else {
        // 动作必须先发 menu-select，让主进程先取出动作回调；closeMenu 只负责
        // 本地视觉收起。反过来会在“退出/喂食/坐下”等动作执行前清空动作表，
        // 表现就是菜单关了但什么都没发生。
        void window.petAPI?.world.menuSelect(item.id);
        closeMenu();
      }
    });
  }
  return element;
}

function showMenu(payload: WorldMenuPayload): void {
  bareWorld = Boolean(payload.bare);
  contextMenu.replaceChildren();
  const title = document.createElement('div');
  title.className = 'mc-menu-title';
  title.textContent = payload.title;
  contextMenu.appendChild(title);
  for (const item of payload.items) contextMenu.appendChild(menuElement(item));
  contextMenu.hidden = false;
  contextMenu.style.visibility = 'hidden';
  contextMenu.style.left = '0px';
  contextMenu.style.top = '0px';
  const menuRect = contextMenu.getBoundingClientRect();
  const maxX = Math.max(6, width - menuRect.width - 6);
  const maxY = Math.max(6, height - menuRect.height - 6);
  let left = Math.min(Math.max(6, payload.x), maxX);
  let top = Math.min(Math.max(6, payload.y), maxY);
  if (payload.y + menuRect.height > height - 6) top = Math.max(6, payload.y - menuRect.height);
  if (payload.x + menuRect.width > width - 6) left = Math.max(6, payload.x - menuRect.width);
  contextMenu.style.left = `${Math.round(left)}px`;
  contextMenu.style.top = `${Math.round(top)}px`;
  contextMenu.style.visibility = 'visible';
  contextMenu.classList.toggle('reverse', left > width * 0.55);
  menuOpen = true;
  markDirty();
}

window.addEventListener('mousedown', (event) => {
  if (!menuOpen) return;
  if (contextMenu.contains(event.target as Node)) return;
  event.preventDefault();
  event.stopPropagation();
  closeMenu();
}, true);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu();
});
contextMenu.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  event.stopPropagation();
});

window.petAPI?.events.onWorldMenu((menu) => showMenu(menu));
window.petAPI?.events.onWorldMenuClose(() => {
  menuOpen = false;
  // bareWorld 交给 onWorldBare 管：办公模式下关菜单后世界层仍藏着，
  // 这里擅自恢复绘制会把猫狗重新写进窗口缓冲，下次亮出来又闪一下。
  contextMenu.hidden = true;
  markDirty();
});
// 世界层"只留空画布"：办公模式下不整窗隐藏（避免菜单出现时整窗播出现动画），
// 画布清成空白、悬停面板收掉、悬停上报清零，让主进程把世界层保持鼠标穿透。
window.petAPI?.events.onWorldBare((enabled) => {
  bareWorld = enabled;
  if (enabled) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    petHud.hide();
  }
  if (enabled && hoverId) {
    hoverId = null;
    lastHoverSent = 0;
    void window.petAPI?.world.hover(null);
  }
  if (enabled) scheduler.stop();
  else syncWorldRunning();
  markDirty();
});
// 鼠标穿透跟史蒂夫同一份设置：开关一变，世界层（含猫狗）立刻跟着响应/静默。
window.petAPI?.events.onClickThrough((value) => setClickThrough(value));

window.petAPI?.events.onWorld((state) => {
  snapshot = state;
  markDirty();
  if (dragState && !state.objects.some((object) => object.id === dragState!.id)) endDrag(dragState.pointerId);
  preloadObjectTextures(state.objects);
  if (hoverId && !state.objects.some((object) => object.id === hoverId)) {
    hoverId = null;
    lastHoverSent = 0;
    markDirty();
    void window.petAPI?.world.hover(null);
  }
});
window.petAPI?.events.onWorldEvent((event: WorldEvent) => {
  if (!snapshot) return;
  const x = event.x - snapshot.originX;
  const y = event.y - snapshot.originY;
  if (event.type === 'explode') explosionParticles(x, y, event.underwater);
  else if (event.type === 'fire') flameParticles(x, y);
  else if (event.type === 'splash') splashParticles(x, y);
  else if (event.type === 'fluid') splashParticles(x, y);
  else if (event.type === 'work') workParticles(x, y, event.source ?? '');
  markDirty();
});

function preloadObjectTextures(objects: WorldObject[]): void {
  // 新放入的方块/物品/作物按需补齐贴图；已加载或正在加载的不会重复请求。
  for (const key of snapshotTextureKeys(objects)) {
    const normalized = key.endsWith('.png') ? key : `${key}.png`;
    if (!images.has(normalized)) void loadTexture(key);
  }
}

async function init(): Promise<void> {
  resize();
  snapshot = (await window.petAPI?.world.get()) ?? null;
  if (snapshot) {
    (window as unknown as { __debugWorldSnapshot?: unknown }).__debugWorldSnapshot = snapshot;
    // 只等当前存档可见内容用到的贴图；其余方块/物品/粒子贴图在首屏稳定后空闲预热。
    await Promise.all([...snapshotTextureKeys(snapshot.objects)].map((key) => loadTexture(key)));
  }
  if (legacyRender) {
    // 回退开关：localStorage.petWorldRender = 'legacy' 恢复成每帧都画的老行为，便于对比。
    const loop = (now: number): void => {
      const delta = Math.min(50, Math.max(0, now - lastFrame));
      lastFrame = now;
      drawFrame(now, delta);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    scheduleIdleTexturePreload();
    return;
  }
  syncWorldRunning();
  scheduleIdleTexturePreload();
}

void init();
