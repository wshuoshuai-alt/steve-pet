import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-drag-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await wait(700);
    const box = await windows.pet.locator('#pet-canvas').boundingBox();
    if (!box) throw new Error('no pet canvas');
    await windows.pet.screenshot({ path: 'C:/temp/drag-before.png' });
    const startX = box.x + box.width / 2;
    const startY = box.y + box.height * 0.62;
    await windows.pet.mouse.move(startX, startY);
    await windows.pet.mouse.down();
    await windows.pet.mouse.move(startX + 70, startY - 40, { steps: 14 });
    await wait(180);
    await windows.pet.screenshot({ path: 'C:/temp/drag-during.png' });
    await windows.pet.mouse.move(startX + 150, startY - 70, { steps: 14 });
    await wait(180);
    await windows.pet.screenshot({ path: 'C:/temp/drag-during-2.png' });
    await windows.pet.mouse.up();
    await wait(450);
    await windows.pet.screenshot({ path: 'C:/temp/drag-after-450.png' });
    await wait(1200);
    await windows.pet.screenshot({ path: 'C:/temp/drag-after-1650.png' });
    const state = await windows.pet.evaluate(() => ({
      state: document.body.dataset.state,
      cursor: getComputedStyle(document.body).cursor,
    }));
    console.log(state);
  } finally {
    await quitGracefully(application).catch(() => undefined);
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
