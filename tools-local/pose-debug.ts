import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function snap(
  windows: Awaited<ReturnType<typeof waitForWindows>>,
  id: string,
  elapsed: number,
  file: string,
): Promise<void> {
  await windows.pet.evaluate(({ id, elapsed }) => {
    (window as unknown as { __petDebug: { setElapsed: (id: string, ms: number) => void } }).__petDebug.setElapsed(id, elapsed);
  }, { id, elapsed });
  await new Promise((resolve) => setTimeout(resolve, 350));
  const pose = await windows.pet.evaluate(() => (window as unknown as { __petDebug: { pose: () => unknown } }).__petDebug.pose());
  const legs = await windows.pet.evaluate(() => (window as unknown as { __petDebug: { legs: () => unknown } }).__petDebug.legs());
  console.log(id, elapsed, JSON.stringify(pose), JSON.stringify(legs));
  await windows.pet.screenshot({ path: file });
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-pose-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'armor', index: 0 }, { id: 'iron_helmet', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 1 }, { id: 'iron_chestplate', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 2 }, { id: 'iron_leggings', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 3 }, { id: 'iron_boots', count: 1 });
      await window.petAPI!.inventory.put({ area: 'offhand', index: 0 }, { id: 'shield', count: 1 });
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    await snap(windows, 'sit', 2600, 'C:/temp/sit-2600.png');
    await snap(windows, 'sit', 3040, 'C:/temp/sit-3040.png');
    await windows.dashboard.evaluate(async () => {
      for (let index = 0; index < 4; index += 1) {
        await window.petAPI!.inventory.destroySlot({ area: 'armor', index }, 1);
      }
    });
    await snap(windows, 'sit', 3040, 'C:/temp/sit-naked.png');
    await snap(windows, 'clap', 900, 'C:/temp/clap-900.png');
    await snap(windows, 'zombie', 2000, 'C:/temp/zombie-2000.png');
    await snap(windows, 'shrug', 700, 'C:/temp/shrug-700.png');
    await snap(windows, 'weep', 1800, 'C:/temp/weep-1800.png');
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
