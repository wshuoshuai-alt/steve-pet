import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

const OUT = 'C:/temp/expansion-check';
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface AppWindows {
  pet: import('playwright').Page;
  dashboard: import('playwright').Page;
  world: import('playwright').Page;
}

async function putItem(windows: AppWindows, id: string, count = 4): Promise<void> {
  await windows.dashboard.evaluate(async ({ id, count }) => {
    await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id, count });
    await window.petAPI!.inventory.select(0);
  }, { id, count });
}

async function placeBlock(windows: AppWindows, id: string, col: number, row: number, label: string): Promise<string | undefined> {
  await putItem(windows, id, 4);
  const result = await windows.world.evaluate(({ id, col, row }) => window.petAPI!.world.placeBlock(id, { col, row }), { id, col, row });
  console.log(label, JSON.stringify(result));
  if (!result.ok) return undefined;
  const snapshot = await windows.world.evaluate(() => window.petAPI!.world.get());
  return snapshot.objects.find((object) => object.kind === 'block'
    && object.block === id
    && Math.round((object.x - snapshot.originX) / snapshot.cell) === col
    && Math.round((object.y - snapshot.originY) / snapshot.cell) === row)?.id;
}

async function spawnEntity(windows: AppWindows, species: 'wolf' | 'cat'): Promise<void> {
  const result = await windows.world.evaluate((spawn) => window.petAPI!.world.spawnEntity(spawn), species);
  console.log(`spawn ${species}`, JSON.stringify(result));
}

async function hideBubble(windows: AppWindows): Promise<void> {
  await windows.pet.evaluate(() => {
    const bubble = document.getElementById('feedback-bubble');
    if (bubble) bubble.style.display = 'none';
  });
}

