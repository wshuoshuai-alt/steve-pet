import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ITEM_CATALOG, maxStackFor, type EquipmentSnapshot, type InventorySnapshot, type ItemStack } from '../shared/mc-catalog';

export type InventoryArea = 'main' | 'armor' | 'offhand';

export interface SlotRef {
  area: InventoryArea;
  index: number;
}

const MAIN_SIZE = 36;
const ARMOR_SIZE = 4;

function emptyMain(): Array<ItemStack | null> { return Array.from({ length: MAIN_SIZE }, () => null); }

const starterMain: Array<ItemStack | null> = emptyMain();
const starter: Array<ItemStack | null> = [
  { id: 'diamond_pickaxe', count: 1 },
  { id: 'stone', count: 64 },
  { id: 'apple', count: 8 },
  { id: 'bread', count: 8 },
  { id: 'water_bucket', count: 1 },
  { id: 'lava_bucket', count: 1 },
  { id: 'tnt', count: 16 },
  { id: 'flint_and_steel', count: 1 },
  { id: 'red_bed', count: 1 },
];
starter.forEach((stack, index) => { starterMain[index] = stack; });
starterMain[9] = { id: 'cooked_beef', count: 12 };
starterMain[10] = { id: 'golden_apple', count: 4 };
starterMain[11] = { id: 'potion-healing', count: 3 };
starterMain[12] = { id: 'potion-fire-resistance', count: 3 };
starterMain[13] = { id: 'potion-regeneration', count: 2 };
starterMain[14] = { id: 'oak_planks', count: 32 };
starterMain[15] = { id: 'glass', count: 32 };
starterMain[16] = { id: 'glowstone', count: 16 };
starterMain[17] = { id: 'obsidian', count: 8 };
starterMain[18] = { id: 'golden_carrot', count: 8 };
starterMain[19] = { id: 'sweet_berries', count: 16 };
starterMain[20] = { id: 'totem_of_undying', count: 1 };
starterMain[21] = { id: 'iron_sword', count: 1 };
// 让第一次打开就能直接验证盔甲和盾牌的三维渲染。
starterMain[22] = { id: 'iron_helmet', count: 1 };
starterMain[23] = { id: 'iron_chestplate', count: 1 };
starterMain[24] = { id: 'iron_leggings', count: 1 };
starterMain[25] = { id: 'iron_boots', count: 1 };
starterMain[26] = { id: 'shield', count: 1 };

export interface InventoryFile {
  main: Array<ItemStack | null>;
  armor: Array<ItemStack | null>;
  offhand: ItemStack | null;
  selected: number;
}

function cloneStack(stack: ItemStack | null | undefined): ItemStack | null {
  if (!stack || !ITEM_CATALOG[stack.id]) return null;
  const count = Math.max(1, Math.min(maxStackFor(stack.id), Math.floor(stack.count)));
  return { id: stack.id, count };
}

function normalize(value: unknown): InventoryFile {
  const fallback: InventoryFile = {
    main: starterMain.map(cloneStack),
    armor: [null, null, null, null],
    offhand: null,
    selected: 0,
  };
  if (!value || typeof value !== 'object') return fallback;
  const record = value as Record<string, unknown>;
  const main = Array.isArray(record.main) ? emptyMain() : fallback.main;
  if (Array.isArray(record.main)) {
    for (let index = 0; index < MAIN_SIZE; index += 1) {
      const raw = record.main[index];
      if (!raw || typeof raw !== 'object') continue;
      const stack = raw as Record<string, unknown>;
      if (typeof stack.id !== 'string' || typeof stack.count !== 'number') continue;
      main[index] = cloneStack({ id: stack.id, count: stack.count });
    }
  }
  const armor: Array<ItemStack | null> = [null, null, null, null];
  if (Array.isArray(record.armor)) {
    for (let index = 0; index < ARMOR_SIZE; index += 1) {
      const raw = record.armor[index];
      if (!raw || typeof raw !== 'object') continue;
      const stack = raw as Record<string, unknown>;
      if (typeof stack.id !== 'string' || typeof stack.count !== 'number') continue;
      const parsed = cloneStack({ id: stack.id, count: stack.count });
      const def = parsed ? ITEM_CATALOG[parsed.id] : undefined;
      if (parsed && def?.armor?.slot && ['head', 'chest', 'legs', 'feet'][index] === def.armor.slot) armor[index] = parsed;
    }
  }
  const offhandRaw = record.offhand;
  const offhand = offhandRaw && typeof offhandRaw === 'object'
    ? cloneStack({ id: String((offhandRaw as Record<string, unknown>).id), count: Number((offhandRaw as Record<string, unknown>).count) })
    : null;
  const selected = typeof record.selected === 'number' && Number.isFinite(record.selected)
    ? Math.max(0, Math.min(8, Math.floor(record.selected)))
    : 0;
  return { main, armor, offhand, selected };
}

