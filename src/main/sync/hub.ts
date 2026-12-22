// 手机同步服务端（局域网通道）：HTTP /health + WebSocket /ws。
// 手机端是纯客户端：连上先收 welcome 快照；发 cmd 由主进程用现有规则执行；
// 电脑端状态一变就 scheduleBroadcast 推最新快照。断线重连后手机重放队列，同一 cmd id 幂等。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { SyncDeviceInfo } from '../../shared/contracts';
import {
  SYNC_DEFAULT_PORT,
  SYNC_MAX_CMD_ID,
  SYNC_MAX_PAYLOAD,
  SYNC_PORT_TRIES,
  SYNC_PROTOCOL_VERSION,
  parseSyncCommand,
  type SyncCommand,
  type SyncCommandResult,
  type SyncServerMessage,
  type SyncSnapshot,
  type SyncSnapshotData,
} from '../../shared/sync-protocol';
import type { SyncPairingStore } from './pairing';

interface ClientRecord {
  deviceId: string;
  deviceName: string;
  alive: boolean;
  /** 同一连接的消息按到达顺序串行处理：断线补发的队列命令不会并发乱序。 */
  chain: Promise<void>;
}

interface RecentCommand {
  ok: boolean;
  message?: string;
}

export interface SyncHubOptions {
  serverName: string;
  serverVersion: string;
  pairing: SyncPairingStore;
  getSnapshot: () => SyncSnapshotData;
  execute: (cmd: SyncCommand) => Promise<SyncCommandResult>;
  preferredPort?: number;
  host?: string;
  log?: (message: string, data?: Record<string, unknown>) => void;
  onChanged?: () => void;
}

export class SyncHub {
  private httpServer?: Server;
  private wss?: WebSocketServer;
  private readonly clients = new Map<WebSocket, ClientRecord>();
  private readonly recent = new Map<string, RecentCommand>();
  /** 正在执行中的命令：手机在电脑执行期间断线重发同 id 时等待同一份结果，不重复执行。 */
  private readonly inflight = new Map<string, Promise<RecentCommand>>();
  private broadcastTimer?: ReturnType<typeof setTimeout>;
  private pulseTimer?: ReturnType<typeof setInterval>;
  private starting?: Promise<void>;
  private rev = 0;
  private _running = false;
  private _port: number | null = null;
  private _error?: string;

  constructor(private readonly options: SyncHubOptions) {}

  get running(): boolean {
    return this._running;
  }

  get port(): number | null {
    return this._port;
  }

  get connectedCount(): number {
    return this.clients.size;
  }

  get lastError(): string | undefined {
    return this._error;
  }

  get enabled(): boolean {
    return this.options.pairing.enabled;
  }

  devices(): SyncDeviceInfo[] {
    return this.options.pairing.listDevices();
  }

  token(): string {
    return this.options.pairing.token;
  }

  async start(): Promise<void> {
    if (this._running) return;
    if (this.starting) return this.starting;
    this.starting = this.doStart().finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async doStart(): Promise<void> {
    if (!this.options.pairing.enabled) return;
    const host = this.options.host ?? '0.0.0.0';
    const basePort = this.options.preferredPort ?? SYNC_DEFAULT_PORT;
    const server = createServer((req: IncomingMessage, res: ServerResponse) => this.handleHttp(req, res));
    const wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: SYNC_MAX_PAYLOAD,
      perMessageDeflate: false,
    });
    // ws 会把底层 HTTP server 的 error 同步转发到 WebSocketServer；没有监听器就会变成未捕获异常，
    // 导致默认端口被占用时无法进入下一端口重试。运行时错误统一由下方的 server error 监听处理。
    wss.on('error', () => {});
    wss.on('connection', (socket, req) => { void this.handleConnection(socket, req); });

