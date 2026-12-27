// 手机同步配对存储：token、设备凭据与已配对设备，持久化在 userData/sync.json。
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { SyncDeviceInfo } from '../../shared/contracts';
import { SYNC_DEVICE_NAME_MAX } from '../../shared/sync-protocol';

interface SyncStoreFile {
  version: 1;
  enabled: boolean;
  token: string;
  devices: StoredDevice[];
}

interface StoredDevice extends SyncDeviceInfo {
  /** 手机端设备密钥的 SHA-256；服务端只保存哈希，不保存明文。 */
  secretHash?: string;
  /** Android ANDROID_ID 等稳定物理设备标识，用于重装/清数据后合并同一台手机。 */
  stableId?: string;
  /** 解绑/撤销时间。存在时旧 master token 与旧 secret 均不能自动重连。 */
  revokedAt?: string;
}

export interface DeviceAuthInput {
  id?: string;
  name: string;
  secret?: string;
  stableId?: string;
  freshPair?: boolean;
  masterTokenValid?: boolean;
}

export type DeviceAuthReason = 'unauthorized' | 'revoked' | 'secret-mismatch' | 'bad-request';

export interface DeviceAuthResult {
  ok: boolean;
  reason?: DeviceAuthReason;
  device?: SyncDeviceInfo;
  /** 仅在首次配对、重新扫码或旧版无密钥设备迁移时下发一次。 */
  deviceSecret?: string;
}

function newToken(): string {
  return randomBytes(16).toString('hex');
}

function newDeviceSecret(): string {
  return randomBytes(32).toString('hex');
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** 日志中只记录 token 指纹，不输出完整配对码。 */
export function tokenFingerprint(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 12);
}

function cleanDeviceName(name: string): string {
  const trimmed = name.trim().slice(0, SYNC_DEVICE_NAME_MAX);
  return trimmed || '手机';
}

function normalizeDeviceId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed) ? trimmed : undefined;
}

function normalizeStableId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : undefined;
}

function normalizeIsoTime(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

function parseDevice(raw: unknown, now: string): StoredDevice | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const id = normalizeDeviceId(row.id);
  if (!id) return undefined;
  const createdAt = normalizeIsoTime(row.createdAt, now);
  const lastSeenAt = normalizeIsoTime(row.lastSeenAt, createdAt);
  const device: StoredDevice = {
    id,
    name: cleanDeviceName(typeof row.name === 'string' ? row.name : '手机'),
    createdAt,
    lastSeenAt,
  };
  if (typeof row.secretHash === 'string' && /^[a-f0-9]{64}$/.test(row.secretHash)) {
    device.secretHash = row.secretHash;
  }
  const stableId = normalizeStableId(row.stableId);
  if (stableId) device.stableId = stableId;
  if (typeof row.revokedAt === 'string' && !Number.isNaN(Date.parse(row.revokedAt))) {
    device.revokedAt = row.revokedAt;
  }
  return device;
}

interface ParsedStore {
  data: SyncStoreFile;
  tokenReplaced: boolean;
}

function parseStore(raw: unknown): ParsedStore | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const tokenValid = typeof record.token === 'string' && /^[a-f0-9]{32,64}$/.test(record.token);
  const token = tokenValid ? record.token as string : newToken();
  const enabled = record.enabled !== false;
  const now = new Date().toISOString();
  const devices: StoredDevice[] = [];
  if (Array.isArray(record.devices)) {
    for (const item of record.devices.slice(0, 64)) {
      const device = parseDevice(item, now);
      if (device) devices.push(device);
    }
  }
  return {
    data: { version: 1, enabled, token, devices },
    tokenReplaced: !tokenValid,
  };
}

export class SyncPairingStore {
  private data: SyncStoreFile = { version: 1, enabled: true, token: newToken(), devices: [] };
  private writeQueue: Promise<void> = Promise.resolve();
  private operationQueue: Promise<unknown> = Promise.resolve();
  private writeCounter = 0;
  private pendingLogs: Array<[string, Record<string, unknown>?]> = [];

  constructor(
    private readonly filePath: string,
    private log?: (message: string, data?: Record<string, unknown>) => void,
  ) {}

  setLogger(log: (message: string, data?: Record<string, unknown>) => void): void {
    this.log = log;
    const pending = this.pendingLogs.splice(0);
    for (const [message, data] of pending) log(message, data);
  }

