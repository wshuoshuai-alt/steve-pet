// 手机端局域网重新发现：电脑端监听 UDP 广播请求并回复当前端口与候选地址。
// 场景：校园网/家用路由器 DHCP 让电脑 IP 变了，手机只存着配对时的旧 IP，
// 重连旧 IP 连续失败后会发一条 UDP 广播找电脑，拿到新地址后自动改连。
import { createSocket, type Socket } from 'node:dgram';

export const SYNC_DISCOVERY_PORT = 39528;
export const SYNC_DISCOVERY_REQUEST = 'stevepet-discover-v1';

export interface SyncDiscoveryInfo {
  port: number;
  name: string;
  hosts: string[];
  version: string;
}

export class SyncDiscovery {
  private socket?: Socket;
  private _running = false;
  private _error?: string;

  constructor(private readonly getInfo: () => SyncDiscoveryInfo | undefined) {}

  get running(): boolean {
    return this._running;
  }

  get lastError(): string | undefined {
    return this._error;
  }

  start(): void {
    if (this._running || this.socket) return;
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', (error) => {
      this._error = error.message;
      this.socket = undefined;
      try { socket.close(); } catch { /* ignore */ }
    });
    socket.on('message', (message, rinfo) => {
      if (message.toString('utf8') !== SYNC_DISCOVERY_REQUEST) return;
      const info = this.getInfo();
      if (!info) return;
      const payload = JSON.stringify({ app: 'steve-pet-sync', ...info });
      try { socket.send(payload, rinfo.port, rinfo.address); } catch { /* ignore */ }
    });
    socket.on('listening', () => {
      this._running = true;
      this._error = undefined;
      try { socket.setBroadcast(true); } catch { /* ignore */ }
    });
    try {
      socket.bind(SYNC_DISCOVERY_PORT, '0.0.0.0');
      this.socket = socket;
    } catch (error) {
      this._error = error instanceof Error ? error.message : String(error);
      try { socket.close(); } catch { /* ignore */ }
    }
  }

  stop(): void {
    const socket = this.socket;
    this.socket = undefined;
    this._running = false;
    if (socket) {
      try { socket.close(); } catch { /* ignore */ }
    }
  }
}