import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { isCriticalProcessName, type BoostResult, type HeavyProcess, type SystemSnapshot } from '../../shared/efficiency';

const execFileAsync = promisify(execFile);

interface CpuTimes { idle: number; total: number; at: number }

function cpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  return { idle, total, at: Date.now() };
}

let lastCpu = cpuTimes();
let lastLoad = 0;
let firstCpuSample = true;
let cachedSnapshot: SystemSnapshot | undefined;
let cachedAt = 0;
let lastProcesses: HeavyProcess[] = [];
let lastProcessCpu = new Map<number, number>();
let lastProcessAt = 0;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function sampleCpuLoad(): number {
  const next = cpuTimes();
  if (firstCpuSample) {
    firstCpuSample = false;
    if (next.total > 0) lastLoad = clampPercent((1 - next.idle / next.total) * 100);
    lastCpu = next;
    return lastLoad;
  }
  const totalDelta = next.total - lastCpu.total;
  const idleDelta = next.idle - lastCpu.idle;
  const elapsed = next.at - lastCpu.at;
  if (totalDelta > 0 && elapsed >= 350) {
    lastLoad = clampPercent((1 - idleDelta / totalDelta) * 100);
    lastCpu = next;
  }
  return lastLoad;
}

export async function readSystemSnapshot(force = false): Promise<SystemSnapshot> {
  if (!force && cachedSnapshot && Date.now() - cachedAt < 1500) return cachedSnapshot;
  const total = os.totalmem();
  const free = os.freemem();
  const used = Math.max(0, total - free);
  const snapshot: SystemSnapshot = {
    cpuLoad: sampleCpuLoad(),
    cpuCores: Math.max(1, os.cpus().length),
    memUsed: used,
    memTotal: total,
    memPercent: total > 0 ? clampPercent((used / total) * 100) : 0,
    uptimeSeconds: Math.round(os.uptime()),
    sampledAt: new Date().toISOString(),
  };
  cachedSnapshot = snapshot;
  cachedAt = Date.now();
  return snapshot;
}

interface ProcessSample {
  Id?: unknown;
  ProcessName?: unknown;
  CPU?: unknown;
  WorkingSet64?: unknown;
}

const PROCESS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$items = @(Get-Process | Where-Object { $_.Id -gt 0 } | Sort-Object WorkingSet64 -Descending | Select-Object -First 60 Id, ProcessName, CPU, WorkingSet64)
ConvertTo-Json -InputObject $items -Compress
`;

export async function listHeavyProcesses(limit = 10, protectedPids: ReadonlySet<number> = new Set()): Promise<HeavyProcess[]> {
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PROCESS_SCRIPT], {
    timeout: 18_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  const text = String(stdout).trim();
  let parsed: unknown = [];
  try { parsed = text ? JSON.parse(text) : []; } catch { parsed = []; }
  const samples = (Array.isArray(parsed) ? parsed : [parsed]) as ProcessSample[];
  const at = Date.now();
  const elapsed = lastProcessAt ? Math.max(0.2, (at - lastProcessAt) / 1000) : 0;
  const cores = Math.max(1, os.cpus().length);
  const nextCpu = new Map<number, number>();
  const processes: HeavyProcess[] = [];
  for (const sample of samples) {
    const pid = Number(sample.Id);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
    const name = typeof sample.ProcessName === 'string' && sample.ProcessName.trim()
      ? sample.ProcessName.trim()
      : `PID ${pid}`;
    const cpuSeconds = Number(sample.CPU);
    if (Number.isFinite(cpuSeconds)) nextCpu.set(pid, cpuSeconds);
    const previous = lastProcessCpu.get(pid);
    const cpuPercent = elapsed && Number.isFinite(cpuSeconds) && previous !== undefined
      ? clampPercent(((cpuSeconds - previous) / elapsed / cores) * 100)
      : 0;
    const memBytes = Math.max(0, Number(sample.WorkingSet64) || 0);
    processes.push({
      pid,
      name,
      cpuPercent,
      memBytes,
      critical: isCriticalProcessName(name) || protectedPids.has(pid),
    });
  }
  lastProcessCpu = nextCpu;
  lastProcessAt = at;
  const sorted = processes
    .sort((a, b) => (b.memBytes + b.cpuPercent * 1024 * 1024) - (a.memBytes + a.cpuPercent * 1024 * 1024))
    .slice(0, Math.max(1, Math.min(20, limit)));
  lastProcesses = sorted;
  return sorted;
}

async function trimWorkingSets(pids: number[]): Promise<number> {
  const safePids = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))].slice(0, 40);
  if (!safePids.length) return 0;
  const script = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class StevePetTrim {
  [DllImport("psapi.dll")] public static extern int EmptyWorkingSet(IntPtr hProcess);
}
'@
$pids = @(${safePids.join(',')})
$count = 0
foreach ($id in $pids) {
  $p = Get-Process -Id $id
  if ($null -ne $p -and $p.Handle -ne $null) {
    if ([StevePetTrim]::EmptyWorkingSet($p.Handle) -ne 0) { $count++ }
    $p.Dispose()
  }
}
Write-Output $count
`;
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    timeout: 12_000, windowsHide: true, maxBuffer: 1024 * 1024,
  });
  return Number.parseInt(String(stdout).trim(), 10) || 0;
}

export async function boostSafe(pids: number[], clearCaches: () => Promise<void>): Promise<BoostResult> {
  const before = os.freemem();
  let trimmedCount = 0;
  try { trimmedCount = await trimWorkingSets(pids); } catch { /* 工作集整理失败不阻塞安全加速 */ }
  await clearCaches().catch(() => undefined);
  const after = os.freemem();
  const freedBytes = Math.max(0, after - before);
  cachedSnapshot = undefined;
  return {
    mode: 'safe',
    message: `已整理 ${trimmedCount} 个史蒂夫进程的工作集，并清空应用缓存。`,
    freedBytes,
    trimmedCount,
    killedCount: 0,
  };
}

export async function boostSystem(pids: number[], currentPid: number): Promise<BoostResult> {
  const unique = [...new Set(pids)].filter((pid) => Number.isInteger(pid) && pid > 0).slice(0, 10);
  const known = new Map(lastProcesses.map((item) => [item.pid, item]));
  if (!unique.length) throw new Error('没有选择要结束的进程');
  for (const pid of unique) {
    if (pid === currentPid) throw new Error('不能结束史蒂夫自身进程');
    const item = known.get(pid);
    if (!item) throw new Error(`进程 ${pid} 不在本次扫描结果中，请重新扫描`);
    if (item.critical) throw new Error(`${item.name} 是受保护进程，已阻止结束`);
  }
  let killedCount = 0;
  for (const pid of unique) {
    try {
      await execFileAsync('taskkill.exe', ['/PID', String(pid), '/F'], { timeout: 4000, windowsHide: true });
      killedCount += 1;
    } catch { /* 单个进程可能已退出或权限不足 */ }
  }
  cachedSnapshot = undefined;
  return {
    mode: 'system',
    message: killedCount ? `已结束 ${killedCount} 个进程。` : '选中的进程都没能结束，可能已经退出或权限不足。',
    freedBytes: 0,
    trimmedCount: 0,
    killedCount,
  };
}
