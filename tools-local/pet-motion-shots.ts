// 临时验收脚本：拍猫狼的待机小动作与"迈步中间帧"，确认动作看得见、走路不再一跳一格。
// 用测试同款启动方式连 CDP，只读不写项目代码。
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

const OUT = path.resolve('qa/pet-motion');

interface PetInfo { id: string; species: string; x: number; y: number; action?: string }

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const userData = await mkdtemp(path.join(os.tmpdir(), 'stevepet-motion-'));
  const app = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(app);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'wolf_spawn_egg', count: 1 });
      await window.petAPI!.inventory.put({ area: 'main', index: 1 }, { id: 'cat_spawn_egg', count: 1 });
    });
    await windows.world.evaluate(async () => {
      await window.petAPI!.world.placeBlock('wolf_spawn_egg', { col: 7, row: 8 });
      await window.petAPI!.world.placeBlock('cat_spawn_egg', { col: 10, row: 8 });
    });
    await windows.world.mouse.move(3, 3);
    await windows.world.mouse.click(3, 3);
    await new Promise((resolve) => setTimeout(resolve, 300));

    // 把猫喂到驯服（亲密度 ≥20），这样待机动作池里才会出现舔爪。
    await windows.dashboard.evaluate(async () => { await window.petAPI!.inventory.give('cod', 24); });
    const tamed = await windows.world.evaluate(async () => {
      const snapshot = await window.petAPI!.world.get();
      const cat = snapshot.objects.find((o) => o.kind === 'pet' && o.pet?.species === 'cat');
      if (!cat) return { tamed: false, affinity: 0 };
      let ok = false;
      for (let i = 0; i < 24 && !ok; i += 1) ok = Boolean((await window.petAPI!.world.feedPet(cat.id, 'cod'))?.tamed);
      const after = await window.petAPI!.world.get();
      return { tamed: ok, affinity: after.objects.find((o) => o.id === cat.id)?.pet?.affinity ?? 0 };
    });
    console.log('tamed', JSON.stringify(tamed));

    const pets = await windows.world.evaluate(async () => {
      const snapshot = await window.petAPI!.world.get();
      return snapshot.objects.filter((o) => o.kind === 'pet' && o.pet)
        .map((o) => ({ id: o.id, species: o.pet!.species, x: o.x, y: o.y }));
    }) as PetInfo[];
    console.log('pets', JSON.stringify(pets));

    const clipOf = (pet: PetInfo) => ({
      x: Math.max(0, Math.round(pet.x - 62)),
      y: Math.max(0, Math.round(pet.y - 40)),
      width: 190,
      height: 160,
    });

    // 悬停面板：喂食后宠物有 1.5 秒互动反应（此时面板会隐藏），先等它结束再对准命中框。
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const hudTarget = await windows.world.evaluate(async () => {
      const snapshot = await window.petAPI!.world.get();
      const pet = snapshot.objects.find((o) => o.kind === 'pet');
      return pet ? { x: pet.x, y: pet.y } : undefined;
    }) as { x: number; y: number } | undefined;
    if (hudTarget) {
      await windows.world.mouse.move(Math.round(hudTarget.x), Math.round(hudTarget.y + 20));
      await new Promise((resolve) => setTimeout(resolve, 200));
      const box = await windows.world.evaluate(() => {
        const hit = (window as unknown as { __debugWorldHit?: { petBox?: { left: number; top: number; width: number; height: number } } }).__debugWorldHit;
        return hit?.petBox ?? null;
      }) as { left: number; top: number; width: number; height: number } | null;
      console.log('pet box', JSON.stringify(box));
      if (box) {
        await windows.world.mouse.move(Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2));
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      const hudRect = await windows.world.evaluate(() => {
        const el = document.getElementById('entity-hud');
        return el ? { display: getComputedStyle(el).display, rect: el.getBoundingClientRect().toJSON() } : null;
      });
      await windows.world.screenshot({
        path: path.join(OUT, 'hud-affinity.png'),
        clip: { x: Math.max(0, Math.round(hudTarget.x - 160)), y: Math.max(0, Math.round(hudTarget.y - 280)), width: 360, height: 340 },
      });
      console.log('hud shot', JSON.stringify(hudRect));
      await windows.world.mouse.move(3, 3);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    const seen: string[] = [];
    const start = Date.now();
    while (Date.now() - start < 90_000 && seen.length < 6) {
      const idle = await windows.world.evaluate(async () => {
        const snapshot = await window.petAPI!.world.get();
        const pet = snapshot.objects.find((o) => o.kind === 'pet' && o.pet?.idleAction);
        if (!pet) return undefined;
        return { id: pet.id, species: pet.pet!.species, x: pet.x, y: pet.y, action: pet.pet!.idleAction as string };
      }) as PetInfo | undefined;
      if (idle) {
        if (!seen.includes(idle.action)) {
          seen.push(idle.action);
          const clip = clipOf(idle);
          const frames = [0, 220, 440].map((delay) => path.join(OUT, `idle-${idle.action}-${idle.species}-${delay}.png`));
          for (let i = 0; i < frames.length; i += 1) {
            if (i > 0) await new Promise((resolve) => setTimeout(resolve, 220));
            await windows.world.screenshot({ path: frames[i]!, clip });
          }
          const meta = await sharp(frames[0]!).metadata();
          const w = meta.width!;
          const h = meta.height!;
          const gap = 4;
          await sharp({ create: { width: w * 3 + gap * 4, height: h + 24, channels: 4, background: '#22262b' } })
            .composite([
              { input: Buffer.from(`<svg width="${w * 3}" height="24"><text x="6" y="17" fill="#fff" font-family="Consolas" font-size="13">${idle.species} · ${idle.action} · 0 / 220 / 440ms</text></svg>`), left: 0, top: 0 },
              ...frames.map((file, i) => ({ input: file, left: gap + i * (w + gap), top: 24 })),
            ])
            .png()
            .toFile(path.join(OUT, `idle-${idle.action}-${idle.species}.png`));
          console.log('idle frames', idle.action, idle.species);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      } else {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    console.log('idle seen', JSON.stringify(seen));

    // 迈步中间帧：盯着 moveStartedAt，一旦刚好走到半格就抓两帧，两张之间应能看到位移。
    const groups: string[][] = [];
    const walkStart = Date.now();
    let lastStart = 0;
    while (Date.now() - walkStart < 25_000 && groups.length < 3) {
      const step = await windows.world.evaluate(async () => {
        const snapshot = await window.petAPI!.world.get();
        const pet = snapshot.objects.find((o) => o.kind === 'pet');
        if (!pet) return undefined;
        return {
          id: pet.id, species: pet.pet!.species, x: pet.x, y: pet.y,
          startedAt: pet.pet!.moveStartedAt ?? 0, from: pet.pet!.moveFromCol ?? 0,
        };
      }) as (PetInfo & { startedAt: number; from: number }) | undefined;
      if (!step) break;
      const elapsed = Date.now() - step.startedAt;
      if (step.startedAt > lastStart && elapsed > 80 && elapsed < 240) {
        lastStart = step.startedAt;
        const files = [
          path.join(OUT, `walk-${groups.length}-a.png`),
          path.join(OUT, `walk-${groups.length}-b.png`),
        ];
        await windows.world.screenshot({ path: files[0]!, clip: clipOf(step) });
        await new Promise((resolve) => setTimeout(resolve, 130));
        await windows.world.screenshot({ path: files[1]!, clip: clipOf(step) });
        groups.push(files);
        console.log('walk group', groups.length, 'elapsed', elapsed, 'from', step.from, 'x', step.x);
        await new Promise((resolve) => setTimeout(resolve, 400));
      } else {
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }

    // 每组两张拼成上/下对照，图中应能看到宠物停在两格之间且位置不同。
    if (groups.length) {
      const metas = await Promise.all(groups.flat().map((file) => sharp(file).metadata()));
      const w = metas[0]!.width!;
      const h = metas[0]!.height!;
      const gap = 4;
      const cols = groups.length;
      await sharp({ create: { width: w * cols + gap * (cols + 1), height: h * 2 + 26 + gap, channels: 4, background: '#22262b' } })
        .composite([
          { input: Buffer.from(`<svg width="${w * cols}" height="24"><text x="6" y="17" fill="#fff" font-family="Consolas" font-size="13">上排=迈步后 ~100ms，下排=再过 130ms（同一 clip 未跟随，位移应可见）</text></svg>`), left: 0, top: 0 },
          ...groups.map((files, i) => ({ input: files[0]!, left: gap + i * (w + gap), top: 24 })),
          ...groups.map((files, i) => ({ input: files[1]!, left: gap + i * (w + gap), top: 24 + h + gap })),
        ])
        .png()
        .toFile(path.join(OUT, 'walk-frames.png'));
      console.log('frames', path.join(OUT, 'walk-frames.png'));
    }
    await quitGracefully(app);
  } finally {
    await app.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true }).catch(() => undefined);
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
