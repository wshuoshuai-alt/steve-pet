Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

public struct CI { public int cbSize; public int flags; public IntPtr hCursor; public int x; public int y; }

public class DragProbe {
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CI pci);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(int flags, int dx, int dy, int data, IntPtr extra);
  const int LEFTDOWN = 0x0002;
  const int LEFTUP = 0x0004;

  static long State() {
    CI info = new CI();
    info.cbSize = Marshal.SizeOf(typeof(CI));
    GetCursorInfo(ref info);
    return info.hCursor.ToInt64() ^ ((long)info.flags << 40);
  }

  /// 在小屋标题栏按下左键 → 横扫 → 抬起，统计指针状态翻转次数。
  public static string Run(int left, int top, int width, int height) {
    int barY = top + 22;
    int startX = left + width / 2;
    SetCursorPos(startX, barY);
    Thread.Sleep(120);
    mouse_event(LEFTDOWN, 0, 0, 0, IntPtr.Zero);
    Thread.Sleep(120);
    int changes = 0;
    long last = -1;
    var states = new Dictionary<long, int>();
    for (int i = 0; i < 140; i++) {
      SetCursorPos(startX + i * 2, barY + (i % 2 == 0 ? 0 : 1));
      long state = State();
      if (!states.ContainsKey(state)) states[state] = 0;
      states[state] = states[state] + 1;
      if (last != -1 && state != last) changes++;
      last = state;
    }
    mouse_event(LEFTUP, 0, 0, 0, IntPtr.Zero);
    Thread.Sleep(200);
    string output = "drag sweep changes=" + changes + "\n";
    foreach (var pair in states) output += "  state " + pair.Key + " -> " + pair.Value + "\n";
    return output;
  }
}
'@
Write-Output ([DragProbe]::Run(738, 162, 1083, 1050))
