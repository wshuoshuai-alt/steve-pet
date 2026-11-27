import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { launchPackaged, quitGracefully, waitForWindows, type PackagedApplication } from '../tests/e2e/helpers';

async function withApp(run: (app: PackagedApplication) => Promise<void>): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-vanilla-'));
  const application = await launchPackaged(userData);
  try {
    await run(application);
  } finally {
    await quitGracefully(application).catch(() => undefined);
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function cropAt(input: string, output: string, left: number, top: number, width: number, height: number): Promise<void> {
  const image = sharp(input);
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) throw new Error(`No dimensions for ${input}`);
  const safeLeft = Math.max(0, Math.min(metadata.width - width, Math.round(left)));
  const safeTop = Math.max(0, Math.min(metadata.height - height, Math.round(top)));
  await image.extract({ left: safeLeft, top: safeTop, width, height }).toFile(output);
}

async function cropCenter(input: string, output: string, width: number, height: number): Promise<void> {
  const metadata = await sharp(input).metadata();
  if (!metadata.width || !metadata.height) throw new Error(`No dimensions for ${input}`);
  await cropAt(input, output, metadata.width / 2 - width / 2, metadata.height / 2 - height / 2, width, height);
}

async function main(): Promise<void> {
  await withApp(async (application) => {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'red_bed', count: 1 });
      await window.petAPI!.actions.sleep();
    });
    await wait(700);
    const state = await windows.dashboard.evaluate(async () => window.petAPI!.world.get());
    const bed = state.objects.find((object) => object.kind === 'bed');
    console.log('bed', JSON.stringify(bed));
    await windows.world.screenshot({ path: 'C:/temp/vanilla-bed-world.png' });
    await cropCenter('C:/temp/vanilla-bed-world.png', 'C:/temp/vanilla-bed-world-crop.png', 420, 260);
  });

  await withApp(async (application) => {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'water_bucket', count: 1 });
      await window.petAPI!.actions.useBucket('water');
    });
    await wait(1100);
    const early = await windows.dashboard.evaluate(async () => {
      const state = await window.petAPI!.world.get();
      return state.objects.filter((object) => object.kind === 'fluid').map((object) => ({
        x: object.x,
        source: object.source,
        distance: object.distance,
      }));
    });
    console.log('water-early', JSON.stringify(early));
    await windows.world.screenshot({ path: 'C:/temp/vanilla-water-early.png' });
    await wait(4200);
    const full = await windows.dashboard.evaluate(async () => {
      const state = await window.petAPI!.world.get();
      return state.objects.filter((object) => object.kind === 'fluid').map((object) => ({
        x: object.x,
        source: object.source,
        distance: object.distance,
      }));
    });
    console.log('water-full', JSON.stringify(full));
    await windows.world.screenshot({ path: 'C:/temp/vanilla-water-full.png' });
    await cropCenter('C:/temp/vanilla-water-full.png', 'C:/temp/vanilla-water-full-crop.png', 1000, 300);
  });

  await withApp(async (application) => {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'lava_bucket', count: 1 });
      await window.petAPI!.actions.useBucket('lava');
    });
    await wait(5200);
    const lava = await windows.dashboard.evaluate(async () => {
      const state = await window.petAPI!.world.get();
      return state.objects.filter((object) => object.kind === 'fluid').map((object) => ({
        x: object.x,
        source: object.source,
        distance: object.distance,
      }));
    });
    console.log('lava', JSON.stringify(lava));
    await windows.world.screenshot({ path: 'C:/temp/vanilla-lava-full.png' });
    await cropCenter('C:/temp/vanilla-lava-full.png', 'C:/temp/vanilla-lava-full-crop.png', 760, 300);
  });
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