async function tame(windows: AppWindows, id: string, food: string, species: string): Promise<void> {
  for (let index = 0; index < 16; index += 1) {
    await putItem(windows, food, 8);
    const result = await windows.world.evaluate(({ id, food }) => window.petAPI!.world.feedEntity(id, food), { id, food });
    console.log(`feed ${species}`, index, JSON.stringify(result));
    // 提示语里“还没被驯服”也含“被驯服”三个字，不能只做 includes('被驯服')。
    if (result.ok && !result.message.includes('还没') && result.message.includes('被驯服')) break;
    await wait(80);
  }
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-expansion-'));
  const application = await launchPackaged(userData);
  try {
    const windows = (await waitForWindows(application)) as unknown as AppWindows;
    await windows.dashboard.evaluate(() => { (window as unknown as { __name?: (fn: unknown) => unknown }).__name = (fn) => fn; });
    await windows.world.evaluate(() => { (window as unknown as { __name?: (fn: unknown) => unknown }).__name = (fn) => fn; });
    await windows.pet.evaluate(() => { (window as unknown as { __name?: (fn: unknown) => unknown }).__name = (fn) => fn; });
    await wait(800);
    await hideBubble(windows);

    let snapshot = await windows.dashboard.evaluate(() => window.petAPI!.world.get());
    const center = { col: snapshot.selection?.centerCol ?? 20, row: snapshot.selection?.centerRow ?? 18 };
    console.log('center', JSON.stringify(center), 'selection', JSON.stringify(snapshot.selection));

    // 清空背包，避免上一轮设置干扰。
    await windows.dashboard.evaluate(async () => {
      const inventory = await window.petAPI!.inventory.get();
      for (let index = 0; index < inventory.main.length; index += 1) {
        if (inventory.main[index]) await window.petAPI!.inventory.destroySlot({ area: 'main', index }, inventory.main[index]!.count);
      }
    });

    // 上排：建筑形状方块与四个工作方块，验证 9×5 范围上边沿。
    const top = center.row - 2;
    await placeBlock(windows, 'oak_stairs', center.col - 4, top, 'stairs');
    await placeBlock(windows, 'oak_slab', center.col - 3, top, 'slab');
    await placeBlock(windows, 'oak_fence', center.col - 2, top, 'fence-a');
    await placeBlock(windows, 'oak_fence', center.col - 1, top, 'fence-b');
    await placeBlock(windows, 'oak_door', center.col, top, 'door');
    await placeBlock(windows, 'crafting_table', center.col + 1, top, 'crafting');
    await placeBlock(windows, 'furnace', center.col + 2, top, 'furnace');
    await placeBlock(windows, 'anvil', center.col + 3, top, 'anvil');
    await placeBlock(windows, 'enchanting_table', center.col + 4, top, 'enchanting');

    // 下排：8 个工作方块；史蒂夫脚下中心，距离 2 格，全部可触发“使用”。
    const workBlocks = [
      'crafting_table', 'furnace', 'anvil', 'enchanting_table',
      'bookshelf', 'brewing_stand', 'loom', 'campfire',
    ];
    const workRow = center.row + 2;
    for (let index = 0; index < workBlocks.length; index += 1) {
      const block = workBlocks[index]!;
      await placeBlock(windows, block, center.col - 4 + index, workRow, `work-${block}`);
    }

    // 中间行：四块耕地、一桶水，再逐块开垦与播种。
    const cropSeeds = ['wheat_seeds', 'carrot', 'potato', 'beetroot_seeds'];
    const cropBlocks = ['dirt', 'dirt', 'dirt', 'dirt'];
    const dirtIds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const id = await placeBlock(windows, cropBlocks[index]!, center.col - 4 + index, center.row, `dirt-${index}`);
      if (id) dirtIds.push(id);
    }
    await putItem(windows, 'water_bucket', 1);
    console.log('water', JSON.stringify(await windows.dashboard.evaluate(() => window.petAPI!.actions.useBucket('water'))));

    // 必须先选中锄头再开垦。上一轮脚本倒完水就丢了锄头，导致所有农耕步骤连续失败。
    await putItem(windows, 'wooden_hoe', 1);
    for (const id of dirtIds) {
      console.log('hoe', JSON.stringify(await windows.world.evaluate((target) => window.petAPI!.world.hoe(target), id)));
    }
    for (let index = 0; index < dirtIds.length; index += 1) {
      const seed = cropSeeds[index]!;
      await putItem(windows, seed, 8);
      console.log('plant', seed, JSON.stringify(await windows.world.evaluate(({ id, seed }) => window.petAPI!.world.plant(id, seed), { id: dirtIds[index]!, seed })));
    }

    await spawnEntity(windows, 'wolf');
    await spawnEntity(windows, 'cat');
    await wait(900);

    snapshot = await windows.world.evaluate(() => window.petAPI!.world.get());
    const pets = snapshot.objects.filter((object) => object.kind === 'entity');
    for (const pet of pets) {
      const target = { col: pet.entity?.species === 'wolf' ? center.col - 2 : center.col + 2, row: center.row - 1 };
      console.log('move pet', JSON.stringify(await windows.world.evaluate(({ id, target }) => window.petAPI!.world.moveObject(id, target), { id: pet.id, target })));
    }
    await wait(500);

    const full = path.join(OUT, 'world-full.png');
    await windows.world.screenshot({ path: full });
    const viewport = await windows.world.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    const meta = await sharp(full).metadata();
    const scaleX = (meta.width ?? viewport.w) / viewport.w;
    const scaleY = (meta.height ?? viewport.h) / viewport.h;
    const cell = snapshot.cell;
    // 只裁 9×5 放置范围，不再用拍脑袋的 11×5 像素坐标；截图有 1.5 倍 DPR，必须按实际图像缩放。
    const padding = 8;
    const left = Math.max(0, Math.round((snapshot.originX + (center.col - 4) * cell - padding) * scaleX));
    const topPx = Math.max(0, Math.round((snapshot.originY + (center.row - 2) * cell - padding) * scaleY));
    const width = Math.min((meta.width ?? 0) - left, Math.round((9 * cell + padding * 2) * scaleX));
    const height = Math.min((meta.height ?? 0) - topPx, Math.round((5 * cell + padding * 2) * scaleY));
    await sharp(full).extract({ left, top: topPx, width, height }).resize({ width: width * 2, kernel: 'nearest' }).png().toFile(path.join(OUT, 'shapes-crop.png'));

    // 找到全部工作方块，逐一开始工作并抓 4 帧，核对 8 套动作与道具。
    const workSnapshot = await windows.world.evaluate(() => window.petAPI!.world.get());
    const workTargets = workSnapshot.objects.filter((object) => object.kind === 'block'
      && object.block
      && workBlocks.includes(object.block)
      && Math.round((object.y - workSnapshot.originY) / workSnapshot.cell) === workRow);
    console.log('work targets', workTargets.map((object) => object.block).join(','));
    for (const target of workTargets) {
      const started = await windows.world.evaluate((id) => window.petAPI!.world.work(id), target.id);
      console.log(`work ${target.block}`, JSON.stringify(started));
      if (!started.ok) continue;
      await hideBubble(windows);
      for (let index = 0; index < 4; index += 1) {
        await wait(240);
        await windows.pet.screenshot({ path: path.join(OUT, `work-${target.block}-${index}.png`) });
      }
      console.log('stop', JSON.stringify(await windows.world.evaluate(() => window.petAPI!.world.stopWork())));
      await wait(180);
    }

    // 狼和猫各喂到驯服，再坐下，截图核对原版几何、项圈与坐姿。
    const wolf = workSnapshot.objects.find((object) => object.kind === 'entity' && object.entity?.species === 'wolf');
    const cat = workSnapshot.objects.find((object) => object.kind === 'entity' && object.entity?.species === 'cat');
    if (wolf) await tame(windows, wolf.id, 'bone', 'wolf');
    if (cat) await tame(windows, cat.id, 'cod', 'cat');
    await wait(450);
    await windows.world.screenshot({ path: path.join(OUT, 'world-tamed.png') });
    if (wolf) await windows.world.evaluate((id) => window.petAPI!.world.sitEntity(id, true), wolf.id);
    if (cat) await windows.world.evaluate((id) => window.petAPI!.world.sitEntity(id, true), cat.id);
    await wait(450);
    await windows.world.screenshot({ path: path.join(OUT, 'world-sitting.png') });

    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
