# 把刚打包出来的桌宠同步到本机已安装的位置（桌面快捷方式指向的目录）。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools/sync-install.ps1
param(
  [string]$Source = "",
  [string]$Target = "",
  [switch]$NoRestart
)

$ErrorActionPreference = "Stop"

# 有些环境（cmd / npm 子进程）里 PowerShell 的模块自动加载不可用，Get-FileHash 会找不到；
# 这里直接用 .NET 算 SHA256，不依赖任何模块。
function Get-Sha256([string]$Path) {
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
      return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace("-", "")
    } finally { $sha.Dispose() }
  } finally { $stream.Dispose() }
}

if (-not $Source) { $Source = Join-Path $PSScriptRoot "..\release\StevePet-win32-x64-ready-to-run" }
$Source = [System.IO.Path]::GetFullPath($Source)

if (-not $Target) {
  $shortcut = Join-Path $env:USERPROFILE "Desktop\StevePet.lnk"
  if (Test-Path -LiteralPath $shortcut) {
    $shell = New-Object -ComObject WScript.Shell
    $targetPath = $shell.CreateShortcut($shortcut).TargetPath
    if ($targetPath) { $Target = Split-Path -Parent $targetPath }
  }
  if (-not $Target) { $Target = "D:\StevePet" }
}
$Target = [System.IO.Path]::GetFullPath($Target)

if (-not (Test-Path -LiteralPath (Join-Path $Source "StevePet.exe"))) {
  throw "找不到构建产物：$Source\StevePet.exe，先跑 npm run package:win"
}
if (-not (Test-Path -LiteralPath $Target)) {
  throw "找不到已安装目录：$Target（如果换了安装位置，用 -Target 指定）"
}

$wasRunning = [bool](Get-Process StevePet -ErrorAction SilentlyContinue)
if ($wasRunning) {
  Get-Process StevePet -ErrorAction SilentlyContinue | Stop-Process -Force
  for ($i = 0; $i -lt 50; $i++) {
    if (-not (Get-Process StevePet -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
  }
}

# /MIR 让安装目录和构建产物完全一致；安装器自带的 Uninstall.exe 和运行日志不参与同步。
# 偶尔会被运行中的文件短暂占用，复制后用哈希核对一遍，不一致再补一次。
$installed = Join-Path $Target "StevePet.exe"
$sourceHash = Get-Sha256 (Join-Path $Source "StevePet.exe")
$synced = $false
for ($attempt = 1; $attempt -le 2; $attempt++) {
  if ($synced) { break }
  & robocopy $Source $Target /MIR /XF Uninstall.exe debug.log /NFL /NDL /NJH /NJS /R:3 /W:2 | Out-Null
  $code = $LASTEXITCODE
  if ($code -ge 8) { throw "robocopy 同步失败，退出码 $code" }
  if (Test-Path -LiteralPath $installed) {
    $installedHash = Get-Sha256 $installed
    if ($installedHash -eq $sourceHash) { $synced = $true }
  }
}
if (-not $synced) { throw "同步后 exe 与构建产物不一致：$installed" }
if (-not (Test-Path -LiteralPath $installed)) { throw "同步后没有找到 $installed" }

if ($wasRunning -and -not $NoRestart) { Start-Process -FilePath $installed }
Write-Output ("synced {0} -> {1} (restarted={2})" -f (Split-Path -Leaf $Source), $Target, ($wasRunning -and -not $NoRestart))
