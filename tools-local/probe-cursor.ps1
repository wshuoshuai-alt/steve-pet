Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public struct CURSORINFO2 { public int cbSize; public int flags; public IntPtr hCursor; public int x; public int y; }
public struct RECT2 { public int Left, Top, Right, Bottom; }
public struct POINT { public int x, y; }

public class WinProbe {
  [DllImport("user32.dll")] static extern bool GetCursorInfo([In, Out] ref CURSORINFO2 pci);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT2 rect);
  [DllImport("user32.dll")] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT pos);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

  static IntPtr FindByTitle(string part, out string title, out RECT2 rect) {
    IntPtr found = IntPtr.Zero;
    string foundTitle = "";
    RECT2 foundRect = new RECT2();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      StringBuilder sb = new StringBuilder(256);
      GetWindowTextW(hWnd, sb, 256);
      string text = sb.ToString();
      if (text.Contains(part)) {
        RECT2 r;
        GetWindowRect(hWnd, out r);
        if ((r.Right - r.Left) > 200 && (r.Bottom - r.Top) > 200) {
          found = hWnd; foundTitle = text; foundRect = r; return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    title = foundTitle; rect = foundRect;
    return found;
  }

  static long Handle() {
    CURSORINFO2 info = new CURSORINFO2();
    info.cbSize = Marshal.SizeOf(typeof(CURSORINFO2));
    GetCursorInfo(ref info);
    return info.hCursor.ToInt64() ^ ((long)info.flags << 40);
  }

  public static string Sweep(string titlePart) {
    string title; RECT2 rect;
    IntPtr hwnd = FindByTitle(titlePart, out title, out rect);
    if (hwnd == IntPtr.Zero) return "window-not-found";
    StringBuilder sb = new StringBuilder();
    sb.Append("window=").Append(title).Append(" rect=").Append(rect.Left).Append(",").Append(rect.Top)
      .Append(" ").Append(rect.Right - rect.Left).Append("x").Append(rect.Bottom - rect.Top).Append("\n");
    int midY = rect.Top + (rect.Bottom - rect.Top) / 2;
    int startX = rect.Left + 30;
    int endX = rect.Right - 30;
    int step = 3;
    int changes = 0;
    long last = -1;
    var handles = new Dictionary<long, int>();
    int samples = 0;
    for (int x = startX; x < endX; x += step) {
      SetCursorPos(x, midY);
      Thread.Sleep(16);
      long h = Handle();
      samples++;
      if (!handles.ContainsKey(h)) handles[h] = 0;
      handles[h] = handles[h] + 1;
      if (last != -1 && h != last) changes++;
      last = h;
    }
    sb.Append("sweep samples=").Append(samples).Append(" changes=").Append(changes).Append("\n");
    sb.Append("distinct cursor states:\n");
    foreach (var pair in handles) sb.Append("  ").Append(pair.Key).Append(" -> ").Append(pair.Value).Append(" samples\n");

    // 静止悬停 1.5 秒
    SetCursorPos(rect.Left + (rect.Right - rect.Left) / 2, midY);
    int still = 0; long stillLast = -1;
    for (int i = 0; i < 100; i++) {
      Thread.Sleep(15);
      long h = Handle();
      if (stillLast != -1 && h != stillLast) still++;
      stillLast = h;
    }
    sb.Append("still hover 1.5s changes=").Append(still).Append("\n");
    SetCursorPos(200, 200);
    return sb.ToString();
  }

  public static string SweepRect(int left, int top, int right, int bottom, int step, int sleepMs) {
    StringBuilder sb = new StringBuilder();
    int midY = top + (bottom - top) / 2;
    int changes = 0; long last = -1; int samples = 0;
    var handles = new Dictionary<long, int>();
    for (int x = left; x < right; x += step) {
      SetCursorPos(x, midY);
      Thread.Sleep(sleepMs);
      long h = Handle();
      samples++;
      if (!handles.ContainsKey(h)) handles[h] = 0;
      handles[h] = handles[h] + 1;
      if (last != -1 && h != last) changes++;
      last = h;
    }
    sb.Append("rect sweep samples=").Append(samples).Append(" changes=").Append(changes).Append("\n");
    foreach (var pair in handles) sb.Append("  state ").Append(pair.Key).Append(" -> ").Append(pair.Value).Append("\n");
    return sb.ToString();
  }
}
'@

Write-Output ([WinProbe]::SweepRect(758, 500, 1800, 900, 4, 16))
Write-Output ([WinProbe]::SweepRect(0, 100, 400, 300, 6, 20))

