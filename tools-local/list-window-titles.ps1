$items = Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id, ProcessName, MainWindowTitle
$items | Format-Table -AutoSize | Out-String -Width 200
