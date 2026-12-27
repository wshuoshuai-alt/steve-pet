import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * 窗口桥：向 Windows 要一份"别的软件窗口在哪、盖没盖满屏"的几何信息，
 * 顺带能帮我们把某个窗口压到最底层或抬到最顶层。
 *
 * 只读句柄、矩形和状态位，不截屏、不读像素、不读窗口标题。
 * 常驻一个 PowerShell 子进程，默认每 250ms 吐一行 JSON；命令通过 stdin 送过去。
 * 坐着跟窗口这种需要跟手的场景可以用 setRate() 临时提到 60ms 一档。
 */

export interface ForeignWindow {
  hwnd: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 盖满整个显示器（真全屏）。 */
  fullscreen: boolean;
  /** 最大化，或盖满整个工作区（任务栏之上）。 */
  maximized: boolean;
  /** 枚举顺序，0 是最上层。 */
  z: number;
  /** WS_EX_TOPMOST：这个窗口自己也置顶（能盖住同为置顶的史蒂夫/悬浮球）。 */
  topmost?: boolean;
  /** 前台进程可执行文件名（小写，如 javaw.exe）；只读，不碰内存。 */
  process: string;
  /** 物理像素矩形：截图吸附按显示器缩放统一换算，跨 DPI 屏不会偏。 */
  px?: number;
  py?: number;
  pw?: number;
  ph?: number;
}

export type ZMode = 'top' | 'bottom' | 'normal';

