param([int]$X = 2394, [int]$Y = 1101)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public struct PT3 { public int x, y; }
public struct RC3 { public int Left, Top, Right, Bottom; }
public class HitQ2 {
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT3 point);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RC3 rect);
  [DllImport("user32.dll")] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hWnd, int flags);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  public static string Probe(int x, int y) {
    SetCursorPos(x, y);
    PT3 point; point.x = x; point.y = y;
    IntPtr hwnd = WindowFromPoint(point);
    IntPtr root = GetAncestor(hwnd, 2);
    RC3 r; GetWindowRect(root, out r);
    int pid; GetWindowThreadProcessId(root, out pid);
    StringBuilder title = new StringBuilder(256);
    GetWindowTextW(root, title, 256);
    return "point " + x + "," + y + " rootPid=" + pid + " rect=" + r.Left + "," + r.Top + " " + (r.Right - r.Left) + "x" + (r.Bottom - r.Top) + " title=" + title;
  }
}
'@
Write-Output ([HitQ2]::Probe($X, $Y))
