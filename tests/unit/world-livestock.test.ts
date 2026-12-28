// 创造背包扩充 / 原版分类 / 家畜养殖 / 黑曜石框点燃下界传送门。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { WorldEngine } from '../../src/main/world';
import {
  BLOCK_BY_ID, BLOCK_DEFS, CREATIVE_CATEGORIES, ITEM_CATALOG, LIVESTOCK_SPECIES, PET_SPECIES_LABELS,
} from '../../src/shared/mc-catalog';
import { PET_GEOMETRY } from '../../src/shared/pet-geo';
import { MC_BLOCK_ICON_DATA } from '../../src/shared/mc-block-icons';
import { LIVESTOCK_BREED_FOODS, LIVESTOCK_BABY_GROW_MS, petMaxHealth } from '../../src/shared/pet-stats';

const bounds = { x: 0, y: 0, width: 1920, height: 1080 };

async function tempWorld(): Promise<{ engine: WorldEngine; dir: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-world-'));
  return { engine: new WorldEngine(path.join(dir, 'world.json'), bounds), dir };
}

test('创造背包按原版 10 个分类，旧分类名不再出现', () => {
  assert.deepEqual(CREATIVE_CATEGORIES.map((entry) => entry.name), [
    '建筑方块', '彩色方块', '自然方块', '功能方块', '红石方块', '工具与实用物品', '战斗用品', '食物与饮品', '原材料', '生成蛋',
  ]);
  const valid = new Set(CREATIVE_CATEGORIES.map((entry) => entry.id));
  for (const block of BLOCK_DEFS) {
    assert.ok(valid.has(block.category), `${block.id} 分类非法: ${block.category}`);
    assert.notEqual(block.category, 'decoration' as string);
  }
  for (const item of Object.values(ITEM_CATALOG)) {
    assert.ok(valid.has(item.category), `${item.id} 分类非法: ${item.category}`);
  }
});

test('新增方块与四种家畜生成蛋齐全，贴图指向原版路径', () => {
  for (const id of ['orange_wool', 'red_stained_glass', 'blue_terracotta', 'andesite', 'diorite', 'granite']) {
    const def = BLOCK_BY_ID[id];
    assert.ok(def, id);
    assert.ok(def!.side.includes(`block/${id}`), `${id} 贴图: ${def!.side}`);
  }
  assert.equal(BLOCK_BY_ID.orange_wool?.category, 'colored');
  assert.equal(BLOCK_BY_ID.andesite?.category, 'nature');
  assert.equal(BLOCK_BY_ID.terracotta?.category, 'colored');
  assert.equal(BLOCK_BY_ID.nether_portal?.portal, true);
  assert.equal(BLOCK_BY_ID.nether_portal?.hiddenFromCreative, true);
  for (const id of ['spruce_stairs', 'birch_slab', 'crimson_fence', 'bamboo_fence']) {
    assert.ok(BLOCK_BY_ID[id], id);
  }
  for (const species of LIVESTOCK_SPECIES) {
    const egg = ITEM_CATALOG[`${species}_spawn_egg`];
    assert.ok(egg, species);
    assert.equal(egg!.category, 'spawn_eggs');
    assert.equal(egg!.spawnEgg, species);
    assert.equal(PET_SPECIES_LABELS[species].length > 0, true);
    assert.ok(PET_GEOMETRY[species], `${species} 模型`);
  }
});

