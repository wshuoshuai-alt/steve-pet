import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-bed-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'red_bed', count: 1 });
      await window.petAPI!.actions.sleep();
    });
    await new Promise((resolve) => setTimeout(resolve, 800));
    await windows.world.screenshot({ path: 'C:/temp/vanilla-bed-world.png' });
  } finally {
    await quitGracefully(application).catch(() => undefined);
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
