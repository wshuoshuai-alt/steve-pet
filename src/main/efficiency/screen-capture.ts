import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { desktopCapturer, screen, type BrowserWindow, type Display } from 'electron';

export interface CapturedDisplay {
  /** BMP 原始字节；渲染端直接解码，省掉 PNG 压缩与 base64。 */
  bitmap?: Buffer;
  /** 非 Windows 兜底路径仍然产 PNG dataUrl。 */
  dataUrl?: string;
  width: number;
  height: number;
  backend: 'powershell' | 'electron';
}

/**
 * 常驻 PowerShell 抓屏进程。首次启动确实要几百毫秒，但把 Add-Type / 进程启动的成本
 * 挪到 app 启动阶段预热后，后面每次截图只剩 GDI CopyFromScreen + BMP 落盘。
 *
 * 这里刻意不用 PNG：2560×1529 的 PNG 压缩要 200–300ms，BMP 只是一次行拷贝。
 */
const HELPER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public class SteveCaptureDpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@ -ReferencedAssemblies System.Drawing
[void][SteveCaptureDpi]::SetProcessDPIAware()
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
[Console]::Out.WriteLine('READY')
while ($true) {
  $line = $reader.ReadLine()
  if ($null -eq $line) { break }
  if ($line -eq 'X') { break }
  try {
    $parts = $line.Split('|')
    $x = [int]$parts[0]
    $y = [int]$parts[1]
    $w = [int]$parts[2]
    $h = [int]$parts[3]
    $file = $parts[4]
    # 24bpp：BMP 是 BI_RGB 真彩色，没有 alpha 通道，渲染端解码后一定是不透明画面。
    $bitmap = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
    $bitmap.Save($file, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $graphics.Dispose()
    $bitmap.Dispose()
    [Console]::Out.WriteLine('OK')
  } catch {
    $message = $_.Exception.Message -replace ([char]13), ' ' -replace ([char]10), ' '
    [Console]::Out.WriteLine('ERR ' + $message)
  }
}
`;

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

interface PendingCapture {
  timer: NodeJS.Timeout;
  resolve: () => void;
  reject: (error: Error) => void;
}

interface CaptureHelper {
  child: ChildProcessWithoutNullStreams;
  ready: Promise<void>;
  pending?: PendingCapture;
  stderr: string[];
}

let helper: CaptureHelper | null = null;

function resetHelper(reason = '截图服务已重置'): void {
  const current = helper;
  helper = null;
  if (!current) return;
  current.pending?.reject(new Error(reason));
  try { current.child.kill(); } catch { /* ignore */ }
}

function createHelper(): CaptureHelper {
  const child = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', encodePowerShell(HELPER_SCRIPT),
  ], { windowsHide: true });

  let readyResolve!: () => void;
  let readyReject!: (error: Error) => void;
  let readySettled = false;
  const ready = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  const current: CaptureHelper = { child, ready, stderr: [] };
  let buffer = '';
  const readyTimer = setTimeout(() => {
    if (readySettled) return;
    readySettled = true;
    readyReject(new Error('截图服务启动超时'));
  }, 5_000);

  const finishReady = (error?: Error): void => {
    if (readySettled) return;
    readySettled = true;
    clearTimeout(readyTimer);
    if (error) readyReject(error);
    else readyResolve();
  };

  const onLine = (raw: string): void => {
    const line = raw.trim();
    if (!line) return;
    if (line === 'READY') { finishReady(); return; }
    if (line === 'OK') { current.pending?.resolve(); return; }
    if (line.startsWith('ERR ')) {
      current.pending?.reject(new Error(line.slice(4)));
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) onLine(line);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    current.stderr.push(chunk);
    if (current.stderr.join('').length > 4_096) current.stderr.shift();
  });
  child.on('error', (error) => {
    if (helper === current) helper = null;
    finishReady(error instanceof Error ? error : new Error(String(error)));
    current.pending?.reject(error instanceof Error ? error : new Error(String(error)));
  });
  child.on('exit', () => {
    if (helper === current) helper = null;
    finishReady(new Error('截图服务已退出'));
    current.pending?.reject(new Error('截图服务已退出'));
  });

  return current;
}

async function ensureHelper(): Promise<CaptureHelper> {
  if (!helper) helper = createHelper();
  const current = helper;
  try {
    await current.ready;
    return current;
  } catch (error) {
    if (helper === current) resetHelper('截图服务不可用');
    throw error;
  }
}

/** 预热截图服务：应在窗口初始化后调用，避免和首屏抢 PowerShell 启动时间。 */
export async function warmCaptureHelper(): Promise<void> {
  if (process.platform !== 'win32') return;
  try { await ensureHelper(); } catch { /* 首次截图会再试并回退 Electron */ }
}

/** app 退出时释放常驻进程。 */
export function stopCaptureHelper(): void {
  const current = helper;
  helper = null;
  if (!current) return;
  current.pending?.reject(new Error('应用退出'));
  try { current.child.stdin.write('X\n'); } catch { /* ignore */ }
  setTimeout(() => { try { current.child.kill(); } catch { /* ignore */ } }, 200);
}

function readPngAsDataUrl(bytes: Buffer): CapturedDisplay {
  if (bytes.length < 24) throw new Error('屏幕画面为空');
  if (bytes.toString('ascii', 1, 4) !== 'PNG' || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('屏幕画面格式无效');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height) throw new Error('屏幕画面尺寸无效');
  // 直接复用 PowerShell 写出的 PNG 字节，避免 nativeImage 解码后再编码一次。
  return {
    dataUrl: `data:image/png;base64,${bytes.toString('base64')}`,
    width,
    height,
    backend: 'powershell',
  };
}

/** 只读 BMP 头拿尺寸，不解码像素：BITMAPINFOHEADER 的宽高在偏移 18 / 22。 */
function readBmpAsBitmap(bytes: Buffer): CapturedDisplay {
  if (bytes.length < 54 || bytes.toString('ascii', 0, 2) !== 'BM') throw new Error('屏幕画面格式无效');
  const width = bytes.readInt32LE(18);
  const height = Math.abs(bytes.readInt32LE(22));
  if (!width || !height) throw new Error('屏幕画面尺寸无效');
  return { bitmap: bytes, width, height, backend: 'powershell' };
}

async function captureWithPowerShell(display: Display, window: BrowserWindow | null): Promise<CapturedDisplay> {
  // 整屏而不是工作区：任务栏上方/下方被挡住的窗口也要能框全。
  const physical = screen.dipToScreenRect(window, display.bounds);
  const dir = await mkdtemp(path.join(tmpdir(), 'steve-capture-'));
  const file = path.join(dir, 'screen.bmp');
  try {
    const current = await ensureHelper();
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      let pending: PendingCapture | undefined;
      const finish = (error?: Error): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (pending && current.pending === pending) current.pending = undefined;
        if (error) reject(error);
        else resolve();
      };
      timer = setTimeout(() => {
        finish(new Error('截图准备超时'));
        if (helper === current) resetHelper('截图准备超时');
      }, 8_000);
      pending = {
        timer,
        resolve: () => finish(),
        reject: (error) => finish(error),
      };
      current.pending = pending;
      try {
        current.child.stdin.write(`${physical.x}|${physical.y}|${physical.width}|${physical.height}|${file}\n`);
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
        if (helper === current) resetHelper('截图服务写入失败');
      }
    });
    return readBmpAsBitmap(await readFile(file));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function captureWithElectron(display: Display): Promise<CapturedDisplay> {
  const hd = Math.max(1, Math.round(display.bounds.width * display.scaleFactor));
  const vd = Math.max(1, Math.round(display.bounds.height * display.scaleFactor));
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: hd, height: vd } });
  const source = sources.find((item) => item.display_id === String(display.id)) ?? sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error('无法读取屏幕画面');
  const size = source.thumbnail.getSize();
  return { dataUrl: source.thumbnail.toDataURL(), width: size.width, height: size.height, backend: 'electron' };
}

/**
 * 截图优先走常驻 PowerShell/GDI。Electron desktopCapturer 抓全分辨率缩略图会阻塞主进程
 * 1–2 秒，连续截图时还会把第二次、第三次卡在同一路径上；常驻 GDI 只花几百毫秒，且不碰
 * 主进程截图管线。PowerShell 不可用时才退回 desktopCapturer，保证旧环境仍能截图。
 */
export async function captureDisplay(display: Display, window: BrowserWindow | null): Promise<CapturedDisplay> {
  if (process.platform === 'win32') {
    try {
      return await captureWithPowerShell(display, window);
    } catch (error) {
      const first = error instanceof Error ? error.message : String(error);
      try {
        return await captureWithElectron(display);
      } catch (fallback) {
        const second = fallback instanceof Error ? fallback.message : String(fallback);
        throw new Error(`${first}；备用截图也失败：${second}`);
      }
    }
  }
  return captureWithElectron(display);
}

export interface CapturedLayer {
  /** BGRA（预乘 alpha）原始像素。 */
  bitmap: Buffer;
  width: number;
  height: number;
  bounds: Electron.Rectangle;
}

/**
 * 单独抓一层窗口（史蒂夫 / 世界）。
 * 用 getBitmap() 而不是 toDataURL()：小窗口也省掉一次 PNG 压缩，主进程不被编码卡住。
 */
export async function captureWindowLayer(window: BrowserWindow): Promise<CapturedLayer | undefined> {
  try {
    const image = await window.webContents.capturePage();
    if (image.isEmpty()) return undefined;
    const size = image.getSize();
    const bitmap = image.toBitmap();
    if (!bitmap.length || !size.width || !size.height) return undefined;
    return { bitmap, width: size.width, height: size.height, bounds: window.getBounds() };
  } catch {
    return undefined;
  }
}
