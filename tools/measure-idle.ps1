param(
  [string]$Exe = "release\StevePet-win32-x64-ready-to-run\StevePet.exe",
  [int]$DurationSec = 240,
  [string]$Out = "docs\perf\after-d-idle.json"
)

$ErrorActionPreference = "Stop"
Get-Process StevePet -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
Start-Process -FilePath (Resolve-Path $Exe) | Out-Null
Start-Sleep -Seconds 20

function Read-Total {
  $procs = Get-Process StevePet -ErrorAction SilentlyContinue
  if (-not $procs) { throw "StevePet not running" }
  [PSCustomObject]@{
    cpu = ($procs | Measure-Object -Property CPU -Sum).Sum
    wsMB = [Math]::Round((($procs | Measure-Object -Property WorkingSet64 -Sum).Sum) / 1MB, 1)
    procs = @($procs).Count
  }
}

$first = Read-Total
$startedAt = (Get-Date).ToString("s")
$samples = @()
$elapsed = 0
while ($elapsed -lt $DurationSec) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  $now = Read-Total
  $samples += [PSCustomObject]@{
    t = $elapsed
    cpuDelta = [Math]::Round($now.cpu - $first.cpu, 1)
    wsMB = $now.wsMB
    procs = $now.procs
  }
}

$result = [PSCustomObject]@{
  startedAt = $startedAt
  elapsedSec = $DurationSec
  logicalCores = [Environment]::ProcessorCount
  cpuSeconds = $samples[-1].cpuDelta
  avgCpuPercentOfTotal = [Math]::Round($samples[-1].cpuDelta / ($DurationSec * [Environment]::ProcessorCount) * 100, 2)
  workingSetStartMB = $first.wsMB
  workingSetEndMB = $samples[-1].wsMB
  samples = $samples
}
$result | ConvertTo-Json -Depth 5 | Set-Content -Path $Out -Encoding UTF8
Get-Process StevePet -ErrorAction SilentlyContinue | Stop-Process -Force
Write-Output ("idle {0}s: CPU {1}s ({2}%), WS {3}->{4} MB" -f $DurationSec, $result.cpuSeconds, $result.avgCpuPercentOfTotal, $result.workingSetStartMB, $result.workingSetEndMB)
