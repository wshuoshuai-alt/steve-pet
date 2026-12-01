# StevePet（史蒂夫桌宠）

一个运行在 Windows 桌面上的《我的世界》风格桌宠：Electron + three.js 渲染史蒂夫、狼、猫与方块世界，支持喂食、摸头、抱起、坐下、跟随、方块放置、背包/生存/提醒等玩法。

当前版本：**v1.0.0**（2026-11-30）。完整功能说明见 [FEATURES.md](FEATURES.md)。

## 功能

- **桌面宠物**：透明置顶窗、鼠标穿透、拖拽、待机小动作、行走补间、在普通窗口的可视上沿坐下并跟随窗口移动、四档尺寸、办公模式只露头。
- **宠物伙伴**：11 种原版猫与狼、驯服、喂食、摸头、抱起/放下、跟随或游荡、五段亲密度。
- **方块世界**：9×5 网格、建筑方块/楼梯/台阶/栅栏/门、耕地与四种作物、水/岩浆流速、TNT、床、8 种工作方块。
- **生存与背包**：生命/饥饿/氧气/状态效果、食物/药水、四格护甲/副手、36 格背包/9 格快捷栏、创造物品与需要拾取的掉落物。
- **陪伴中心**：秒/分/小时倒计时、仅一次/每天/工作日/每周/每年（含农历）闹钟、自定义铃声、公历/农历纪念日与纪念照、8 个轻量成就、桌面提醒卡。
- **效率中心**：悬浮球与搜索面板（软件/文件/文件夹/网页/本地 HTML/MC 指令/启动器目录）、中文/全拼/可选首字母搜索、CPU/内存监控、安全加速与逐项确认的系统加速、剪贴板记录/固定片段、应用内截图标注、取色、OCR。
- **声音中心**：主音量、应用音量、输出/输入设备、设备别名与备注。
- **右键与托盘**：挖方块、搭方块、吃东西、喝药水、19 个动作、桌面搜索、办公模式、鼠标穿透、托盘显隐与退出。
- **多窗口**：pet / world / dashboard / reminder / dock / orbs / capture 七个角色窗，按窗口来源做 IPC 权限校验。

完整入口、参数、状态变化与限制见 [FEATURES.md](FEATURES.md)。

## 开发

要求：Node.js 20+、Windows 10/11。

```bash
npm install
npm run dev          # 开发模式
npm run check        # 类型 + 契约 + IPC 奇偶 + 资产 + UI/体验 QA
npm test             # 单测
npm run test:e2e     # 打包版端到端（会先构建）
npm run package:win  # 生成 release/StevePet-win32-x64-ready-to-run
```

性能与 soak：

```bash
npm run test:soak   # 短时浸泡
npm run test:soak:release --duration-ms=3600000   # 1 小时
```

清理产物：`npm run clean`（或 `npm run clean:all` 连 QA 截图）。

## 目录

```
src/main.ts              主进程组合根：窗口、状态、IPC 注册
src/main/ipc/rpc.ts      单通道 RPC 分发器（通道白名单）
src/shared/ipc-channels.ts  IPC 通道唯一清单
src/main/world.ts        方块世界引擎
src/main/pets.ts         狼/猫状态机
src/main/inventory.ts    背包/装备
src/main/survival.ts     生命/饥饿/环境
src/main/efficiency/     效率数据、系统监控/加速、拼音搜索、OCR、MC 扫描
src/renderer/pet/        史蒂夫 3D 渲染与互动 IK
src/renderer/world/      世界层绘制、节拍调度、静态层
src/renderer/dashboard/  小屋面板（含效率配置页）
src/renderer/dock/       按需弹出的系统加速与剪贴板面板
src/renderer/capture/    全屏截图、取色放大镜与 OCR 工具栏
tests/unit               单测
tests/e2e                打包版 E2E / soak
docs/                    评审、重构计划、性能记录
```

## 调试开关

在对应窗口的 `localStorage` 设置：

| 键 | 值 | 作用 |
| --- | --- | --- |
| `petWorldRender` | `legacy` | 回退世界层逐帧全量绘制 |
| `petWorldStatic` | `0` | 关闭静态层缓存 |
| `petWorldPerf` | `1` | 暴露 `window.__worldPerf` |
| `petWorldActiveMs` | `33` | 世界层活动档约 30fps |
| `petSpriteCache` | `0` | 关闭宠物精灵帧缓存 |

`window.__petSpriteStats` 可查看精灵缓存命中/实时渲染计数。

## 数据与隐私

存档位于 `%APPDATA%\StevePet`（`world.json`、`profile.json`、`settings.json`、`pet-stats.json`、`anniversaries.json` 等），纪念照压缩后保存在 `anniversary-photos/`；效率快捷项、剪贴板、MC 目录和导入的本地 HTML 位于 `efficiency/`，效率坞位置在 `efficiency-dock.json`；日志位于同目录 `logs/`，按 2MB 滚动保留 2 份。项目不上传任何本地数据。

## 许可

私有项目，未授权不得分发。
