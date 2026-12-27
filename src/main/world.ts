import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  BLOCK_BY_ID, DEFAULT_CAT_VARIANT, ITEM_CATALOG, isCatVariant, isLivestockSpecies, randomCatVariant,
} from '../shared/mc-catalog';
import type {
  BlockShape, CatVariant, CropState, LivestockSpecies, ObjectLayer, PetSpecies, PetState, WorldEvent, WorldObject, WorldSelection, WorldSnapshot,
} from '../shared/mc-catalog';
import { growCrop, harvestCrop, newCrop, seedCrop, stageDelay } from '../shared/farming';
import {
  canBreedLivestock, carryAffinity, consumeLivestockBreeding, feedAffinity, feedLivestock, newBrain, patAffinity,
  stepBrain, tameAffinity, touchBrain, type PetBrain,
} from './pet-ai';
import {
  LIVESTOCK_BABY_GROW_MS, LIVESTOCK_BREED_FOODS, PET_AFFINITY_MAX, PET_BITE_HEALTH, PET_BITE_HUNGER, PET_MAX_HUNGER,
  petMaxHealth, type PetStatSpecies,
} from '../shared/pet-stats';
import type { Rect } from '../shared/drag';

type Kind = WorldObject['kind'];
type Fluid = NonNullable<WorldObject['fluid']>;
type Cell = { col: number; row: number };

interface PersistedWorldObject {
  id: string;
  kind: Kind;
  col: number;
  row: number;
  block?: string;
  item?: string;
  count?: number;
  fluid?: Fluid;
  source?: boolean;
  level?: number;
  originId?: string;
  distance?: number;
  shape?: BlockShape;
  facing?: 1 | -1;
  open?: boolean;
  heightCells?: number;
  wet?: boolean;
  crop?: CropState;
  pet?: PetState;
  /** 层级：desktop（默认，只贴桌面）/ top（浮在窗口上）。 */
  layer?: ObjectLayer;
}

interface StoredObject extends PersistedWorldObject {
  /** 运行时 AI 状态；不写盘，从 pet 字段重建。 */
  brain?: PetBrain;
  fuseEndsAt?: number;
  primedAt?: number;
  burningAt?: number;
  ignitedBy?: string;
  nextSpreadAt?: number;
  spreadSide?: -1 | 1;
}

export interface WorldEvents {
  onState?: (snapshot: WorldSnapshot) => void;
  onEvent?: (event: WorldEvent) => void;
  onDrop?: (itemId: string, count: number) => void;
  onDamage?: (amount: number, source: string) => void;
  onEnvironment?: (environment: { inWater: boolean; inLava: boolean }) => void;
  onWake?: () => void;
}

const CELL = 64;
export const CELL_SIZE = CELL;
const MAX_OBJECTS = 560;
const TNT_FUSE_MS = 4000;
/** 普通放置与精准放置共用：以脚下格为中心 9 列 × 5 行。 */
export const PLACEMENT_COLUMNS = 9;
export const PLACEMENT_ROWS = 5;

const SIDES: BlockShape[] = ['stairs', 'slab', 'fence', 'door'];

function clampCell(value: unknown, max: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(max, Math.round(number)));
}

function normalizeBlockId(id: unknown): string {
  if (typeof id !== 'string') return 'grass_block';
  const aliases: Record<string, string> = {
    grass: 'grass_block', grass_block: 'grass_block', dirt: 'dirt', stone: 'stone', cobblestone: 'cobblestone',
    oak_planks: 'oak_planks', oak_log: 'oak_log', oak_leaves: 'oak_leaves', sandstone: 'sandstone',
    bricks: 'bricks', snow: 'snow', quartz: 'quartz_block', glass: 'glass', tnt: 'tnt',
  };
  const normalized = aliases[id] ?? id;
  return BLOCK_BY_ID[normalized] ? normalized : 'grass_block';
}

function shapeOf(object: StoredObject): BlockShape | undefined {
  if (object.kind === 'bed') return undefined;
  if (object.shape && SIDES.includes(object.shape)) return object.shape;
  return object.block ? BLOCK_BY_ID[object.block]?.shape : undefined;
}

function heightOf(object: StoredObject): number {
  if (object.kind === 'bed') return 1;
  if (object.heightCells && object.heightCells > 1) return object.heightCells;
  return object.block ? (BLOCK_BY_ID[object.block]?.heightCells ?? 1) : 1;
}

function widthOf(object: StoredObject): number {
  return object.kind === 'bed' ? 2 : 1;
}

function fluidMax(fluid: Fluid): number {
  // 原版：水单侧 7 格，主世界/末地岩浆单侧 3 格；总格数统一由单侧距离推导。
  const maxDistance = fluid === 'water' ? 7 : 3;
  return 1 + maxDistance * 2;
}

function fluidDelay(fluid: Fluid): number {
  // 水 5 游戏刻 = 250ms；主世界岩浆 30 游戏刻 = 1500ms。
  return fluid === 'water' ? 250 : 1500;
}

interface PersistedStoredPet {
  id: string;
  pet: PetState;
  layer?: ObjectLayer;
}

interface StoredPetRecord {
  pet: PetState;
  layer?: ObjectLayer;
}

