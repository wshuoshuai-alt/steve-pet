import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-place-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await wait(700);

    await windows.dashboard.evaluate(async () => {
      const snapshot = await window.petAPI!.inventory.get();
      for (let index = 0; index < snapshot.main.length; index += 1) {
        if (snapshot.main[index]) await window.petAPI!.inventory.destroySlot({ area: 'main', index }, snapshot.main[index]!.count);
      }
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'red_bed', count: 2 });
      await window.petAPI!.inventory.put({ area: 'main', index: 1 }, { id: 'stone', count: 1 });
      await window.petAPI!.inventory.select(0);
    });
    await wait(300);

    const bedResult = await windows.dashboard.evaluate(() => window.petAPI!.actions.placeBlock());
    const bedAfter = await windows.dashboard.evaluate(async () => ({
      inventory: await window.petAPI!.inventory.get(),
      world: await window.petAPI!.world.get(),
    }));
    console.log('bed', JSON.stringify(bedResult));
    console.log('bed-after', JSON.stringify({
      main: bedAfter.inventory.main.slice(0, 2),
      beds: bedAfter.world.objects.filter((object) => object.kind === 'bed').length,
      stones: bedAfter.world.objects.filter((object) => object.kind === 'block').length,
    }));
    await windows.pet.screenshot({ path: 'C:/temp/place-bed.png' });
    await windows.world.screenshot({ path: 'C:/temp/place-bed-world.png' });

    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'tnt', count: 2 });
      await window.petAPI!.inventory.select(0);
    });
    await wait(200);
    const tntResult = await windows.dashboard.evaluate(() => window.petAPI!.actions.placeBlock());
    const tntAfter = await windows.dashboard.evaluate(async () => ({
      inventory: await window.petAPI!.inventory.get(),
      world: await window.petAPI!.world.get(),
    }));
    console.log('tnt', JSON.stringify(tntResult));
    console.log('tnt-after', JSON.stringify({
      main: tntAfter.inventory.main.slice(0, 2),
      tnts: tntAfter.world.objects.filter((object) => object.kind === 'tnt').length,
      stones: tntAfter.world.objects.filter((object) => object.kind === 'block').length,
    }));
    await windows.pet.screenshot({ path: 'C:/temp/place-tnt.png' });
    await windows.world.screenshot({ path: 'C:/temp/place-tnt-world.png' });

    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'diamond_pickaxe', count: 1 });
      await window.petAPI!.inventory.select(0);
    });
    await wait(200);
    await windows.dashboard.evaluate(() => window.petAPI!.interactions.trigger('mine-block'));
    for (let index = 0; index < 8; index += 1) {
      await windows.pet.screenshot({ path: `C:/temp/mine-live-${String(index).padStart(2, '0')}.png` });
      await wait(160);
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