const PROBE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class PetWinProbe {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO {
    public uint cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags;
  }
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFO mi);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT v, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  // Keep this script pure ASCII: powershell.exe 5.1 reads the temp file with the OEM code page,
  // multi-byte comments would swallow the following line and break the C# compile.
  // Force per-monitor DPI awareness so GetWindowRect / GetMonitorInfo / DWM / SetWindowPos all
  // speak physical pixels; rectangles are then divided by the window DPI scale to match Electron DIP.
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  // Process image name only: used to tell a fullscreen game apart from a fullscreen
  // browser / player / meeting app. No memory reads, no module enumeration.
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, EntryPoint="QueryFullProcessImageNameW")]
  public static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);

  public static string ProcessName(uint pid) {
    IntPtr h = IntPtr.Zero;
    try {
      h = OpenProcess(0x1000, false, pid);
      if (h == IntPtr.Zero) return "";
      var sb = new StringBuilder(320);
      int len = 320;
      if (!QueryFullProcessImageName(h, 0, sb, ref len)) return "";
      string full = sb.ToString();
      int cut = full.LastIndexOf('\\');
      return (cut >= 0 ? full.Substring(cut + 1) : full).ToLowerInvariant();
    } catch { return ""; }
    finally { if (h != IntPtr.Zero) CloseHandle(h); }
  }

  static bool dpiReady;

  static void EnsureDpiAware() {
    if (dpiReady) return;
    dpiReady = true;
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
  }

  const uint SWP_NOSIZE = 0x0001;
  const uint SWP_NOMOVE = 0x0002;
  const uint SWP_NOACTIVATE = 0x0010;
  const uint SWP_NOOWNERZORDER = 0x0200;

  static bool IsShellClass(string cls) {
    return cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd"
      || cls == "Shell_SecondaryTrayWnd" || cls == "DV2ControlHost";
  }

  public static string Snapshot(uint excludePid) {
    EnsureDpiAware();
    var sb = new StringBuilder(4096);
    sb.Append("{\"t\":\"snap\",\"windows\":[");
    bool first = true;
    int z = 0;
    EnumWindows((h, p) => {
      if (h == IntPtr.Zero || h == GetShellWindow()) return true;
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked = 0;
      DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (cloaked != 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(h, out pid);
      if (pid == excludePid) return true;
      long style = (long)GetWindowLong(h, -16);
      if ((style & 0x40000000L) != 0) return true;
      long ex = (long)GetWindowLong(h, -20);
      if ((ex & 0x20L) != 0) return true;
      if ((ex & 0x80L) != 0) return true;
      if ((ex & 0x08000000L) != 0) return true;
      if (GetWindowTextLength(h) == 0) return true;
      var cls = new StringBuilder(128);
      GetClassName(h, cls, 128);
      if (IsShellClass(cls.ToString())) return true;
      RECT r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) {
        if (!GetWindowRect(h, out r)) return true;
      }
      int w = r.Right - r.Left;
      int hh = r.Bottom - r.Top;
      if (w < 120 || hh < 60 || w > 20000 || hh > 20000) return true;
      if (r.Right <= 0 || r.Bottom <= 0) return true;
      IntPtr mon = MonitorFromWindow(h, 2);
      MONITORINFO mi = new MONITORINFO();
      mi.cbSize = (uint)Marshal.SizeOf(typeof(MONITORINFO));
      bool fs = false, mx = IsZoomed(h);
      if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref mi)) {
        long monW = mi.rcMonitor.Right - mi.rcMonitor.Left;
        long monH = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
        long monArea = monW * monH;
        long waW = mi.rcWork.Right - mi.rcWork.Left;
        long waH = mi.rcWork.Bottom - mi.rcWork.Top;
        long waArea = waW * waH;
        if (monArea > 0) {
          long coverMon = (long)Math.Max(0, Math.Min(r.Right, mi.rcMonitor.Right) - Math.Max(r.Left, mi.rcMonitor.Left))
            * (long)Math.Max(0, Math.Min(r.Bottom, mi.rcMonitor.Bottom) - Math.Max(r.Top, mi.rcMonitor.Top));
          if (coverMon >= monArea * 0.98) fs = true;
          long coverWa = (long)Math.Max(0, Math.Min(r.Right, mi.rcWork.Right) - Math.Max(r.Left, mi.rcWork.Left))
            * (long)Math.Max(0, Math.Min(r.Bottom, mi.rcWork.Bottom) - Math.Max(r.Top, mi.rcWork.Top));
          if (waArea > 0 && coverWa >= waArea * 0.98) mx = true;
        }
      }
      if (!first) sb.Append(',');
      first = false;
      // physical pixels -> DIP, the same space as the Electron world canvas.
      double dpi = GetDpiForWindow(h);
      if (dpi <= 0) dpi = 96;
      double scale = dpi / 96.0;
      int dx = (int)Math.Round(r.Left / scale);
      int dy = (int)Math.Round(r.Top / scale);
      int dw = (int)Math.Round(w / scale);
      int dh = (int)Math.Round(hh / scale);
      sb.Append("{\"h\":\"").Append(h.ToInt64().ToString("X"))
        .Append("\",\"x\":").Append(dx)
        .Append(",\"y\":").Append(dy)
        .Append(",\"w\":").Append(dw)
        .Append(",\"hh\":").Append(dh)
        .Append(",\"px\":").Append(r.Left)
        .Append(",\"py\":").Append(r.Top)
        .Append(",\"pw\":").Append(w)
        .Append(",\"ph\":").Append(hh)
        .Append(",\"fs\":").Append(fs ? "1" : "0")
        .Append(",\"mx\":").Append(mx ? "1" : "0")
        .Append(",\"z\":").Append(z)
        .Append(",\"tm\":").Append((ex & 0x8L) != 0 ? 1 : 0)
        .Append(",\"p\":\"").Append(z < 8 ? ProcessName(pid) : "").Append("\"}");
      z += 1;
      return true;
    }, IntPtr.Zero);
    sb.Append("],\"fg\":").Append(ForegroundJson(excludePid)).Append("}");
    return sb.ToString();
  }

  /** Foreground window is reported separately: the pet is always topmost, so z=0 in the enum is often the pet. */
  public static string ForegroundJson(uint excludePid) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || h == GetShellWindow() || !IsWindowVisible(h) || IsIconic(h)) return "null";
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    if (pid == excludePid) return "null";
    RECT r;
    if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) {
      if (!GetWindowRect(h, out r)) return "null";
    }
    int w = r.Right - r.Left;
    int hh = r.Bottom - r.Top;
    if (w < 120 || hh < 60) return "null";    bool fs = false, mx = IsZoomed(h);
    IntPtr mon = MonitorFromWindow(h, 2);
    MONITORINFO mi = new MONITORINFO();
    mi.cbSize = (uint)Marshal.SizeOf(typeof(MONITORINFO));
    if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref mi)) {
      long monArea = (long)(mi.rcMonitor.Right - mi.rcMonitor.Left) * (mi.rcMonitor.Bottom - mi.rcMonitor.Top);
      if (monArea > 0) {
        long cover = (long)Math.Max(0, Math.Min(r.Right, mi.rcMonitor.Right) - Math.Max(r.Left, mi.rcMonitor.Left))
          * (long)Math.Max(0, Math.Min(r.Bottom, mi.rcMonitor.Bottom) - Math.Max(r.Top, mi.rcMonitor.Top));
        if (cover >= monArea * 0.98) fs = true;
      }
      long waArea = (long)(mi.rcWork.Right - mi.rcWork.Left) * (mi.rcWork.Bottom - mi.rcWork.Top);
      if (waArea > 0) {
        long coverWa = (long)Math.Max(0, Math.Min(r.Right, mi.rcWork.Right) - Math.Max(r.Left, mi.rcWork.Left))
          * (long)Math.Max(0, Math.Min(r.Bottom, mi.rcWork.Bottom) - Math.Max(r.Top, mi.rcWork.Top));
        if (coverWa >= waArea * 0.98) mx = true;
      }
    }
    double dpi = GetDpiForWindow(h);
    if (dpi <= 0) dpi = 96;
    double scale = dpi / 96.0;
    return "{\"h\":\"" + h.ToInt64().ToString("X") + "\",\"x\":" + (int)Math.Round(r.Left / scale)
      + ",\"y\":" + (int)Math.Round(r.Top / scale)
      + ",\"w\":" + (int)Math.Round(w / scale)
      + ",\"hh\":" + (int)Math.Round(hh / scale)
      + ",\"fs\":" + (fs ? "1" : "0")
      + ",\"mx\":" + (mx ? "1" : "0")
      + ",\"p\":\"" + ProcessName(pid) + "\"}";
  }

  public static bool SetZ(IntPtr h, int after) {
    return SetWindowPos(h, new IntPtr(after), 0, 0, 0, 0,
      SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
  }

  // GW_HWNDPREV = 3, GW_HWNDNEXT = 1: used to tell whether the window already sits
  // at the top/bottom end of the z order.
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);

  public static bool HasWindowAbove(IntPtr h) {
    return HasBlockingWindow(h, 3);
  }

  public static bool HasWindowBelow(IntPtr h) {
    return HasBlockingWindow(h, 1);
  }

  static bool IsShellHelperClass(string cls) {
    return IsShellClass(cls)
      || cls == "ThumbnailDeviceHelperWnd"
      || cls == "Shell_InputSwitchTopLevelWindow"
      || cls == "EdgeUiInputTopWndClass"
      || cls == "MultitaskingViewFrame";
  }

  // Only a real visible window overlapping us counts as blocking. Shell helpers such as
  // the always-topmost 1x1 ThumbnailDeviceHelperWnd must not make HasWindowAbove always
  // true, otherwise the pin loop calls SetWindowPos every 1.6s and rebuilds the layered
  // window composition surface (visible stutter while dragging).
  static bool HasBlockingWindow(IntPtr h, uint cmd) {
    RECT self;
    if (!GetWindowRect(h, out self)) return false;
    var seen = new HashSet<IntPtr>();
    IntPtr w = GetWindow(h, cmd);
    // GHWNDNEXT on some shell windows loops back to itself, so always bound the walk.
    for (int i = 0; w != IntPtr.Zero && i < 4096; i++) {
      if (!seen.Add(w)) break;
      if (IsWindowVisible(w) && !IsIconic(w)) {
        RECT r;
        if (GetWindowRect(w, out r)
            && r.Left < self.Right && r.Right > self.Left
            && r.Top < self.Bottom && r.Bottom > self.Top) {
          var cls = new StringBuilder(128);
          GetClassName(w, cls, 128);
          if (!IsShellHelperClass(cls.ToString())) return true;
        }
      }
      w = GetWindow(w, cmd);
    }
    return false;
  }
}
'@ -Language CSharp