export class InventoryStore {
  private data: InventoryFile = {
    main: starterMain.map(cloneStack),
    armor: [null, null, null, null],
    offhand: null,
    selected: 0,
  };
  private version = 1;

  constructor(private readonly file: string, private readonly onChange?: (snapshot: InventorySnapshot) => void) {}

  async restore(): Promise<void> {
    try {
      const raw = await readFile(this.file, 'utf8');
      this.data = normalize(JSON.parse(raw));
    } catch {
      this.data = normalize(null);
    }
    this.version += 1;
    this.onChange?.(this.snapshot());
  }

  snapshot(): InventorySnapshot {
    return {
      main: this.data.main.map(cloneStack),
      armor: this.data.armor.map(cloneStack),
      offhand: cloneStack(this.data.offhand),
      selected: this.data.selected,
      version: this.version,
    };
  }

  equipment(): EquipmentSnapshot {
    return {
      mainHand: cloneStack(this.data.main[this.data.selected] ?? null),
      offhand: cloneStack(this.data.offhand),
      armor: this.data.armor.map(cloneStack),
      selected: this.data.selected,
    };
  }

  armorSummary(): { points: number; toughness: number } {
    let points = 0;
    let toughness = 0;
    for (const stack of this.data.armor) {
      const def = stack ? ITEM_CATALOG[stack.id] : undefined;
      if (def?.armor) {
        points += def.armor.points;
        toughness += def.armor.toughness;
      }
    }
    return { points, toughness };
  }

  selectedStack(): ItemStack | null {
    return cloneStack(this.data.main[this.data.selected] ?? null);
  }

  findItem(id: string): Array<{ area: InventoryArea; index: number; stack: ItemStack }> {
    const found: Array<{ area: InventoryArea; index: number; stack: ItemStack }> = [];
    this.data.main.forEach((stack, index) => { if (stack?.id === id) found.push({ area: 'main', index, stack: { ...stack } }); });
    this.data.armor.forEach((stack, index) => { if (stack?.id === id) found.push({ area: 'armor', index, stack: { ...stack } }); });
    if (this.data.offhand?.id === id) found.push({ area: 'offhand', index: 0, stack: { ...this.data.offhand } });
    return found;
  }

  take(ref: SlotRef): { stack: ItemStack | null; snapshot: InventorySnapshot } {
    this.assertRef(ref);
    let stack: ItemStack | null = null;
    if (ref.area === 'main') {
      stack = cloneStack(this.data.main[ref.index] ?? null);
      this.data.main[ref.index] = null;
    } else if (ref.area === 'armor') {
      stack = cloneStack(this.data.armor[ref.index] ?? null);
      this.data.armor[ref.index] = null;
    } else {
      stack = cloneStack(this.data.offhand);
      this.data.offhand = null;
    }
    if (stack) this.changed();
    return { stack, snapshot: this.snapshot() };
  }

