# 悬停在某个点附近绕小圈，采样前台窗口 / 光标句柄 / 光标位置，判断是否存在“激活闪烁”
param(
  [int]$X = 900,
  [int]$Y = 300,
  [int]$Ms = 3000,
  [int]$Radius = 6
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class HoverProbe {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT ptScreenPos; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetCursorInfo(ref CURSORINFO info);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern IntPtr GetCursor();
}
"@

$fg = @{}
$cur = @{}
$samples = 0
$prevFg = [IntPtr]::Zero
$fgSwitches = 0
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$i = 0
while ($sw.ElapsedMilliseconds -lt $Ms) {
  $ang = ($i % 64) / 64.0 * 2 * [Math]::PI
  $px = [int]($X + [Math]::Cos($ang) * $Radius)
  $py = [int]($Y + [Math]::Sin($ang) * $Radius)
  [HoverProbe]::SetCursorPos($px, $py) | Out-Null
  $info = New-Object HoverProbe+CURSORINFO; $info.cbSize = 24
  [HoverProbe]::GetCursorInfo([ref]$info) | Out-Null
  $curKey = [string]$info.hCursor
  if ($cur.ContainsKey($curKey)) { $cur[$curKey]++ } else { $cur[$curKey] = 1 }
  $fgH = [HoverProbe]::GetForegroundWindow()
  $fgKey = [string]$fgH
  if ($fg.ContainsKey($fgKey)) { $fg[$fgKey]++ } else { $fg[$fgKey] = 1 }
  if ($fgH -ne $prevFg) { $fgSwitches++; $prevFg = $fgH }
  $samples++
  $i++
  Start-Sleep -Milliseconds 5
}
" samples=$samples fgSwitches=$fgSwitches"
" cursorHandles:"
$cur.GetEnumerator() | Sort-Object -Property Value -Descending | ForEach-Object { "  " + $_.Key + " = " + $_.Value }
" foregroundHandles:"
$fg.GetEnumerator() | Sort-Object -Property Value -Descending | ForEach-Object { "  " + $_.Key + " = " + $_.Value }
