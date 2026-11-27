import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-water-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'water_bucket', count: 1 });
      await window.petAPI!.actions.useBucket('water');
    });
    await new Promise((resolve) => setTimeout(resolve, 4800));
    const fluids = await windows.dashboard.evaluate(async () => {
      const state = await window.petAPI!.world.get();
      return state.objects.filter((object) => object.kind === 'fluid').map((object) => ({
        x: object.x,
        y: object.y,
        source: object.source,
        distance: object.distance,
      }));
    });
    console.log('fluids', JSON.stringify(fluids));
    await windows.world.screenshot({ path: 'C:/temp/steve-water-only.png' });
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
