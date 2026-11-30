Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WProbe {
  public delegate bool Proc(IntPtr h, IntPtr p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(Proc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}
"@
$procs = Get-Process electron,StevePet -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id
$list = New-Object System.Collections.ArrayList
[WProbe]::EnumWindows({ param($h, $p)
  $pidv = 0
  [void][WProbe]::GetWindowThreadProcessId($h, [ref]$pidv)
  if ($procs -contains $pidv) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][WProbe]::GetWindowText($h, $sb, 256)
    $r = New-Object WProbe+RECT
    [void][WProbe]::GetWindowRect($h, [ref]$r)
    $ex = [WProbe]::GetWindowLong($h, -20)
    [void]$list.Add([pscustomobject]@{
      hwnd = $h.ToInt64().ToString('x'); pid = $pidv; visible = [WProbe]::IsWindowVisible($h);
      title = $sb.ToString(); x = $r.Left; y = $r.Top; w = ($r.Right-$r.Left); h = ($r.Bottom-$r.Top);
      exStyle = ('0x{0:X}' -f $ex); layered = (($ex -band 0x80000) -ne 0); transparent = (($ex -band 0x20) -ne 0);
    })
  }
  return $true
}, [IntPtr]::Zero)
$list | Sort-Object pid,visible | Format-Table -AutoSize
$fg = [WProbe]::GetForegroundWindow()
$fgpid = 0; [void][WProbe]::GetWindowThreadProcessId($fg, [ref]$fgpid)
"FOREGROUND hwnd=$($fg.ToInt64().ToString('x')) pid=$fgpid"

