import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-pet-action-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await windows.pet.screenshot({ path: 'C:/temp/pet-action-idle.png' });

    const box = await windows.pet.locator('#pet-canvas').boundingBox();
    if (!box) throw new Error('pet canvas is missing');
    await windows.pet.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    for (let index = 0; index < 16; index += 1) {
      await windows.pet.screenshot({ path: `C:/temp/pet-action-${String(index).padStart(2, '0')}.png` });
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
