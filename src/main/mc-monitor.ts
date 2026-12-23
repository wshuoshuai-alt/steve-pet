// Minecraft 存档监控：本机 TCP 接收 Forge 模组推送的快照，评估阈值并产生合并提醒。
import net from 'node:net';
import type { McMonitorEntry, McMonitorRuleSnapshot, McMonitorState, McSnapshotPayload } from '../shared/mc-monitor';
import {
  MC_MONITOR_HOST, MC_MONITOR_MAX_LINE, MC_MONITOR_PORT, buildMonitorAlert, parseMcSnapshotPayload, ruleTriggered,
} from '../shared/mc-monitor';

export interface McMonitorAlert {
  monitorId: string;
  kind: 'new' | 'repeat';
  title: string;
  text: string;
  world: string;
  monitor: McMonitorEntry;
  activeRules: McMonitorRuleSnapshot[];
}

interface MonitorEvalState {
  /** 规则键 → 是否已提醒且仍处于触发中；新键出现或由 false→true 视为新触发。 */
  active: Map<string, boolean>;
  lastAlertAt: number;
}

function ruleKey(rule: McMonitorRuleSnapshot, index: number): string {
  return `${rule.type}|${rule.id}|${rule.unit}|${rule.op}|${rule.threshold}|${index}`;
}

/** 纯逻辑阈值求值器：合并同一监控器的多条触发规则、恢复重置、未恢复按分钟重复提醒。 */
export class McMonitorEvaluator {
  private states = new Map<string, MonitorEvalState>();

  reset(): void {
    this.states.clear();
  }

  ingest(snapshot: McSnapshotPayload, now: number, repeatMinutes: number): McMonitorAlert[] {
    const alerts: McMonitorAlert[] = [];
    const seen = new Set<string>();
    for (const monitor of snapshot.monitors) {
      seen.add(monitor.id);
      // 不可用或存在冲突时不评估、不修改已有触发状态；恢复后若仍触发且之前已提醒过则不重复报新警报。
      if (!monitor.available || monitor.conflict) continue;
      let state = this.states.get(monitor.id);
      if (!state) {
        state = { active: new Map(), lastAlertAt: 0 };
        this.states.set(monitor.id, state);
      }
      const activeRules: McMonitorRuleSnapshot[] = [];
      const nextActive = new Map<string, boolean>();
      let hasNewTrigger = false;
      monitor.rules.forEach((rule, index) => {
        if (!ruleTriggered(rule)) return;
        const key = ruleKey(rule, index);
        activeRules.push(rule);
        nextActive.set(key, true);
        if (state!.active.get(key) !== true) hasNewTrigger = true;
      });
      state.active = nextActive;
      if (activeRules.length === 0) {
        // 全部恢复：重置重复计时；下次再触发算新提醒。
        state.lastAlertAt = 0;
        continue;
      }
      const intervalMs = Math.max(0, repeatMinutes) * 60_000;
      let kind: 'new' | 'repeat' | null = null;
      if (hasNewTrigger) kind = 'new';
      else if (intervalMs > 0 && state.lastAlertAt > 0 && now - state.lastAlertAt >= intervalMs) kind = 'repeat';
      if (!kind) continue;
      state.lastAlertAt = now;
      const { title, text } = buildMonitorAlert(monitor.label, activeRules);
      alerts.push({
        monitorId: monitor.id,
        kind,
        title,
        text,
        world: snapshot.world,
        monitor,
        activeRules,
      });
    }
    // 监控器已从快照中移除（容器/存档卸载或被拆除）：清掉评估状态。
    for (const id of [...this.states.keys()]) {
      if (!seen.has(id)) this.states.delete(id);
    }
    return alerts;
  }
}

export interface McMonitorServiceOptions {
  host?: string;
  port?: number;
  getRepeatMinutes?: () => number;
  onState?: (state: McMonitorState) => void;
  onAlert?: (alert: McMonitorAlert) => void;
  log?: (message: string, data?: Record<string, unknown>) => void;
  now?: () => number;
  /** 超过该时长没收到快照就判定为离线；默认 4500ms。 */
  staleMs?: number;
}

/** 本机 TCP（默认 127.0.0.1:47800）监听模组 NDJSON 快照，并维护给面板展示的状态。 */
export class McMonitorService {
  private readonly host: string;
  private readonly port: number;
  private readonly getRepeatMinutes: () => number;
  private readonly onState?: (state: McMonitorState) => void;
  private readonly onAlert?: (alert: McMonitorAlert) => void;
  private readonly log?: (message: string, data?: Record<string, unknown>) => void;
  private readonly now: () => number;
  private readonly staleMs: number;
  private readonly evaluator = new McMonitorEvaluator();
  private server: net.Server | null = null;
  private sockets = new Set<net.Socket>();
  private buffers = new WeakMap<net.Socket, string>();
  private staleTimer: NodeJS.Timeout | null = null;
  private enabled = false;
  private listening = false;
  private connected = false;
  private world = '';
  private player = '';
  private lastSnapshotAt: number | null = null;
  private monitors: McMonitorEntry[] = [];
  private error: string | undefined;