$parentPid = 0
if ($args.Length -ge 1) { $parentPid = [uint32]$args[0] }

$gameExeCache = @()
$lastGameScan = [DateTime]::MinValue

function Read-GameExeNames {
  $names = @()
  try {
    $root = 'HKCU:\System\GameConfigStore\Children'
    if (Test-Path -LiteralPath $root) {
      Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue | ForEach-Object {
        $prop = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
        $exe = $prop.MatchedExeFullPath
        if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) {
          $name = [IO.Path]::GetFileName($exe).ToLowerInvariant()
          if ($name -and $name.EndsWith('.exe')) { $names += $name }
        }
      }
    }
  } catch { }
  return @($names | Sort-Object -Unique)
}

function Get-GameJson {
  if ($gameExeCache.Count -eq 0) { return '[]' }
  $items = @()
  foreach ($name in $gameExeCache) {
    $items += '"' + $name.Replace('\', '\\').Replace('"', '\"') + '"'
  }
  return '[' + ($items -join ',') + ']'
}

function Get-FullSnapshot {
  $json = [PetWinProbe]::Snapshot($parentPid)
  return $json.Substring(0, $json.Length - 1) + ',"games":' + (Get-GameJson) + '}'
}

$lastGameScan = [DateTime]::Now
$gameExeCache = Read-GameExeNames

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $reader.ReadLineAsync()
$pins = @{}
$pinRetryAt = @{}
$tick = 0
$sleepMs = 400

while ($true) {
  if ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { break }
    $parts = $line.Trim().Split(' ')
    if ($parts.Length -ge 3 -and $parts[0] -eq 'Z') {
      $hwndText = $parts[1]
      $mode = $parts[2]
      $after = 0
      if ($mode -eq 'top') { $after = -1 }
      elseif ($mode -eq 'bottom') { $after = 1 }
      elseif ($mode -eq 'normal') { $after = -2 }
      else { $after = 0 }
      $handle = [IntPtr]([Convert]::ToInt64($hwndText, 16))
      [void][PetWinProbe]::SetZ($handle, $after)
      $pinRetryAt.Remove($hwndText)
      if ($mode -eq 'normal') { $pins.Remove($hwndText) }
      else { $pins[$hwndText] = $mode }
    } elseif ($parts[0] -eq 'X') {
      break
    } elseif ($parts[0] -eq 'S') {
      # Emit an immediate snapshot: screenshot snapping needs current window positions.
      [Console]::Out.WriteLine((Get-FullSnapshot))
      [Console]::Out.Flush()
    } elseif ($parts[0] -eq 'R' -and $parts.Length -ge 2) {
      $r = [int]$parts[1]
      if ($r -lt 40) { $r = 40 }
      if ($r -gt 1000) { $r = 1000 }
      $sleepMs = $r
    }
    $pending = $reader.ReadLineAsync()
  }

  $tick = $tick + 1
  if (($tick % 4) -eq 0 -and $pins.Count -gt 0) {
    foreach ($key in @($pins.Keys)) {
      $handle = [IntPtr]([Convert]::ToInt64($key, 16))
      if ($handle -eq [IntPtr]::Zero) { continue }
      $retryAt = $pinRetryAt[$key]
      if ($retryAt -and [DateTime]::UtcNow -lt $retryAt) { continue }
      # Only re-assert when a real overlapping window was pushed above/below us.
      # After SetZ, if a higher-privilege window still blocks us, back off for 10s
      # instead of rebuilding the composition surface every 1.6s.
      if ($pins[$key] -eq 'top') {
        if ([PetWinProbe]::HasWindowAbove($handle)) {
          [void][PetWinProbe]::SetZ($handle, -1)
          if ([PetWinProbe]::HasWindowAbove($handle)) { $pinRetryAt[$key] = [DateTime]::UtcNow.AddSeconds(10) }
          else { $pinRetryAt.Remove($key) }
        } else { $pinRetryAt.Remove($key) }
      } else {
        if ([PetWinProbe]::HasWindowBelow($handle)) {
          [void][PetWinProbe]::SetZ($handle, 1)
          if ([PetWinProbe]::HasWindowBelow($handle)) { $pinRetryAt[$key] = [DateTime]::UtcNow.AddSeconds(10) }
          else { $pinRetryAt.Remove($key) }
        } else { $pinRetryAt.Remove($key) }
      }
    }
  }

  if (([DateTime]::Now - $lastGameScan).TotalSeconds -ge 30) {
    $lastGameScan = [DateTime]::Now
    $gameExeCache = Read-GameExeNames
  }

  $json = Get-FullSnapshot
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
  # Wait for the next command or timeout: Z-order commands must apply immediately.
  [void]$pending.Wait($sleepMs)
}
`;

export class WindowsBridge extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | undefined;
  private scriptPath: string | undefined;
  private scriptDir: string | undefined;
  private windows: ForeignWindow[] = [];
  private available = false;
  private lastSignature = '';
  private lastDataAt = 0;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private rateMs = 400;
  private readBuffer = '';
  private queuedSnapshot = '';
  private ingestTimer: ReturnType<typeof setTimeout> | undefined;
  private lastIngestAt = 0;

  get ready(): boolean { return this.available; }

  /** 最近一次快照的时间戳；截图前用它判断是否已经收到新数据。 */
  get snapshotAt(): number { return this.lastDataAt; }

  get list(): readonly ForeignWindow[] { return this.windows; }

  start(parentPid: number): void {
    if (this.started) return;
    this.started = true;
    try {
      // 上次被强杀会留下 steve-pet-win-* 目录，启动时顺手清掉（单实例应用，不会误删在用的）。
      const base = tmpdir();
      for (const entry of readdirSync(base)) {
        if (!entry.startsWith('steve-pet-win-')) continue;
        try { rmSync(path.join(base, entry), { recursive: true, force: true }); } catch { /* ignore */ }
      }
      const dir = mkdtempSync(path.join(base, 'steve-pet-win-'));
      this.scriptDir = dir;
      this.scriptPath = path.join(dir, 'window-probe.ps1');
      // PowerShell 5.1 reads UTF-8 scripts without a BOM using the local code page;
      // non-ASCII comments can swallow the following newline and comment out Wait().
      // The probe script is kept pure ASCII and written with a BOM as a second guard.
      writeFileSync(this.scriptPath, `\uFEFF${PROBE_SCRIPT}`, 'utf8');
    } catch (error) {
      this.fail(error);
      return;
    }
    try {
      this.child = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath, String(parentPid),
      ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      this.fail(error);
      return;
    }
    this.rateMs = 400;
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.receive(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      const text = String(chunk).trim();
      if (text) console.error('window-bridge-stderr', text.slice(0, 400));
    });
    this.child.on('error', (error) => this.fail(error));
    this.child.on('exit', (code) => {
      this.available = false;
      this.child = undefined;
      const dir = this.scriptDir;
      this.scriptDir = undefined;
      if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
      if (!this.started) return;
      this.emit('unavailable', new Error(`window bridge exited (${code ?? 'null'})`));
    });    this.watchdog = setInterval(() => {
      if (this.available && Date.now() - this.lastDataAt > 6000) {
        this.available = false;
        this.windows = [];
        this.emit('unavailable', new Error('window bridge timeout'));
      }
    }, 2000);
  }

  stop(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = undefined;
    if (this.ingestTimer) { clearTimeout(this.ingestTimer); this.ingestTimer = undefined; }
    this.readBuffer = '';
    this.queuedSnapshot = '';
    const child = this.child;
    this.child = undefined;
    const cleanupDir = (): void => {
      const dir = this.scriptDir;
      this.scriptDir = undefined;
      if (!dir) return;
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    };
    if (!child) { cleanupDir(); this.started = false; return; }
    try { child.stdin.write('X\n'); } catch { /* ignore */ }
    setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      cleanupDir();
    }, 300);
    this.started = false;
  }

  /** 当前前台窗口；自己家窗口时是 null。 */
  foreground: ForeignWindow | null = null;

  /** Windows 游戏栏记录里现存游戏的 exe 小写名单（每 30 秒刷新）。 */
  private gameProcessesSet: ReadonlySet<string> = new Set();
  get gameProcesses(): ReadonlySet<string> { return this.gameProcessesSet; }

  setZ(hwnd: string, mode: ZMode): boolean {
    if (!this.child || !this.available) return false;
    try {
      this.child.stdin.write(`Z ${hwnd} ${mode}\n`);
      return true;
    } catch {
      return false;
    }
  }

  /** 让窗口桥立刻吐一次快照；截图吸附用，避免拿到 400ms 前的旧坐标。 */
  requestSnapshot(): boolean {
    if (!this.child || !this.available) return false;
    try {
      this.child.stdin.write('S\n');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 临时改采样间隔（毫秒，40~1000）。
   * 坐着跟窗口拖动时要跟手，调到 40ms 左右；跳下来再调回 400ms，平时别白烧 CPU。
   */
  setRate(ms: number): void {
    const clamped = Math.min(1000, Math.max(40, Math.round(ms)));
    if (clamped === this.rateMs) return;
    this.rateMs = clamped;
    try { this.child?.stdin.write(`R ${clamped}\n`); } catch { /* ignore */ }
  }

  private fail(error: unknown): void {
    this.available = false;
    this.gameProcessesSet = new Set();
    // 起不来就别把临时脚本留在盘上。
    const dir = this.scriptDir;
    this.scriptDir = undefined;
    if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
    this.emit('unavailable', error instanceof Error ? error : new Error(String(error)));
  }

  /** Accumulate stdout into complete lines; if a misbehaving probe floods, only keep the latest snapshot. */
  private receive(chunk: string): void {
    this.readBuffer += chunk;
    const lines = this.readBuffer.split(/\r?\n/);
    this.readBuffer = lines.pop() ?? '';
    let latest = '';
    for (const raw of lines) {
      const text = raw.trim();
      if (text.startsWith('{')) latest = text;
    }
    if (!latest) return;
    this.queuedSnapshot = latest;
    const wait = Math.max(0, 25 - (Date.now() - this.lastIngestAt));
    if (wait === 0) {
      this.flushSnapshot();
      return;
    }
    if (!this.ingestTimer) {
      this.ingestTimer = setTimeout(() => {
        this.ingestTimer = undefined;
        this.flushSnapshot();
      }, wait);
    }
  }

  private flushSnapshot(): void {
    const text = this.queuedSnapshot;
    this.queuedSnapshot = '';
    if (!text) return;
    this.lastIngestAt = Date.now();
    this.ingestLine(text);
  }

  private ingestLine(text: string): void {
    let parsed: { t?: string; windows?: Array<{ h: string; x: number; y: number; w: number; hh: number; px?: number; py?: number; pw?: number; ph?: number; fs: number; mx: number; z: number; tm?: number; p?: string }>; fg?: { h: string; x: number; y: number; w: number; hh: number; fs: number; mx: number; p?: string } | null; games?: unknown };
    try { parsed = JSON.parse(text); } catch { return; }
    if (parsed.t !== 'snap' || !Array.isArray(parsed.windows)) return;
    this.lastDataAt = Date.now();
    this.available = true;
    if (Array.isArray(parsed.games)) {
      const next = new Set<string>();
      for (const item of parsed.games) {
        if (typeof item === 'string' && item.toLowerCase().endsWith('.exe')) next.add(item.toLowerCase());
      }
      this.gameProcessesSet = next;
    }
    const fg = parsed.fg && Number.isFinite(parsed.fg.x) && Number.isFinite(parsed.fg.y) && parsed.fg.w > 0 && parsed.fg.hh > 0
      ? {
          hwnd: parsed.fg.h,
          x: Math.round(parsed.fg.x),
          y: Math.round(parsed.fg.y),
          w: Math.round(parsed.fg.w),
          h: Math.round(parsed.fg.hh),
          fullscreen: parsed.fg.fs === 1,
          maximized: parsed.fg.mx === 1,
          z: 0,
          process: typeof parsed.fg.p === 'string' ? parsed.fg.p : '',
        }
      : null;
    this.foreground = fg;
    const next: ForeignWindow[] = parsed.windows
      .filter((win) => Number.isFinite(win.x) && Number.isFinite(win.y) && win.w > 0 && win.hh > 0)
      .map((win) => ({
        hwnd: win.h,
        x: Math.round(win.x),
        y: Math.round(win.y),
        w: Math.round(win.w),
        h: Math.round(win.hh),
        fullscreen: win.fs === 1,
        maximized: win.mx === 1,
        z: win.z,
        topmost: win.tm === 1,
        process: typeof win.p === 'string' ? win.p : '',
        ...(Number.isFinite(win.px) && Number.isFinite(win.py) && Number.isFinite(win.pw) && Number.isFinite(win.ph)
          ? { px: Math.round(win.px as number), py: Math.round(win.py as number), pw: Math.round(win.pw as number), ph: Math.round(win.ph as number) }
          : {}),
      }));
    const signature = JSON.stringify(next);
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    this.windows = next;
    this.emit('windows', next);
  }
}
