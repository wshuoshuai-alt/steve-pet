// 手机同步配对存储：token 与已配对设备，持久化在 userData/sync.json。
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SyncDeviceInfo } from '../../shared/contracts';
import { SYNC_DEVICE_NAME_MAX } from '../../shared/sync-protocol';

interface SyncStoreFile {
  version: 1;
  enabled: boolean;
  token: string;
  devices: SyncDeviceInfo[];
}

function newToken(): string {
  return randomBytes(16).toString('hex');
}

function cleanDeviceName(name: string): string {
  const trimmed = name.trim().slice(0, SYNC_DEVICE_NAME_MAX);
  return trimmed || '手机';
}

function parseStore(raw: unknown): SyncStoreFile | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const token = typeof record.token === 'string' && /^[a-f0-9]{16,64}$/.test(record.token) ? record.token : newToken();
  const enabled = record.enabled !== false;
  const devices: SyncDeviceInfo[] = [];
  if (Array.isArray(record.devices)) {
    for (const item of record.devices.slice(0, 32)) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      if (typeof row.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(row.id)) continue;
      devices.push({
        id: row.id,
        name: cleanDeviceName(typeof row.name === 'string' ? row.name : '手机'),
        createdAt: typeof row.createdAt === 'string' ? row.createdAt : new Date().toISOString(),
        lastSeenAt: typeof row.lastSeenAt === 'string' ? row.lastSeenAt : new Date().toISOString(),
      });
    }
  }
  return { version: 1, enabled, token, devices };
}

export class SyncPairingStore {
  private data: SyncStoreFile = { version: 1, enabled: true, token: newToken(), devices: [] };

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown;
      const parsed = parseStore(raw);
      if (parsed) this.data = parsed;
    } catch {
      // 文件不存在或损坏：用全新 token + 默认开启。
    }
    await this.persist();
  }

  private async persist(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    await rename(tmp, this.filePath);
  }

  get enabled(): boolean {
    return this.data.enabled;
  }

  get token(): string {
    return this.data.token;
  }

  listDevices(): SyncDeviceInfo[] {
    return this.data.devices.map((device) => ({ ...device }));
  }

  deviceName(id: string): string | undefined {
    return this.data.devices.find((device) => device.id === id)?.name;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.data.enabled = enabled;
    await this.persist();
  }

  async regenerateToken(): Promise<string> {
    this.data.token = newToken();
    this.data.devices = [];
    await this.persist();
    return this.data.token;
  }

  /** 手机连上就登记 / 刷新 lastSeenAt；返回规范化后的设备 id 与名字。 */
  async touchDevice(id: string | undefined, name: string): Promise<{ id: string; name: string }> {
    const now = new Date().toISOString();
    const cleanName = cleanDeviceName(name);
    const safeId = id && /^[a-zA-Z0-9_-]{1,64}$/.test(id) ? id : randomUUID();
    const existing = this.data.devices.find((device) => device.id === safeId);
    if (existing) {
      existing.name = cleanName;
      existing.lastSeenAt = now;
    } else {
      this.data.devices.push({ id: safeId, name: cleanName, createdAt: now, lastSeenAt: now });
      if (this.data.devices.length > 32) this.data.devices.shift();
    }
    await this.persist();
    return { id: safeId, name: cleanName };
  }

  async removeDevice(id: string): Promise<void> {
    this.data.devices = this.data.devices.filter((device) => device.id !== id);
    await this.persist();
  }
}