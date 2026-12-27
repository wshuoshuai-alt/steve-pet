# StevePet（史蒂夫桌宠）

运行在 Windows 桌面上的《我的世界》风格桌宠：Electron + three.js 实时渲染原版比例史蒂夫、猫狗与方块世界，同时提供跨 AI Agent 监控、Minecraft 存档监控、局域网手机同步和效率工具。

当前版本：**v3.1.0 修复版**（构建预检锁定桌面版本号；配套手机端 **v1.6.1+13**、存档监控模组 **v1.1.1**）。完整功能说明见 [FEATURES.md](FEATURES.md)，更新日志见 [CHANGELOG.md](CHANGELOG.md)。

![3D 史蒂夫](docs/features/desktop-pet.png)

## 这不是一个只会卖萌的桌宠

通用桌宠都有的能力（托盘、置顶/穿透、拖拽、贴边吸附、提醒、多皮肤、截图可见）StevePet 都有，下面只简要带过。真正花力气做的是下面 6 件事。

### 1. 原版级 3D 史蒂夫：比例、持物、动作、表情都按 Java 版还原

- 身体比例、关节枢轴、皮肤各面、持物矩阵按 Minecraft 1.20.1 Java 版 ModelBiped / HumanoidModel / ItemInHandLayer 反编译源码与官方 JSON 逐项对齐，不是凭感觉摆姿势。
- 工具/武器侧立朝前、食物图标平躺、方块为原版对角 6px 立方体，随肩肘整条手臂摆动。
- **32 个动作分 6 组**（互动、情绪、整活、活力、休息、工作），游泳、工作、鼓掌、驱魔人等复杂动作都有独立关键帧。
- **六套像素脸表情 + 真眨眼**（普通/眨眼/开心/难过/生气/困倦），按动作自动切换，可单独关闭。
- 待机有眨眼、左右张望、换重心、挠头、伸懒腰、打哈欠等小动作；点击在开心、挥手、小跳、点头中随机；台词库含我的世界冷知识、日常唠嗑、校园与职场日常。

### 2. 桌面方块世界：70+ 新方块、四种家畜、栅栏与下界传送门

- 9×5 桌面网格方块世界：建筑方块、楼梯/台阶、门、栅栏、耕地与四种作物、水/岩浆、TNT、床、8 种可工作的方块和营火。
- 创造背包按原版 1.20.1 重排为 **10 大分类**（建筑方块、彩色方块、自然方块、功能方块、红石方块、工具与实用物品、战斗用品、食物与饮品、原材料、生成蛋）。
- v3.1.0 新增 **70 个原版贴图方块**：11 色羊毛、16 色染色玻璃、16 色陶瓦、8 种木楼梯/台阶、6 种木栅栏、安山岩/闪长岩/花岗岩、石头楼梯/台阶与下界传送门。
- 新增 **牛、羊、鸡、猪** 与生成蛋：模型按 1.20.1 Java 版换算（羊带原版羊毛叠层）；所有动物只在当前行水平移动，在同行放栅栏即可圈养。
- 家畜只吃对应饲料（牛/羊：小麦；鸡：四种种子；猪：胡萝卜/马铃薯/甜菜根），两只同种成年家畜同排靠近且心动会生幼崽，幼崽 3 分钟长大，繁殖冷却 90 秒。
- 用打火石右键黑曜石框（最小 4×5、四角可缺）点燃 2×3 以上紫色传送门，只发光不传送；拆掉或挪走任意一块黑曜石自动熄灭，传送门本身不可挖、不可挪动。

![方块世界：染色玻璃、木栅栏、牛/羊/鸡/猪、木楼梯与彩色羊毛](docs/features/world.png)

### 3. 跨 AI Agent 监控：一个压缩包交给 Agent 就能装

