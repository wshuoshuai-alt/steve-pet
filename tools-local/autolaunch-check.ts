import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-autolaunch-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    const before = await windows.dashboard.evaluate(async () => window.petAPI!.system.getAutoLaunch());
    const enabled = await windows.dashboard.evaluate(async () => window.petAPI!.system.setAutoLaunch(true));
    const readBack = await windows.dashboard.evaluate(async () => window.petAPI!.system.getAutoLaunch());
    const disabled = await windows.dashboard.evaluate(async () => window.petAPI!.system.setAutoLaunch(false));
    const finalRead = await windows.dashboard.evaluate(async () => window.petAPI!.system.getAutoLaunch());
    console.log('autolaunch', JSON.stringify({ before, enabled, readBack, disabled, finalRead }));
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
