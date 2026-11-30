param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [int]$Ms = 2500
)

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CursorProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)]
  public struct CURSORINFO {
    public int cbSize;
    public int flags;
    public IntPtr hCursor;
    public POINT ptScreenPos;
  }
  [DllImport("user32.dll")] public static extern bool GetCursorInfo(ref CURSORINFO pci);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  public static string Sample(int ms) {
    var set = new Dictionary<long, int>();
    int changes = 0;
    long last = 0;
    var sw = System.Diagnostics.Stopwatch.StartNew();
    int samples = 0;
    while (sw.ElapsedMilliseconds < ms) {
      var ci = new CURSORINFO();
      ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
      if (GetCursorInfo(ref ci)) {
        samples++;
        long key = ci.hCursor.ToInt64();
        if (set.ContainsKey(key)) set[key]++; else set[key] = 1;
        if (key != last) {
          if (last != 0) changes++;
          last = key;
        }
      }
      System.Threading.Thread.Sleep(3);
    }
    var parts = new List<string>();
    foreach (var kv in set) parts.Add(kv.Key.ToString("X") + "x" + kv.Value);
    return "{\"samples\":" + samples + ",\"changes\":" + changes + ",\"handles\":[" + string.Join(",", parts) + "]}";
  }
}
'@ -Language CSharp

[void][CursorProbe]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 300
[CursorProbe]::Sample($Ms)
