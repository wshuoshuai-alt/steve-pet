param([int]$X, [int]$Y)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MouseOps {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
"@
[void][MouseOps]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 120
[MouseOps]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)  # right down
Start-Sleep -Milliseconds 80
[MouseOps]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)  # right up
