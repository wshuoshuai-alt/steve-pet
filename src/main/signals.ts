import { mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';

export type SignalKind = 'task-done' | 'task-failed' | 'progress' | 'wait-reply' | 'need-auth';

export interface SignalPayload {
  kind: SignalKind;
  text?: string;
  title?: string;
  percent?: number;
  /** 来源 Agent（doubao / claude-code / codex / workbuddy / dsh / generic）；旧信号缺省按 doubao。 */
  agent?: string;
  /** 宿主会话或轮次标识，仅用于区分来源。 */
  session?: string;
}

/** 本地 CLI（插件）维护的通道状态，不等同于桌宠里的提醒记录。 */
export interface MonitorChannelState {
  exists: boolean;
  enabled: boolean;
  updatedAt?: string;
  lastSignalAt?: string;
  lastKind?: SignalKind;
  taskTitle?: string;
  lastAgent?: string;
}

const SIGNAL_KINDS: SignalKind[] = ['task-done', 'task-failed', 'progress', 'wait-reply', 'need-auth'];

export const SIGNAL_DEFAULT_TEXT: Record<SignalKind, string> = {
  'task-done': '任务跑完了',
  'task-failed': '任务失败了',
  progress: '任务进行中',
  'wait-reply': '在等你回复',
  'need-auth': '在等你授权',
};

export const SIGNAL_PREFIX: Record<SignalKind, string> = {
  'task-done': '✅ ',
  'task-failed': '❌ ',
  progress: '📌 ',
  'wait-reply': '🙋 ',
  'need-auth': '🔐 ',
};

export function parseSignal(value: unknown): SignalPayload | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.kind !== 'string' || !SIGNAL_KINDS.includes(record.kind as SignalKind)) return undefined;
  const text = typeof record.text === 'string' ? record.text.trim().slice(0, 80) : '';
  const title = typeof record.title === 'string' ? record.title.trim().slice(0, 40) : '';
  const rawPercent = record.percent;
  const percent = typeof rawPercent === 'number' && Number.isFinite(rawPercent)
    ? Math.max(0, Math.min(100, Math.round(rawPercent)))
    : undefined;
  const rawAgent = typeof record.agent === 'string' ? record.agent.trim().toLowerCase() : '';
  const agent = /^[a-z0-9._-]{1,24}$/.test(rawAgent) ? rawAgent : undefined;
  const session = typeof record.session === 'string' ? record.session.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) : '';
  return {
    kind: record.kind as SignalKind,
    text: text || undefined,
    title: title || undefined,
    percent,
    ...(agent ? { agent } : {}),
    ...(session ? { session } : {}),
  };
}

export function signalDir(userData: string): string {
  return path.join(userData, 'signals');
}

export function monitorStatePath(userData: string): string {
  return path.join(userData, 'monitor-state.json');
}

export function parseMonitorChannelState(value: unknown): MonitorChannelState {
  if (!value || typeof value !== 'object') return { exists: false, enabled: false };
  const record = value as Record<string, unknown>;
  const state: MonitorChannelState = { exists: true, enabled: record.enabled === true };
  const iso = (key: string): string | undefined => {
    const raw = record[key];
    return typeof raw === 'string' && Number.isFinite(Date.parse(raw)) ? raw : undefined;
  };
  const updatedAt = iso('updatedAt');
  const lastSignalAt = iso('lastSignalAt');
  if (updatedAt) state.updatedAt = updatedAt;
  if (lastSignalAt) state.lastSignalAt = lastSignalAt;
  if (typeof record.lastKind === 'string' && SIGNAL_KINDS.includes(record.lastKind as SignalKind)) {
    state.lastKind = record.lastKind as SignalKind;
  }
  if (typeof record.taskTitle === 'string' && record.taskTitle.trim()) state.taskTitle = record.taskTitle.trim().slice(0, 40);
  if (typeof record.lastAgent === 'string' && /^[a-z0-9._-]{1,24}$/.test(record.lastAgent.trim().toLowerCase())) {
    state.lastAgent = record.lastAgent.trim().toLowerCase();
  }
  return state;
}

export async function readMonitorChannelState(file: string): Promise<MonitorChannelState> {
  try {
    return parseMonitorChannelState(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return { exists: false, enabled: false };
  }
}

/**
 * 看门狗式信号箱：外部（豆包这边）往 `signals\` 目录里丢一个 `{kind, text, title, percent}` 的 JSON，
 * 桌宠读到就删掉并弹一个必须确认的提醒。用目录而不是端口，是因为它不占端口、不要求常驻服务，
 * 即使桌宠没开，信号也只是躺着等下一次启动被读到。
 */
export class SignalWatcher {
  private timer?: NodeJS.Timeout;
  private polling = false;

  constructor(
    private readonly directory: string,
    private readonly onSignal: (signal: SignalPayload) => void,
    private readonly intervalMs = 400,
  ) {}

  async start(): Promise<void> {
    await mkdir(this.directory, { recursive: true }).catch(() => {});
    this.stop();
    this.timer = setInterval(() => { void this.poll(); }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const names = (await readdir(this.directory).catch(() => [] as string[]))
        .filter((name) => name.endsWith('.json'))
        .sort();
      for (const name of names) {
        const full = path.join(this.directory, name);
        let payload: SignalPayload | undefined;
        try {
          payload = parseSignal(JSON.parse(await readFile(full, 'utf8')));
        } catch {
          payload = undefined;
        }
        await unlink(full).catch(() => {});
        if (payload) this.onSignal(payload);
      }
    } finally {
      this.polling = false;
    }
  }
}