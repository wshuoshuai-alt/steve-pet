import { mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';

export type SignalKind = 'task-done' | 'task-failed' | 'progress' | 'wait-reply' | 'need-auth';

export interface SignalPayload {
  kind: SignalKind;
  text?: string;
  title?: string;
  percent?: number;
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
  return {
    kind: record.kind as SignalKind,
    text: text || undefined,
    title: title || undefined,
    percent,
  };
}

export function signalDir(userData: string): string {
  return path.join(userData, 'signals');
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