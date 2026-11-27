// 广播管线：把"哪个窗口该收什么"集中到一张表，并把同一拍内的重复快照合并成一次序列化 + 一次 send。
// 以前 main.ts 里每个 broadcastX 自己 for 循环窗口，世界层一次 tick 里多次变更就会重复 snapshot/JSON；
// 现在高频通道（world/inventory/equipment/survival）走 schedule，同一 key 在 8ms 窗口内只保留最后一次 producer。
import type { BrowserWindow } from 'electron';

export type BroadcastRole = 'pet' | 'reminder' | 'dashboard' | 'world';

type WindowSource = () => BrowserWindow | undefined;
type Producer = () => unknown;

interface QueuedSend {
  roles: BroadcastRole[];
  channel: string;
  produce: Producer;
}

export class BroadcastPipeline {
  private sources = new Map<BroadcastRole, WindowSource>();
  private queued = new Map<string, QueuedSend>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private delayMs: number;

  constructor(delayMs = 8) {
    this.delayMs = delayMs;
  }

  register(role: BroadcastRole, source: WindowSource): void {
    this.sources.set(role, source);
  }

  send(roles: BroadcastRole[], channel: string, payload: unknown): void {
    if (payload === undefined) return;
    for (const role of roles) {
      const window = this.sources.get(role)?.();
      if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
    }
  }

  /** 同一 key 的连续调用只保留最后一次 producer，下一次 flush 统一发送。 */
  schedule(key: string, roles: BroadcastRole[], channel: string, produce: Producer): void {
    this.queued.set(key, { roles, channel, produce });
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const pending = [...this.queued.values()];
    this.queued.clear();
    for (const item of pending) this.send(item.roles, item.channel, item.produce());
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.queued.clear();
  }
}
