---
name: stevepet-doubao-monitor
description: 仅在用户明确说「开启桌宠监控」「关闭桌宠监控」，或当前对话已开启桌宠监控时使用：把豆包工作模式的任务开始、进度、等待回复、等待授权、完成、失败状态上报给本机 StevePet 桌宠。不读取聊天内容。
---

# StevePet 豆包工作监控

仅当用户在当前对话中明确要求开启后生效，只影响当前对话；用户说关闭即停止上报。

## 上报方式

执行本技能目录下的脚本（Windows 示例：`node "$env:USERPROFILE\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace\.user_skills\stevepet-doubao-monitor\scripts\pet-signal.mjs" ...`）；脚本只在本机 `%APPDATA%\StevePet\signals\` 写一个小 JSON，桌宠会自动读取。

必须带任务类型和简短中文标题；说明控制在 80 字内，标题 40 字内：

- 任务开始或阶段进展：`progress --title "任务标题" --text "正在做什么" [--percent 40]`
- 需要用户回答问题才能继续：`wait-reply --title "任务标题" --text "问题摘要"`
- 需要用户授权或确认高风险操作：`need-auth --title "任务标题" --text "需要什么授权"`
- 任务完成：`task-done --title "任务标题" --text "结果摘要"`
- 任务失败：`task-failed --title "任务标题" --text "失败原因"`

## 规则

1. 用户说「开启桌宠监控」后，在当前对话回复确认即可，不必每条消息都上报；任务真正开始或状态变化时再上报。
2. 只在关键节点上报：开始任务、阶段进展、等待回复、等待授权、完成、失败。不要每调用一次工具就上报，没有变化不重复发。
3. 同一任务沿用同一个标题；切换到新任务再更新 `--title`。`text` 写用户能一眼看懂的状态，不要放长段日志或敏感信息。
4. 用户说「关闭桌宠监控」后，回复确认并停止调用脚本。
5. 脚本失败时不要反复重试刷屏，在对话里说明一次即可；不要声称已提醒用户，除非脚本执行成功。