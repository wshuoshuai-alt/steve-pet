# StevePet（史蒂夫桌宠）

一个运行在 Windows 桌面上的《我的世界》风格桌宠：Electron + three.js 渲染史蒂夫、狼、猫与方块世界，支持喂食、摸头、抱起、坐下、跟随、方块放置、背包/生存/提醒等玩法。

当前版本：**v1.0.0**（2026-11-30）。完整功能说明见 [FEATURES.md](FEATURES.md)。

## 功能

- **桌面宠物**：透明置顶窗、鼠标穿透、拖拽、待机小动作、行走补间、在窗口上沿坐下。
- **宠物伙伴**：狼/猫生成、驯服、喂食、摸头、抱起/放下、跟随或游荡、亲密度。
- **方块世界**：单画布世界层，精准放置、建筑形状、耕地作物、水/岩浆、TNT、床与工作方块。
- **生存与背包**：生命/饥饿、食物/药水、护甲/副手、创造背包、掉落物。
- **提醒与纪念日**：桌面提醒卡、自定义提醒、纪念日橱窗（自定义名称/日期/周期/纪念照）、专注计时。
- **史蒂夫效率中心**：桌面常驻「效率坞」搜索条，点一下就能搜软件、文件、网页、MC 指令和文本片段；支持中文/全拼/可选首字母、CPU 与内存常驻显示、安全加速与逐项确认的系统级加速、快捷启动、文件直达、快捷网页与本地 HTML、PCL2/HMCL 与 `.minecraft` 目录、剪贴板记录与固定片段、截图、屏幕取色和 OCR 识字。史蒂夫的小屋只负责配置与批量管理，默认不注册任何全局快捷键。
- **右键快捷菜单**：挖方块、搭方块、食物、动作、史蒂夫小屋、效率坞、鼠标穿透、隐藏史蒂夫、退出；手持水桶/岩浆桶点「搭方块」直接倾倒流体。
- **多窗口**：pet / world / dashboard / reminder / dock / capture 六个角色窗，按窗口来源做 IPC 权限校验。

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
src/renderer/dock/       效率坞常驻搜索条与系统/剪贴板面板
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

存档位于 `%APPDATA%\StevePet`（`world.json`、`profile.json`、`settings.json`、`stats.json`、`anniversaries.json` 等），纪念照压缩后保存在 `anniversary-photos/`；效率快捷项、剪贴板、MC 目录和导入的本地 HTML 位于 `efficiency/`，效率坞位置在 `efficiency-dock.json`；日志位于同目录 `logs/`，按 2MB 滚动保留 2 份。项目不上传任何本地数据。

## 许可

私有项目，未授权不得分发。
