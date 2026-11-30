$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinEnum {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int Left; public int Top; public int Right; public int Bottom; }
  public delegate bool Proc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Proc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R rect);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static string[] List() {
    var rows = new System.Collections.Generic.List<string>();
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h)) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      if (t.Length == 0) return true;
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      R r; GetWindowRect(h, out r);
      uint pid; GetWindowThreadProcessId(h, out pid);
      rows.Add(t.ToString() + "|" + c.ToString() + "|" + pid + "|" + (r.Right-r.Left) + "x" + (r.Bottom-r.Top) + "|" + r.Left + "," + r.Top);
      return true;
    }, IntPtr.Zero);
    return rows.ToArray();
  }
}
"@
[WinEnum]::List() | Where-Object { $_ -match 'StevePet|桌宠|史蒂夫|Chrome Legacy|DOUBAO|Doubao' } | ForEach-Object { $_ }
