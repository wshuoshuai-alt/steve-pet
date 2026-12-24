---
name: stevepet-doubao-monitor
description: 豆包工作模式向本机 StevePet 桌宠上报关键节点：需要用户回答问题（ask）、需要用户点击确认或授权（auth）、任务完成（done）。用户说「开启桌宠监控」或当前对话选中了史蒂夫监控插件时使用；不读取聊天内容。
---

# StevePet 豆包工作监控

只上报三个关键节点，不要上报进度、过程日志。不读取聊天内容，只写本机 `%APPDATA%\StevePet\signals`；状态文件为 `%APPDATA%\StevePet\monitor-state.json`。

## 何时上报

- 需要用户回答问题才能继续 → `ask`
- 需要用户点击确认或授权 → `auth`
- 任务完成 → `done`

在发出该条消息或调用确认/授权动作**之前**先上报，避免用户已经看到消息但桌宠还没提醒。同一节点只上报一次；普通闲聊不上报。

## 上报方式

执行本技能目录下的脚本（Windows 示例：`node "$env:USERPROFILE\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace\.user_skills\stevepet-doubao-monitor\scripts\pet-signal.mjs" ...`）；脚本只在本机 `%APPDATA%\StevePet\signals\` 写一个小 JSON，桌宠会自动读取。

- 需要用户回答：`ask --title "任务标题" --text "问题摘要"`
- 需要用户授权/确认：`auth --title "任务标题" --text "需要什么授权"`
- 任务完成：`done --title "任务标题" --text "结果摘要"`
- 首次启用可执行 `enable`；查看状态：`status`；关闭：`disable`

`--title` 40 字内，`--text` 80 字内，写用户能一眼看懂的内容，不放长段日志或敏感信息。脚本失败时不要反复重试，在对话里说明一次即可；不要声称已提醒用户，除非脚本执行成功。

## 规则

1. 当前对话选中了「史蒂夫桌宠监控」插件，或用户明确说「开启桌宠监控」后，视为监控已开启，不需要每条消息重复确认。
2. 只在上面三个关键节点调用，不要每调用一次工具就上报，没有变化不重复发。
3. 同一任务沿用同一个标题；切换到新任务再更新 `--title`。
4. 用户说「关闭桌宠监控」后，回复确认并停止调用脚本。