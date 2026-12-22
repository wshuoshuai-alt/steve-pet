// 局域网 IP 挑选：优先真实网卡（私有网段），把 VPN / 虚拟机 / WSL 等虚拟网卡排到后面。
import { networkInterfaces } from 'node:os';

const VIRTUAL_ADAPTER = /(vethernet|vmware|virtualbox|vbox|hyper-v|wsl|docker|tailscale|zerotier|loopback|bridge|tap|tun|utun|bluetooth|npcap|radmin|hamachi)/i;

function isPrivateIPv4(address: string): boolean {
  if (address.startsWith('10.')) return true;
  if (address.startsWith('192.168.')) return true;
  const match = /^172\.(\d+)\./.exec(address);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

/** 返回本机候选 IPv4 地址（已去重、按推荐顺序排列）。 */
export function lanHosts(): string[] {
  const found: Array<{ address: string; score: number }> = [];
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      let score = 0;
      if (VIRTUAL_ADAPTER.test(name)) score -= 50;
      if (isPrivateIPv4(entry.address)) score += 10;
      if (entry.address.startsWith('192.168.')) score += 5;
      found.push({ address: entry.address, score });
    }
  }
  const unique = new Map<string, number>();
  for (const item of found) {
    unique.set(item.address, Math.max(unique.get(item.address) ?? -100, item.score));
  }
  return [...unique.entries()].sort((a, b) => b[1] - a[1]).map(([address]) => address);
}