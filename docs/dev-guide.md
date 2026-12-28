# 开发与接手须知

> 2026-12-28 整理，取代原根目录《史蒂夫桌宠-项目手册》（11-27 版，已过期删除）。
> 先读 [`../README.md`](../README.md)（项目介绍 + 6 条项目原则）与 [`../FEATURES.md`](../FEATURES.md)（完整功能手册），本文只保留开发与接手要用的约定和踩坑。

## 1. 权威源与仓库边界

- 唯一源码工程：`steve-pet/`（仓库 `https://github.com/wshuoshuai-alt/steve-pet`，`main` 分支）；`mobile/` 是手机端 Flutter 工程，同仓库维护。
- 公开仓库只放通用代码与文档：**上云同步/云端中继源码、本地数据、个人路径严禁提交**；复制说明只留 `docs/cloud-relay-guide.md`。
- 安装包与 `release/` 产物不提交仓库；本地只保留最新一份安装包。
- 修改任何文件前先读 `README.md` 的 6 条项目原则（必须遵守），特别是第 1 条「原版渲染对齐」和第 6 条「必须启用史蒂夫桌宠监控插件」。

## 2. 常用命令

桌面端（`steve-pet/`，Node.js 20+、Windows 10/11）：

```powershell
npm run dev            # 开发模式
npm run check          # tsc + 契约 + IPC 奇偶 + 导入边界 + spec + 资产 + UI/体验 QA
npm test               # 单元测试
npm run test:dev-smoke # 源码开发冒烟
npm run test:e2e       # 打包后真实窗口 E2E
npm run package:win    # 便携版目录并同步到本机运行目录（D:\StevePet）
npm run make:win       # NSIS 安装向导安装包（Windows 安装包唯一允许方式）
```

- 手机端（`mobile/`）：`flutter pub get` → `flutter test` → `flutter build apk --release --target-platform android-arm64`。
- 桌面素材变动后更新手机素材：`node tools/render-mobile-frames.mjs`、`npx tsx tools/export-mobile-data.ts`。
- 方块 3D 图标（128×128）：`npx tsx tools/generate-block-icons.ts`。
- 跨 AI Agent 监控包（7 个 zip + manifest）：`node tools/build-monitor-packs.mjs`（模板在脚本内，产物写到 `integrations/stevepet-monitor-packs/`）。

## 3. Minecraft 原版对齐（硬要求）

- 新增/修改方块、生物、物品，一律以 **Minecraft 1.20.1 Java 版**为准：对照反编译模型、官方模型 JSON（`docs/mc-model-refs/`）、盒子尺寸、枢轴、UV 与贴图，不凭印象手捏。
- 原版贴图与模型数据从 1.20.1 客户端 jar 提取；贴图固化在 `src/shared/mc-assets.ts`（base64，离线可用是硬约束，不换外链）。
- 模型约定：1 单位 = 1 个 MC 像素；UV 以像素为单位；Java box UV 展开为 `right(u,v+d,d,h)`、`front(u+d,v+d,w,h)`、`left(u+d+w,v+d,d,h)`、`back(u+d+w+d,v+d,w,h)`、`top(u+d,v,w,d)`、`bottom(u+d+w,v,w,d)`；面顺序 `right,left,top,bottom,back,front`，`-Z` 是脸、`+Z` 用 `back` 贴图。
- 材质用 `transparent: true` + `alphaTest≈0.08` + `NearestFilter` + `ClampToEdge`；动画每帧先重置到基准姿态再绝对叠加，禁止 `+=` 累积；bedrock 动画 `rotation` 叠加在 setup 之上、`position` 绝对替换。
- 交付前逐项检查：背包/创造图标、3D/2D 模型、放置后的世界渲染；视觉改动必须看近景截图，不能只看整屏。
- 拿不准的视觉/建模/位置不猜：先做临时编辑台让用户调整并导出（如 `tools/orb-layout-editor.html`、`tools/model-studio/`），再把数值逐字固化进代码并加门禁测试（如 `pet-sit-geometry.test.ts`）。

## 4. 契约、数据与隐私

- `.doubao-pet-builder.json` 是模板契约哈希清单，不要手改，也不要删 `npm run check` 的检查项；改到受保护文件后按迁移流程重登记。
- 用户数据在 `%APPDATA%\StevePet`，代码统一走 `app.getPath('userData')`，不要硬编码路径；写盘用临时文件 + rename，坏 JSON 隔离为 `.corrupt`。
- E2E 一律用 `PET_E2E_USER_DATA` 指向隔离目录，不要拿真实用户数据跑测试；`PET_E2E=1` 会把窗口设为 opacity 0，实机视觉验证只设 `PET_E2E_USER_DATA`。
- 公开仓库不得出现本机用户名、绝对路径、个人邮箱。

## 5. 验收与发布

- 提交前：`npm run check`、`npm test` 全绿；改代码或界面时再跑 `npm run test:dev-smoke` / `npm run test:e2e`，并对照 `docs/manual-checklist.md`。
- 版本行为变化同步更新 `README.md`、`FEATURES.md`、`CHANGELOG.md`。版本号按语义化：主版本=大代际，次版本=新功能模块，修订号=修复/性能/文案。
- 只提交允许公开的文件并推送 `main`；推送前 `git status` 核对，别把云端中继源码带上。
- 打包失败看 `.build/build.log` 与 `.build/status.json`；`release/` 清不干净时先清空该目录再打包。

## 6. 已知踩坑（2026-11 记录，仍适用）

- 窗口桥（`src/main/windows-bridge.ts`）探针由 PowerShell 5.1 执行：`.ps1` 内不能有非 ASCII 字符（OEM 码页会把下一行吞进注释，C# 编译失败）；DWM 矩形是物理像素，须先 `SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2)` 再按 `GetDpiForWindow/96` 换算 DIP。
- 桌面层遮罩（`desktop-mask`）只在变化时推送会丢首帧：渲染层启动要主动拉一次快照，主进程每 5 拍强制重发；调试加 `STEVEPET_TRACE_MASK=1`。
- 分层透明窗口截图用 `PrintWindow(flags=2)`；`PET_E2E` 模式下窗口 opacity 0 时遮罩直接返回空。
- 世界层与史蒂夫是不同窗口，桌面层方块压在史蒂夫脚前是固定 z 序（窗口层级设计限制），要彻底解决需第二块画布，暂不做。

## 7. 文档索引

- 项目介绍与 6 条原则：`../README.md`；完整功能手册：`../FEATURES.md`；更新日志：`../CHANGELOG.md`
- 文档索引：`README.md`；真人验收清单：`manual-checklist.md`；云端中继复刻指南：`cloud-relay-guide.md`；手机端说明：`../mobile/README.md`