- 支持 **豆包、Claude Code、Codex CLI、WorkBuddy、DeepSeek Harness（dsh）以及任意通用 Agent**。
- 只上报三个关键节点，不读聊天内容：需要你回答（`ask`）、需要你确认授权（`auth`）、任务完成（`done`）。中途不刷进度；未确认的提醒会重复弹出，直到点「收到」。
- 小屋「设置 → 连接与扩展 → AI Agent 监控」提供 **7 个可下载包**（豆包用户 Skill、豆包个人插件、Claude Code、Codex CLI、WorkBuddy、DeepSeek Harness、通用 Agent）。每个 zip 内含 `SKILL.md`、零依赖单文件 CLI、对应宿主的 Hook 适配与 `INSTALL.md`，**下载后直接把压缩包交给对应 Agent 让它自己安装即可**，不用手工找目录。
- 监控 CLI v2.0.0 支持 `--agent` / `--session` 与离线信号队列，断线时先排队，桌宠恢复后补报；旧版信号自动归为 `doubao`，完全兼容。
- 游戏模式下可单独设置是否弹提醒卡；办公/默认模式由开关控制。不强制装在某个目录，界面只展示通用安装路径模板，不显示带用户名的本机路径。

![AI Agent 监控与设置分类](docs/features/extensions.png)

各 Agent 的通用安装位置模板（压缩包内 `INSTALL.md` 有同样说明）：

