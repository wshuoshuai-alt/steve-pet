import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-water-motion-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'water_bucket', count: 1 });
      await window.petAPI!.actions.useBucket('water');
    });
    await new Promise((resolve) => setTimeout(resolve, 1800));
    for (let index = 0; index < 12; index += 1) {
      await windows.world.screenshot({ path: `C:/temp/water-frame-${String(index).padStart(2, '0')}.png` });
      await new Promise((resolve) => setTimeout(resolve, 95));
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
