Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class CursorOps {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
}
"@
[void][CursorOps]::SetCursorPos(940, 596)
Start-Sleep -Milliseconds 1400
$bmp = New-Object System.Drawing.Bitmap 420, 460
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(750, 420, 0, 0, $bmp.Size)
$bmp.Save('C:\temp\office-orbs.png', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output 'saved'
