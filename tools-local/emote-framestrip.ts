import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

const OUT = 'C:/temp/emote-frames';
const DURATIONS: Record<string, number> = {
  wave: 1400, salute: 3000, yes: 1100, no: 1200, point: 1500, cheer: 2400,
  clap: 2200, think: 3000, shrug: 1600, facepalm: 3400, weep: 5200, headbang: 4200,
  dance: 2800, dab: 2600, tpose: 8000, jet: 4200, exorcist: 8000, zombie: 6000,
  sit: 8000, heavy_punch: 1600,
  mine: 1400,
  work_crafting: 1150, work_furnace: 1500, work_anvil: 1050, work_enchanting: 1800,
  work_bookshelf: 1600, work_brewing: 1400, work_loom: 900, work_campfire: 1500,
};
const WORK_ITEMS: Record<string, string> = {
  work_crafting: 'oak_planks',
  work_furnace: 'coal',
  work_anvil: 'iron_axe',
  work_enchanting: 'book',
  work_bookshelf: 'book',
  work_brewing: 'potion-healing',
  work_loom: 'string',
  work_campfire: 'stick',
};
const ACTIONS = process.env.EMOTE_IDS ? process.env.EMOTE_IDS.split(',').map((id) => id.trim()).filter(Boolean) : Object.keys(DURATIONS);
const POINTS = [0.08, 0.2, 0.38, 0.56, 0.7, 0.86];

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-frames-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.pet.evaluate(() => {
      const bubble = document.getElementById('feedback-bubble');
      if (bubble) bubble.style.display = 'none';
    });
    await windows.dashboard.evaluate(async () => {
      const snapshot = await window.petAPI!.inventory.get();
      for (let index = 0; index < snapshot.main.length; index += 1) {
        if (snapshot.main[index]) await window.petAPI!.inventory.destroySlot({ area: 'main', index }, snapshot.main[index]!.count);
      }
      for (let index = 0; index < 4; index += 1) {
        await window.petAPI!.inventory.destroySlot({ area: 'armor', index }, 1);
      }
      await window.petAPI!.inventory.destroySlot({ area: 'offhand', index: 0 }, 1);
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    const size = await windows.pet.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    console.log('pet window', size);
    for (const id of ACTIONS) {
      const frames: string[] = [];
      if (id === 'mine' || WORK_ITEMS[id]) {
        const item = id === 'mine' ? 'diamond_pickaxe' : WORK_ITEMS[id]!;
        await windows.pet.evaluate((item) => {
          (window as unknown as { __petModel: { setActionItem: (id: string | null) => void } }).__petModel.setActionItem(item);
        }, item);
      }
      for (const fraction of POINTS) {
        const elapsed = Math.round(DURATIONS[id]! * fraction);
        await windows.pet.evaluate(({ id, elapsed }) => {
          (window as unknown as { __petDebug: { setElapsed: (id: string, ms: number) => void } }).__petDebug.setElapsed(id, elapsed);
        }, { id, elapsed });
        await new Promise((resolve) => setTimeout(resolve, 90));
        const file = path.join(OUT, `${id}-${String(Math.round(fraction * 100)).padStart(2, '0')}.png`);
        await windows.pet.screenshot({ path: file });
        frames.push(file);
      }
      const meta = await sharp(frames[0]!).metadata();
      const frameW = meta.width ?? 176;
      const frameH = meta.height ?? 176;
      const gap = 6;
      const top = 26;
      const width = frameW * frames.length + gap * (frames.length + 1);
      const height = frameH + top + gap;
      const composites = frames.map((file, index) => ({
        input: file,
        left: gap + index * (frameW + gap),
        top,
      }));
      const svg = Buffer.from(`<svg width="${width}" height="${height}"><rect width="100%" height="100%" fill="#22262b"/><text x="8" y="18" fill="#ffffff" font-family="Consolas" font-size="15">${id}  ${DURATIONS[id]}ms  ·  ${POINTS.map((p) => Math.round(p * 100) + '%').join(' / ')}</text></svg>`);
      const strip = path.join(OUT, `${id}-strip.png`);
      await sharp({ create: { width, height, channels: 4, background: '#22262b' } })
        .composite([{ input: svg, left: 0, top: 0 }, ...composites])
        .png()
        .toFile(strip);
      console.log('strip', strip);
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
