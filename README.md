# StevePet（史蒂夫桌宠）

一个运行在 Windows 桌面上的《我的世界》风格桌宠：Electron + three.js 渲染史蒂夫、狼、猫与方块世界，支持喂食、摸头、抱起、坐下、跟随、方块放置、背包/生存/提醒、效率工具与办公模式等玩法。

当前版本：**v2.1.24**（配套手机端 v1.5.0、存档监控模组 v1.1.1）。完整功能说明见 [FEATURES.md](FEATURES.md)，更新日志见 [CHANGELOG.md](CHANGELOG.md)。

## 项目介绍

StevePet 是运行在 Windows 10/11（x64）上的《我的世界》风格桌面宠物，使用 Electron + three.js + TypeScript 开发。它把桌面陪伴、方块世界、生存背包、提醒与专注、效率工具、豆包工作监控、手机局域网同步和 Minecraft 1.20.1 Forge 存档监控整合在一起；数据保存在本机 `%APPDATA%\StevePet`，不依赖云端账号。

当前主界面「史蒂夫的小屋」为 **5 个页签**：

| 页签 | 主要内容 |
| --- | --- |
| **状态** | 人物档案、生命/饥饿/护甲/氧气、状态效果、好感度、心情、今日互动、陪伴时长；底部「扩展与工具」集中提供豆包工作监控技能安装/口令复制，以及 Minecraft 存档监控模组 jar 下载 |
| **陪伴** | 倒计时、纪念日、闹钟、轻量成就与提醒卡 |
| **背包** | 36 格背包、9 格快捷栏、四格护甲、副手、创造物品、猫狗收纳与装备 |
| **效率** | 快捷项、剪贴板、我的世界目录、搜索预览；搜索面板支持中文/全拼/首字母检索，并可直接定位设置分组 |
| **设置** | 搜索、桌面与窗口、声音中心、办公模式、游戏模式、豆包工作监控、手机同步、存档监控、桌宠外观、主题与皮肤、行为与互动、效率与悬浮球、快捷键、数据与关于 |

手机同步与存档监控已并入设置页分组，设置页搜索支持名称、关键词与拼音（如「手机同步」「存档监控」「二维码」「精妙背包」）直接定位。桌面本体、世界层、提醒卡、悬浮球和搜索面板仍有独立入口；配套手机 App（`steve-pet-mobile`）通过局域网扫码同步，配套 Forge 模组（`stevepet_monitor`）通过本机 47800 端口推送存档监控快照。

## 功能

