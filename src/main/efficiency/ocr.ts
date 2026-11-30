import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { OcrResult } from '../../shared/efficiency';

function decodeDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) throw new Error('截图数据无效');
  const encoded = match[2];
  if (!encoded) throw new Error('截图数据为空');
  const buffer = Buffer.from(encoded.replace(/\s+/g, ''), 'base64');
  if (buffer.length < 32 || buffer.length > 30 * 1024 * 1024) throw new Error('截图大小异常');
  return buffer;
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

const OCR_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$path = $env:STEVE_OCR_IMAGE
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

$engine = $null
try {
  $lang = New-Object Windows.Globalization.Language 'zh-Hans-CN'
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
} catch { $engine = $null }
if ($null -eq $engine) {
  try {
    $lang = New-Object Windows.Globalization.Language 'en-US'
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
  } catch { $engine = $null }
}
if ($null -eq $engine) {
  Write-Output '{"ok":false,"message":"本机没有可用的 Windows OCR 语言包"}'
  exit 0
}

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$text = ($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine
$payload = @{ ok = $true; text = $text; message = '' } | ConvertTo-Json -Compress
Write-Output $payload
`;

export const ocrScript = OCR_SCRIPT;

function tidyOcrText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (/[\u4e00-\u9fff]/.test(trimmed)) {
        // Windows OCR 会在汉字之间插入空格；中文行直接收拢，保留原有标点。
        return trimmed.replace(/\s+/g, '');
      }
      return trimmed
        .replace(/\s*([．，。、；：！？（）「」])\s*/g, '$1')
        .replace(/(\d)\s+(?=\d)/g, '$1');
    })
    .filter((line, index, list) => line || list[index - 1] !== '')
    .join('\n')
    .trim();
}

export async function recognizeImage(dataUrl: string): Promise<OcrResult> {
  let buffer: Buffer;
  try { buffer = decodeDataUrl(dataUrl); }
  catch (error) { return { ok: false, text: '', message: error instanceof Error ? error.message : String(error) }; }

  const dir = await mkdtemp(path.join(tmpdir(), 'steve-ocr-'));
  const file = path.join(dir, 'shot.png');
  try {
    await writeFile(file, buffer);
    const { stdout, stderr } = await execFileAsyncPowerShell(file);
    const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '{}';
    const parsed = JSON.parse(line) as { ok?: boolean; text?: string; message?: string };
    if (!parsed.ok) return { ok: false, text: '', message: parsed.message || stderr.trim() || 'OCR 识别失败' };
    const text = tidyOcrText(parsed.text || '');
    return { ok: true, text, message: text ? '识别完成' : '没有识别到文字' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, text: '', message: `Windows OCR 调用失败：${message}` };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function execFileAsyncPowerShell(file: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(OCR_SCRIPT)], {
      timeout: 25_000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, STEVE_OCR_IMAGE: file },
    }, (error, stdout, stderr) => {
      if (error) {
        const message = stderr.trim() || stdout.trim() || error.message;
        reject(new Error(message));
        return;
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}
