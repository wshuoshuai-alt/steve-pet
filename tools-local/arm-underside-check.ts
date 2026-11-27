import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-underside-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await wait(600);
    await windows.pet.evaluate(() => {
      const debug = (window as unknown as { __petDebug: { setState: (id: string) => void; setElapsed: (id: string, ms: number) => void } }).__petDebug;
      debug.setElapsed('tpose', 1600);
    });
    await wait(400);
    await windows.pet.evaluate(() => {
      const model = (window as unknown as { __petModel: { camera: { position: { set: (x: number, y: number, z: number) => void }; lookAt: (x: number, y: number, z: number) => void } } }).__petModel;
      model.camera.position.set(-8, -18, 48);
      model.camera.lookAt(0, 20, 0);
    });
    await wait(500);
    await windows.pet.screenshot({ path: 'C:/temp/arm-underside.png' });
    await windows.pet.evaluate(() => {
      const model = (window as unknown as { __petModel: { camera: { position: { set: (x: number, y: number, z: number) => void }; lookAt: (x: number, y: number, z: number) => void } } }).__petModel;
      model.camera.position.set(0, 22, -60);
      model.camera.lookAt(0, 18, 0);
    });
    await wait(500);
    await windows.pet.screenshot({ path: 'C:/temp/arm-backside.png' });
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