  put(ref: SlotRef, stack: ItemStack): { remaining: ItemStack | null; snapshot: InventorySnapshot } {
    this.assertRef(ref);
    const incoming = cloneStack(stack);
    if (!incoming) throw new TypeError('Invalid item stack');
    if (ref.area === 'armor') {
      const def = ITEM_CATALOG[incoming.id];
      const required = ['head', 'chest', 'legs', 'feet'][ref.index];
      if (!def?.armor || def.armor.slot !== required) throw new TypeError('Item cannot be equipped in that armor slot');
    }
    const holder = ref.area === 'main' ? this.data.main : ref.area === 'armor' ? this.data.armor : null;
    const current = ref.area === 'offhand' ? this.data.offhand : holder?.[ref.index] ?? null;
    if (!current) {
      const placed = { ...incoming };
      if (ref.area === 'offhand') this.data.offhand = placed;
      else if (holder) holder[ref.index] = placed;
      this.changed();
      return { remaining: null, snapshot: this.snapshot() };
    }
    if (current.id === incoming.id) {
      const max = maxStackFor(incoming.id);
      const room = Math.max(0, max - current.count);
      const moved = Math.min(room, incoming.count);
      current.count += moved;
      const remaining = incoming.count - moved;
      if (moved > 0) this.changed(); else this.onChange?.(this.snapshot());
      return { remaining: remaining > 0 ? { id: incoming.id, count: remaining } : null, snapshot: this.snapshot() };
    }
    // 不同物品：把这一格原来的物品交给光标，实现原版 GUI 的交换。
    const replaced = cloneStack(current);
    if (ref.area === 'offhand') this.data.offhand = { ...incoming };
    else if (holder) holder[ref.index] = { ...incoming };
    this.changed();
    return { remaining: replaced, snapshot: this.snapshot() };
  }

  /** Shift 快速转移：快捷栏/背包之间互转。 */
  quickMove(ref: SlotRef): InventorySnapshot {
    this.assertRef(ref);
    if (ref.area !== 'main') return this.snapshot();
    const stack = cloneStack(this.data.main[ref.index] ?? null);
    if (!stack) return this.snapshot();
    const fromHotbar = ref.index < 9;
    const rangeStart = fromHotbar ? 9 : 0;
    const rangeEnd = fromHotbar ? 36 : 9;
    this.data.main[ref.index] = null;
    let remaining = stack.count;
    for (let index = rangeStart; index < rangeEnd && remaining > 0; index += 1) {
      const current = this.data.main[index];
      if (current?.id !== stack.id) continue;
      const room = maxStackFor(stack.id) - current.count;
      const moved = Math.min(room, remaining);
      current.count += moved;
      remaining -= moved;
    }
    for (let index = rangeStart; index < rangeEnd && remaining > 0; index += 1) {
      if (this.data.main[index]) continue;
      const count = Math.min(maxStackFor(stack.id), remaining);
      this.data.main[index] = { id: stack.id, count };
      remaining -= count;
    }
    if (remaining > 0) this.data.main[ref.index] = { id: stack.id, count: remaining };
    this.changed();
    return this.snapshot();
  }

