# 纪念日 2.0 与任务系统移除（2026-11-28）

## 纪念日 2.0

- 数据字段升级为 `id / title / startDate / cycleUnit / cycleEvery / note / photoFile / lastRemindedKey`。
- 支持每 N 年、季、月、周、日；年/季/月按日历推进，月底与闰日收拢，周/日按天推进。
- 旧版 `month/day/year` 自动迁移为 `startDate`，旧 `id:年份` 提醒键转为具体日期键，升级当天不会重复提醒。
- 陪伴页顶部新增全宽「纪念日橱窗」：照片、名称、完整日期、周期、第几次、倒计时/今天徽标；悬停可编辑或删除。
- 新建/编辑弹窗支持名称、日期、每 N + 周期单位、备注和一张纪念照。
- 纪念照在渲染进程压缩到最长边 1000px（JPEG 0.82，原图上限 20MB），主进程校验后写入 `%APPDATA%\StevePet\anniversary-photos\`，JSON 只保存相对路径。

## 任务系统移除

- 删除陪伴页任务板、任务增删/子任务、任务 XP 和任务提醒调度。
- 删除任务 IPC 通道、任务类型与 preload API。
- 成就缩减为 8 个（4 专注 + 4 世界），移除「任务清单起步」。
- 启动时清理 `cards.json` 中历史 `kind === 'task'` 卡片，并持久化移除 `companion.json` 的 `tasks` 字段。

## 界面调整

- 陪伴页顺序改为：纪念日橱窗 → 专注陪跑 / 自定义提醒 → 轻量成就。
- 纪念日卡片在 722px 窗口下为三列网格，卡片加宽，照片 4:3。
- 弹窗修正原生 `dialog` 在全局 `margin: 0` 重置下贴边的问题，并启用暗色原生控件。

## 验证

- `npm run check`：PASS（开发契约、98 个 IPC 通道、导入边界、UI/体验/资产 QA）。
- `npm test`：147/147 通过，新增「每 2 年 · 第 4 次」周期序号断言。
- `npm run test:e2e`：PASS（启动、真实鼠标、四窗口、托盘、世界/背包/生存、休眠唤醒、设置/提醒持久化、隐藏/显示、退出、单实例）。
- `npm run test:soak -- --duration-ms=300000`：PASS（300 秒、450 轮、RSS 增量 3 MiB）。
- 视觉验收截图：
  - `docs/qa/anniversary-showcase-2026-11-28.png`
  - `docs/qa/anniversary-achievements-2026-11-28.png`
  - `docs/qa/anniversary-dialog-2026-11-28.png`
  - `docs/qa/pet-window-2026-11-28.png`（pet 窗口渲染确认）
