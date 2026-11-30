Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('C:\temp\screen-full.png')
$rect = New-Object System.Drawing.Rectangle 1250, 620, 340, 340
$bmp = New-Object System.Drawing.Bitmap $rect.Width, $rect.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $rect.Width, $rect.Height), $rect, [System.Drawing.GraphicsUnit]::Pixel)
$bmp.Save('C:\temp\office-orbs-proof.png', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
$src.Dispose()
Write-Output 'cropped'
