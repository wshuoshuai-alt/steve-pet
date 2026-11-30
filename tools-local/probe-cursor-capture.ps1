param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [int]$Shots = 8
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ShotKey {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, int dwFlags, IntPtr dwExtraInfo);
  public static void PrintScreen() {
    keybd_event((byte)0x2C, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    keybd_event((byte)0x2C, 0, 2, IntPtr.Zero);
  }
}
'@ -Language CSharp

[void][ShotKey]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 600

$results = @()
for ($i = 0; $i -lt $Shots; $i++) {
  [Windows.Forms.Clipboard]::Clear()
  [ShotKey]::PrintScreen()
  Start-Sleep -Milliseconds 450
  $img = [Windows.Forms.Clipboard]::GetImage()
  if ($null -eq $img) { $results += 'empty'; continue }
  $rect = New-Object Drawing.Rectangle ($X - 24), ($Y - 24), 48, 48
  $bmp = New-Object Drawing.Bitmap $img
  $crop = $bmp.Clone($rect, $bmp.PixelFormat)
  $sb = New-Object System.Text.StringBuilder
  for ($yy = 0; $yy -lt 48; $yy += 4) {
    for ($xx = 0; $xx -lt 48; $xx += 4) {
      $c = $crop.GetPixel($xx, $yy)
      [void]$sb.Append(('{0:X2}{1:X2}{2:X2}' -f $c.R, $c.G, $c.B))
    }
  }
  $hash = [System.Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::ASCII.GetBytes($sb.ToString()))
  $results += ([BitConverter]::ToString($hash).Replace('-', '').Substring(0, 8))
  $crop.Dispose(); $bmp.Dispose()
  Start-Sleep -Milliseconds 200
}
$results -join ' '