export class WorldEngine {
  private objects = new Map<string, StoredObject>();
  private storedPets = new Map<string, StoredPetRecord>();
  private version = 1;
  private bounds: Rect;
  private lastTick = 0;
  private lastFarmTick = 0;
  private environment: { inWater: boolean; inLava: boolean } = { inWater: false, inLava: false };
  private lastPetBounds?: Rect;
  private selection: WorldSelection | null = null;
  private persistTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly file: string,
    bounds: Rect,
    private readonly events: WorldEvents = {},
  ) {
    this.bounds = bounds;
  }

  async restore(): Promise<number> {
    let loaded = false;
    try {
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw) as { objects?: PersistedWorldObject[]; storedPets?: PersistedStoredPet[] };
      const objects = Array.isArray(parsed.objects) ? parsed.objects : [];
      for (const item of objects) {
        if (!item || typeof item.id !== 'string') continue;
        const object = this.normalizePersisted(item);
        if (object) this.objects.set(object.id, object);
      }
      const stored = Array.isArray(parsed.storedPets) ? parsed.storedPets : [];
      for (const item of stored) {
        if (!item || typeof item.id !== 'string') continue;
        const pet = this.normalizePetState(item.pet);
        if (!pet || !pet.tame) continue;
        this.storedPets.set(item.id.slice(0, 64), {
          pet,
          layer: item.layer === 'top' ? 'top' : 'desktop',
        });
      }
      loaded = true;
    } catch { loaded = false; }

    // 兼容旧版 blocks.json：旧方块落到网格，不会凭空消失。
    if (!loaded) {
      try {
        const raw = await readFile(path.join(path.dirname(this.file), 'blocks.json'), 'utf8');
        const old = JSON.parse(raw) as Array<{ id?: string; x?: number; y?: number; kind?: string }>;
        for (const block of Array.isArray(old) ? old : []) {
          if (!block || typeof block.x !== 'number' || typeof block.y !== 'number') continue;
          const col = Math.round((block.x - this.bounds.x) / CELL);
          const row = Math.round((block.y - this.bounds.y) / CELL);
          const id = randomUUID();
          this.objects.set(id, { id, kind: 'block', col, row, block: normalizeBlockId(block.kind) });
        }
        if (this.objects.size) this.version += 1;
      } catch { /* 没有旧世界 */ }
    }

    this.emit();
    return this.objects.size;
  }

  setBounds(bounds: Rect): void {
    this.bounds = bounds;
    this.version += 1;
    this.emit();
  }

  setSelection(selection: WorldSelection | null): void {
    this.selection = selection;
    this.version += 1;
    this.emit();
  }

  snapshot(): WorldSnapshot {
    return {
      width: this.bounds.width,
      height: this.bounds.height,
      originX: this.bounds.x,
      originY: this.bounds.y,
      cell: CELL,
      version: this.version,
      objects: [...this.objects.values()].map((object) => this.publicObject(object)),
      storedPets: [...this.storedPets.entries()].map(([id, record]) => ({ id, pet: record.pet, layer: record.layer })),
      selection: this.selection,
    };
  }

  count(): number { return this.objects.size; }

  feetCell(petBounds: Rect): Cell {
    return this.cellAt(petBounds.x + petBounds.width / 2, petBounds.y + petBounds.height);
  }

  /** 与精准放置完全相同的候选格：脚下优先，再按距离向四周扩展。 */
  placementRange(petBounds: Rect): Cell[] {
    const center = this.feetCell(petBounds);
    const cells: Cell[] = [];
    for (let dy = -Math.floor(PLACEMENT_ROWS / 2); dy <= Math.floor(PLACEMENT_ROWS / 2); dy += 1) {
      for (let dx = -Math.floor(PLACEMENT_COLUMNS / 2); dx <= Math.floor(PLACEMENT_COLUMNS / 2); dx += 1) {
        const cell = this.clampCellPos(center.col + dx, center.row + dy);
        if (!cells.some((entry) => entry.col === cell.col && entry.row === cell.row)) cells.push(cell);
      }
    }
    return cells.sort((a, b) => {
      const da = Math.abs(a.col - center.col) + Math.abs(a.row - center.row) * 1.35;
      const db = Math.abs(b.col - center.col) + Math.abs(b.row - center.row) * 1.35;
      return da - db;
    });
  }

  /** 交互距离：与放置范围完全一致，都是脚下格为中心的 9 列 × 5 行。 */
  isInInteractionRange(id: string, petBounds: Rect): boolean {
    const object = this.objects.get(id);
    if (!object) return false;
    const center = this.feetCell(petBounds);
    const halfCols = Math.floor(PLACEMENT_COLUMNS / 2);
    const halfRows = Math.floor(PLACEMENT_ROWS / 2);
    const left = object.col;
    const right = object.col + widthOf(object) - 1;
    const bottom = object.row;
    const top = object.row - heightOf(object) + 1;
    return right >= center.col - halfCols && left <= center.col + halfCols
      && bottom >= center.row - halfRows && top <= center.row + halfRows;
  }

  /** 史蒂夫脚下是否已经紧贴目标（含站在目标所在格）。 */
  isAdjacentToPet(id: string, petBounds: Rect): boolean {
    const object = this.objects.get(id);
    if (!object) return false;
    // 斜向贴边也算相邻：史蒂夫站在方块斜角时仍能右键互动，不必强塞进四个正方向。
    return this.footprintDistance(object, this.feetCell(petBounds)) <= 1.45;
  }

  /**
   * 交互前要走到目标旁边的候选格。优先左右两侧，其次下方、上方；
   * 同优先级按离史蒂夫当前脚下的距离排序。被其他方块占住的格子会跳过。
   */
  approachCells(id: string, petBounds: Rect): Cell[] {
    const object = this.objects.get(id);
    if (!object) return [];
    const feet = this.feetCell(petBounds);
    const width = widthOf(object);
    const height = heightOf(object);
    const left = object.col;
    const right = object.col + width - 1;
    const bottom = object.row;
    const top = object.row - height + 1;
    const candidates: Array<{ cell: Cell; preference: number }> = [
      { cell: { col: left - 1, row: bottom }, preference: 0 },
      { cell: { col: right + 1, row: bottom }, preference: 0.1 },
      { cell: { col: left, row: bottom + 1 }, preference: 0.7 },
      { cell: { col: left, row: top - 1 }, preference: 1.2 },
    ];
    if (width > 1) {
      candidates.push({ cell: { col: left - 1, row: top }, preference: 0.2 });
      candidates.push({ cell: { col: right + 1, row: top }, preference: 0.3 });
    }
    // 四角也允许落脚；靠墙或被小物件堵住时，斜角往往还有空间。
    candidates.push(
      { cell: { col: left - 1, row: bottom + 1 }, preference: 0.45 },
      { cell: { col: right + 1, row: bottom + 1 }, preference: 0.5 },
      { cell: { col: left - 1, row: top - 1 }, preference: 0.55 },
      { cell: { col: right + 1, row: top - 1 }, preference: 0.6 },
    );
    const result: Cell[] = [];
    for (const entry of candidates) {
      const cell = { col: entry.cell.col, row: entry.cell.row };
      if (result.some((item) => item.col === cell.col && item.row === cell.row)) continue;
      if (cell.col < 0 || cell.row < 0) continue;
      const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
      const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
      if (cell.col > maxCol || cell.row > maxRow) continue;
      if (this.canStandAt(cell.col, cell.row, id)) result.push(cell);
    }
    return result.sort((a, b) => {
      const pa = candidates.find((entry) => entry.cell.col === a.col && entry.cell.row === a.row)?.preference ?? 0;
      const pb = candidates.find((entry) => entry.cell.col === b.col && entry.cell.row === b.row)?.preference ?? 0;
      const da = Math.abs(a.col - feet.col) + Math.abs(a.row - feet.row) * 1.35;
      const db = Math.abs(b.col - feet.col) + Math.abs(b.row - feet.row) * 1.35;
      return (pa + da * 0.25) - (pb + db * 0.25);
    });
  }

  canStandAtCell(cell: Cell, ignoreId?: string): boolean {
    return this.canStandAt(cell.col, cell.row, ignoreId);
  }

  /** 普通放置：默认落在脚下；脚下被占时，在同一 9×5 范围内找最近空格。 */
  placeBlockAtFeet(petBounds: Rect, blockId: string): WorldObject | undefined {
    const id = this.normalizeBlock(blockId);
    const def = BLOCK_BY_ID[id];
    return this.placeFirstAvailable(petBounds, {
      kind: 'block',
      block: id,
      shape: def?.shape,
      heightCells: def?.heightCells,
      facing: 1,
      open: false,
    });
  }

  placeTntAtFeet(petBounds: Rect): WorldObject | undefined {
    return this.placeFirstAvailable(petBounds, { kind: 'tnt' });
  }

  placeBedAtFeet(petBounds: Rect): WorldObject | undefined {
    return this.placeFirstAvailable(petBounds, { kind: 'bed' });
  }

  /** 精准放置/移动的统一入口。anchor 为对象锚点（门为下半格）。 */
  placeBlockAtCell(petBounds: Rect, blockId: string, cell: Cell): WorldObject | undefined {
    void petBounds;
    const id = this.normalizeBlock(blockId);
    const def = BLOCK_BY_ID[id];
    return this.placeAtCell({
      kind: 'block',
      block: id,
      shape: def?.shape,
      heightCells: def?.heightCells,
      facing: 1,
      open: false,
    }, cell);
  }

  placeTntAtCell(petBounds: Rect, cell: Cell): WorldObject | undefined {
    void petBounds;
    return this.placeAtCell({ kind: 'tnt' }, cell);
  }

  placeBedAtCell(petBounds: Rect, cell: Cell): WorldObject | undefined {
    void petBounds;
    return this.placeAtCell({ kind: 'bed' }, cell);
  }

  placeFluidAtFeet(petBounds: Rect, fluid: Fluid): WorldObject | undefined {
    const base = this.placeFirstAvailable(petBounds, { kind: 'fluid', fluid, source: true });
    if (!base) return undefined;
    const stored = this.objects.get(base.id);
    if (stored) {
      stored.originId = base.id;
      stored.distance = 0;
      stored.level = 0;
      stored.nextSpreadAt = Date.now() + fluidDelay(fluid);
      this.touch();
      this.events.onEvent?.({ type: 'fluid', x: base.x, y: base.y, source: fluid });
    }
    return base;
  }

  canPlaceBlockAt(blockId: string, cell: Cell, ignoreId?: string): boolean {
    const def = BLOCK_BY_ID[blockId];
    const height = def?.shape === 'door' ? 2 : (def?.heightCells ?? 1);
    return this.canOccupy(cell.col, cell.row, 1, height, ignoreId);
  }

  moveToCell(id: string, cell: Cell): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object) return undefined;
    // 下界传送门方块由黑曜石框生成，只能通过拆框熄灭，不能单独挪走。
    if (object.kind === 'block' && BLOCK_BY_ID[object.block ?? '']?.portal) return undefined;
    if (object.kind === 'fluid' && object.source) return this.moveFluidGroup(object, cell);
    const width = widthOf(object);
    const height = heightOf(object);
    if (!this.canOccupy(cell.col, cell.row, width, height, id)) return undefined;
    if (object.kind === 'block' && object.block === 'obsidian') {
      // 挪走一块黑曜石等于拆框：附近的门随之熄灭。
      this.extinguishPortalsNear(object.col, object.row);
    }
    object.col = cell.col;
    object.row = cell.row;
    // 生物被拖动后，行为 AI 的格子必须跟着走，否则下一帧就把模型拉回原地。
    if (object.brain) {
      const now = Date.now();
      const brain = object.brain;
      brain.col = cell.col;
      brain.row = cell.row;
      brain.homeCol = cell.col;
      brain.homeRow = cell.row;
      brain.stepsLeft = 0;
      // 拖拽是瞬移，不补间：起点直接对齐新格，否则渲染层会从旧位置慢慢滑过来。
      brain.moveFromCol = cell.col;
      brain.moveFromRow = cell.row;
      brain.moveStartedAt = now - 5000;
      brain.pauseUntil = Math.max(brain.pauseUntil, now + 1200);
      brain.nextStepAt = Math.max(brain.nextStepAt, now + 1200);
    }
    this.touch();
    const publicObject = this.publicObject(object);
    this.events.onEvent?.({ type: 'place', x: publicObject.x, y: publicObject.y, source: object.kind });
    return publicObject;
  }

  cellOf(id: string): Cell | undefined {
    const object = this.objects.get(id);
    return object ? { col: object.col, row: object.row } : undefined;
  }

  moveBy(id: string, dc: number, dr: number): WorldObject | undefined {
    const cell = this.cellOf(id);
    if (!cell) return undefined;
    return this.moveToCell(id, { col: cell.col + dc, row: cell.row + dr });
  }

  deleteById(id: string): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object) return undefined;
    // 传送门方块不可删：拆除黑曜石框时会由 extinguishPortalsNear 统一熄灭。
    if (object.kind === 'block' && BLOCK_BY_ID[object.block ?? '']?.portal) return undefined;
    const publicObject = this.publicObject(object);
    // 水源/岩浆源连同它流出的整片流体一起删除，避免留下无主的流体条。
    if (object.kind === 'fluid' && object.source) {
      const group = object.originId ?? object.id;
      for (const candidate of [...this.objects.values()]) {
        if (candidate.kind !== 'fluid') continue;
        if ((candidate.originId ?? candidate.id) !== group) continue;
        this.objects.delete(candidate.id);
      }
    } else {
      this.removeObject(id);
    }
    if (object.kind === 'bed') this.events.onWake?.();
    this.touch();
    this.events.onEvent?.({ type: 'mine', x: publicObject.x, y: publicObject.y, source: 'delete' });
    return publicObject;
  }

  toggleDoor(id: string): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block' || shapeOf(object) !== 'door') return false;
    object.open = !object.open;
    this.touch();
    return true;
  }

  toggleFacing(id: string): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block' || shapeOf(object) !== 'stairs') return false;
    object.facing = object.facing === -1 ? 1 : -1;
    this.touch();
    return true;
  }

  workAt(id: string): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block') return false;
    const publicObject = this.publicObject(object);
    this.events.onEvent?.({ type: 'work', x: publicObject.x, y: publicObject.y, source: object.block ?? 'work' });
    return true;
  }

  hoeAt(id: string): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block') return undefined;
    const idBlock = object.block ?? '';
    if (!['dirt', 'grass_block', 'coarse_dirt', 'podzol', 'mycelium'].includes(idBlock)) return undefined;
    object.block = 'farmland';
    object.shape = undefined;
    object.crop = undefined;
    object.wet = false;
    object.heightCells = undefined;
    this.touch();
    const publicObject = this.publicObject(object);
    this.events.onEvent?.({ type: 'place', x: publicObject.x, y: publicObject.y, source: 'farmland' });
    return publicObject;
  }

  plantCrop(id: string, seedItemId: string): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block' || object.block !== 'farmland') return undefined;
    if (object.crop) return undefined;
    const kind = seedCrop(seedItemId);
    if (!kind) return undefined;
    object.crop = newCrop(kind, Date.now(), Boolean(object.wet));
    this.touch();
    const publicObject = this.publicObject(object);
    this.events.onEvent?.({ type: 'place', x: publicObject.x, y: publicObject.y, source: 'crop' });
    return publicObject;
  }

  /**
   * 原版骨粉：小麦/胡萝卜/马铃薯一次推进 2–5 个阶段；
   * 甜菜只有 75% 概率推进 1 个阶段。成熟作物不接受骨粉。
   */
  boneMealAt(id: string, random = Math.random): { object: WorldObject; stages: number; applied: boolean } | undefined {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block' || object.block !== 'farmland' || !object.crop) return undefined;
    const crop = object.crop;
    if (crop.stage >= crop.maxStage) return { object: this.publicObject(object), stages: 0, applied: false };
    const before = crop.stage;
    let stages = 0;
    if (crop.kind === 'beetroots') {
      if (random() < 0.75) stages = 1;
    } else {
      stages = 2 + Math.floor(random() * 4);
    }
    crop.stage = Math.min(crop.maxStage, crop.stage + stages);
    crop.nextGrowthAt = Date.now() + stageDelay(crop.kind, Boolean(object.wet));
    this.touch();
    return { object: this.publicObject(object), stages: crop.stage - before, applied: stages > 0 };
  }

  harvestAt(id: string): { object: WorldObject; items: Array<{ id: string; count: number }> } | undefined {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'block' || object.block !== 'farmland' || !object.crop) return undefined;
    const items = harvestCrop(object.crop);
    if (!items.length) return undefined;
    object.crop = undefined;
    this.touch();
    const publicObject = this.publicObject(object);
    this.events.onEvent?.({ type: 'mine', x: publicObject.x, y: publicObject.y, source: 'harvest' });
    return { object: publicObject, items };
  }

  mineById(id: string, _toolKind: string): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object) return undefined;
    if (object.kind === 'block') {
      const def = BLOCK_BY_ID[object.block ?? 'stone'];
      if (!def || def.hardness >= 99) return undefined;
    }
    const publicObject = this.publicObject(object);
    this.removeObject(id);
    if (object.kind === 'bed') {
      this.events.onDrop?.('red_bed', 1);
      this.events.onWake?.();
    } else if (object.kind === 'tnt') {
      this.events.onDrop?.('tnt', 1);
    } else if (object.kind === 'block') {
      this.events.onDrop?.(object.block === 'farmland' ? 'dirt' : object.block ?? 'stone', 1);
    }
    this.events.onEvent?.({ type: 'mine', x: publicObject.x, y: publicObject.y, source: publicObject.kind });
    this.touch();
    return publicObject;
  }

  /** 在同一个 9×5 交互范围里找最近的可挖目标，不额外叠加距离阈值。 */
  findNearestMineable(petBounds: Rect, _toolKind: string): WorldObject | undefined {
    const feet = this.feetCell(petBounds);
    let best: StoredObject | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const object of this.objects.values()) {
      if (!this.isInInteractionRange(object.id, petBounds)) continue;
      if (object.kind === 'block') {
        const def = BLOCK_BY_ID[object.block ?? 'stone'];
        if (!def || def.hardness >= 99) continue;
      }
      const distance = this.footprintDistance(object, feet);
      if (distance < bestDistance) { bestDistance = distance; best = object; }
    }
    return best ? this.publicObject(best) : undefined;
  }

  mineNearest(petBounds: Rect, toolKind: string): WorldObject | undefined {
    const best = this.findNearestMineable(petBounds, toolKind);
    return best ? this.mineById(best.id, toolKind) : undefined;
  }

  removeById(id: string): WorldObject | undefined {
    const object = this.objects.get(id);
    if (!object) return undefined;
    const publicObject = this.publicObject(object);
    this.removeObject(id);
    if (object.kind === 'bed') this.events.onWake?.();
    this.touch();
    this.events.onEvent?.({ type: 'mine', x: publicObject.x, y: publicObject.y });
    return publicObject;
  }

  pickFluidSource(id: string): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'fluid' || !object.source) return false;
    const group = object.originId ?? object.id;
    for (const candidate of [...this.objects.values()]) {
      if (candidate.kind !== 'fluid') continue;
      if ((candidate.originId ?? candidate.id) !== group) continue;
      this.objects.delete(candidate.id);
    }
    this.touch();
    return true;
  }

  nearestFluidSource(petBounds: Rect): { id: string; fluid: Fluid } | undefined {
    const feet = this.feetCell(petBounds);
    let best: StoredObject | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const object of this.objects.values()) {
      if (object.kind !== 'fluid' || !object.source) continue;
      if (!this.isInInteractionRange(object.id, petBounds)) continue;
      const distance = this.footprintDistance(object, feet);
      if (distance < bestDistance) { bestDistance = distance; best = object; }
    }
    return best ? { id: best.id, fluid: best.fluid ?? 'water' } : undefined;
  }

  ignite(id: string): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'tnt' || object.fuseEndsAt) return false;
    object.fuseEndsAt = Date.now() + TNT_FUSE_MS;
    object.primedAt = Date.now();
    this.touch();
    this.events.onEvent?.({ type: 'tnt-prime', x: this.screenX(object), y: this.screenY(object) });
    return true;
  }

  igniteAllNear(petBounds: Rect): number {
    let count = 0;
    for (const object of this.objects.values()) {
      if (object.kind !== 'tnt' || object.fuseEndsAt) continue;
      if (!this.isInInteractionRange(object.id, petBounds)) continue;
      const x = this.screenX(object) + CELL / 2;
      const y = this.screenY(object) + CELL / 2;
      object.fuseEndsAt = Date.now() + TNT_FUSE_MS;
      object.primedAt = Date.now();
      count += 1;
      this.events.onEvent?.({ type: 'tnt-prime', x, y });
    }
    if (count) this.touch();
    return count;
  }

  /** 用打火石点燃黑曜石框：外框宽 4–9、高固定 5（内腔高 3），四角可缺；内腔必须空或已是传送门。
   *  点燃后填满紫色传送门方块，但不做传送。 */
  igniteNetherPortal(obsidianId: string): { ok: boolean; message: string; cells: number } {
    const clicked = this.objects.get(obsidianId);
    if (!clicked || clicked.kind !== 'block' || clicked.block !== 'obsidian') {
      return { ok: false, message: '要对着黑曜石框使用打火石', cells: 0 };
    }
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    for (let outerW = 4; outerW <= Math.min(9, maxCol + 1); outerW += 1) {
      const outerH = 5;
      for (let top = clicked.row - outerH + 1; top <= clicked.row; top += 1) {
        for (let left = clicked.col - outerW + 1; left <= clicked.col; left += 1) {
          const right = left + outerW - 1;
          const bottom = top + outerH - 1;
          if (left < 0 || top < 0 || right > maxCol || bottom > maxRow) continue;
          const onBorder = clicked.row === top || clicked.row === bottom || clicked.col === left || clicked.col === right;
          if (!onBorder) continue;
          let valid = true;
          for (let x = left; x <= right && valid; x += 1) {
            for (let y = top; y <= bottom; y += 1) {
              const isCorner = (x === left || x === right) && (y === top || y === bottom);
              const isBorder = x === left || x === right || y === top || y === bottom;
              const obj = this.objectAtCell(x, y, true);
              if (isBorder && !isCorner) {
                if (!obj || obj.kind !== 'block' || obj.block !== 'obsidian') { valid = false; break; }
              } else if (!isBorder) {
                if (!obj) continue;
                if (!(obj.kind === 'block' && obj.block === 'nether_portal')) { valid = false; break; }
              }
              // 四角允许缺角/任意方块（原版同样不检查四角）。
            }
          }
          if (!valid) continue;
          let filled = 0;
          for (let x = left + 1; x < right; x += 1) {
            for (let y = top + 1; y < bottom; y += 1) {
              if (this.objectAtCell(x, y, true)) continue;
              const placed = this.placeAtCell({ kind: 'block', block: 'nether_portal', facing: 1 }, { col: x, row: y });
              if (placed) filled += 1;
            }
          }
          if (filled > 0) {
            this.touch();
            return { ok: true, message: '下界传送门已点燃（只发光，不传送）', cells: filled };
          }
          // 内腔已经全是传送门：视作已点燃，不重复刷事件。
          const hasPortal = this.objectsAtPortalInterior(left, top, right, bottom);
          if (hasPortal) return { ok: true, message: '下界传送门已经点燃', cells: 0 };
        }
      }
    }
    return { ok: false, message: '黑曜石框不完整：最小外框 4×5（中间 2×3 留空），四角可缺', cells: 0 };
  }

  private objectsAtPortalInterior(left: number, top: number, right: number, bottom: number): boolean {
    for (let x = left + 1; x < right; x += 1) {
      for (let y = top + 1; y < bottom; y += 1) {
        const obj = this.objectAtCell(x, y, true);
        if (!obj || obj.kind !== 'block' || obj.block !== 'nether_portal') return false;
      }
    }
    return true;
  }

  /** 拆掉/挪走黑曜石框后，把附近内腔里的传送门方块全部熄灭。返回熄掉的数量。 */
  private extinguishPortalsNear(col: number, row: number, radius = 5): number {
    let removed = 0;
    for (const object of [...this.objects.values()]) {
      if (object.kind !== 'block' || object.block !== 'nether_portal') continue;
      if (Math.abs(object.col - col) > radius || Math.abs(object.row - row) > radius) continue;
      this.removeObject(object.id);
      removed += 1;
    }
    return removed;
  }

  hitAt(x: number, y: number): WorldObject | undefined {
    const objects = [...this.objects.values()].sort((a, b) => (b.row * 9999 + b.col) - (a.row * 9999 + a.col));
    for (const object of objects) {
      const sx = this.screenX(object);
      const sy = this.screenY(object) - (heightOf(object) - 1) * CELL;
      const width = widthOf(object) * CELL;
      const height = heightOf(object) * CELL;
      if (x >= sx && x <= sx + width && y >= sy && y <= sy + height) return this.publicObject(object);
    }
    return undefined;
  }

  publicObjectById(id: string): WorldObject | undefined {
    const object = this.objects.get(id);
    return object ? this.publicObject(object) : undefined;
  }

  /**
   * 切换物体所在层级。流体按同一片水源/岩浆源整组切换，否则只会浮起被点中的那一格。
   * 返回真正被改动的对象数量。
   */
  setLayer(id: string, layer: ObjectLayer): number {
    const object = this.objects.get(id);
    if (!object) return 0;
    const targets = object.kind === 'fluid'
      ? [...this.objects.values()].filter((entry) => entry.kind === 'fluid'
        && (entry.id === id
          || entry.id === object.originId
          || entry.originId === id
          || (object.originId !== undefined && entry.originId === object.originId)))
      : [object];
    let changed = 0;
    for (const entry of targets) {
      const current: ObjectLayer = entry.layer === 'top' ? 'top' : 'desktop';
      if (current === layer) continue;
      entry.layer = layer;
      changed += 1;
    }
    if (changed) this.touch();
    return changed;
  }

  distanceToPet(id: string, petBounds: Rect): number | undefined {
    const object = this.objects.get(id);
    if (!object) return undefined;
    return this.footprintDistance(object, this.feetCell(petBounds));
  }

  /** 脚下格到目标占格矩形的最短距离；贴边为 1，站在目标格内为 0。 */
  private footprintDistance(object: StoredObject, feet: Cell): number {
    const width = widthOf(object);
    const height = heightOf(object);
    const left = object.col;
    const right = object.col + width - 1;
    const bottom = object.row;
    const top = object.row - height + 1;
    const col = Math.min(right, Math.max(left, feet.col));
    const row = Math.min(bottom, Math.max(top, feet.row));
    return Math.hypot(col - feet.col, row - feet.row);
  }

  environmentAt(petBounds: Rect): { inWater: boolean; inLava: boolean } {
    const feet = this.feetCell(petBounds);
    let inWater = false;
    let inLava = false;
    for (const object of this.objects.values()) {
      if (object.kind !== 'fluid' || object.col !== feet.col || object.row !== feet.row) continue;
      if (object.fluid === 'water') inWater = true;
      if (object.fluid === 'lava') inLava = true;
    }
    return { inWater, inLava };
  }

  tick(now = Date.now()): void {
    this.lastTick = now || this.lastTick;
    let changed = false;
    for (const object of [...this.objects.values()]) {
      if (object.kind === 'tnt' && object.fuseEndsAt && now >= object.fuseEndsAt) {
        this.explodeTnt(object);
        changed = true;
      }
    }
    if (this.spreadFluids(now)) changed = true;
    if (this.resolveFluidContacts()) changed = true;
    if (this.lavaIgnitions(now)) changed = true;
    if (now - this.lastFarmTick >= 500) {
      this.lastFarmTick = now;
      if (this.growFarm(now)) changed = true;
    }
    if (this.tickPets(now)) changed = true;
    if (changed) this.touch();
  }

  /** 推进所有宠物的 AI；纯逻辑在 pet-ai.ts，这里只做格坐标映射。 */
  private tickPets(now: number): boolean {
    if (!this.lastPetBounds) return false;
    const feet = this.feetCell(this.lastPetBounds);
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const minCol = 0;
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    const minRow = 0;
    // 宠物 AI 的 occupied 查询原来对每只宠物、每个候选格都全表扫一遍；这里每拍建一次
    // 占格表（O(物件格数)），让 occupied 变成 O(1)。流体不参与占位，和原判定一致。
    const occupancy = new Map<string, Set<string>>();
    const paintOccupancy = (id: string, col: number, row: number, width: number, height: number, add: boolean): void => {
      const left = col;
      const right = col + width - 1;
      const bottom = row;
      const top = row - height + 1;
      for (let x = left; x <= right; x += 1) {
        for (let y = top; y <= bottom; y += 1) {
          const key = `${x}:${y}`;
          const ids = occupancy.get(key);
          if (add) {
            if (ids) ids.add(id); else occupancy.set(key, new Set([id]));
          } else if (ids) {
            ids.delete(id);
            if (ids.size === 0) occupancy.delete(key);
          }
        }
      }
    };
    for (const other of this.objects.values()) {
      if (other.kind === 'fluid') continue;
      paintOccupancy(other.id, other.col, other.row, widthOf(other), heightOf(other), true);
    }
    const occupiedAt = (col: number, row: number, selfId: string): boolean => {
      const ids = occupancy.get(`${col}:${row}`);
      if (!ids) return false;
      for (const id of ids) if (id !== selfId) return true;
      return false;
    };
    let changed = false;
    for (const object of [...this.objects.values()]) {
      if (object.kind !== 'pet' || !object.brain || !object.pet) continue;
      const brain = object.brain;
      // 一次性演出结束：清掉反应标记并刷新快照，世界层恢复渲染宠物。
      if (!brain.carried && brain.reactUntil > 0 && now >= brain.reactUntil) {
        brain.reactUntil = 0;
        brain.reactionKind = undefined;
        object.pet = this.petFromBrain(brain);
        changed = true;
      }
      const moved = stepBrain(brain, now, {
        feetCol: feet.col,
        feetRow: feet.row,
        minCol,
        maxCol,
        minRow,
        maxRow,
        occupied: (col, row) => occupiedAt(col, row, object.id),
      });
      if (!moved) continue;
      const oldCol = object.col;
      const oldRow = object.row;
      object.col = brain.col;
      object.row = brain.row;
      object.facing = brain.facing;
      object.pet = this.petFromBrain(brain);
      // 同一拍里后面的宠物要看到前一只的新位置，占格表必须跟着移动。
      paintOccupancy(object.id, oldCol, oldRow, widthOf(object), heightOf(object), false);
      paintOccupancy(object.id, object.col, object.row, widthOf(object), heightOf(object), true);
      changed = true;
    }
    if (this.tryBreedLivestock(now)) changed = true;
    return changed;
  }

  /** 同排两只同种成年家畜同时心动就生一只幼崽：幼崽落在父母附近空格，3 分钟后长大。 */
  private tryBreedLivestock(now: number): boolean {
    if (this.objects.size >= MAX_OBJECTS) return false;
    const animals = [...this.objects.values()].filter((object) =>
      object.kind === 'pet' && object.brain && object.pet && isLivestockSpecies(object.brain.species));
    const used = new Set<string>();
    let changed = false;
    for (let i = 0; i < animals.length; i += 1) {
      const a = animals[i]!;
      if (!a.brain || used.has(a.id)) continue;
      for (let j = i + 1; j < animals.length; j += 1) {
        const b = animals[j]!;
        if (!b.brain || used.has(b.id)) continue;
        if (a.row !== b.row) continue;
        if (Math.abs(a.col - b.col) > 4) continue;
        if (!canBreedLivestock(a.brain, b.brain, now)) continue;
        const cell = this.breedingCell(a.col, b.col, a.row);
        if (!cell) continue;
        const babyBrain = newBrain(a.brain.species, cell.col, cell.row, now, undefined);
        babyBrain.baby = true;
        babyBrain.growAt = now + LIVESTOCK_BABY_GROW_MS;
        babyBrain.nextStepAt = now + 2600;
        babyBrain.pauseUntil = now + 1800;
        const babyObj = this.placeAtCell({
          kind: 'pet', facing: 1, brain: babyBrain, pet: this.petFromBrain(babyBrain),
        }, cell);
        if (!babyObj) continue;
        consumeLivestockBreeding(a.brain, b.brain, now);
        a.pet = this.petFromBrain(a.brain);
        b.pet = this.petFromBrain(b.brain);
        used.add(a.id);
        used.add(b.id);
        changed = true;
        break;
      }
    }
    return changed;
  }

  /** 幼崽落点：父母所在行、靠近两只中间的空格；保持水平饲养，不放其他行。 */
  private breedingCell(aCol: number, bCol: number, row: number): Cell | undefined {
    const left = Math.min(aCol, bCol);
    const right = Math.max(aCol, bCol);
    const mid = Math.floor((left + right) / 2);
    const candidates = [mid, mid - 1, mid + 1, left - 1, right + 1, left - 2, right + 2];
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    for (const raw of candidates) {
      const col = Math.max(0, Math.min(maxCol, raw));
      if (this.canOccupy(col, row, 1, 1)) return { col, row };
    }
    return undefined;
  }

  private petFromBrain(brain: PetBrain): PetState {
    return {
      species: brain.species,
      ...(brain.species === 'cat' ? { variant: brain.catVariant ?? DEFAULT_CAT_VARIANT } : {}),
      ...(brain.name ? { name: brain.name } : {}),
      tame: brain.tame,
      sitting: brain.sitting,
      mood: brain.mood,
      health: brain.health,
      hunger: brain.hunger,
      affinity: brain.affinity,
      followEnabled: brain.followEnabled,
      facing: brain.facing,
      activity: brain.reactionKind === 'pet' ? 'happy' : brain.reactUntil > Date.now() ? 'eat' : 'idle',
      activityUntil: brain.reactUntil || undefined,
      interaction: brain.carried ? 'carry' : brain.reactUntil > Date.now() ? brain.reactionKind : undefined,
      idleAction: brain.idleAction,
      idleUntil: brain.idleUntil || undefined,
      moveFromCol: brain.moveFromCol,
      moveFromRow: brain.moveFromRow,
      moveStartedAt: brain.moveStartedAt,
      ...(brain.baby ? { baby: true } : {}),
      ...(brain.growAt !== undefined ? { growAt: brain.growAt } : {}),
      ...(brain.inLoveUntil !== undefined ? { inLoveUntil: brain.inLoveUntil } : {}),
      ...(brain.breedReadyAt !== undefined ? { breedReadyAt: brain.breedReadyAt } : {}),
    };
  }

  /** 生成一只野生宠物/家畜。位置由调用方指定，只校验占位；猫没指定品种时随机一个原版品种。 */
  spawnPet(species: PetSpecies, cell: Cell, catVariant?: CatVariant, baby = false): WorldObject | undefined {
    const now = Date.now();
    const variant = species === 'cat' ? catVariant ?? randomCatVariant() : undefined;
    const brain = newBrain(species, cell.col, cell.row, now, variant);
    if (baby && isLivestockSpecies(species)) {
      brain.baby = true;
      brain.growAt = now + LIVESTOCK_BABY_GROW_MS;
    }
    return this.placeAtCell({
      kind: 'pet',
      facing: 1,
      brain,
      pet: this.petFromBrain(brain),
    }, cell);
  }

  /** 把已驯服、未抱起的猫狗收回背包。 */
  storePet(id: string): { ok: boolean; message: string } {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain || !object.pet) {
      return { ok: false, message: '找不到这只宠物' };
    }
    if (isLivestockSpecies(object.brain.species)) {
      return { ok: false, message: '牛、羊、鸡、猪是家畜，不能收回背包' };
    }
    if (!object.brain.tame) return { ok: false, message: '野生的猫狗还不能收回背包' };
    if (object.brain.carried) return { ok: false, message: '先把它放下，再收回背包' };
    this.storedPets.set(object.id, {
      pet: this.petFromBrain(object.brain),
      layer: object.layer === 'top' ? 'top' : 'desktop',
    });
    this.objects.delete(object.id);
    this.touch();
    return { ok: true, message: `${object.brain.name || (object.brain.species === 'wolf' ? '小狼' : '小猫')} 已收回背包` };
  }

  /** 从背包放下一只猫狗，放到史蒂夫附近最近的空格。 */
  releasePet(id: string): { ok: boolean; message: string; object?: WorldObject } {
    const record = this.storedPets.get(id);
    if (!record) return { ok: false, message: '背包里没有这只猫狗' };
    const center = this.lastPetBounds
      ? this.feetCell(this.lastPetBounds)
      : { col: Math.floor(this.bounds.width / CELL / 2), row: Math.floor(this.bounds.height / CELL) };
    const now = Date.now();
    const brain = newBrain(record.pet.species, center.col, center.row, now, record.pet.variant);
    brain.name = record.pet.name;
    brain.tame = true;
    brain.sitting = record.pet.sitting;
    brain.followEnabled = record.pet.followEnabled !== false;
    brain.mood = record.pet.mood;
    brain.health = record.pet.health;
    brain.hunger = record.pet.hunger;
    brain.affinity = record.pet.affinity;
    brain.facing = record.pet.facing;
    brain.homeCol = center.col;
    brain.homeRow = center.row;
    const spec: Partial<StoredObject> = {
      kind: 'pet',
      brain,
      pet: this.petFromBrain(brain),
      layer: record.layer,
    };
    const placed = this.placeFirstAvailable(this.lastPetBounds ?? {
      x: this.bounds.x + (center.col + 0.5) * CELL,
      y: this.bounds.y + (center.row + 1) * CELL,
      width: 1,
      height: 1,
    }, spec);
    if (!placed) return { ok: false, message: '史蒂夫身边没有空位，先挪开一点再放下' };
    this.storedPets.delete(id);
    this.touch();
    return { ok: true, message: `${record.pet.name || (record.pet.species === 'wolf' ? '小狼' : '小猫')} 已放下`, object: placed };
  }

  renamePet(id: string, name: string): boolean {
    const clean = name.trim().slice(0, 16);
    const object = this.objects.get(id);
    if (object?.kind === 'pet' && object.pet && object.brain) {
      if (clean) {
        object.pet.name = clean;
        object.brain.name = clean;
      } else {
        delete object.pet.name;
        delete object.brain.name;
      }
      this.touch();
      return true;
    }
    const stored = this.storedPets.get(id);
    if (stored) {
      if (clean) stored.pet.name = clean; else delete stored.pet.name;
      this.touch();
      return true;
    }
    return false;
  }

  /** 喂食：一次可以喂多份（默认 1 份），每份 +2 饥饿/+1 血量，驯服判定按份数逐次掷。
   *  狼吃骨头/肉，猫吃生鳕鱼/鲑鱼。牛/羊/鸡/猪只吃对应繁殖饲料：成年且不在冷却时进入心动期，
   *  幼崽和冷却期都不消耗物品；同种两只成年家畜同排靠近就会生出幼崽。 */
  feedPet(id: string, itemId: string, count = 1): { tamed: boolean; ate: boolean; used: number; love?: boolean; baby?: boolean } | undefined {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain || !object.pet) return undefined;
    const brain = object.brain;
    if (isLivestockSpecies(brain.species)) {
      const valid = LIVESTOCK_BREED_FOODS[brain.species as LivestockSpecies].includes(itemId);
      if (!valid) return { tamed: false, ate: false, used: 0 };
      if (brain.baby) return { tamed: false, ate: false, used: 0, love: false, baby: true };
      const now = Date.now();
      brain.hunger = Math.min(PET_MAX_HUNGER, brain.hunger + PET_BITE_HUNGER);
      brain.health = Math.min(petMaxHealth(brain.species), brain.health + PET_BITE_HEALTH);
      const love = feedLivestock(brain, now);
      brain.reactUntil = now + 1200;
      brain.reactionKind = 'feed';
      object.pet = this.petFromBrain(brain);
      this.touch();
      return { tamed: false, ate: true, used: 1, love };
    }
    const valid = brain.species === 'wolf'
      ? itemId === 'bone' || ['beef', 'cooked_beef', 'porkchop', 'cooked_porkchop', 'mutton', 'cooked_mutton', 'chicken', 'cooked_chicken', 'rotten_flesh'].includes(itemId)
      : ['cod', 'salmon', 'cooked_salmon'].includes(itemId);
    if (!valid) return { tamed: false, ate: false, used: 0 };
    const tameItem = brain.species === 'wolf' ? itemId === 'bone' : itemId === 'cod' || itemId === 'salmon';
    const bites = Math.max(1, Math.min(64, Math.floor(count) || 1));
    const now = Date.now();
    let tamed = false;
    for (let bite = 0; bite < bites; bite += 1) {
      if (!brain.tame && tameItem && Math.random() < 1 / 3) {
        brain.tame = true;
        tamed = true;
        tameAffinity(brain, now);
      }
      brain.hunger = Math.min(PET_MAX_HUNGER, brain.hunger + PET_BITE_HUNGER);
      brain.health = Math.min(petMaxHealth(brain.species), brain.health + PET_BITE_HEALTH);
    }
    // 喂食加亲密度：每份 +1，每分钟最多 +5（防护在外面，这里只管口径）。
    feedAffinity(brain, bites, now);
    brain.reactUntil = now + 1500;
    brain.reactionKind = 'feed';
    object.pet = this.petFromBrain(brain);
    this.touch();
    return { tamed, ate: true, used: bites };
  }

  setPetSitting(id: string, sitting: boolean): boolean {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain || !object.pet || !object.brain.tame) return false;
    object.brain.sitting = sitting;
    object.pet = this.petFromBrain(object.brain);
    this.touch();
    return true;
  }

  /**
   * 跟随开关：开=站立时跟着史蒂夫走；关=站立时在原地附近自己游荡。
   * 坐姿完全不受影响（坐下就不动，也不改朝向逻辑）。
   */
  setPetFollow(id: string, follow: boolean): boolean {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain || !object.pet) return false;
    const brain = object.brain;
    if (!brain.tame) return false;
    if (brain.followEnabled === follow) return true;
    const now = Date.now();
    brain.followEnabled = follow;
    if (!follow) {
      // 关掉跟随后把"家"挪到脚下，游荡不会一路走回出生点。
      brain.homeCol = brain.col;
      brain.homeRow = brain.row;
      brain.stepsLeft = 0;
      brain.pauseUntil = now + 700;
      brain.nextStepAt = now + 700;
    } else {
      brain.stepsLeft = 0;
      brain.pauseUntil = now + 400;
      brain.nextStepAt = now + 400;
    }
    object.pet = this.petFromBrain(brain);
    this.touch();
    return true;
  }

  /** 摸头：只接受已驯服的宠物，期间冻结移动并让世界层让位给前景层。 */
  patPet(id: string): boolean {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain?.tame) return false;
    const brain = object.brain;
    const now = Date.now();
    brain.reactUntil = now + 1600;
    brain.reactionKind = 'pet';
    brain.mood = 'happy';
    // 摸头 +3，同一只 60 秒内只算一次（连续点也不会刷满）。
    patAffinity(brain, now);
    object.pet = this.petFromBrain(brain);
    this.touch();
    return true;
  }

  /** 抱起/放下：carried 不写进存档；放下时落到史蒂夫脚下（和放置方块是同一格），再给 800ms 缓冲恢复跟随。 */
  setPetCarried(id: string, carried: boolean): boolean {
    const object = this.objects.get(id);
    if (object?.kind !== 'pet' || !object.brain?.tame) return false;
    const brain = object.brain;
    if (brain.carried === carried) return false;
    const now = Date.now();
    brain.carried = carried;
    brain.reactUntil = 0;
    brain.reactionKind = undefined;
    // 抱起 / 放下各 +2，10 分钟内各只算一次。
    carryAffinity(brain, now, carried);
    if (!carried) {
      const cell = this.dropCellAtFeet(id);
      if (cell) {
        object.col = cell.col;
        object.row = cell.row;
        brain.col = cell.col;
        brain.row = cell.row;
        brain.homeCol = cell.col;
        brain.stepsLeft = 0;
        brain.moveFromCol = cell.col;
        brain.moveFromRow = cell.row;
        brain.moveStartedAt = now - 1;
      }
      brain.pauseUntil = now + 800;
      brain.nextStepAt = now + 800;
      brain.mood = 'happy';
    }
    object.pet = this.petFromBrain(brain);
    this.touch();
    return true;
  }

  /** 放下落点：史蒂夫脚下那格优先，被占就沿 9×5 放置范围由近到远找空格。 */
  private dropCellAtFeet(id: string): Cell | undefined {
    const bounds = this.lastPetBounds;
    const object = this.objects.get(id);
    if (!bounds || !object) return undefined;
    const width = widthOf(object);
    const height = heightOf(object);
    for (const cell of this.placementRange(bounds)) {
      if (this.canOccupy(cell.col, cell.row, width, height, id)) return cell;
    }
    return undefined;
  }

  /** 退出前兜底：任何被抱着的宠物都放回世界，避免下次启动丢失。 */
  releaseAllCarried(): void {
    let changed = false;
    for (const object of this.objects.values()) {
      if (object.kind !== 'pet' || !object.brain?.carried) continue;
      object.brain.carried = false;
      object.brain.reactUntil = 0;
      object.brain.reactionKind = undefined;
      object.brain.pauseUntil = Date.now() + 800;
      object.pet = this.petFromBrain(object.brain);
      changed = true;
    }
    if (changed) this.touch();
  }

  /** 把背包物品丢到史蒂夫脚下附近，生成一个可右键捡回的桌面物品实体。 */
  dropItemNear(petBounds: Rect, itemId: string, count = 1): WorldObject | undefined {
    const def = ITEM_CATALOG[itemId];
    if (!def) return undefined;
    const stackCount = Math.max(1, Math.min(def.maxStack, Math.floor(count)));
    return this.placeNear(petBounds, { kind: 'item', item: itemId, count: stackCount }, 4);
  }

  pickupById(id: string): { item: string; count: number } | undefined {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'item' || !object.item) return undefined;
    const item = object.item;
    const count = Math.max(1, Math.floor(object.count ?? 1));
    this.removeObject(id);
    this.touch();
    this.events.onEvent?.({ type: 'mine', x: this.screenX(object), y: this.screenY(object), source: 'item' });
    return { item, count };
  }

  private normalizeBlock(blockId: string): string {
    return BLOCK_BY_ID[blockId] ? blockId : 'stone';
  }

  private specWidth(spec: Partial<StoredObject>): number {
    return spec.kind === 'bed' ? 2 : 1;
  }

  private specHeight(spec: Partial<StoredObject>): number {
    return Math.max(1, spec.heightCells ?? 1);
  }

  private placeFirstAvailable(petBounds: Rect, spec: Partial<StoredObject>): WorldObject | undefined {
    const width = this.specWidth(spec);
    const height = this.specHeight(spec);
    for (const cell of this.placementRange(petBounds)) {
      if (!this.canOccupy(cell.col, cell.row, width, height)) continue;
      return this.placeAtCell(spec, cell);
    }
    // 退路：范围全满时再向外找，保持旧版“总能放下一块”的手感。
    const center = this.feetCell(petBounds);
    for (let radius = 4; radius <= 8; radius += 1) {
      for (let row = -radius; row <= radius; row += 1) {
        for (let col = -radius; col <= radius; col += 1) {
          const cell = this.clampCellPos(center.col + col, center.row + row);
          if (!this.canOccupy(cell.col, cell.row, width, height)) continue;
          return this.placeAtCell(spec, cell);
        }
      }
    }
    return undefined;
  }

  private placeAtCell(spec: Partial<StoredObject>, cell: Cell): WorldObject | undefined {
    const width = this.specWidth(spec);
    const height = this.specHeight(spec);
    if (!this.canOccupy(cell.col, cell.row, width, height)) return undefined;
    if (this.objects.size >= MAX_OBJECTS) {
      const oldest = [...this.objects.values()].find((object) => object.kind === 'block');
      if (oldest) this.objects.delete(oldest.id);
    }
    const id = randomUUID();
    const object: StoredObject = {
      id,
      kind: spec.kind ?? 'block',
      col: cell.col,
      row: cell.row,
      block: spec.block,
      item: spec.item,
      count: spec.count,
      fluid: spec.fluid,
      source: spec.source,
      level: spec.level,
      originId: spec.originId,
      distance: spec.distance,
      shape: spec.shape,
      facing: spec.facing,
      open: spec.open,
      heightCells: spec.heightCells,
      wet: spec.wet,
      crop: spec.crop,
      pet: spec.pet,
      brain: spec.brain,
      layer: spec.layer,
    };
    if (object.kind === 'fluid' && object.source) object.nextSpreadAt = Date.now() + fluidDelay(object.fluid ?? 'water');
    this.objects.set(id, object);
    const publicObject = this.publicObject(object);
    this.touch();
    this.events.onEvent?.({ type: 'place', x: publicObject.x, y: publicObject.y, source: object.kind });
    return publicObject;
  }

  private moveFluidGroup(source: StoredObject, cell: Cell): WorldObject | undefined {
    const groupId = source.originId ?? source.id;
    const members = [...this.objects.values()].filter((candidate) => candidate.kind === 'fluid'
      && (candidate.originId ?? candidate.id) === groupId);
    const dc = cell.col - source.col;
    const dr = cell.row - source.row;
    if (dc === 0 && dr === 0) return this.publicObject(source);
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    for (const member of members) {
      const targetCol = member.col + dc;
      const targetRow = member.row + dr;
      if (targetCol < 0 || targetRow < 0 || targetCol > maxCol || targetRow > maxRow) return undefined;
      for (const other of this.objects.values()) {
        if (other.kind === 'fluid' && (other.originId ?? other.id) === groupId) continue;
        if (this.objectAtCellFor(other, targetCol, targetRow)) return undefined;
      }
    }
    for (const member of members) {
      member.col += dc;
      member.row += dr;
    }
    source.nextSpreadAt = Date.now() + fluidDelay(source.fluid ?? 'water');
    this.touch();
    const publicObject = this.publicObject(source);
    this.events.onEvent?.({ type: 'place', x: publicObject.x, y: publicObject.y, source: source.fluid ?? 'water' });
    return publicObject;
  }

  private canStandAt(col: number, row: number, ignoreId?: string): boolean {
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    if (col < 0 || row < 0 || col > maxCol || row > maxRow) return false;
    for (const object of this.objects.values()) {
      if (object.id === ignoreId) continue;
      // 小物件、掉落物、流体和动物不应把落脚格判死；只有真正的实体方块挡路。
      if (object.kind !== 'block' && object.kind !== 'tnt' && object.kind !== 'bed') continue;
      if (this.objectAtCellFor(object, col, row)) return false;
    }
    return true;
  }

  private canOccupy(col: number, row: number, width: number, height: number, ignoreId?: string): boolean {
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    if (col < 0 || row < 0 || col + width - 1 > maxCol || row - (height - 1) < 0 || row > maxRow) return false;
    for (let dx = 0; dx < width; dx += 1) {
      for (let dy = 0; dy < height; dy += 1) {
        const targetCol = col + dx;
        const targetRow = row - dy;
        for (const object of this.objects.values()) {
          if (object.id === ignoreId) continue;
          if (this.objectAtCellFor(object, targetCol, targetRow)) return false;
        }
      }
    }
    return true;
  }

  private objectAtCellFor(object: StoredObject, col: number, row: number): boolean {
    for (const cell of this.cellsFor(object)) {
      if (cell.col === col && cell.row === row) return true;
    }
    return false;
  }

  private cellsFor(object: StoredObject): Cell[] {
    const cells: Cell[] = [];
    const width = widthOf(object);
    const height = heightOf(object);
    for (let dx = 0; dx < width; dx += 1) {
      for (let dy = 0; dy < height; dy += 1) {
        cells.push({ col: object.col + dx, row: object.row - dy });
      }
    }
    return cells;
  }

  private placeNear(petBounds: Rect, spec: Partial<StoredObject>, spread = 2): WorldObject | undefined {
    const center = this.feetCell(petBounds);
    let chosen: Cell | undefined;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const col = center.col + (spread > 0 ? Math.round((Math.random() * 2 - 1) * spread) : 0);
      const row = center.row + (attempt > 12 ? Math.round((Math.random() * 2 - 1) * 1) : 0);
      const cell = this.clampCellPos(col, row);
      if (this.canOccupy(cell.col, cell.row, this.specWidth(spec), this.specHeight(spec))) {
        chosen = cell;
        break;
      }
    }
    if (!chosen) {
      for (const cell of this.placementRange(petBounds)) {
        if (this.canOccupy(cell.col, cell.row, this.specWidth(spec), this.specHeight(spec))) {
          chosen = cell;
          break;
        }
      }
    }
    return chosen ? this.placeAtCell(spec, chosen) : undefined;
  }

  private spreadFluids(now: number): boolean {
    let changed = false;
    for (const object of [...this.objects.values()]) {
      if (object.kind !== 'fluid' || !object.source) continue;
      const fluid = object.fluid ?? 'water';
      if (!object.nextSpreadAt) object.nextSpreadAt = now + fluidDelay(fluid);
      if (now < object.nextSpreadAt) continue;
      object.nextSpreadAt = now + fluidDelay(fluid);
      const origin = object.id;
      const members = [...this.objects.values()].filter((candidate) => candidate.kind === 'fluid' && (candidate.originId ?? candidate.id) === origin);
      if (members.length >= fluidMax(fluid)) continue;

      const maxDistance = fluid === 'water' ? 7 : 3;
      const columns = new Map(members.map((candidate) => [candidate.col, candidate]));
      let leftCount = 0;
      while (columns.has(object.col - leftCount - 1)) leftCount += 1;
      let rightCount = 0;
      while (columns.has(object.col + rightCount + 1)) rightCount += 1;
      const tryGrow = (dc: -1 | 1, distance: number): boolean => {
        if (distance > maxDistance) return false;
        const cell = this.clampCellPos(object.col + dc * distance, object.row);
        if (cell.col === object.col) return false;
        for (const other of this.objects.values()) {
          if (this.objectAtCellFor(other, cell.col, cell.row)) return false;
        }
        const id = randomUUID();
        this.objects.set(id, {
          id,
          kind: 'fluid',
          fluid,
          source: false,
          originId: origin,
          distance,
          level: distance,
          col: cell.col,
          row: cell.row,
          nextSpreadAt: now + fluidDelay(fluid),
        });
        return true;
      };

      // 原版流体每次只向一个方向推进一格；两侧交替，避免同一 tick 长两格。
      let side: -1 | 1;
      if (leftCount < rightCount) side = -1;
      else if (rightCount < leftCount) side = 1;
      else side = object.spreadSide === 1 ? 1 : -1;
      if (tryGrow(side, (side === -1 ? leftCount : rightCount) + 1)) {
        object.spreadSide = side === 1 ? -1 : 1;
        changed = true;
      } else {
        const otherSide: -1 | 1 = side === 1 ? -1 : 1;
        if (tryGrow(otherSide, (otherSide === -1 ? leftCount : rightCount) + 1)) {
          object.spreadSide = otherSide === 1 ? -1 : 1;
          changed = true;
        }
      }
    }
    return changed;
  }

  private resolveFluidContacts(): boolean {
    let changed = false;
    for (const water of [...this.objects.values()]) {
      if (water.kind !== 'fluid' || water.fluid !== 'water') continue;
      for (const lava of [...this.objects.values()]) {
        if (lava.kind !== 'fluid' || lava.fluid !== 'lava') continue;
        if (Math.abs(water.col - lava.col) + Math.abs(water.row - lava.row) !== 1) continue;
        let blockId = 'stone';
        if (water.source && lava.source) blockId = 'obsidian';
        else if (water.source) blockId = 'cobblestone';
        const id = randomUUID();
        this.objects.delete(lava.id);
        this.objects.set(id, { id, kind: 'block', block: blockId, col: lava.col, row: lava.row });
        changed = true;
        this.events.onEvent?.({
          type: 'splash',
          x: this.screenX(lava) + CELL / 2,
          y: this.screenY(lava) + CELL / 2,
          source: blockId,
        });
      }
      for (const burning of [...this.objects.values()]) {
        if (burning.burningAt && Math.abs(burning.col - water.col) + Math.abs(burning.row - water.row) <= 1) {
          burning.burningAt = undefined;
          changed = true;
        }
      }
    }
    return changed;
  }

  private lavaIgnitions(now: number): boolean {
    let changed = false;
    for (const lava of [...this.objects.values()]) {
      if (lava.kind !== 'fluid' || lava.fluid !== 'lava') continue;
      for (const nearby of [...this.objects.values()]) {
        if (Math.abs(lava.col - nearby.col) + Math.abs(lava.row - nearby.row) > 1) continue;
        if (nearby.kind === 'tnt' && !nearby.fuseEndsAt) {
          nearby.fuseEndsAt = now + TNT_FUSE_MS;
          nearby.primedAt = now;
          nearby.ignitedBy = 'lava';
          changed = true;
          this.events.onEvent?.({ type: 'tnt-prime', x: this.screenX(nearby), y: this.screenY(nearby), source: 'lava' });
        }
        if (nearby.kind === 'block') {
          const def = BLOCK_BY_ID[nearby.block ?? 'stone'];
          if (def?.flammable && !nearby.burningAt) {
            nearby.burningAt = now;
            changed = true;
          }
        }
      }
    }
    for (const burning of [...this.objects.values()]) {
      if (!burning.burningAt) continue;
      if (now - burning.burningAt < 2400) continue;
      const publicObject = this.publicObject(burning);
      this.removeObject(burning.id);
      changed = true;
      this.events.onDrop?.(burning.kind === 'block' ? burning.block ?? 'stone' : burning.kind, 1);
      this.events.onEvent?.({ type: 'fire', x: publicObject.x, y: publicObject.y });
    }
    return changed;
  }

  private growFarm(now: number): boolean {
    let changed = false;
    for (const object of [...this.objects.values()]) {
      if (object.kind !== 'block' || object.block !== 'farmland') continue;
      const wet = this.hasWaterNear(object.col, object.row);
      if (wet !== Boolean(object.wet)) {
        object.wet = wet;
        changed = true;
      }
      if (!object.crop) continue;
      const before = object.crop.stage;
      const mature = growCrop(object.crop, now, wet);
      if (object.crop.stage !== before) {
        changed = true;
        if (mature && object.crop.stage === before) {
          // 已经成熟，不再发事件。
        }
        this.events.onEvent?.({
          type: 'grow',
          x: this.screenX(object) + CELL / 2,
          y: this.screenY(object) + CELL / 2,
          source: object.crop.kind,
        });
      }
    }
    return changed;
  }

  private hasWaterNear(col: number, row: number): boolean {
    for (const object of this.objects.values()) {
      if (object.kind !== 'fluid' || object.fluid !== 'water') continue;
      if (Math.abs(object.col - col) <= 4 && object.row === row) return true;
    }
    return false;
  }

  private explodeTnt(object: StoredObject): void {
    const x = this.screenX(object) + CELL / 2;
    const y = this.screenY(object) + CELL / 2;
    const underwater = this.isWaterAround(object.col, object.row);
    this.removeObject(object.id);
    this.events.onEvent?.({
      type: 'explode',
      x, y,
      power: 4,
      underwater,
      source: object.ignitedBy ?? 'player',
    });

    const radius = CELL * 3.4;
    if (!underwater) {
      for (const candidate of [...this.objects.values()]) {
        const distance = Math.hypot(this.screenX(candidate) + CELL / 2 - x, this.screenY(candidate) + CELL / 2 - y);
        if (distance > radius) continue;
        if (candidate.kind === 'tnt') {
          if (!candidate.fuseEndsAt) {
            candidate.fuseEndsAt = Date.now() + 500 + Math.random() * 1000;
            candidate.primedAt = Date.now();
            candidate.ignitedBy = 'chain';
            this.events.onEvent?.({ type: 'tnt-prime', x: this.screenX(candidate), y: this.screenY(candidate), source: 'chain' });
          }
          continue;
        }
        if (candidate.kind === 'bed') {
          const publicObject = this.publicObject(candidate);
          this.removeObject(candidate.id);
          this.events.onDrop?.('red_bed', 1);
          this.events.onEvent?.({ type: 'fire', x: publicObject.x, y: publicObject.y });
          continue;
        }
        const def = candidate.kind === 'block' ? BLOCK_BY_ID[candidate.block ?? 'stone'] : undefined;
        const resistance = def?.blastResistance ?? 0;
        const powerAt = 4 * (1 - distance / radius);
        if (resistance > Math.max(0.2, powerAt) * 2.6) continue;
        const publicObject = this.publicObject(candidate);
        this.removeObject(candidate.id);
        if (candidate.kind === 'block') this.events.onDrop?.(candidate.block ?? 'stone', 1);
        this.events.onEvent?.({ type: 'fire', x: publicObject.x, y: publicObject.y });
      }
    }

    const pet = this.lastPetBounds;
    if (pet) {
      const distance = Math.hypot(pet.x + pet.width / 2 - x, pet.y + pet.height - y);
      const scale = Math.max(0, 1 - distance / (radius * 1.15));
      const damage = scale > 0 ? 56 * scale : 0;
      this.events.onDamage?.(damage, underwater ? 'tnt-underwater' : 'tnt');
    }
    this.touch();
  }

  setPetBounds(bounds: Rect): void {
    this.lastPetBounds = bounds;
    const environment = this.environmentAt(bounds);
    if (environment.inWater !== this.environment.inWater || environment.inLava !== this.environment.inLava) {
      this.environment = environment;
      this.events.onEnvironment?.(environment);
    }
  }

  private isWaterAround(col: number, row: number): boolean {
    for (const object of this.objects.values()) {
      if (object.kind !== 'fluid' || object.fluid !== 'water') continue;
      if (Math.abs(object.col - col) <= 1 && Math.abs(object.row - row) <= 1) return true;
    }
    return false;
  }

  private normalizePersisted(item: PersistedWorldObject): StoredObject | undefined {
    if (!['block', 'tnt', 'fluid', 'bed', 'item', 'pet'].includes(item.kind)) return undefined;
    const col = clampCell(item.col, 10000);
    const row = clampCell(item.row, 10000);
    const itemId = item.kind === 'item' && typeof item.item === 'string' && ITEM_CATALOG[item.item] ? item.item : undefined;
    if (item.kind === 'item' && !itemId) return undefined;
    const crop = item.kind === 'block' && item.block === 'farmland' && item.crop
      && ['wheat', 'carrots', 'potatoes', 'beetroots'].includes(item.crop.kind)
      ? {
        kind: item.crop.kind,
        stage: Math.max(0, Math.min(Number(item.crop.maxStage) || 7, Number(item.crop.stage) || 0)),
        maxStage: Number(item.crop.maxStage) || (item.crop.kind === 'wheat' ? 7 : 3),
        plantedAt: Number(item.crop.plantedAt) || Date.now(),
        nextGrowthAt: Number(item.crop.nextGrowthAt) || Date.now() + 60_000,
      }
      : undefined;
    const result: StoredObject = {
      id: item.id.slice(0, 64),
      kind: item.kind,
      col,
      row,
      block: item.kind === 'block' ? normalizeBlockId(item.block) : undefined,
      item: itemId,
      count: itemId ? Math.max(1, Math.min(ITEM_CATALOG[itemId]!.maxStack, Math.floor(Number(item.count) || 1))) : undefined,
      fluid: item.kind === 'fluid' ? (item.fluid === 'lava' ? 'lava' : 'water') : undefined,
      source: Boolean(item.source),
      originId: typeof item.originId === 'string' ? item.originId : undefined,
      distance: typeof item.distance === 'number' ? item.distance : 0,
      level: typeof item.level === 'number' ? item.level : 0,
      shape: SIDES.includes(item.shape as BlockShape) ? item.shape : undefined,
      facing: item.facing === -1 ? -1 : 1,
      open: Boolean(item.open),
      heightCells: Math.max(1, Math.min(2, Number(item.heightCells) || 1)),
      wet: Boolean(item.wet),
      layer: item.layer === 'top' ? 'top' : 'desktop',
      crop,
      pet: item.kind === 'pet' ? this.normalizePetState(item.pet) : undefined,
    };
    if (result.kind === 'pet' && result.pet) {
      const now = Date.now();
      const brain = newBrain(result.pet.species, col, row, now, result.pet.variant);
      brain.name = result.pet.name;
      brain.tame = result.pet.tame;
      brain.sitting = result.pet.sitting;
      brain.followEnabled = result.pet.followEnabled !== false;
      brain.mood = result.pet.mood;
      brain.health = result.pet.health;
      brain.hunger = result.pet.hunger;
      brain.affinity = result.pet.affinity;
      brain.facing = result.pet.facing;
      brain.baby = result.pet.baby;
      brain.growAt = result.pet.growAt;
      brain.inLoveUntil = result.pet.inLoveUntil;
      brain.breedReadyAt = result.pet.breedReadyAt;
      result.brain = brain;
    }
    return result;
  }

  private normalizePetState(input: unknown): PetState | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const raw = input as Partial<PetState>;
    const species = raw.species as string;
    if (!['wolf', 'cat', 'cow', 'sheep', 'chicken', 'pig'].includes(species)) return undefined;
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 16) : '';
    const livestock = species === 'cow' || species === 'sheep' || species === 'chicken' || species === 'pig';
    const baby = livestock && Boolean(raw.baby);
    return {
      species: species as PetSpecies,
      ...(species === 'cat' ? { variant: isCatVariant(raw.variant) ? raw.variant : DEFAULT_CAT_VARIANT } : {}),
      ...(name ? { name } : {}),
      tame: Boolean(raw.tame),
      sitting: Boolean(raw.sitting),
      mood: ['happy', 'neutral', 'hungry', 'sleepy'].includes(raw.mood as string) ? raw.mood as PetState['mood'] : 'neutral',
      // 血量上限按物种：狼 20、猫/牛/猪 10、羊 8、鸡 4。
      health: Math.max(0, Math.min(
        petMaxHealth(species as PetStatSpecies),
        Number(raw.health) || petMaxHealth(species as PetStatSpecies),
      )),
      hunger: Math.max(0, Math.min(PET_MAX_HUNGER, Number(raw.hunger) || PET_MAX_HUNGER)),
      affinity: Math.max(0, Math.min(PET_AFFINITY_MAX, Number(raw.affinity) || 0)),
      followEnabled: raw.followEnabled !== false,
      facing: raw.facing === -1 ? -1 : 1,
      ...(baby ? { baby: true } : {}),
      ...(baby && typeof raw.growAt === 'number' ? { growAt: raw.growAt } : {}),
      ...(typeof raw.inLoveUntil === 'number' ? { inLoveUntil: raw.inLoveUntil } : {}),
      ...(typeof raw.breedReadyAt === 'number' ? { breedReadyAt: raw.breedReadyAt } : {}),
    };
  }

  private objectAtCell(col: number, row: number, includeFluid: boolean): StoredObject | undefined {
    for (const object of this.objects.values()) {
      if (object.kind === 'fluid' && !includeFluid) continue;
      if (this.objectAtCellFor(object, col, row)) return object;
    }
    return undefined;
  }

  private cellAt(x: number, y: number): Cell {
    return this.clampCellPos(
      Math.floor((x - this.bounds.x) / CELL),
      Math.floor((y - this.bounds.y) / CELL),
    );
  }

  private clampCellPos(col: number, row: number): Cell {
    const maxCol = Math.max(0, Math.floor(this.bounds.width / CELL) - 1);
    const maxRow = Math.max(0, Math.floor(this.bounds.height / CELL) - 1);
    return { col: Math.max(0, Math.min(maxCol, col)), row: Math.max(0, Math.min(maxRow, row)) };
  }

  private screenX(object: StoredObject): number { return this.bounds.x + object.col * CELL; }
  private screenY(object: StoredObject): number { return this.bounds.y + object.row * CELL; }

  private publicObject(object: StoredObject): WorldObject {
    return {
      id: object.id,
      kind: object.kind,
      x: this.screenX(object),
      y: this.screenY(object),
      size: CELL,
      block: object.block,
      item: object.item,
      count: object.count,
      fluid: object.fluid,
      source: object.source,
      level: object.level,
      originId: object.originId,
      distance: object.distance,
      fuseEndsAt: object.fuseEndsAt,
      primedAt: object.primedAt,
      burningAt: object.burningAt,
      originX: this.bounds.x,
      originY: this.bounds.y,
      shape: shapeOf(object),
      facing: object.facing,
      open: object.open,
      heightCells: heightOf(object),
      wet: object.wet,
      crop: object.crop,
      pet: object.pet,
      layer: object.layer === 'top' ? 'top' : 'desktop',
    };
  }

  private removeObject(id: string): void {
    const object = this.objects.get(id);
    if (!object) return;
    this.objects.delete(id);
    if (object.kind === 'block' && object.block === 'obsidian') {
      this.extinguishPortalsNear(object.col, object.row);
    }
  }

  private touch(emit = true, persist = true): void {
    this.version += 1;
    if (emit) this.emit();
    if (persist) this.schedulePersist();
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      void this.persist();
    }, 300);
  }

  private emit(): void {
    this.events.onState?.(this.snapshot());
  }

  private async persist(): Promise<void> {
    const payload = JSON.stringify({
      objects: [...this.objects.values()].map((object) => ({
        id: object.id, kind: object.kind, col: object.col, row: object.row,
        block: object.block, item: object.item, count: object.count, fluid: object.fluid, source: object.source,
        originId: object.originId, distance: object.distance, level: object.level,
        shape: object.shape, facing: object.facing, open: object.open, heightCells: object.heightCells,
        wet: object.wet, crop: object.crop, pet: object.pet, layer: object.layer,
      })),
      storedPets: [...this.storedPets.entries()].map(([id, record]) => ({
        id,
        pet: record.pet,
        layer: record.layer,
      })),
    }, null, 2);
    const temporary = `${this.file}.tmp`;
    try {
      await writeFile(temporary, payload, 'utf8');
      await rename(temporary, this.file);
    } catch {
      await writeFile(this.file, payload, 'utf8').catch(() => {});
    }
  }
}

export function worldFilePath(base: string): string { return path.join(base, 'world.json'); }
