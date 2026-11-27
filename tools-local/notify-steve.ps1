param(
  [ValidateSet('task-done', 'progress', 'wait-reply', 'need-auth')]
  [string]$Kind = 'wait-reply',
  [string]$Text = '',
  [ValidateRange(0, 100)]
  [int]$Percent = -1
)

# 往桌宠的信号箱里丢一条提醒。桌宠会在半秒内演出提醒动作，并弹出必须点「收到」才关闭的窗口。
# kind: task-done（任务完成） / progress（阶段进度） / wait-reply（等你回复或回答问题） / need-auth（等你授权）
$dir = Join-Path $env:APPDATA 'StevePet\signals'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$payload = [ordered]@{ kind = $Kind }
if ($Text) { $payload.text = $Text }
if ($Percent -ge 0) { $payload.percent = $Percent }
$json = $payload | ConvertTo-Json -Compress -Depth 3
$file = Join-Path $dir ("{0}-{1}.json" -f (Get-Date -Format 'yyyyMMdd-HHmmssfff'), [guid]::NewGuid().ToString('N').Substring(0, 6))
[IO.File]::WriteAllText($file, $json, (New-Object Text.UTF8Encoding($false)))
$file
