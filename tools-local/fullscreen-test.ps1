Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Bounds = $screen
$form.BackColor = [System.Drawing.Color]::FromArgb(18, 24, 32)
$label = New-Object System.Windows.Forms.Label
$label.Text = 'FULLSCREEN TEST'
$label.ForeColor = [System.Drawing.Color]::White
$label.Font = New-Object System.Drawing.Font('Segoe UI', 32)
$label.AutoSize = $true
$label.Location = New-Object System.Drawing.Point(60, 60)
$form.Controls.Add($label)
$form.Show()
$form.Activate()
Start-Sleep -Seconds 22
$form.Close()

