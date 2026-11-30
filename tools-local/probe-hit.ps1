Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public struct PT2 { public int x, y; }
public struct RC2 { public int Left, Top, Right, Bottom; }

public class HitQ {
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT2 point);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RC2 rect);
  [DllImport("user32.dll")] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hWnd, int flags);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);

  public static string Probe(int x, int y) {
    SetCursorPos(x, y);
    PT2 point; point.x = x; point.y = y;
    IntPtr hwnd = WindowFromPoint(point);
    IntPtr root = GetAncestor(hwnd, 2);
    StringBuilder sb = new StringBuilder();
    sb.Append("point ").Append(x).Append(",").Append(y).Append(" hwnd=").Append(hwnd.ToInt64());
    RC2 r; GetWindowRect(root, out r);
    int pid; GetWindowThreadProcessId(root, out pid);
    StringBuilder title = new StringBuilder(256);
    GetWindowTextW(root, title, 256);
    sb.Append(" rootPid=").Append(pid).Append(" rect=").Append(r.Left).Append(",").Append(r.Top)
      .Append(" ").Append(r.Right - r.Left).Append("x").Append(r.Bottom - r.Top)
      .Append(" titleLen=").Append(title.Length);
    return sb.ToString();
  }
}
'@
Write-Output ([HitQ]::Probe(1200, 600))
Write-Output ([HitQ]::Probe(900, 700))
Write-Output ([HitQ]::Probe(1500, 400))