test('家畜只能吃对应饲料，喂两只进入心动期后同排生幼崽，幼崽不能繁殖', async () => {
  const { engine, dir } = await tempWorld();
  try {
    const cow = engine.spawnPet('cow', { col: 2, row: 2 });
    const cow2 = engine.spawnPet('cow', { col: 4, row: 2 });
    assert.ok(cow && cow2);
    engine.setPetBounds(bounds);
    assert.equal(cow!.pet?.tame, false);
    assert.equal(cow!.pet?.health, petMaxHealth('cow'));

    const wrong = engine.feedPet(cow!.id, 'cod');
    assert.deepEqual(wrong, { tamed: false, ate: false, used: 0 });
    assert.equal(engine.feedPet(cow!.id, 'wheat')?.love, true);
    assert.equal(engine.feedPet(cow2!.id, 'wheat')?.love, true);
    assert.ok(engine.publicObjectById(cow!.id)?.pet?.inLoveUntil);

    engine.tick(Date.now());
    const babies = engine.snapshot().objects.filter((object) => object.kind === 'pet' && object.pet?.species === 'cow' && object.pet.baby);
    assert.equal(babies.length, 1, '应生成一只牛幼崽');
    const baby = babies[0]!;
    assert.ok((baby.pet!.growAt ?? 0) > Date.now() + LIVESTOCK_BABY_GROW_MS - 5_000);
    assert.deepEqual(engine.feedPet(baby.id, 'wheat'), { tamed: false, ate: false, used: 0, love: false, baby: true });

    // 鸡只吃种子类，不吃胡萝卜；猪吃胡萝卜/马铃薯/甜菜根。
    const chicken = engine.spawnPet('chicken', { col: 6, row: 3 });
    assert.ok(chicken);
    assert.equal(engine.feedPet(chicken!.id, 'carrot')?.ate, false);
    assert.equal(engine.feedPet(chicken!.id, 'wheat_seeds')?.ate, true);
    assert.ok(LIVESTOCK_BREED_FOODS.chicken.includes('melon_seeds'));
    const pig = engine.spawnPet('pig', { col: 7, row: 4 });
    assert.ok(pig);
    assert.equal(engine.feedPet(pig!.id, 'carrot')?.ate, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('家畜不能收回背包，栅栏会占格挡住动物', async () => {
  const { engine, dir } = await tempWorld();
  try {
    const pig = engine.spawnPet('pig', { col: 2, row: 3 });
    assert.ok(pig);
    assert.equal(engine.storePet(pig!.id).ok, false);
    const fence = engine.placeBlockAtCell(bounds, 'oak_fence', { col: 3, row: 3 });
    assert.ok(fence);
    assert.equal(engine.canStandAtCell({ col: 3, row: 3 }), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('黑曜石框用打火石点燃生成传送门，拆掉任一块黑曜石自动熄灭', async () => {
  const { engine, dir } = await tempWorld();
  try {
    // 4×5 黑曜石外框：列 1..4，行 0..4；内腔列 2..3，行 1..3（2×3 共 6 格传送门）。
    const frameCells: Array<{ col: number; row: number }> = [];
    for (let col = 1; col <= 4; col += 1) {
      frameCells.push({ col, row: 0 }, { col, row: 4 });
    }
    for (let row = 1; row <= 3; row += 1) {
      frameCells.push({ col: 1, row }, { col: 4, row });
    }
    const frameIds: string[] = [];
    for (const cell of frameCells) {
      const placed = engine.placeBlockAtCell(bounds, 'obsidian', cell);
      assert.ok(placed, `放置黑曜石失败 ${cell.col},${cell.row}`);
      frameIds.push(placed!.id);
    }
    const ignite = engine.igniteNetherPortal(frameIds[0]!);
    assert.equal(ignite.ok, true, ignite.message);
    assert.equal(ignite.cells, 6);
    const portals = engine.snapshot().objects.filter((object) => object.block === 'nether_portal');
    assert.equal(portals.length, 6);

    const first = portals[0]!;
    assert.equal(engine.mineById(first.id, 'pickaxe'), undefined);
    assert.ok(engine.publicObjectById(first.id), '传送门方块不可挖取');
    assert.equal(engine.deleteById(first.id), undefined, '传送门方块不可删除');

    // 再点一次已点燃的框：不重复生成，返回「已点燃」。
    const again = engine.igniteNetherPortal(frameIds[0]!);
    assert.equal(again.ok, true);
    assert.equal(again.cells, 0);
    assert.equal(engine.snapshot().objects.filter((object) => object.block === 'nether_portal').length, 6);

    // 拆掉边上一块黑曜石 → 传送门全灭。
    assert.ok(engine.deleteById(frameIds[1]!));
    assert.equal(engine.snapshot().objects.filter((object) => object.block === 'nether_portal').length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('框架不完整时无法点燃传送门', async () => {
  const { engine, dir } = await tempWorld();
  try {
    const placed = engine.placeBlockAtCell(bounds, 'obsidian', { col: 2, row: 4 });
    assert.ok(placed);
    const result = engine.igniteNetherPortal(placed!.id);
    assert.equal(result.ok, false);
    assert.equal(engine.snapshot().objects.filter((object) => object.block === 'nether_portal').length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('创造背包全部可放置方块统一使用 128×128 原版等轴测 3D 图标', () => {
  const vanillaSprites = new Set(['brewing_stand', 'campfire']);
  let count = 0;
  for (const block of BLOCK_DEFS) {
    if (block.hiddenFromCreative) continue;
    if (block.shape === 'door' || vanillaSprites.has(block.id)) {
      assert.equal(MC_BLOCK_ICON_DATA[block.id], undefined, `${block.id} 应保留原版 2D 物品贴图`);
      continue;
    }
    const uri = MC_BLOCK_ICON_DATA[block.id];
    assert.ok(uri?.startsWith('data:image/png;base64,'), `${block.id} 缺少 3D 图标`);
    if (!uri) throw new Error(`${block.id} 缺少 3D 图标`);
    const base64 = uri.slice('data:image/png;base64,'.length);
    assert.ok(/^[A-Za-z0-9+/]+=*$/.test(base64), `${block.id} 图标数据应为 base64`);
    const png = Buffer.from(base64, 'base64');
    assert.equal(png.readUInt32BE(16), 128, `${block.id} 图标宽度应为 128`);
    assert.equal(png.readUInt32BE(20), 128, `${block.id} 图标高度应为 128`);
    count += 1;
  }
  assert.equal(count, 202);
  assert.ok(MC_BLOCK_ICON_DATA.tnt?.startsWith('data:image/png;base64,'), 'TNT 应使用 3D 方块图标');
  assert.equal(Object.keys(MC_BLOCK_ICON_DATA).length, 203);
});

test('全部栅栏统一归入建筑方块分类', () => {
  const fences = BLOCK_DEFS.filter((block) => block.shape === 'fence');
  assert.equal(fences.length, 9);
  for (const fence of fences) {
    assert.equal(fence.category, 'building', `${fence.id} 应归建筑方块`);
    assert.equal(ITEM_CATALOG[fence.id]?.category, 'building', `${fence.id} 的物品分类应同步`);
  }
  assert.equal(ITEM_CATALOG.oak_fence?.category, 'building');
  assert.equal(ITEM_CATALOG.warped_fence?.category, 'building');
});