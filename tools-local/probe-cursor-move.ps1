param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [int]$Ms = 3000,
  [int]$Radius = 40
)

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CursorProbe2 {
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
  public static long Read() {
    var ci = new CURSORINFO();
    ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
    if (GetCursorInfo(ref ci)) return ci.hCursor.ToInt64();
    return -1;
  }
  public static string Run(int x, int y, int ms, int radius) {
    var sw = System.Diagnostics.Stopwatch.StartNew();
    var seq = new List<string>();
    var set = new Dictionary<long, int>();
    int changes = 0;
    long last = 0;
    int samples = 0;
    int moves = 0;
    double angle = 0;
    while (sw.ElapsedMilliseconds < ms) {
      long key = Read();
      samples++;
      if (!set.ContainsKey(key)) set[key] = 0;
      set[key]++;
      if (last != 0 && key != last) { changes++; seq.Add(key.ToString("X")); }
      if (last == 0) { seq.Add(key.ToString("X")); }
      last = key;
      // 模拟真实移动：每隔几次采样挪一小步
      if (samples % 2 == 0) {
        angle += 0.12;
        int nx = x + (int)Math.Round(Math.Cos(angle) * radius);
        int ny = y + (int)Math.Round(Math.Sin(angle) * radius);
        SetCursorPos(nx, ny);
        moves++;
      }
      System.Threading.Thread.Sleep(0);
    }
    var parts = new List<string>();
    foreach (var kv in set) parts.Add(kv.Key.ToString("X") + "x" + kv.Value);
    string head = string.Join(">", seq.GetRange(0, Math.Min(seq.Count, 24)));
    return "{\"samples\":" + samples + ",\"moves\":" + moves + ",\"changes\":" + changes
      + ",\"handles\":[" + string.Join(",", parts) + "]"
      + ",\"seq\":\"" + head + "\"}";
  }
}
'@ -Language CSharp

[void][CursorProbe2]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 300
[CursorProbe2]::Run($X, $Y, $Ms, $Radius)