| Agent | 通用地址示例 | 接入方式 |
| --- | --- | --- |
| 豆包 | `%LOCALAPPDATA%\Doubao\User Data\Default\.doubao\agent_mode\workspace\.user_skills\stevepet-monitor\` | 用户 Skill 包；个人插件包走豆包插件导入/交给插件开发助手 |
| Claude Code | `~/.claude/skills/stevepet-monitor/` | Skill + hooks（Notification→提问/授权，Stop→完成） |
| Codex CLI | `~/.agents/skills/stevepet-monitor/` | Skill + 通用 stdin hook |
| WorkBuddy | `~/.codebuddy/skills/stevepet-monitor/` | Skill + WorkBuddy hook |
| DeepSeek Harness（dsh） | `$DSH_HOME/skills/stevepet-monitor/` | Skill + dsh hook |
| 通用 Agent | `~/.agents/skills/stevepet-monitor/` | 支持执行命令的 Agent 均可，Skill 兜底 |

### 4. Minecraft 1.20.1 存档监控：游戏与桌宠/手机双向联动

- 配套 Forge 模组 `stevepet_monitor-1.20.1-1.1.1.jar`（不塞进整合包，玩家自行放进实例 `mods`），每秒通过本机 `127.0.0.1:47800` NDJSON 推送快照。
- 「史蒂夫监控器」支持容器、精妙背包、精致存储网络、机械动力流体储罐、沉浸工艺柴油发电机等；右键打开界面点选监控目标，逐项设置高于/低于阈值。
- 两种生效方式：**容器内生效**（直接放容器里）与 **右键绑定生效**（绑定后消耗，用刮刀可取下返还）；同一容器互斥，放第二个容器内生效监控器会被直接拦住：**物品不会放进槽位**，背包界面顶部显示红底冲突横幅 + 右上角 Toast，槽位闪红，不会出现“放进去了才失效”。
- 桌宠小屋「设置 → 连接与扩展 → 存档监控」与手机端「小屋 → 存档监控」都能双向操作：总开关、未恢复重复提醒间隔、单监控器静音、规则增删改并写回存档里的监控器（3 秒内回执）、实时读数展示。
- 跨阈值发出合并提醒（同一次变化只弹一次），未恢复会按间隔重复提醒，支持提示音与史蒂夫动作，并同步到手机通知栏。

### 5. 手机同步：局域网直连，电脑是唯一权威

- 配套 Android 手机 App（Flutter，源码在 [`mobile/`](mobile/)），小屋「设置 → 连接与扩展 → 手机同步」扫码配对，同一 WiFi 下 WebSocket 直连，默认端口 39527 起；无云服务器、无月费。
- 手机端可做：查看状态与陪伴管理、喂食/喂药水、查看背包与猫狗伙伴、**编辑效率模块里的文件/文件夹/快捷网址/快捷复制入口并一键复制到手机或发送到电脑剪贴板**、控制存档监控与规则、接收电脑端提醒卡/监控/AI Agent 通知。
- 电脑关机时手机操作会进入离线队列，电脑开机重连后按顺序补发；手机断网看缓存，不会白屏。
- 解绑后旧配对码与设备密钥立即失效，手机会停止自动重试并提示重新扫码；重新扫码时复用同一设备记录，重装或清数据后可通过 Android 稳定设备标识合并到原设备。
- 断联可追溯：两端都记录每次连接/断开时间、原因与「本次连接时长/离线时长」，手机端连接诊断里能看到断联时间线；切回前台 3 秒探活，失败立即重连并弹通知。
- 后台保活按安卓规范做引导：申请通知权限、引导在电池设置里允许后台耗电并提供「无限制耗电」开关（用户可自行关闭省电），返回键与 Home 键行为一致不误断联。
- **跨网络云端中继（可选，仅提供复刻指南）**：通过 MQTT over WSS 同步通知、饥饿度与血量、喂食、快捷复制编辑四类数据，手机可在移动数据下使用。公开仓库暂不包含云端中继应用源码，协议与复刻步骤见 [docs/cloud-relay-guide.md](docs/cloud-relay-guide.md)。

### 6. 效率中心：桌面和手机都能改，同样一套数据

- 快捷项统一为 5 类：**快捷启动、文件、文件夹、快捷网址、快捷复制**（原「本地网页」并入文件，「MC 指令」改名快捷复制，「快捷网页」改名快捷网址）。
- 每个快捷项支持自定义图标：Emoji 或上传本地图片（桌面端与手机端同步显示）。
- 快捷复制支持字段化指令：数字、下拉、开关、文本四类字段，每个字段/下拉选项可写备注；文本字段默认空白并记住上次输入；可配最多 8 条显示条件（全部满足/任一满足），不满足时自动隐藏且不参与复制。
- 内置「属性调整」`/attribute` 等愚者整合包指令，支持 Excel / CSV / TSV / JSON 批量导入；搜索面板支持中文/全拼/首字母。
- 剪贴板记录与固定片段、应用内截图标注、取色、OCR（关闭截图后 OCR/取色自动关闭并置灰）、CPU/内存与安全加速。安全加速结果改由史蒂夫气泡播报并在被点悬浮球上播放充能脉冲，不再遮挡气泡和其他悬浮球。

![效率中心与快捷项](docs/features/efficiency.png)

## 其他通用功能（简写）

- **状态与生存**：人物档案、生命/饥饿/护甲/氧气、状态效果、好感度、今日互动与陪伴时长；36 格背包 + 9 格快捷栏 + 四格护甲 + 副手，创造物品与掉落物拾取。
- **猫狗伙伴**：11 种原版猫与狼，驯服、喂食、摸头、抱起/放下、跟随或游荡、五段亲密度。
- **陪伴中心**：倒计时、闹钟（一次/每天/工作日/每周/每年，含农历）、公历/农历纪念日与纪念照、8 个轻量成就；页面为 2×2 等高网格，窄窗口自动单列，默认宽屏下可一屏看完。
- **悬浮球与搜索**：3 个及以上功能球以史蒂夫身体中心为圆心自适应环绕（办公模式以头为中心），自动贴边修正不压气泡；搜索面板支持中文/全拼/首字母，可跳转设置分组。
- **设置页**：6 大类导航（桌宠与外观、桌面与系统、模式与提醒、效率与快捷键、连接与扩展、高级与关于）+ 跨分类搜索，支持名称、关键词与拼音；常用扩展默认折叠为带实时摘要的标题行。游戏模式只按游戏进程名单识别（不再有“任何全屏”选项）。
- **声音中心**：主音量、应用音量、输出/输入设备、设备别名与备注。
- **办公模式**：手动进入，居中缩成头部、居中恢复；游戏模式自动触发、退出后恢复进入前状态。

| 状态页 | 陪伴页（2×2 网格） | 背包页 |
| --- | --- | --- |
| ![状态页](docs/features/status.png) | ![陪伴页](docs/features/companion.png) | ![背包页](docs/features/inventory.png) |

![设置搜索](docs/features/settings-search.png)

## 快速开始

1. Windows 10/11 x64 直接运行 `StevePet-win32-x64-ready-to-run\StevePet.exe`（需保留同目录文件，不能只拷走单个 EXE），或运行 NSIS 安装包 `StevePet-3.1.0-x64-Setup.exe`。
2. 需要手机同步：在手机安装 `mobile/` 构建的 APK，同一 WiFi 下打开小屋「设置 → 连接与扩展 → 手机同步」扫码配对。
3. 需要存档监控：在小屋「设置 → 连接与扩展 → 存档监控」下载 `stevepet_monitor-1.20.1-1.1.1.jar` 放进 1.20.1 Forge 47.x 实例的 `mods` 目录，进游戏用「史蒂夫监控器」右键设置。
4. 需要 AI Agent 监控：在小屋「设置 → 连接与扩展 → AI Agent 监控」下载对应 Agent 的 zip，直接发给 Agent 说「解压并帮我安装这个史蒂夫桌宠监控包」。

## 开发与发布

要求：Node.js 20+、Windows 10/11。

```bash
npm run dev          # 开发模式
npm run check        # 类型 + 契约 + IPC 奇偶 + 资产 + UI/体验 QA
npm test             # 单元测试
npm run package:win  # 生成 ready-to-run 目录并同步到本机运行目录
npm run make:win     # 生成 NSIS 安装向导安装包
```

手机端工程位于本仓库的 `mobile/`（Flutter）。桌面端素材变动先在仓库根目录运行 `npx tsx tools/export-mobile-data.ts`（默认输出到 `mobile/`），再到 `mobile/` 目录运行 `flutter build apk --release --target-platform android-arm64`。

- **推送 GitHub**：每次修改并验证后提交到 `https://github.com/wshuoshuai-alt/steve-pet` 的 `main` 分支，不能只留本地。
- **安装包**：Windows 安装包使用 `npm run make:win`（electron-builder NSIS 向导）。
- **版本与日志同步**：涉及版本行为时同步更新 `CHANGELOG.md`、`README.md`、`FEATURES.md` 随同提交。