    let lastError: unknown;
    for (let offset = 0; offset < SYNC_PORT_TRIES; offset += 1) {
      const port = basePort + offset;
      try {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: NodeJS.ErrnoException) => {
            server.off('listening', onListening);
            reject(error);
          };
          const onListening = () => {
            server.off('error', onError);
            resolve();
          };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, host);
        });
        this._port = port;
        lastError = undefined;
        break;
      } catch (error) {
        lastError = error;
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') break;
      }
    }

    if (lastError) {
      this._error = lastError instanceof Error ? lastError.message : String(lastError);
      this.options.log?.('sync-start-failed', { error: this._error });
      try { wss.close(); server.close(); } catch { /* ignore */ }
      this.options.onChanged?.();
      return;
    }

    server.on('error', (error) => {
      this._error = error instanceof Error ? error.message : String(error);
      this.options.log?.('sync-server-error', { error: this._error });
      this.options.onChanged?.();
    });

    this.httpServer = server;
    this.wss = wss;
    this._running = true;
    this._error = undefined;
    this.pulseTimer = setInterval(() => this.pulse(), 20_000);
    this.options.log?.('sync-started', { port: this._port, host });
    this.options.onChanged?.();
  }

  stop(): void {
    if (this.broadcastTimer) { clearTimeout(this.broadcastTimer); this.broadcastTimer = undefined; }
    if (this.pulseTimer) { clearInterval(this.pulseTimer); this.pulseTimer = undefined; }
    for (const socket of this.clients.keys()) {
      try { socket.close(1001, 'server stopping'); } catch { /* ignore */ }
    }
    this.clients.clear();
    try { this.wss?.close(); } catch { /* ignore */ }
    try { this.httpServer?.close(); } catch { /* ignore */ }
    this.wss = undefined;
    this.httpServer = undefined;
    this._running = false;
    this._port = null;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.options.pairing.setEnabled(enabled);
    if (enabled) await this.start(); else this.stop();
    this.options.onChanged?.();
  }

  async regenerateToken(): Promise<void> {
    await this.options.pairing.regenerateToken();
    for (const socket of [...this.clients.keys()]) {
      try { socket.close(4001, 'token rotated'); } catch { /* ignore */ }
    }
    this.clients.clear();
    this.options.log?.('sync-token-rotated');
    this.options.onChanged?.();
  }

  async removeDevice(id: string): Promise<void> {
    await this.options.pairing.removeDevice(id);
    for (const [socket, record] of [...this.clients.entries()]) {
      if (record.deviceId !== id) continue;
      try { socket.close(4001, 'device removed'); } catch { /* ignore */ }
      this.clients.delete(socket);
    }
    this.options.onChanged?.();
  }

  /** 电脑端状态变化时调用：150ms 内合并成一次快照推送。 */
  scheduleBroadcast(delayMs = 150): void {
    if (!this._running || this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = undefined;
      if (!this._running || this.clients.size === 0) return;
      this.broadcastSnapshot(this.nextSnapshot());
    }, delayMs);
  }

  /** 补发一次快照：立刻做一轮存活检查（电脑休眠唤醒后旧连接已死，不等下一个 20 秒周期）。 */
  kick(): void {
    if (!this._running) return;
    this.pulse();
  }

  private pulse(): void {
    for (const [socket, record] of this.clients.entries()) {
      if (!record.alive) {
        socket.terminate();
        this.clients.delete(socket);
        continue;
      }
      record.alive = false;
      try { socket.ping(); } catch { /* ignore */ }
    }
    // 兜底：每 20 秒补一次快照，防止漏推或手机端休眠后状态过期。
    this.scheduleBroadcast(0);
  }

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      const body = JSON.stringify({
        ok: true,
        app: 'steve-pet-sync',
        protocol: SYNC_PROTOCOL_VERSION,
        name: this.options.serverName,
        version: this.options.serverVersion,
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'not found' }));
  }

  private async handleConnection(socket: WebSocket, req: IncomingMessage): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token');
    if (token !== this.options.pairing.token) {
      try { socket.close(4001, 'unauthorized'); } catch { /* ignore */ }
      return;
    }
    const deviceParam = url.searchParams.get('device') ?? undefined;
    const nameParam = url.searchParams.get('name') ?? '手机';
    let device: { id: string; name: string };
    try {
      device = await this.options.pairing.touchDevice(deviceParam, nameParam);
    } catch {
      try { socket.close(1011, 'server error'); } catch { /* ignore */ }
      return;
    }
    const record: ClientRecord = { deviceId: device.id, deviceName: device.name, alive: true, chain: Promise.resolve() };
    this.clients.set(socket, record);
    socket.on('pong', () => { record.alive = true; });
    socket.on('message', (data) => {
      record.chain = record.chain
        .then(() => this.handleMessage(socket, data))
        .catch(() => { /* 单条消息失败不影响后续消息与连接 */ });
    });
    socket.on('close', () => {
      if (this.clients.delete(socket)) this.options.onChanged?.();
    });
    socket.on('error', () => { this.clients.delete(socket); });
    const snapshot = this.nextSnapshot();
    this.send(socket, { type: 'welcome', protocol: SYNC_PROTOCOL_VERSION, rev: snapshot.rev, snapshot });
    this.options.log?.('sync-client-connected', { deviceId: device.id, name: device.name });
    this.options.onChanged?.();
  }

  private async handleMessage(socket: WebSocket, raw: unknown): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(raw));
    } catch {
      this.send(socket, { type: 'error', message: 'Invalid JSON' });
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.send(socket, { type: 'error', message: 'Invalid message' });
      return;
    }
    const message = parsed as Record<string, unknown>;
    if (message.type === 'ping') {
      this.send(socket, {
        type: 'pong',
        ...(typeof message.t === 'number' ? { t: message.t } : {}),
      });
      return;
    }
    if (message.type !== 'cmd') {
      this.send(socket, { type: 'error', message: 'Unknown message type' });
      return;
    }
    const id = message.id;
    if (typeof id !== 'string' || id.length < 1 || id.length > SYNC_MAX_CMD_ID) {
      this.send(socket, { type: 'error', message: 'Invalid command id' });
      return;
    }
    const cached = this.recent.get(id);
    if (cached) {
      // 断线重放：同一条命令不重复执行，直接把上次结果 + 当前快照还回去。
      const snapshot = this.buildSnapshot(false);
      this.send(socket, { type: 'cmdResult', id, ok: cached.ok, message: cached.message, rev: snapshot.rev, snapshot });
      return;
    }
    const running = this.inflight.get(id);
    if (running) {
      // 同一条命令还在执行中（例如执行期间断线、新连接重发）：等那一次的结果，不重复执行。
      const result = await running;
      const snapshot = this.buildSnapshot(false);
      this.send(socket, { type: 'cmdResult', id, ok: result.ok, message: result.message, rev: snapshot.rev, snapshot });
      return;
    }
    const job = (async (): Promise<RecentCommand> => {
      let result: SyncCommandResult;
      try {
        const cmd = parseSyncCommand(message.cmd);
        result = await this.options.execute(cmd);
      } catch (error) {
        result = { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      return { ok: result.ok, message: result.message };
    })();
    this.inflight.set(id, job);
    const outcome = await job;
    this.inflight.delete(id);
    this.rememberRecent(id, outcome);
    const snapshot = outcome.ok ? this.nextSnapshot() : undefined;
    this.send(socket, {
      type: 'cmdResult',
      id,
      ok: outcome.ok,
      ...(outcome.message === undefined ? {} : { message: outcome.message }),
      ...(snapshot ? { rev: snapshot.rev, snapshot } : {}),
    });
    if (snapshot) this.broadcastSnapshot(snapshot, socket);
  }

  private rememberRecent(id: string, result: RecentCommand): void {
    this.recent.set(id, result);
    while (this.recent.size > 300) {
      const oldest = this.recent.keys().next().value;
      if (oldest === undefined) break;
      this.recent.delete(oldest);
    }
  }

  private buildSnapshot(bump: boolean): SyncSnapshot {
    if (bump) this.rev += 1;
    return {
      ...this.options.getSnapshot(),
      protocol: SYNC_PROTOCOL_VERSION,
      rev: this.rev,
      generatedAt: new Date().toISOString(),
    };
  }

  private nextSnapshot(): SyncSnapshot {
    return this.buildSnapshot(true);
  }

  private broadcastSnapshot(snapshot: SyncSnapshot, except?: WebSocket): void {
    for (const socket of this.clients.keys()) {
      if (socket === except) continue;
      this.send(socket, { type: 'snapshot', rev: snapshot.rev, snapshot });
    }
  }

  private send(socket: WebSocket, message: SyncServerMessage): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // 发送失败交给 close / pulse 清理。
    }
  }
}