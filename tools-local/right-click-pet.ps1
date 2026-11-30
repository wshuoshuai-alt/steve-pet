Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PetClick2 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
"@
$proc = Get-Process StevePet,electron -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1
if (-not $proc) { Write-Error 'pet process window not found'; exit 1 }
$h = $proc.MainWindowHandle
$r = New-Object PetClick2+RECT
[void][PetClick2]::GetWindowRect($h, [ref]$r)
$x = [int](($r.Left + $r.Right) / 2)
$y = [int](($r.Top + $r.Bottom) / 2)
[void][PetClick2]::SetCursorPos($x, $y)
Start-Sleep -Milliseconds 250
[PetClick2]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 80
[PetClick2]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
Write-Output "right-clicked $x,$y (rect $($r.Left),$($r.Top),$($r.Right),$($r.Bottom))"
