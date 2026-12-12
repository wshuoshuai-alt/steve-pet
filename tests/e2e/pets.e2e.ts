import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows, type PackagedApplication } from './helpers';
import { PET_AI } from '../../src/main/pet-ai';

const shots = path.resolve('qa/pet-shots');
let app: PackagedApplication | undefined;
let userData = '';

async function main(): Promise<void> {
  userData = await mkdtemp(path.join(os.tmpdir(), 'stevepet-pets-e2e-'));
  await mkdir(shots, { recursive: true });
  app = await launchPackaged(userData);
  const windows = await waitForWindows(app);

  // 生成狼和猫：验证宠物对象进入世界快照。
  // 走真实入口：创造面板拿生成蛋 → 放快捷栏 → 在史蒂夫附近放置。
  await windows.dashboard.evaluate(async () => {
    await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'wolf_spawn_egg', count: 1 });
    await window.petAPI!.inventory.put({ area: 'main', index: 1 }, { id: 'cat_spawn_egg', count: 1 });
  });
  const spawned = await windows.world.evaluate(async () => {
    const wolf = await window.petAPI!.world.placeBlock('wolf_spawn_egg', { col: 11, row: 9 });
    const cat = await window.petAPI!.world.placeBlock('cat_spawn_egg', { col: 13, row: 9 });
    const snapshot = await window.petAPI!.world.get();
    return { wolf, cat, pets: snapshot.objects.filter((item) => item.kind === 'pet') };
  });
  assert.equal(spawned.wolf.ok, true, spawned.wolf.message);
  assert.equal(spawned.cat.ok, true, spawned.cat.message);
  assert.equal(spawned.pets.length, 2, '应生成两只宠物');
  assert.deepEqual(spawned.pets.map((p) => p.pet?.species).sort(), ['cat', 'wolf']);
  assert.equal(spawned.pets[0]?.pet?.tame, false, '新生成宠物应为野生');
  console.log('PET_SPAWN_PASS');

  await windows.world.waitForTimeout?.(500).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 800));
  await windows.world.screenshot({ path: path.join(shots, '01-野生-斜视.png') });
  // 近景：裁两只宠物所在区域（生成在 col11/14, row7，屏幕上约 x=700..920, y=430..530）。
  const petRect = await windows.world.evaluate(async () => {
    const s = await window.petAPI!.world.get();
    const pets = s.objects.filter((o) => o.kind === 'pet');
    if (!pets.length) return undefined;
    const minX = Math.min(...pets.map((p) => p.x)) - 60;
    const maxX = Math.max(...pets.map((p) => p.x)) + 100;
    return { x: Math.max(0, minX), y: Math.max(0, Math.min(...pets.map((p) => p.y)) - 40), width: maxX - Math.max(0, minX), height: 130 };
  });
  if (petRect) await windows.world.screenshot({ path: path.join(shots, '01-野生-近景.png'), clip: petRect });

  // 驯服：注入骨头/鳕鱼后通过 API 喂食，直到成功（1/3 概率，最多重试）。
  const tamed = await windows.world.evaluate(async () => {
    const world = await window.petAPI!.world.get();
    const wolf = world.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'wolf');
    const cat = world.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'cat');
    if (!wolf || !cat) return { wolf: false, cat: false };
    let wolfTame = false;
    let catTame = false;
    for (let i = 0; i < 12 && !wolfTame; i += 1) {
      const result = await window.petAPI!.world.feedPet(wolf.id, 'bone');
      if (result.ok && result.message.includes('驯服')) wolfTame = true;
    }
    for (let i = 0; i < 12 && !catTame; i += 1) {
      const result = await window.petAPI!.world.feedPet(cat.id, 'cod');
      if (result.ok && result.message.includes('驯服')) catTame = true;
    }
    const after = await window.petAPI!.world.get();
    return {
      wolf: wolfTame,
      cat: catTame,
      states: after.objects.filter((item) => item.kind === 'pet').map((p) => p.pet),
    };
  });
  assert.equal(tamed.wolf, true, '狼应能被骨头驯服');
  assert.equal(tamed.cat, true, '猫应能被鳕鱼驯服');
  console.log('PET_TAME_PASS');

  // 二期互动：喂食 / 摸头 / 抱起 / 放下。双端都要验：世界状态 + pet 窗口史蒂夫动作。
  await windows.dashboard.evaluate(async () => {
    await window.petAPI!.inventory.give('beef', 3);
    await window.petAPI!.inventory.give('cod', 3);
  });
  const visual = () => windows.pet.evaluate(() =>
    document.getElementById('pet-container')?.dataset.visual ?? '');
  const interaction = async (id: string) => {
    const snapshot = await windows.world.evaluate(async () => window.petAPI!.world.get());
    return snapshot.objects.find((item) => item.id === id)?.pet?.interaction;
  };
  const beefCount = () => windows.dashboard.evaluate(async () =>
    (await window.petAPI!.inventory.get()).main
      .filter((stack) => stack?.id === 'beef')
      .reduce((sum, stack) => sum + stack!.count, 0));
  const beefBefore = await beefCount();
  const interact = await windows.world.evaluate(async () => {
    const world = await window.petAPI!.world.get();
    const wolf = world.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'wolf')!;
    const cat = world.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'cat')!;
    const fed = await window.petAPI!.world.petInteract(wolf.id, 'feed', 'beef');
    const patted = await window.petAPI!.world.petInteract(cat.id, 'pet');
    const carried = await window.petAPI!.world.petInteract(cat.id, 'carry');
    const blocked = await window.petAPI!.world.petInteract(wolf.id, 'carry');
    return { wolfId: wolf.id, catId: cat.id, fed, patted, carried, blocked };
  });
  const beefAfter = await beefCount();
  // 宠物出生就饥饿满值：刚生成时喂食会被正确拒绝成"已经吃得饱饱的"。
  // 这里只校验两种反馈都不矛盾，真正的"消耗一个食物"放在等到它掉饥饿之后。
  if (interact.fed.ok) {
    assert.equal(beefAfter, beefBefore - 1, '喂食应消耗背包里一个食物');
  } else {
    assert.match(interact.fed.message, /饱/, `喂食失败应说明原因：${interact.fed.message}`);
  }
  assert.equal(interact.patted.ok, true, interact.patted.message);
  assert.equal(interact.carried.ok, true, interact.carried.message);
  assert.equal(interact.blocked.ok, false, '一次只能抱一只宠物');
  assert.equal(await interaction(interact.catId), 'carry', '抱起时世界层应让位给前景层');
  console.log('PET_INTERACT_STATE_PASS', JSON.stringify({ ...interact, beefBefore, beefAfter }));

  await windows.pet.screenshot({ path: path.join(shots, '03-抱起-史蒂夫.png') });
  await new Promise((resolve) => setTimeout(resolve, 1700));
  assert.equal(await visual(), 'carry', '抱持待机应保持 carry 姿态');
  await windows.pet.screenshot({ path: path.join(shots, '03-抱持-史蒂夫.png') });
  const putDown = await windows.world.evaluate(async (id) => window.petAPI!.world.petInteract(id, 'putdown'), interact.catId);
  assert.equal(putDown.ok, true, putDown.message);
  assert.equal(await interaction(interact.catId), undefined, '放下后世界层应恢复宠物');
  await windows.pet.screenshot({ path: path.join(shots, '03-放下-史蒂夫.png') });
  await new Promise((resolve) => setTimeout(resolve, 1400));

  // 喂食必须等它真的掉一点饥饿：宠物出生满饥饿（PET_AI.hungerTickMs 才掉 1 点），
  // 否则"已经吃得饱饱的"会看起来像喂食功能坏了。
  const readHunger = (id: string) => windows.world.evaluate(async (petId) => {
    const snapshot = await window.petAPI!.world.get();
    return snapshot.objects.find((item) => item.id === petId)?.pet?.hunger ?? 0;
  }, id);
  let hunger = await readHunger(interact.wolfId);
  for (let attempt = 0; attempt < 2 && hunger >= 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, PET_AI.hungerTickMs + 5_000));
    hunger = await readHunger(interact.wolfId);
  }
  console.log('PET_HUNGER_BEFORE_FEED', hunger);

  const fedAgain = await windows.world.evaluate(async (id) => window.petAPI!.world.petInteract(id, 'feed', 'beef'), interact.wolfId);
  assert.equal(fedAgain.ok, true, `等饥饿后应能喂食：${fedAgain.message}`);
  assert.equal(await interaction(interact.wolfId), 'feed');
  // 喂食/摸头现在由前景宠物接触解算独占姿态（model.foregroundActive 时不再改 dataset.visual），
  // 所以这里只验世界层状态 + 截图，不再断言 dataset.visual。
  // 动作中帧：key 在 t=0.42 才把食物递到最低点，截图必须错过起手式。
  await new Promise((resolve) => setTimeout(resolve, 650));
  await windows.pet.screenshot({ path: path.join(shots, '03-喂食-史蒂夫.png') });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const patAgain = await windows.world.evaluate(async (id) => window.petAPI!.world.petInteract(id, 'pet'), interact.catId);
  assert.equal(patAgain.ok, true, patAgain.message);
  assert.equal(await interaction(interact.catId), 'pet');
  await new Promise((resolve) => setTimeout(resolve, 560));
  await windows.pet.screenshot({ path: path.join(shots, '03-摸头-史蒂夫.png') });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  console.log('PET_INTERACT_VISUAL_PASS');

  // 坐下：狼和猫都必须进入坐姿，否则截图里会混入站姿宠物，无法验收外观。
  const sat = await windows.world.evaluate(async () => {
    const world = await window.petAPI!.world.get();
    const pets = world.objects.filter((item) => item.kind === 'pet');
    let wolfOk = false; let catOk = false;
    for (const pet of pets) {
      const result = await window.petAPI!.world.sitPet(pet.id, true);
      const after = await window.petAPI!.world.get();
      const sitting = after.objects.find((item) => item.id === pet.id)?.pet?.sitting === true;
      if (pet.pet?.species === 'wolf') wolfOk = result.ok && sitting;
      if (pet.pet?.species === 'cat') catOk = result.ok && sitting;
    }
    return { wolf: wolfOk, cat: catOk };
  });
  assert.equal(sat.wolf, true, '驯服狼应能坐下');
  assert.equal(sat.cat, true, '驯服猫应能坐下');
  // 驯服后两只都会跟随史蒂夫挤到同一格，坐姿截图必须先把它们拉开才能验收。
  // 坐下后宠物不再自主移动，所以这个一次性位移会保持住。
  const spread = await windows.world.evaluate(async () => {
    const s = await window.petAPI!.world.get();
    const wolf = s.objects.find((o) => o.kind === 'pet' && o.pet?.species === 'wolf');
    const cat = s.objects.find((o) => o.kind === 'pet' && o.pet?.species === 'cat');
    if (!wolf || !cat) return false;
    const col = Math.round((wolf.x - s.originX) / s.cell);
    const row = Math.round((wolf.y - s.originY) / s.cell);
    // 把狼往前挪（col-6）：猫已在世界右边界附近，再往后挪会被 clamp 到相邻格。
    const result = await window.petAPI!.world.moveObject(wolf.id, { col: col - 6, row });
    const after = await window.petAPI!.world.get();
    const wolf2 = after.objects.find((o) => o.id === wolf.id)!;
    return { ok: result.ok, before: col,
      after: Math.round((wolf2.x - after.originX) / after.cell), target: col - 6 };
  });
  console.log('PET_SIT_SPREAD', JSON.stringify(spread));
  await new Promise((resolve) => setTimeout(resolve, 600));
  await windows.world.screenshot({ path: path.join(shots, '02-驯服-坐姿.png') });
  // 每只单独出一张足够大的近景（含整条尾巴），避免全图缩放看不清。
  for (const [species, file] of [['wolf', '02-狼-坐姿-近景.png'], ['cat', '02-猫-坐姿-近景.png']] as const) {
    const rect = await windows.world.evaluate(async (sp) => {
      const s = await window.petAPI!.world.get();
      const pet = s.objects.find((o) => o.kind === 'pet' && o.pet?.species === sp);
      if (!pet) return undefined;
      return { x: Math.max(0, pet.x - 90), y: Math.max(0, pet.y - 90), width: 230, height: 210 };
    }, species);
    if (rect) await windows.world.screenshot({ path: path.join(shots, file), clip: rect });
  }
  console.log('PET_SIT_PASS');

  // 坐姿截图拍完先让两只都站起来，否则跟随测试里坐着的宠物不会移动。
  await windows.world.evaluate(async () => {
    const snapshot = await window.petAPI!.world.get();
    for (const pet of snapshot.objects.filter((item) => item.kind === 'pet')) {
      await window.petAPI!.world.sitPet(pet.id, false);
    }
  });

  // 跟随开/关：贴着人时开=站住不动，关=自己游荡（坐姿不受影响）。
  const behavior = await windows.world.evaluate(async () => {
    let world = await window.petAPI!.world.get();
    const cat = world.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'cat');
    if (!cat) return null;
    await window.petAPI!.world.followPet(cat.id, true);
    // 给它 6 秒贴到史蒂夫身边（跟随逻辑只在距离 > 1 时走）。
    await new Promise((resolve) => setTimeout(resolve, 6000));
    world = await window.petAPI!.world.get();
    const near = world.objects.find((item) => item.id === cat.id)!;
    const nearCol = Math.round((near.x - world.originX) / world.cell);
    const nearRow = Math.round((near.y - world.originY) / world.cell);
    await new Promise((resolve) => setTimeout(resolve, 3500));
    const still = await window.petAPI!.world.get();
    const stillPet = still.objects.find((item) => item.id === cat.id)!;
    const stillCol = Math.round((stillPet.x - still.originX) / still.cell);
    const stillRow = Math.round((stillPet.y - still.originY) / still.cell);
    const following = stillPet.pet?.followEnabled !== false;
    // 关掉跟随：贴着人也会开始自己在附近溜达（横竖都可能走）。
    const off = await window.petAPI!.world.followPet(cat.id, false);
    await new Promise((resolve) => setTimeout(resolve, 6000));
    const roam = await window.petAPI!.world.get();
    const roamPet = roam.objects.find((item) => item.id === cat.id)!;
    const roamCol = Math.round((roamPet.x - roam.originX) / roam.cell);
    const roamRow = Math.round((roamPet.y - roam.originY) / roam.cell);
    const followOff = roamPet.pet?.followEnabled === false;
    return { nearCol, nearRow, stillCol, stillRow, following, followOff, offOk: off?.ok, roamCol, roamRow };
  });
  assert.ok(behavior, '跟随测试应能找到猫');
  assert.equal(behavior!.following, true, '默认应是跟随模式');
  assert.equal(behavior!.stillCol, behavior!.nearCol, '跟随开：贴着史蒂夫时应站住不动');
  assert.equal(behavior!.stillRow, behavior!.nearRow, '跟随开：贴着史蒂夫时行也不动');
  assert.equal(behavior!.offOk, true, '驯服的猫应能关掉跟随');
  assert.equal(behavior!.followOff, true, '快照里应立刻变成游荡模式');
  assert.ok(
    behavior!.roamCol !== behavior!.stillCol || behavior!.roamRow !== behavior!.stillRow,
    '跟随关：应自己在附近游荡（格子会变）',
  );
  console.log('PET_FOLLOW_PASS', JSON.stringify(behavior));

  // 面板：跟随开关在场，动作预览那一块必须已经不在了（HUD 只验结构）。
  const hudButtons = await windows.world.evaluate(() => {
    const hud = document.getElementById('entity-hud');
    const follow = hud?.querySelector('.pet-hud-follow-btn');
    const idleBox = hud?.querySelector('.pet-hud-idle');
    return {
      hasFollow: Boolean(follow),
      followLabel: (follow as HTMLElement | null)?.textContent ?? '',
      hasIdleBox: Boolean(idleBox),
    };
  });
  // 面板要靠悬停才出现，这里只在出现后检查；没出现就先跳过（截图脚本会单独验）。
  if (hudButtons.hasFollow) {
    assert.equal(hudButtons.hasIdleBox, false, '动作预览（临时）应已删掉');
    console.log('PET_HUD_BUTTONS_PASS', JSON.stringify(hudButtons));
  }

  // 鼠标穿透：和史蒂夫共用同一份设置。开启后猫狗必须完全不响应（不认悬停、不弹面板）；关闭后恢复。
  const petPoint = await windows.world.evaluate(async () => {
    const snapshot = await window.petAPI!.world.get();
    const pet = snapshot.objects.find((item) => item.kind === 'pet');
    return pet ? { x: Math.round(pet.x + 32), y: Math.round(pet.y + 40) } : null;
  });
  assert.ok(petPoint, '穿透测试需要一只宠物');
  const hoverState = async () => windows.world.evaluate(() => {
    const el = document.getElementById('entity-hud');
    const style = el ? getComputedStyle(el) : null;
    return {
      hoverId: (window as unknown as { __debugWorldHover?: string | null }).__debugWorldHover ?? null,
      hudVisible: Boolean(el) && (el!.offsetWidth > 0 || el!.offsetHeight > 0)
        && style?.display !== 'none' && style?.visibility !== 'hidden',
    };
  });
  const moveAway = async () => {
    await windows.world.mouse.move(3, 3);
    await new Promise((resolve) => setTimeout(resolve, 300));
  };
  const hoverPet = async () => {
    await windows.world.mouse.move(petPoint!.x, petPoint!.y);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return hoverState();
  };

  await moveAway();
  const hudOn = await hoverPet();
  assert.ok(hudOn.hoverId, '穿透关闭时悬停应认出宠物');
  assert.equal(hudOn.hudVisible, true, '穿透关闭时应弹出面板');

  await windows.dashboard.evaluate(async () => { await window.petAPI!.settings.update({ clickThrough: true }); });
  await moveAway();
  const hudThrough = await hoverPet();
  assert.equal(hudThrough.hoverId, null, '穿透开启后世界层不应再认悬停');
  assert.equal(hudThrough.hudVisible, false, '穿透开启后不应弹宠物面板');

  await windows.dashboard.evaluate(async () => { await window.petAPI!.settings.update({ clickThrough: false }); });
  await moveAway();
  const hudBack = await hoverPet();
  assert.equal(hudBack.hudVisible, true, '关掉穿透后应恢复悬停与面板');
  console.log('PET_CLICK_THROUGH_PASS', JSON.stringify({ on: hudOn, through: hudThrough, back: hudBack }));

  // 亲密度：快照里必须有 0-100 的数值；摸头一只没摸过的（狼）应 +3。
  const affinity = await windows.world.evaluate(async () => {
    const world = await window.petAPI!.world.get();
    const pets = world.objects.filter((item) => item.kind === 'pet' && item.pet);
    const wolf = pets.find((item) => item.pet!.species === 'wolf');
    const before = pets.map((item) => ({ id: item.id, species: item.pet!.species, affinity: item.pet!.affinity }));
    if (!wolf) return { ok: false, before };
    const patted = await window.petAPI!.world.petInteract(wolf.id, 'pet');
    const after = (await window.petAPI!.world.get()).objects.find((item) => item.id === wolf.id)?.pet?.affinity ?? -1;
    return { ok: patted.ok, before, after, wolf: after };
  });
  assert.equal(affinity.ok, true, '亲密度测试前应能摸到驯服狼');
  assert.ok(affinity.before.every((item) => typeof item.affinity === 'number' && item.affinity >= 0 && item.affinity <= 100),
    `快照应带 0-100 的亲密度：${JSON.stringify(affinity.before)}`);
  const wolfBefore = affinity.before.find((item) => item.species === 'wolf')?.affinity ?? 0;
  const wolfAfter = affinity.after ?? -1;
  assert.ok(wolfAfter >= wolfBefore + 3, `摸头应 +3（${wolfBefore} → ${wolfAfter}）`);
  console.log('PET_AFFINITY_PASS', JSON.stringify(affinity));

  // 待机小动作：宠物站立空闲时应在 20 秒内做动作，做的时候截图存档。
  const idleSeen: string[] = [];
  const idleStarted = Date.now();
  while (Date.now() - idleStarted < 22000 && idleSeen.length < 3) {
    const current = await windows.world.evaluate(async () => {
      const world = await window.petAPI!.world.get();
      const pet = world.objects.find((item) => item.kind === 'pet' && item.pet?.idleAction);
      if (!pet) return undefined;
      return { id: pet.id, action: pet.pet!.idleAction!, species: pet.pet!.species, x: pet.x, y: pet.y };
    });
    if (current) {
      if (!idleSeen.includes(current.action)) {
        idleSeen.push(current.action);
        await windows.world.screenshot({
          path: path.join(shots, `04-待机动作-${current.action}.png`),
          clip: { x: Math.max(0, current.x - 80), y: Math.max(0, current.y - 70), width: 200, height: 180 },
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  assert.ok(idleSeen.length >= 1, '20 秒内应至少观察到一个待机小动作');
  console.log('PET_IDLE_PASS', JSON.stringify(idleSeen));

  // 步态：迈步时快照应带 moveFromCol / moveFromRow / moveStartedAt，渲染层据此补间。
  const walk = await windows.world.evaluate(async () => {
    let samples = 0;
    const started = Date.now();
    while (Date.now() - started < 6000) {
      const world = await window.petAPI!.world.get();
      for (const item of world.objects) {
        if (item.kind !== 'pet' || !item.pet) continue;
        if (typeof item.pet.moveStartedAt === 'number' && typeof item.pet.moveFromCol === 'number') samples += 1;
      }
      if (samples > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return samples;
  });
  assert.ok(walk > 0, '迈步后快照应带步态起点时间，供渲染层补间');

  // 上下移动：把跟随中的狼扔到史蒂夫上方/下方各试一轮，必须抓到"纵向迈步"。
  const vertical = await windows.world.evaluate(async () => {
    const first = await window.petAPI!.world.get();
    const wolf = first.objects.find((item) => item.kind === 'pet' && item.pet?.species === 'wolf');
    if (!wolf) return { ok: false, steps: 0 };
    const col = Math.round((wolf.x - first.originX) / first.cell);
    await window.petAPI!.world.followPet(wolf.id, true);
    let hits = 0;
    for (const row of [2, 12]) {
      if (hits > 0) break;
      await window.petAPI!.world.moveObject(wolf.id, { col, row });
      const until = Date.now() + 6500;
      while (Date.now() < until && hits === 0) {
        const world = await window.petAPI!.world.get();
        for (const item of world.objects) {
          if (item.kind !== 'pet' || item.pet?.species !== 'wolf') continue;
          if (typeof item.pet.moveStartedAt !== 'number' || typeof item.pet.moveFromRow !== 'number') continue;
          const rowNow = Math.round((item.y - world.originY) / world.cell);
          if (item.pet.moveFromRow !== rowNow) hits += 1;
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }
    return { ok: true, steps: hits };
  });
  assert.equal(vertical.ok, true, 'E2E 里应能找到狼');
  assert.ok(vertical.steps > 0, '跟随中的狼应能上下走（纵向迈步）');
  console.log('PET_WALK_PASS', JSON.stringify({ samples: walk, vertical }));

  // 产出报告，供手册/交付说明引用。
  const report = {
    at: new Date().toISOString(),
    spawned: spawned.pets.map((p) => ({ species: p.pet?.species, tame: p.pet?.tame })),
    tamed: { wolf: tamed.wolf, cat: tamed.cat },
    sit: sat,
    follow: behavior,
    affinity,
    idleActions: idleSeen,
    walkSamples: walk,
    verticalSteps: vertical.steps,
    shots: ['01-野生-斜视.png', '01-野生-近景.png', '02-驯服-坐姿.png',
      '02-狼-坐姿-近景.png', '02-猫-坐姿-近景.png', '03-抱起-史蒂夫.png',
      '03-抱持-史蒂夫.png', '03-放下-史蒂夫.png', '03-喂食-史蒂夫.png', '03-摸头-史蒂夫.png',
      ...idleSeen.map((action) => `04-待机动作-${action}.png`)],
  };
  await writeFile(path.join(shots, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('PET_E2E_PASS', JSON.stringify(report));
}

async function run(): Promise<void> {
  try {
    await main();
  } catch (error) {
    console.error('PET_E2E_FAIL', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (app) await quitGracefully(app);
    if (userData) await rm(userData, { recursive: true, force: true }).catch(() => {});
  }
}

void run();