## 目录

```
src/main.ts                 主进程组合根：窗口、状态、IPC 注册
src/main/world.ts           方块世界引擎（方块/作物/流体/TNT/农场/家畜/传送门）
src/main/pet-ai.ts          猫狗与家畜 AI、繁殖
src/main/sync/              手机同步：配对、局域网地址、二维码、WebSocket Hub
src/shared/mc-catalog.ts    方块/物品/分类/物种定义
src/shared/mc-assets.ts     原版贴图常量（自动生成）
src/renderer/pet/           3D 史蒂夫渲染、表情、动作关键帧
src/renderer/world/         世界层绘制、方块造型、家畜精灵
src/renderer/dashboard/     史蒂夫的小屋面板
src/renderer/orbs/          悬浮球层（环绕布局、安全加速脉冲）
integrations/stevepet-monitor-packs/  7 个跨 Agent 监控免安装包与构建脚本
mobile/                     手机端 Flutter / Android 工程（同一仓库）
tests/unit                  单元测试
docs/features               真实界面配图
```

## 数据与隐私

本地数据在 `%APPDATA%\StevePet`（`world.json`、`settings.json`、`profile.json`、`pet-stats.json`、`signals/`、`logs/` 等），公开仓库版本不上传任何本地数据；手机同步只在同一局域网直连，不经云服务器。若按 [docs/cloud-relay-guide.md](docs/cloud-relay-guide.md) 自行复刻云端中继，仅会经所选 MQTT Broker 中转通知、生存值、食物库存与快捷复制四类裁剪数据。AI Agent 监控只接收 `ask / auth / done` 三个节点标题与说明，不读取聊天内容。

## 许可

私有项目，未授权不得分发。