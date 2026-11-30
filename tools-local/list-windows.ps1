Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public struct RECTL { public int Left, Top, Right, Bottom; }

public class ListWin {
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECTL rect);
  [DllImport("user32.dll")] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

  public static string All(string filter) {
    StringBuilder sb = new StringBuilder();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      StringBuilder t = new StringBuilder(256);
      GetWindowTextW(hWnd, t, 256);
      string title = t.ToString();
      int pid; GetWindowThreadProcessId(hWnd, out pid);
      RECTL r; GetWindowRect(hWnd, out r);
      int w = r.Right - r.Left; int h = r.Bottom - r.Top;
      if (w < 60 || h < 60) return true;
      if (filter != null && !title.Contains(filter)) return true;
      sb.Append(pid).Append(" | ").Append(title).Append(" | ").Append(r.Left).Append(",").Append(r.Top)
        .Append(" ").Append(w).Append("x").Append(h).Append("\n");
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}
'@
Write-Output ([ListWin]::All(""))
Write-Output ("electron pids: " + ((Get-Process -Name electron -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ","))