  select(index: number): InventorySnapshot {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 8) throw new TypeError('Invalid hotbar index');
    this.data.selected = index;
    this.changed();
    return this.snapshot();
  }

  creativeGive(id: string, count = 1): InventorySnapshot {
    const def = ITEM_CATALOG[id];
    if (!def) throw new TypeError('Unknown creative item');
    const amount = Math.max(1, Math.min(maxStackFor(id), Math.floor(count)));
    // 优先堆叠到同类，其次放当前快捷栏，最后找空位。
    const selected = this.data.main[this.data.selected];
    if (selected?.id === id && selected.count < maxStackFor(id)) {
      selected.count = Math.min(maxStackFor(id), selected.count + amount);
      this.changed();
      return this.snapshot();
    }
    for (let index = 0; index < MAIN_SIZE; index += 1) {
      const stack = this.data.main[index];
      if (stack?.id === id && stack.count < maxStackFor(id)) {
        stack.count = Math.min(maxStackFor(id), stack.count + amount);
        this.changed();
        return this.snapshot();
      }
    }
    let target = this.data.main.findIndex((stack) => !stack);
    if (target < 0) target = this.data.selected;
    this.data.main[target] = { id, count: amount };
    if (target < 9) this.data.selected = target;
    this.changed();
    return this.snapshot();
  }

  consumeSlot(ref: SlotRef, count = 1): { ok: boolean; snapshot: InventorySnapshot } {
    this.assertRef(ref);
    const holder = ref.area === 'main' ? this.data.main : ref.area === 'armor' ? this.data.armor : null;
    const stack = ref.area === 'offhand' ? this.data.offhand : holder?.[ref.index] ?? null;
    if (!stack || stack.count < count) return { ok: false, snapshot: this.snapshot() };
    stack.count -= count;
    if (stack.count <= 0) {
      if (ref.area === 'offhand') this.data.offhand = null;
      else if (holder) holder[ref.index] = null;
    }
    this.changed();
    return { ok: true, snapshot: this.snapshot() };
  }

  consumeOne(id: string): boolean {
    return this.consumeById(id, 1) > 0;
  }

  /** 一次扣掉若干同种物品（跨格子、含副手/装备槽），返回真正扣掉的数量。 */
  consumeById(id: string, count = 1): number {
    let remaining = Math.max(0, Math.floor(count));
    let consumed = 0;
    for (let index = 0; index < this.data.main.length && remaining > 0; index += 1) {
      const stack = this.data.main[index];
      if (stack?.id !== id) continue;
      const take = Math.min(stack.count, remaining);
      stack.count -= take;
      remaining -= take;
      consumed += take;
      if (stack.count <= 0) this.data.main[index] = null;
    }
    if (remaining > 0 && this.data.offhand?.id === id) {
      const take = Math.min(this.data.offhand.count, remaining);
      this.data.offhand.count -= take;
      remaining -= take;
      consumed += take;
      if (this.data.offhand.count <= 0) this.data.offhand = null;
    }
    for (let index = 0; index < this.data.armor.length && remaining > 0; index += 1) {
      const stack = this.data.armor[index];
      if (stack?.id !== id) continue;
      const take = Math.min(stack.count, remaining);
      stack.count -= take;
      remaining -= take;
      consumed += take;
      if (stack.count <= 0) this.data.armor[index] = null;
    }
    if (consumed > 0) this.changed();
    return consumed;
  }

  add(id: string, count = 1, preferredIndex?: number): number {
    if (!ITEM_CATALOG[id]) return count;
    let remaining = Math.max(0, Math.floor(count));
    if (preferredIndex !== undefined) {
      const index = Math.max(0, Math.min(MAIN_SIZE - 1, preferredIndex));
      const current = this.data.main[index];
      if (!current) {
        const placed = Math.min(maxStackFor(id), remaining);
        this.data.main[index] = { id, count: placed };
        remaining -= placed;
      } else if (current.id === id && current.count < maxStackFor(id)) {
        const placed = Math.min(maxStackFor(id) - current.count, remaining);
        current.count += placed;
        remaining -= placed;
      }
    }
    for (let index = 0; index < MAIN_SIZE && remaining > 0; index += 1) {
      const stack = this.data.main[index];
      if (stack?.id !== id || stack.count >= maxStackFor(id)) continue;
      const placed = Math.min(maxStackFor(id) - stack.count, remaining);
      stack.count += placed;
      remaining -= placed;
    }
    for (let index = 0; index < MAIN_SIZE && remaining > 0; index += 1) {
      if (this.data.main[index]) continue;
      const placed = Math.min(maxStackFor(id), remaining);
      this.data.main[index] = { id, count: placed };
      remaining -= placed;
    }
    if (remaining !== count) this.changed();
    return remaining;
  }

  removeStack(ref: SlotRef): ItemStack | null {
    return this.take(ref).stack;
  }

  /** 销毁指定格里的物品；和丢出不同，物品不会出现在桌面世界层，也不能捡回。 */
  destroy(ref: SlotRef, count = 1): { destroyed: number; stack: ItemStack | null; snapshot: InventorySnapshot } {
    this.assertRef(ref);
    const requested = Number.isFinite(count) ? Math.max(1, Math.min(64, Math.floor(count))) : 1;
    const holder = ref.area === 'main' ? this.data.main : ref.area === 'armor' ? this.data.armor : null;
    const current = ref.area === 'offhand' ? this.data.offhand : holder?.[ref.index] ?? null;
    if (!current) return { destroyed: 0, stack: null, snapshot: this.snapshot() };
    const amount = Math.min(requested, current.count);
    const stack = { id: current.id, count: amount };
    current.count -= amount;
    if (current.count <= 0) {
      if (ref.area === 'offhand') this.data.offhand = null;
      else if (holder) holder[ref.index] = null;
    }
    this.changed();
    return { destroyed: amount, stack, snapshot: this.snapshot() };
  }

  /** 从指定格取出一组物品用于丢到桌面；返回实际取出的数量和最新背包。 */
  drop(ref: SlotRef, count = 1): { stack: ItemStack | null; snapshot: InventorySnapshot } {
    this.assertRef(ref);
    const requested = Number.isFinite(count) ? Math.max(1, Math.min(64, Math.floor(count))) : 1;
    const holder = ref.area === 'main' ? this.data.main : ref.area === 'armor' ? this.data.armor : null;
    const current = ref.area === 'offhand' ? this.data.offhand : holder?.[ref.index] ?? null;
    if (!current) return { stack: null, snapshot: this.snapshot() };
    const amount = Math.min(requested, current.count);
    current.count -= amount;
    if (current.count <= 0) {
      if (ref.area === 'offhand') this.data.offhand = null;
      else if (holder) holder[ref.index] = null;
    }
    this.changed();
    return { stack: { id: current.id, count: amount }, snapshot: this.snapshot() };
  }

  repair(): void {
    for (let index = 0; index < MAIN_SIZE; index += 1) this.data.main[index] = cloneStack(this.data.main[index]);
    for (let index = 0; index < ARMOR_SIZE; index += 1) this.data.armor[index] = cloneStack(this.data.armor[index]);
    this.data.offhand = cloneStack(this.data.offhand);
  }

  private assertRef(ref: SlotRef): void {
    if (!ref || (ref.area !== 'main' && ref.area !== 'armor' && ref.area !== 'offhand')) throw new TypeError('Invalid inventory area');
    if (typeof ref.index !== 'number' || !Number.isInteger(ref.index)) throw new TypeError('Invalid inventory index');
    if (ref.area === 'main' && (ref.index < 0 || ref.index >= MAIN_SIZE)) throw new TypeError('Invalid main slot');
    if (ref.area === 'armor' && (ref.index < 0 || ref.index >= ARMOR_SIZE)) throw new TypeError('Invalid armor slot');
    if (ref.area === 'offhand' && ref.index !== 0) throw new TypeError('Invalid offhand slot');
  }

  private changed(): void {
    this.version += 1;
    void this.persist();
    this.onChange?.(this.snapshot());
  }

  private async persist(): Promise<void> {
    const payload = JSON.stringify(this.data, null, 2);
    const temporary = `${this.file}.tmp`;
    try {
      await writeFile(temporary, payload, 'utf8');
      await rename(temporary, this.file);
    } catch {
      await writeFile(this.file, payload, 'utf8').catch(() => {});
    }
  }
}

export function inventoryFilePath(base: string): string { return path.join(base, 'inventory.json'); }