  constructor(options: McMonitorServiceOptions = {}) {
    this.host = options.host ?? MC_MONITOR_HOST;
    this.port = options.port ?? MC_MONITOR_PORT;
    this.getRepeatMinutes = options.getRepeatMinutes ?? (() => 0);
    this.onState = options.onState;
    this.onAlert = options.onAlert;
    this.log = options.log;
    this.now = options.now ?? (() => Date.now());
    this.staleMs = options.staleMs ?? 4500;
  }

  get enabledState(): boolean {
    return this.enabled;
  }

  state(): McMonitorState {
    const state: McMonitorState = {
      enabled: this.enabled,
      listening: this.listening,
      connected: this.connected,
      world: this.world,
      player: this.player,
      lastSnapshotAt: this.lastSnapshotAt === null ? null : new Date(this.lastSnapshotAt).toISOString(),
      repeatMinutes: this.getRepeatMinutes(),
      monitors: this.monitors,
    };
    if (this.error) state.error = this.error;
    return state;
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) {
      this.emitState();
      return;
    }
    this.enabled = enabled;
    if (enabled) {
      this.start();
    } else {
      this.shutdownRuntime();
      this.log?.('mc-monitor-disabled', {});
      this.emitState();
    }
  }

  /** 重复提醒间隔变化：只通知面板刷新，不改动当前评估状态。 */
  notifySettingsChanged(): void {
    this.emitState();
  }

  start(): void {
    if (!this.enabled || this.server) return;
    this.error = undefined;
    const server = net.createServer((socket) => this.handleConnection(socket));
    this.server = server;
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (this.server === server) this.server = null;
      this.listening = false;
      this.error = error.code === 'EADDRINUSE'
        ? `端口 ${this.port} 已被占用，存档监控无法监听`
        : `存档监控监听失败：${error.message}`;
      this.log?.('mc-monitor-listen-error', { code: error.code ?? '', message: error.message });
      this.emitState();
    });
    server.on('listening', () => {
      if (this.server !== server) return;
      this.listening = true;
      this.error = undefined;
      this.log?.('mc-monitor-listening', { host: this.host, port: this.port });
      this.emitState();
    });
    server.listen(this.port, this.host);
    this.startStaleTimer();
  }

  stop(): void {
    this.enabled = false;
    this.shutdownRuntime();
  }

  private shutdownRuntime(): void {
    if (this.staleTimer) {
      clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
    for (const socket of this.sockets) {
      try { socket.destroy(); } catch { /* ignore */ }
    }
    this.sockets.clear();
    this.buffers = new WeakMap();
    if (this.server) {
      const server = this.server;
      this.server = null;
      try { server.close(); } catch { /* ignore */ }
    }
    this.listening = false;
    this.connected = false;
    this.world = '';
    this.player = '';
    this.lastSnapshotAt = null;
    this.monitors = [];
    this.evaluator.reset();
    this.error = undefined;
  }

  private startStaleTimer(): void {
    if (this.staleTimer) return;
    this.staleTimer = setInterval(() => {
      if (this.connected && this.lastSnapshotAt !== null && this.now() - this.lastSnapshotAt > this.staleMs) {
        this.connected = false;
        this.emitState();
      }
    }, 1000);
    this.staleTimer.unref?.();
  }

  private handleConnection(socket: net.Socket): void {
    socket.setNoDelay(true);
    this.sockets.add(socket);
    this.buffers.set(socket, '');
    if (!this.connected) {
      this.connected = true;
      this.error = undefined;
      this.emitState();
    }
    socket.on('data', (chunk) => {
      if (!this.enabled) return;
      const previous = this.buffers.get(socket) ?? '';
      let buffer = previous + chunk.toString('utf8');
      if (buffer.length > MC_MONITOR_MAX_LINE * 4) {
        // 对端异常刷屏：丢弃这行脏数据并断开，避免内存被撑爆。
        buffer = '';
        this.buffers.set(socket, '');
        socket.destroy();
        return;
      }
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) this.handleLine(line);
        newline = buffer.indexOf('\n');
      }
      // 单行超长且没换行：直接截断丢弃，防止无限增长。
      if (buffer.length > MC_MONITOR_MAX_LINE) buffer = '';
      this.buffers.set(socket, buffer);
    });
    const drop = (): void => {
      if (!this.sockets.delete(socket)) return;
      this.buffers.delete(socket);
      if (this.sockets.size === 0 && this.connected) {
        this.connected = false;
        this.emitState();
      }
    };
    socket.on('close', drop);
    socket.on('error', drop);
  }

  private handleLine(line: string): void {
    const payload = parseMcSnapshotPayload(line);
    if (!payload) return;
    const now = this.now();
    this.world = payload.world;
    this.player = payload.player;
    this.monitors = payload.monitors;
    this.lastSnapshotAt = now;
    if (!this.connected) this.connected = true;
    const alerts = this.evaluator.ingest(payload, now, this.getRepeatMinutes());
    this.emitState();
    for (const alert of alerts) {
      this.log?.('mc-monitor-alert', {
        monitorId: alert.monitorId,
        kind: alert.kind,
        title: alert.title,
        world: alert.world,
      });
      try {
        this.onAlert?.(alert);
      } catch (error) {
        this.log?.('mc-monitor-alert-failed', { message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  private emitState(): void {
    try {
      this.onState?.(this.state());
    } catch (error) {
      this.log?.('mc-monitor-state-failed', { message: error instanceof Error ? error.message : String(error) });
    }
  }
}