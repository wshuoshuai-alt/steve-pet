Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WEnum {
  public delegate bool Proc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Proc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
$list = New-Object System.Collections.ArrayList
[WEnum]::EnumWindows({ param($h, $p)
  if ([WEnum]::IsWindowVisible($h)) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][WEnum]::GetWindowText($h, $sb, 256)
    if ($sb.ToString().Length -gt 0) {
      $pidv = 0
      [void][WEnum]::GetWindowThreadProcessId($h, [ref]$pidv)
      [void]$list.Add("$pidv :: $($sb.ToString())")
    }
  }
  return $true
}, [IntPtr]::Zero)
$list
