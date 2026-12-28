# StevePet（史蒂夫桌宠）

运行在 Windows 桌面上的《我的世界》风格桌宠：Electron + three.js 实时渲染原版比例史蒂夫、猫狗与方块世界，支持跨 AI Agent 监控、Minecraft 存档监控、局域网手机同步与效率工具。

当前版本：**桌面 v3.1.0（修复版）** · **手机 v1.7.0** · **存档监控模组 v1.1.1**  
完整功能见 [FEATURES.md](FEATURES.md)，开发与接手见 [docs/dev-guide.md](docs/dev-guide.md)，更新日志见 [CHANGELOG.md](CHANGELOG.md)，云端中继复刻步骤见 [docs/cloud-relay-guide.md](docs/cloud-relay-guide.md)。

![3D 史蒂夫](docs/features/desktop-pet.png)

## 项目原则（必须遵守）

1. **新增方块、生物、物品必须参考原版 Minecraft 渲染。** 先核对 Minecraft 1.20.1 Java 版的反编译模型、官方模型 JSON、盒子尺寸、枢轴、UV 与贴图，再实现逻辑；不能凭印象自造造型。交付前逐项检查背包图标、3D/2D 模型和放置后的世界渲染，尽量与原版保持高度一致。牛/羊/猪/鸡与台阶/楼梯/栅栏均按此标准校准。
2. **AI Agent 监控与存档监控通知默认双端提醒，且可独立关闭。** 两类监控触发后默认由桌面桌宠提醒并同步手机端；手机同步可单独关闭。游戏模式可单独关闭桌面桌宠提醒，但保留手机桌宠提醒（手机通知不受游戏模式影响）。
3. **桌宠的一切提醒都可以同步到手机端，且每类都能单独关闭。** 包括闹钟、倒计时、自定义提醒、提醒卡、AI Agent 监控、存档监控；手机端按类别/条目独立开关，关闭某一类不影响其他提醒。
4. **仓库边界清晰。** 桌面端与手机端属于同一项目、同一仓库；手机同步、局域网直连等通用改动可提交并推送 GitHub。**云同步/云端中继功能源码坚决不能上传仓库**，仓库只保留复刻指南 `docs/cloud-relay-guide.md`。
5. **不确定如何改到满意时，先做临时编辑台再定稿。** 例如建模校准、悬浮球位置/布局、视觉细节等，不靠猜测硬改；先提供一个可拖拽/可调节的临时 HTML 编辑台，由用户导出配置数据后再写回代码。
6. **必须启用「史蒂夫桌宠监控」插件。** 处理本项目前，必须先启用 [史蒂夫桌宠监控](plugin://537580056834?type=1&plugin_version=1.0.0) 插件，在需要用户回答、需要用户授权/确认、任务完成三个节点提醒桌宠并同步手机端。

## 核心亮点

- **原版级 3D 史蒂夫**：比例、关节枢轴、持物矩阵、挥臂/进食/游泳/工作动作按 1.20.1 Java 源码与官方 JSON 对齐；32 个动作分 6 组；六套像素脸表情 + 真眨眼。
- **桌面方块世界**：10 大原版创造分类；全部 203 个可放置方块与 TNT 使用按 1.20.1 原版模型 JSON 离屏渲染的 128×128 等轴测 3D 创造/背包图标（门/酿造台/营火/床保留原版 2D 物品贴图）；羊毛、染色玻璃、陶瓦、8 种木楼梯/台阶、6 种木栅栏（9 种木栅栏统一归建筑方块）、石头楼梯/台阶、下界传送门；牛/羊/猪/鸡建模与繁殖；栅栏圈养；所有生物支持右键删除（不返还）。
- **双监控体系**：AI Agent 监控只上报「需要回答 / 需要授权 / 任务完成」三个关键节点，提供 7 个可下载安装包；Minecraft 1.20.1 存档监控通过本地 TCP 接收容器物品/流体/能量快照，支持容器内与右键绑定两种方式。
- **手机同步**：Android 客户端位于 [`mobile/`](mobile/)，同 Wi-Fi WebSocket 直连，电脑为唯一权威；支持离线队列、实时动作镜像、后台保活、断联追溯、扫码重连；可选跨网络方案只提供云端中继复刻文档。
- **效率中心**：快捷启动/文件/文件夹/快捷网址/快捷复制五类入口；快捷复制支持四类字段、备注、显示条件与上次值回填；截图/标注/OCR/取色、剪贴板、安全加速；悬浮球全身/头部 1–6 个位置使用导出的身体正中预设（自动贴边避让），另附 v2 位置编辑台 `tools/orb-layout-editor.html`（以史蒂夫身体正中为原点，数值输入、自定义任意球之间的左右对称配对与镜像锁定，支持导出/导入 JSON）。
- **设置页**：6 大类导航 + 关键词/全拼/首字母搜索；「扩展与工具」已迁入「设置 → 连接与扩展」；手机同步展开后使用二级折叠（连接与配对 / 云端中继 / 已配对设备 / 连接记录）。

![方块世界](docs/features/world.png)

## 快速开始

1. 运行 `release/StevePet-win32-x64-ready-to-run/StevePet.exe`（需保留同目录文件），或运行 NSIS 安装包 `StevePet-3.1.0-x64-Setup.exe`。
2. 手机同步：安装 `mobile/` 构建的 APK，同一 WiFi 下打开小屋「设置 → 连接与扩展 → 手机同步」扫码配对。
3. 存档监控：在小屋「设置 → 连接与扩展 → 存档监控」下载 `stevepet_monitor-1.20.1-1.1.1.jar`，放入 1.20.1 Forge 47.x 实例的 `mods` 目录。
4. AI Agent 监控：在小屋「设置 → 连接与扩展 → 扩展与工具」下载对应 Agent 的 zip，交给对应 Agent 按包内 `INSTALL.md` 安装。

## 开发与发布

要求：Node.js 20+、Windows 10/11；手机端需 Flutter 3.x、JDK 17、Android SDK。

```bash
npm run dev          # 开发模式
npm run check        # 类型 + 契约 + IPC 奇偶 + 资产 + UI/体验 QA
npm test             # 单元测试
npm run package:win  # 便携版目录并同步到本机运行目录
npm run make:win     # NSIS 安装向导安装包
```

手机端在 `mobile/` 目录运行 `flutter pub get`、`flutter test`、`flutter build apk --release --target-platform android-arm64`。桌面端素材变动时先在仓库根目录运行 `node tools/render-mobile-frames.mjs` 与 `npx tsx tools/export-mobile-data.ts` 更新手机素材。

- 推送仓库：`https://github.com/wshuoshuai-alt/steve-pet`（`main` 分支），仅提交允许公开的文件；严禁提交云端中继源码与本地数据。
- Windows 安装包必须使用 NSIS 向导（`npm run make:win`）；涉及版本行为时同步更新 `README.md`、`FEATURES.md`、`CHANGELOG.md`。

## 目录

```
src/main.ts                 主进程组合根：窗口、状态、IPC
src/main/world.ts           方块世界引擎（方块/作物/流体/动物/传送门）
src/main/pet-ai.ts          猫狗与家畜 AI、繁殖
src/main/sync/              局域网手机同步（配对、发现、WebSocket Hub）
src/shared/mc-catalog.ts    方块/物品/分类/物种定义
src/shared/mc-block-icons.ts 台阶/楼梯/栅栏等轴测图标
src/shared/pet-geo.ts       猫狗与家畜模型数据（原版参数）
src/renderer/pet/           3D 史蒂夫渲染、表情、动作关键帧
src/renderer/world/         世界层绘制、方块造型、动物精灵
src/renderer/dashboard/     史蒂夫的小屋面板
src/renderer/orbs/          悬浮球层（微弧/环绕布局）
integrations/               监控技能包与存档监控模组
mobile/                     手机端 Flutter / Android 工程
tools/orb-layout-editor.html 悬浮球位置临时编辑台
tests/unit                  单元测试
docs/dev-guide.md           开发与接手须知（原版对齐、构建验收、踩坑）
docs/features               真实界面配图
```

## 数据与隐私

本地数据在 `%APPDATA%\StevePet`（`world.json`、`settings.json`、`profile.json`、`sync.json` 等），不随仓库分发。局域网同步只在同一 WiFi 下直连；按 `docs/cloud-relay-guide.md` 自行复刻云端中继时，仅经所选 MQTT Broker 中转通知、生存值、食物库存与快捷复制四类裁剪数据。AI Agent 监控只接收三个关键节点的标题与说明，不读取聊天内容。

## 许可

私有项目，未授权不得分发。