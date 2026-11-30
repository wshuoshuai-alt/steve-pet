import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

interface ScanResult {
  launchers: Array<{ name: string; path: string }>;
  games: Array<{ name: string; path: string }>;
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

const SCAN_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$items = New-Object System.Collections.ArrayList
$shell = New-Object -ComObject WScript.Shell
$desktopDirs = @(
  (Join-Path $env:USERPROFILE 'Desktop'),
  (Join-Path $env:PUBLIC 'Desktop')
)
foreach ($desktop in $desktopDirs) {
  Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -File -ErrorAction SilentlyContinue | ForEach-Object {
    $s = $shell.CreateShortcut($_.FullName)
    $target = $s.TargetPath
    if ($target -and (Test-Path -LiteralPath $target -PathType Leaf)) {
      $leaf = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
      if ($leaf -match 'pcl|hmcl|minecraft|启动器|launcher') {
        [void]$items.Add([PSCustomObject]@{ kind='launcher'; name=$leaf; path=$target })
      }
    }
  }
}
$gameDirs = New-Object System.Collections.ArrayList
$common = Join-Path $env:APPDATA '.minecraft'
if (Test-Path -LiteralPath $common -PathType Container) { [void]$gameDirs.Add($common) }
foreach ($launcher in @($items | Where-Object { $_.kind -eq 'launcher' })) {
  $base = Split-Path -Parent $launcher.path
  $candidate = Join-Path $base '.minecraft'
  if (Test-Path -LiteralPath $candidate -PathType Container) { [void]$gameDirs.Add($candidate) }
}
foreach ($drive in Get-PSDrive -PSProvider FileSystem) {
  $root = $drive.Root
  if (-not $root) { continue }
  $rootMc = Join-Path $root '.minecraft'
  if (Test-Path -LiteralPath $rootMc -PathType Container) { [void]$gameDirs.Add($rootMc) }
  Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Select-Object -First 40 | ForEach-Object {
    $child = Join-Path $_.FullName '.minecraft'
    if (Test-Path -LiteralPath $child -PathType Container) { [void]$gameDirs.Add($child) }
  }
}
$seen = @{}
foreach ($dir in @($gameDirs)) {
  $full = [System.IO.Path]::GetFullPath($dir)
  if ($seen.ContainsKey($full)) { continue }
  $seen[$full] = $true
  $label = Split-Path -Leaf (Split-Path -Parent $full)
  if (-not $label) { $label = 'Minecraft' }
  [void]$items.Add([PSCustomObject]@{ kind='game'; name=$label; path=$full })
}
$items | ConvertTo-Json -Compress
`;

export async function scanMinecraft(): Promise<ScanResult> {
  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(SCAN_SCRIPT),
  ], { timeout: 30_000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  const text = stdout.trim();
  if (!text) return { launchers: [], games: [] };
  const parsed = JSON.parse(text) as Array<{ kind?: string; name?: string; path?: string }> | { kind?: string; name?: string; path?: string };
  const records = Array.isArray(parsed) ? parsed : [parsed];
  const result: ScanResult = { launchers: [], games: [] };
  const seen = new Set<string>();
  for (const record of records) {
    if (!record.path || !record.name || !existsSync(record.path)) continue;
    const normalized = path.resolve(record.path).toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    if (record.kind === 'launcher') result.launchers.push({ name: record.name, path: record.path });
    else if (record.kind === 'game') result.games.push({ name: record.name, path: record.path });
  }
  return result;
}