- **桌面宠物**：透明无边框、置顶显示/只留桌面的统一层级开关（默认模式与办公模式共用，全屏游戏前台临时不置顶）、鼠标穿透、拖拽、贴边吸附、待机小动作、坐在普通窗口上沿并跟随移动、四档尺寸、办公模式（居中缩小成头部、居中恢复）。
- **截图可见**：已取消系统截图隐身，QQ / 微信 / Windows 截图与录屏都能拍到史蒂夫和悬浮球；应用内截图（框选后直接编辑）会保留史蒂夫、猫狗、方块世界、悬浮球、右键菜单、说话气泡与史蒂夫小屋。
- **宠物伙伴**：11 种原版猫与狼、驯服、喂食、摸头、抱起/放下、跟随或游荡、五段亲密度；饥饿衰减放慢（约 4 分钟 1 点）。
- **方块世界**：9×5 网格、建筑方块/楼梯/台阶/栅栏/门、耕地与四种作物、水/岩浆流速、TNT、床、8 种工作方块、营火（交叉木柴 + 8 帧动态火焰）。
- **生存与背包**：生命/饥饿/氧气/状态效果、食物/药水、四格护甲/副手、36 格背包/9 格快捷栏、创造物品与需要拾取的掉落物；史蒂夫约 15 分钟掉 1 点饥饿。
- **陪伴中心**：秒/分/小时倒计时、仅一次/每天/工作日/每周/每年（含农历）闹钟、自定义铃声、公历/农历纪念日与纪念照、8 个轻量成就、桌面提醒卡。
- **豆包工作监控**：支持个人豆包插件「史蒂夫桌宠监控」（选中插件即视为开启）与用户技能 `stevepet-doubao-monitor`（源码在 `integrations/stevepet-doubao-monitor`）两种入口，只上报三个关键节点：需要你回答问题（ask）、需要你确认授权（auth）、任务完成（done）。本地 CLI 同时写入 `%APPDATA%\StevePet\signals\` 与 `monitor-state.json`；桌宠在设置页显示插件通道状态；未确认的关键提醒（等待回复/等待授权/任务完成）会在提醒窗被隐藏或错过时每 90 秒重弹一次，点「收到」或提醒窗右上角 × 都算确认、不再重弹，手机同步通知不变。不读取聊天内容，可在「设置 → 豆包工作监控」独立关闭。
- **效率中心**：悬浮球与搜索面板（快捷启动/文件/文件夹/网页/本地 HTML/MC 指令/启动器目录）、中文/全拼/可选首字母搜索、CPU/内存监控、安全加速与逐项确认的系统加速、剪贴板记录/固定片段、应用内截图标注、取色、OCR。
- **MC 指令**：指令字段化（数字、下拉、开关、文本），每个字段和下拉每个选项都可写中文备注；文本字段默认空白并记住上次复制内容；字段可设置最多 8 条显示条件（支持全部满足/任一满足），不满足时隐藏且不参与复制；内置「属性调整」`/attribute`（愚者整合包 45 个玩家属性）；支持 Excel / CSV / TSV / JSON 批量导入，导入能力留给 agent 统一收编，界面不设导入入口。
- **声音中心**：主音量、应用音量、输出/输入设备、设备别名与备注。
- **3D 史蒂夫与持物**：身体、四肢比例、关节枢轴和皮肤各面贴图严格按 Java 原版 ModelBiped/HumanoidModel 对齐（肩枢轴在 (±5, 22)、上臂 4 + 前臂 6、腿枢轴 ±1.9）；手持物品时手臂按原版 ArmPose.ITEM 前抬 18°、摆臂减半，待机/行走有原版呼吸摆动（bobModelPart 的 zRot 与 xRot 两项）。主手持物按原版 Java 1.20.1 的 ItemInHandLayer + ItemTransform 调用顺序逐次矩阵相乘（JOML 实跑核对）并换算到肩枢轴系：工具/武器（handheld，rotation [0,-90,55]、scale 0.85）侧立朝前——平面法线朝 ±X、剑尖/镐头伸向前下方；苹果等食物（generated，[0,0,0]、0.55）图标平躺朝前；方块为原版 block/block 对角 6px 立方体（[75,45,0]、0.375），随肩+肘整条手臂摆动。挖矿/放置用原版 HumanoidModel.setupAttackAnimation 挥臂（6 tick = 300ms 一次），进食/喝药同原版为 ArmPose.ITEM 持物姿态（无额外抬到嘴边的动作）；盾牌、门沿用原有持法。
- **手机同步**：小屋「设置 → 手机同步」分组，生成二维码配对（局域网 WebSocket 直连，默认端口 39527 起）。手机 App（`steve-pet-mobile`，Flutter/Android）扫码后实时全量同步：小屋状态、喂食/药水、背包与装备、猫狗伙伴、陪伴（专注/倒计时/闹钟/纪念日/提醒卡/成就）、剪贴板、效率模块（文件/文件夹/网页快捷入口在线增删改、MC 指令按字段填写并复制）、存档监控（开关/重复提醒/规则增删改/单监控器静音）；电脑端为唯一权威，手机断网看缓存、操作排队，电脑上线连上后按序补发。断联可追溯：电脑端与手机端都会记录连接/断开时间、原因与「本次连接时长/离线时长」，手机端在连接诊断中展示断联时间线，切回前台 3 秒探活、失败立即重连，断联时弹通知。电脑端提醒卡、豆包工作监控与存档监控消息会同步到手机通知栏。
- **存档监控（Minecraft 1.20.1 Forge）**：搭配独立配套模组 `stevepet_monitor-1.20.1-1.1.1.jar`（不放进整合包，由玩家自行放到实例 `mods` 目录），游戏内用「史蒂夫监控器」点选物品/流体/能量目标并设置多于/低于阈值，放进容器、精妙背包、精致存储网络或右键绑定容器/控制器后，模组每秒通过本机 TCP `127.0.0.1:47800` 推送快照（含可添加的候选目标）。同一容器/背包内已有“容器内生效”监控器时再放第二台会被直接拦住（容器界面顶部红底横幅 + 右上角 Toast 提示），不会先放进去再失效。桌宠小屋「设置 → 存档监控」分组与手机端「小屋 → 存档监控」都能直接开关功能、设置重复提醒、静音单个监控器，以及添加/修改/删除规则并写回存档中的监控器（模组 v1.1.0+ 双向通道，3 秒回执）；跨阈值发出合并提醒，支持提示音与史蒂夫动作。
- **右键与托盘**：挖方块、搭方块、吃东西、喝药水、19 个动作、打开小屋、搜索面板、添加提醒（办公模式）、办公模式、鼠标穿透、只留桌面/置顶显示、隐藏、托盘显隐与退出；右键菜单无弹出动画。
- **多窗口**：pet / world / dashboard / reminder / dock / orbs / capture 七个角色窗，按窗口来源做 IPC 权限校验。

完整入口、参数、状态变化与限制见 [FEATURES.md](FEATURES.md)。

### 豆包工作监控使用

**方式一：插件（推荐）**

1. 在豆包工作模式输入框下方点击「技能·插件」或「插件」，选择「史蒂夫桌宠监控」（或输入 `@` 查找）。选中插件即视为开启监控，不需要再说开启口令。
2. 之后豆包只在三个关键节点提醒：向你提问需要作答（`ask`）、需要你点击确认/授权（`auth`）、任务完成（`done`）。中途不刷进度；不读取聊天内容。

**方式二：内置技能（兜底）**

1. 打开史蒂夫的小屋 →「状态」页底部「扩展与工具」→ 点击「安装 / 更新技能」，桌宠会把内置技能写入豆包用户技能目录（本机为 `%LOCALAPPDATA%\Doubao\User Data\Default\.doubao\agent_mode\workspace\.user_skills\stevepet-doubao-monitor`）；也可以手动复制 `integrations/stevepet-doubao-monitor` 整个目录到该位置。
2. 点击「复制开启口令」后，在豆包工作模式对话里粘贴发送「开启桌宠监控」；关键节点由技能调用 `scripts/pet-signal.mjs` 写入信号，桌宠读取后更新状态并提醒。说「关闭桌宠监控」停止本次上报。

**手动 CLI**

```bash
stevepet-monitor ask  --title "整理周报" --text "需要你确认是否继续"
stevepet-monitor auth --title "整理周报" --text "需要访问文件夹"
stevepet-monitor done --title "整理周报" --text "已生成文档"
stevepet-monitor status
```

仓库内 `node tools/pet-signal.mjs ...` 与技能内脚本同源，支持同样的 `ask / auth / done / enable / disable / status` 命令。

### Minecraft 存档监控使用

1. 打开史蒂夫的小屋 →「状态」页底部「扩展与工具」→ 点击「下载模组 (.jar)」，会保存到系统下载目录 `StevePet` 文件夹并自动打开；把下载的 `stevepet_monitor-1.20.1-1.1.1.jar` 复制到你游玩的 1.20.1 Forge 47.x 实例的 `mods` 目录（旧版先删掉，本桌宠不会自动放进任何整合包）。
2. 进入存档后，用创造物品栏 / 合成 / `/stevepetmonitor give @s monitor` 获得「史蒂夫监控器」，右键空气打开设置界面，点选要监控的物品、流体或能量并设置「多于/低于」阈值，选择「容器内生效」或「右键绑定生效」。
3. 在桌宠小屋「设置 → 存档监控」分组查看实时状态（也可用设置搜索直接搜「存档监控」定位），保持桌宠运行；游戏内模组会每秒向 `127.0.0.1:47800` 推送快照，桌宠显示监控器与规则状态，并在触发时弹出提醒卡（可设置未恢复重复提醒间隔）。
4. **直接在小屋或手机上改规则**（模组 v1.1.0）：小屋「设置 → 存档监控」与手机端「小屋 → 存档监控」都能添加/修改/删除规则（目标从容器里已有的物品/流体/能量候选中选，设置「低于/多于」和整数阈值）、静音单个监控器、切换总开关与重复提醒间隔；修改会经桌宠写回存档中的监控器（等 3 秒内回执，成功后约 1 秒刷新读数），不需要回到游戏里重新配置。

## 开发

要求：Node.js 20+、Windows 10/11。

```bash
npm install
npm run dev          # 开发模式
npm run check        # 类型 + 契约 + IPC 奇偶 + 资产 + UI/体验 QA
npm test             # 单测
npm run test:e2e     # 打包版端到端（会先构建）
npm run package:win  # 生成 release/StevePet-win32-x64-ready-to-run 并同步到本机安装目录
npm run make:win     # 生成 release/StevePet-2.1.24-x64-Setup.exe 安装包
```

手机端工程位于同级的 `../steve-pet-mobile`（Flutter）。桌面端素材有变动时先在桌面工程运行 `npx tsx tools/export-mobile-data.ts` 重新导出物品目录、2D 帧与像素图标，再在手机工程运行 `flutter build apk --release`。

性能与 soak：

```bash
npm run test:soak   # 短时浸泡
npm run test:soak:release --duration-ms=3600000   # 1 小时
```

清理产物：`npm run clean`（或 `npm run clean:all` 连 QA 截图）。

## 发布与协作规则（必须遵守）

- **推送 GitHub**：每次修改项目（代码、配置、脚本、文档等）并完成验证后，必须提交到 Git 并推送到 GitHub 仓库 `https://github.com/wshuoshuai-alt/steve-pet` 的 `main` 分支，不能只停留在本地。
- **安装包使用 NSIS 安装向导**：Windows 安装包必须使用 `npm run make:win`（electron-builder NSIS 辅助安装向导，配置在 `electron-builder.json` 与 `build/installer.nsh`）生成，保留安装范围、安装目录、桌面/开始菜单快捷方式选择等向导页；禁止改回 Squirrel 一键安装器。
- **版本与日志同步**：修改涉及版本行为时同步更新 `CHANGELOG.md`、`README.md`、`FEATURES.md` 并随同一次提交推送。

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
src/main/sync/           手机同步服务：配对持久化、局域网地址、二维码、WebSocket Hub
src/shared/sync-protocol.ts  手机同步协议与命令校验
src/renderer/dashboard/sync.ts 小屋「设置 → 手机同步」分组
src/renderer/pet/        史蒂夫 3D 渲染与互动 IK
src/renderer/world/      世界层绘制、节拍调度、静态层、方块造型
src/renderer/dashboard/  小屋面板（含效率配置页）
src/renderer/orbs/       悬浮球层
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

存档位于 `%APPDATA%\StevePet`（`world.json`、`profile.json`、`settings.json`、`pet-stats.json`、`anniversaries.json` 等），纪念照压缩后保存在 `anniversary-photos/`；效率快捷项、MC 指令库、剪贴板、MC 目录和导入的本地 HTML 位于 `efficiency/`，效率坞位置在 `efficiency-dock.json`；手机同步的配对码与已配对设备在 `sync.json`，日志位于同目录 `logs/`，按 2MB 滚动保留 2 份。项目不上传任何本地数据，手机同步只在同一局域网内直连，不经任何云端服务器。

## 许可

私有项目，未授权不得分发。