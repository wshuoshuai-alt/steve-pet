Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class FG {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
$h = [FG]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 256
[void][FG]::GetWindowText($h, $sb, 256)
$pidv = 0
[void][FG]::GetWindowThreadProcessId($h, [ref]$pidv)
$p = Get-Process -Id $pidv -ErrorAction SilentlyContinue
"fg hwnd=$h title=$($sb.ToString()) pid=$pidv proc=$($p.ProcessName)"