  private emit(message: string, data?: Record<string, unknown>): void {
    if (this.log) this.log(message, data);
    else this.pendingLogs.push([message, data]);
  }

  private get backupPath(): string {
    return `${this.filePath}.bak`;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(operation);
    this.operationQueue = result.catch(() => undefined);
    return result;
  }

  async load(): Promise<void> {
    let raw: string | undefined;
    let missing = false;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        missing = true;
      } else {
        throw error;
      }
    }

    if (missing) {
      this.data = { version: 1, enabled: true, token: newToken(), devices: [] };
      await this.persist();
      return;
    }

    let parsed: ParsedStore | undefined;
    try {
      parsed = parseStore(JSON.parse(raw as string));
    } catch {
      parsed = undefined;
    }

    if (parsed && !parsed.tokenReplaced) {
      this.data = parsed.data;
      await this.persist();
      return;
    }

    await this.recoverFromBackupOrRebuild(parsed?.data);
  }

  private async recoverFromBackupOrRebuild(previous?: SyncStoreFile): Promise<void> {
    const stamp = new Date().toISOString().replace(/[^0-9]/g, '');
    const corruptPath = `${this.filePath}.corrupt-${stamp}`;
    try {
      await rename(this.filePath, corruptPath);
      this.emit('sync-store-corrupt', { corruptPath });
    } catch {
      // 文件可能已被其他进程移走；继续尝试备份恢复。
    }

    try {
      const backupRaw = await readFile(this.backupPath, 'utf8');
      const backup = parseStore(JSON.parse(backupRaw));
      if (backup && !backup.tokenReplaced) {
        this.data = backup.data;
        await this.persist();
        this.emit('sync-store-restored', { backupPath: this.backupPath });
        return;
      }
    } catch {
      // 没有可用备份时走重建。
    }

    this.data = { version: 1, enabled: previous?.enabled ?? true, token: newToken(), devices: [] };
    await this.persist();
    this.emit('sync-store-rebuilt', { reason: 'corrupt-or-invalid-token' });
  }

  private async writeAtomic(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });

    const tmp = `${this.filePath}.${process.pid}.${++this.writeCounter}.tmp`;
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      handle = await open(tmp, 'w');
      await handle.writeFile(JSON.stringify(this.data, null, 2), 'utf8');
      try {
        await handle.sync();
      } catch (error) {
        // 某些 Windows/沙箱文件系统不支持 fsync；写入和原子 rename 仍可保证不出现半文件。
        if (!['EPERM', 'EINVAL', 'EBADF'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      }
      await handle.close();
      handle = undefined;
      await rename(tmp, this.filePath);

      // fsync 目录，确保 rename 落盘；失败不影响已经 rename 的文件。
      const dirHandle = await open(path.dirname(this.filePath), 'r');
      try {
        await dirHandle.sync();
      } catch (error) {
        if (!['EPERM', 'EINVAL', 'EBADF'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      } finally {
        await dirHandle.close();
      }

      // 原子替换成功后，把本次完整文件留作下一次损坏时的恢复备份。
      try {
        await copyFile(this.filePath, this.backupPath);
      } catch (error) {
        this.emit('sync-store-backup-failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    } catch (error) {
      if (handle) await handle.close().catch(() => undefined);
      await unlink(tmp).catch(() => undefined);
      throw error;
    }
  }

  private persist(): Promise<void> {
    const job = this.writeQueue.then(() => this.writeAtomic());
    this.writeQueue = job.catch(() => undefined);
    return job;
  }

  get enabled(): boolean {
    return this.data.enabled;
  }

  get token(): string {
    return this.data.token;
  }

  listDevices(): SyncDeviceInfo[] {
    return this.data.devices
      .filter((device) => !device.revokedAt)
      .map((device) => ({
        id: device.id,
        name: device.name,
        createdAt: device.createdAt,
        lastSeenAt: device.lastSeenAt,
      }));
  }

  deviceName(id: string): string | undefined {
    return this.data.devices.find((device) => device.id === id && !device.revokedAt)?.name;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.enqueue(async () => {
      this.data.enabled = enabled;
      await this.persist();
    });
  }

  async regenerateToken(): Promise<string> {
    return this.enqueue(async () => {
      this.data.token = newToken();
      // 轮换配对码后，旧 token、旧设备密钥和撤销墓碑都不再有意义。
      this.data.devices = [];
      await this.persist();
      this.emit('sync-token-rotated', { tokenFingerprint: tokenFingerprint(this.data.token) });
      return this.data.token;
    });
  }

  /**
   * 手机连接鉴权。
   * - secret：已配对手机的长期设备凭据，服务端只比对哈希。
   * - master token：仅用于首次扫码、重新扫码或兼容旧版手机；已签发 secret 的设备不能再用它自动重连。
   * - freshPair：重新扫码的明确标记；被解绑设备只有带该标记才能重新登记。
   */
  async authenticate(input: DeviceAuthInput): Promise<DeviceAuthResult> {
    return this.enqueue(async () => {
      const now = new Date().toISOString();
      const name = cleanDeviceName(input.name);
      const stableId = normalizeStableId(input.stableId);
      const freshPair = input.freshPair === true;

      const byId = input.id ? this.data.devices.find((device) => device.id === input.id) : undefined;
      const byStable = stableId
        ? this.data.devices.find((device) => device.stableId === stableId)
        : undefined;
      if (byId && byStable && byId.id !== byStable.id) {
        return { ok: false, reason: 'bad-request' };
      }
      const device = byId ?? byStable;

      if (input.secret) {
        if (!device || device.revokedAt || !device.secretHash) {
          return { ok: false, reason: 'secret-mismatch' };
        }
        const expected = hashSecret(input.secret);
        if (expected !== device.secretHash) {
          return { ok: false, reason: 'secret-mismatch' };
        }
        device.name = name;
        device.lastSeenAt = now;
        if (stableId) device.stableId = stableId;
        await this.persist();
        return { ok: true, device: this.publicDevice(device) };
      }

      if (!input.masterTokenValid) {
        return { ok: false, reason: 'unauthorized' };
      }

      if (device?.revokedAt && !freshPair) {
        return { ok: false, reason: 'revoked' };
      }

      // 已签发 secret 的新版手机会优先使用 secret；这里仍允许旧版手机继续用
      // master token 自动重连。解绑墓碑会在上面拦截，token 轮换也会清空设备。
      let issuedSecret: string | undefined;
      if (!device) {
        const id = normalizeDeviceId(input.id) ?? randomUUID();
        const created: StoredDevice = {
          id,
          name,
          createdAt: now,
          lastSeenAt: now,
          ...(stableId ? { stableId } : {}),
        };
        issuedSecret = newDeviceSecret();
        created.secretHash = hashSecret(issuedSecret);
        this.data.devices.push(created);
        if (this.data.devices.length > 64) this.data.devices.shift();
        await this.persist();
        return { ok: true, device: this.publicDevice(created), deviceSecret: issuedSecret };
      }

      device.name = name;
      device.lastSeenAt = now;
      if (stableId) device.stableId = stableId;

      // 旧版手机首次连接时还没有 secret：迁移并下发；重新扫码也会轮换 secret。
      if (freshPair || !device.secretHash) {
        issuedSecret = newDeviceSecret();
        device.secretHash = hashSecret(issuedSecret);
        device.revokedAt = undefined;
      }
      await this.persist();
      return { ok: true, device: this.publicDevice(device), deviceSecret: issuedSecret };
    });
  }

  /** 兼容旧调用：登记/刷新设备，并为旧版无密钥设备签发 secret。 */
  async touchDevice(id: string | undefined, name: string): Promise<{ id: string; name: string }> {
    const result = await this.authenticate({
      id,
      name,
      freshPair: true,
      masterTokenValid: true,
    });
    if (!result.ok || !result.device) {
      throw new Error(result.reason ?? 'device authentication failed');
    }
    return { id: result.device.id, name: result.device.name };
  }

  /** 解绑：保留撤销墓碑，阻止旧 token/secret 自动重连；重新扫码后可复用同一设备 ID。 */
  async removeDevice(id: string): Promise<void> {
    await this.enqueue(async () => {
      const device = this.data.devices.find((item) => item.id === id);
      if (!device) return;
      device.revokedAt = new Date().toISOString();
      device.secretHash = undefined;
      await this.persist();
      this.emit('sync-device-revoked', { deviceId: id });
    });
  }

  private publicDevice(device: StoredDevice): SyncDeviceInfo {
    return {
      id: device.id,
      name: device.name,
      createdAt: device.createdAt,
      lastSeenAt: device.lastSeenAt,
    };
  }
}
