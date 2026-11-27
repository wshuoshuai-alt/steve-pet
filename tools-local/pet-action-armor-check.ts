import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-pet-action-armor-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'armor', index: 0 }, { id: 'iron_helmet', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 1 }, { id: 'iron_chestplate', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 2 }, { id: 'iron_leggings', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 3 }, { id: 'iron_boots', count: 1 });
      await window.petAPI!.inventory.put({ area: 'offhand', index: 0 }, { id: 'shield', count: 1 });
      await window.petAPI!.inventory.select(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await windows.pet.screenshot({ path: 'C:/temp/pet-action-armor-idle.png' });

    const box = await windows.pet.locator('#pet-canvas').boundingBox();
    if (!box) throw new Error('pet canvas is missing');
    await windows.pet.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    for (let index = 0; index < 16; index += 1) {
      await windows.pet.screenshot({ path: `C:/temp/pet-action-armor-${String(index).padStart(2, '0')}.png` });
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
