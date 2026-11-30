param([int]$X = 120, [int]$Y = 1400)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Ck2 {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, IntPtr e);
  public static void Go(int x, int y) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(160);
    mouse_event(0x0002, 0, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    mouse_event(0x0004, 0, 0, 0, IntPtr.Zero);
  }
}
'@
[Ck2]::Go($X, $Y)
