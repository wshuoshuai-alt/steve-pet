# 提醒升级方案（Reminder 2.0 · 卡片中枢）

日期：2026-11-26
状态：**P0–P5 已落地（2026-11-27 15:25）**：奖励、逾期、成就展示、纪念日、专注自定义 5–120 与 soak 全部验完。

## 实施进度

| 阶段 | 状态 | 备注 |
| --- | --- | --- |
| P0 卡片中枢 | ✅ 已上线 | `cards.json` v2 + 旧 `reminders.json` 自动迁移；卡片栈、完成/稍后/丢弃、5 分钟去重、夜间静默、`showInactive` 不抢焦点 |
| P1 专注陪跑 | ✅ 核心已上线 | 专注/休息结束就地三键（完成本轮 / 休息 5 分钟 / 再来一轮），提醒窗可直接启动专注；「自定义 5–120 分钟」尚未放开 |
| P2 任务板 | ✅ 已上线，奖励已接 | 子任务、截止、优先级、备注、三页签、进度条；lead/到期/逾期每日三档提醒；完成给 XP（高 30 / 普通 20 / 低 10）与分类道具（面包 / 木板 / 火把 / 苹果） |
| P3 成就提示 | ✅ 已上线，展示已补齐 | 解锁即弹卡（卡正文带分类与稀有度）；小屋成就格显示分类、稀有度配色、可累计成就的进度条 |
| P5 纪念日 | ✅ 已上线 | 每月/日每年重复，可选起始年算「第 N 年」；小屋可增删、显示倒计时，当天弹 `kind:anniversary` 卡，每年一次 |

验证：`tsc` 0 错；`npm test` 147/147；`npm run check` 七项全绿；`test:dev-smoke` PASS；`test:e2e` PASS；`test:soak` 300s PASS（454 循环，RSS +8 MiB）；打包 `release/StevePet-win32-x64-ready-to-run` 重出。截图：`docs/qa/reminder-cards-2026-11-26.png`、`docs/qa/task-achievement-cards-2026-11-26.png`、`docs/qa/task-board-2026-11-26.png`、`docs/qa/anniversary-card-2026-11-27.png`。

> 备注：E2E 的「确认最后一条通知后隐藏提醒窗」断言已按新语义调整——提醒窗现在承载卡片栈，通知确认后若还有卡片（例如成就卡）会继续停留，等卡片清空才隐藏。同时把 `ackNotice` 的「先落盘再隐藏」改为「先隐藏再落盘」，避免 pending 已为 0 但窗口还亮着的竞态。


---

## 0. 一句话方案

把现在「自定义提醒 / 专注完成 / 任务 / 成就 / 外部信号」这五条各自为政的通道，收进**一个卡片队列**：
所有提醒都是一张能在弹窗里直接操作完的卡片（完成 / 稍后 / 丢弃 / 再来一轮），不再需要回到小屋面板才能闭环。

---

## 1. 现状盘点（代码级，不是印象）

| 模块 | 现在的实现 | 缺口 |
| --- | --- | --- |
| 自定义提醒 | `reminders.json`（`{id,text,dueAt,createdAt}`），`main.ts` 的 `scheduleReminder` 到点弹窗 | 弹窗只是把文字回填到「添加提醒」表单，**没有完成/延后语义**；关掉等于丢掉这条 |
| 外部信号 | `signals/` → `noticeFromSignal` → `notices.json` 队列（5 种 kind、上限 20 条） | 卡片只有「收到」一个动作；和自定义提醒是两套队列、两种面板 |
| 专注陪跑 | `CompanionStore.startFocus/startBreak`，25/45/60 三档，`completedCount`/`streak` 已有，结束发 `companion:focus-due` + 一条 `focus` 通知 | 结束后的「休息 / 再来一轮」只能回小屋点；**60 分钟上限写死在 `FOCUS_LIMIT_MINUTES` 和 IPC 校验里**；没有今日/本周时长统计 |
| 任务板 | `CompanionTask {title, category, done}`，四类、上限 80、支持增删勾 | 无子任务、无截止时间、无进度、无奖励、不产生任何提醒 |
| 成就 | 9 个固定成就，解锁只写进 `companion.json` 并刷新小屋格子 | **不弹窗**，没有「稍后提醒」，玩家基本看不到解锁瞬间 |
| 提醒窗 | `renderer/reminder`：一张「添加提醒」表单 + 一张信号卡，二选一显示 | 一块面板干两件事，样式互斥，无法承载多张卡片 |

---

## 2. 设计目标（每条都能验收）

1. 任何一条提醒在弹窗内就能闭环：完成 / 稍后 5·10·30 分钟 / 丢弃，不需要回小屋。
2. 专注结束就地三选一：完成本轮 / 休息 5 分钟 / 再来一轮。
3. 任务支持子任务、截止时间、进度、奖励；到期前 10 分钟和到期各提醒一次，逾期每天提醒一次。
4. 成就解锁立即弹卡，可「稍后 10 分钟」。
5. 不增加窗口数量、不常驻新进程；外部信号推送接口保持兼容。
6. 旧数据零丢失：`reminders.json` / `notices.json` 自动迁移，可回退。

---

## 3. 数据模型（schema v2）

### 3.1 提醒卡（新，统一队列）

```ts
type CardKind = 'custom' | 'focus' | 'break' | 'task' | 'achievement' | 'signal';
type CardStatus = 'pending' | 'snoozed' | 'done' | 'dismissed';

interface ReminderCard {
  id: string;
  kind: CardKind;
  title: string;              // 「专注完成」「任务到期」…
  body: string;               // 正文，≤120 字
  dueAt: string;              // 该出现的时间（ISO）
  createdAt: string;
  status: CardStatus;
  priority: 0 | 1 | 2;        // 信号 2 > 任务/专注 1 > 成就/自定义 0
  percent?: number;           // 进度条（信号、任务通用）
  snoozeUntil?: string;
  sourceId?: string;          // 关联 task.id / achievement.id
  actions: CardActionId[];    // 'ack' | 'complete' | 'snooze' | 'break5' | 'nextRound' | 'openTask'
  repeat?: { everyMinutes: number; until?: string };   // 周期性自定义提醒
}
```

持久化：`reminders.json` 升级为 `{ "version": 2, "cards": [...] }`；
旧版是裸数组，读取时按 `kind:'custom'` 逐条映射，原文件先复制成 `reminders.json.v1.bak` 再写新格式；解析失败回退旧结构并记日志，不静默丢数据。

### 3.2 任务扩展（`CompanionTask` 加可选字段，旧数据不受影响）

```ts
subtasks?: Array<{ id: string; title: string; done: boolean }>;
dueAt?: string;
priority?: 'low' | 'normal' | 'high';
note?: string;
progress?: number;                 // 0–100，未设子任务时可手填
reward?: { xp?: number; item?: { id: string; count: number } };
remindedAt?: string[];             // 已弹过的里程碑（'lead' / 'due' / 'yyyy-mm-dd逾期'），防重复轰炸
```

### 3.3 专注扩展

`CompanionFocus` 增 `todayMinutes`、`totalMinutes`、`history: Array<{ date: string; rounds: number; minutes: number }>`（保留 30 天）。
`FOCUS_LIMIT_MINUTES` 60 → 120，同步放开 `companion:start-focus` 的 IPC 校验（现在硬校验 1–60）与小屋三档按钮（25/45/60，另加「自定义」输入框 5–120）。

### 3.4 提醒偏好（新增 `reminder-prefs.json`，不塞进 settings.json，避免动 settings schema）

```ts
{
  quietHours: { enabled: true, start: '22:30', end: '08:00' },
  snoozePresets: [5, 10, 30],
  focusPresets: [25, 45, 60],
  taskLeadMinutes: 10,
  maxCardsOnScreen: 3,
  dedupeWindowMinutes: 5,
  silentWhenFullscreen: true
}
```

---

## 4. 交互设计

### 4.1 提醒窗：从「表单/卡片二选一」改成「卡片栈」

- 窗口内最多同时显示 3 张卡，纵向排列，最新到点的在最上；多于 3 张时底部显示「还有 N 条」。
- 每张卡结构：`emoji + 标题` / `时间（刚刚 / 12 分钟前 / 今天 14:20）` / `正文` / `进度条（可选）` / `动作行`。
- 动作行按 kind 决定：
  - 自定义：`完成` `稍后` `丢弃`
  - 专注完成：`完成本轮` `休息 5 分钟` `再来一轮`
  - 休息结束：`继续专注` `结束`
  - 任务到期：`标记完成` `稍后 10 分钟` `打开任务板`
  - 成就：`收下` `稍后 10 分钟`
  - 信号（豆包推送）：`收到` `稍后 10 分钟`，行为与现在一致（必须人工确认）
- 「稍后」按下后卡片立即消失，到点重排到栈顶；同一张卡最多延后 3 次。
- 键盘：`Enter` 主操作、`S` 稍后、`Esc` 收起窗口（不丢弃）。
- 新建提醒：保留现有「添加提醒」入口（右键菜单 / 小屋「新建提醒」），作为一张 `kind:'custom'` 的编辑卡插到栈底，不再占满整个窗口。

### 4.2 打扰控制（这是升级的核心体验，不是附加项）

- 到点用 `showInactive()` 弹出，**不抢键盘焦点**；同时托盘图标闪烁一次，避免打字被打断。
- 静默时段（默认 22:30–08:00）内只入队不弹窗，早 8 点合并成一张「夜间 N 条提醒」汇总卡。
- 同一 `kind + sourceId + 正文` 在 5 分钟内只弹一次。
- 全屏应用（游戏/放映）时不弹，退出全屏后补弹（复用已有窗口桥的全屏判定，`window-sit` 里已有 `coversWorkArea` 逻辑）。

### 4.3 小屋面板配套

- 专注卡：新增「今日 X 分钟 / 本周 N 轮」与「自定义时长」输入。
- 任务卡：每行展开子任务、截止时间、优先级、奖励；顶部加「今日 / 全部 / 已完成」三个页签。
- 成就卡：显示分类与稀有度，未解锁显示进度（如「专注 10 轮：7/10」）。

---

## 5. 代码落点（按文件，便于分工与回归）

| 文件 | 改动 | 是否受契约哈希保护 |
| --- | --- | --- |
| `src/shared/contracts.ts` | `ReminderCard`、`CardActionId`、任务/专注扩展、新 IPC 与事件签名 | 是（走迁移重登记） |
| `src/main/reminder-center.ts`（新） | 纯逻辑：造卡、排序、去重、静默时段、snooze 计算、v1→v2 迁移 | 否（新文件） |
| `src/main/companion.ts` | 任务子项/截止/奖励、成就分类与进度、专注时长统计 | 否 |
| `src/main.ts` | 用卡片中枢替换 `pushPetNotice` / `scheduleReminder` 两套散装逻辑；新增 IPC 白名单 | 是 |
| `src/preload.ts` | 暴露新 IPC | 是 |
| `src/renderer/reminder/index.ts` + `index.html` | 卡片栈 UI、动作分发、键盘操作 | 否 |
| `src/renderer/dashboard/index.ts` + `index.html` | 任务页签/子任务、专注自定义与统计、成就进度 | 否 |
| `src/main/inventory.ts` | 任务奖励发放（复用现有 `addItem`） | 否 |
| `tests/unit/reminder-center.test.ts`（新） | 迁移、去重、静默、snooze、排序、优先级 | 否 |
| `tests/unit/companion.test.ts` | 任务扩展与专注统计断言 | 否 |
| `tests/e2e/reminder.e2e.ts`（新） | 卡片出现→稍后→重弹→完成；专注三键；任务到期卡 | 否 |

受保护文件按既有流程：改前备份 `.doubao-pet-builder.pre-<ts>.json`，改后重登记哈希，`npm run check` 必须绿。

---

## 6. 分阶段施工与工期

| 阶段 | 内容 | 工期 | 交付物 |
| --- | --- | --- | --- |
| P0 卡片中枢 | 数据模型 + 迁移 + `reminder-center` + 卡片栈 UI + 完成/稍后/丢弃闭环 + 静默时段 + 不抢焦点 | 1.5 天 | 新版提醒窗、迁移脚本、单测 |
| P1 专注陪跑 | 结束三键、休息结束卡、今日/本周统计、自定义 5–120 分钟 | 0.5 天 | 专注闭环 |
| P2 任务板 | 子任务、截止、优先级、奖励、到期/逾期提醒、与提醒互转 | 1.5 天 | 任务板新版 |
| P3 成就提示 | 解锁弹卡、稍后、分类与稀有度、进度显示 | 0.5 天 | 成就弹卡 |
| P4 打磨 | 连拍截图、E2E、soak 5 分钟、打包、手册更新 | 0.5 天 | 新 exe + 手册 |

合计约 **4.5 天**（不含 E2E 排障与视觉返工）。建议 P0 单独做一版先给你验，确认卡片手感后再往 P1/P2 铺。

---

## 7. 验收清单

- [ ] 旧 `reminders.json` / `notices.json` 打开即迁移，历史提醒一条不少，`.v1.bak` 已生成。
- [ ] 自定义提醒到点 → 弹卡 → 「稍后 10 分钟」→ 10 分钟后重新弹到栈顶。
- [ ] 专注 25 分钟结束 → 一屏三键，点「休息 5 分钟」→ 休息结束卡 → 「继续专注」。
- [ ] 任务设截止 20:00 → 19:50 提醒一次、20:00 再一次、次日逾期一次，不重复轰炸。
- [ ] 完成任务 → 奖励入背包、史蒂夫播报、成就进度刷新。
- [ ] 成就解锁立即弹卡，点「稍后」10 分钟后重弹。
- [ ] 静默时段内不弹窗，次日 8 点合并汇总。
- [ ] 全屏游戏时不弹，退出后补弹。
- [ ] `npm run check`、`npm test`、`test:e2e`、`test:dev-smoke` 全绿。
- [ ] 四张近景截图：卡片栈、稍后菜单、任务板页签、成就卡。

---

## 8. 风险与取舍

1. **弹窗抢焦点**：现有实现 `show()+focus()`，升级后统一改 `showInactive()`；E2E 分支（`e2eMode`）保持原行为，否则断言会抖。
2. **迁移出错**：先复制 `.v1.bak`，解析失败回退旧结构并写日志；不静默丢用户数据。
3. **IPC 白名单漏角色**：新增 `reminders:*` / `companion:*` 都要同步 `assertSender` 的角色数组，逐条核对（历史上这里最容易漏）。
4. **两套队列上限打架**：卡片队列与 `notices` 兼容队列分开存，`notices` 只作为信号来源，不再直接驱动 UI。
5. **专注上限 60→120**：`FOCUS_LIMIT_MINUTES`、IPC 校验、小屋预设三处必须同时改，否则出现「界面能选 90、后端拒绝」。
6. **打扰疲劳**：默认静默时段 + 5 分钟去重 + 同卡最多延后 3 次，避免升级成「弹窗轰炸机」。

---

## 9. 明确不做

- Windows 系统通知（Toast）与托盘气泡：跨版本行为不一致，且会绕开史蒂夫的视觉入口。
- 云端同步 / 日历（ICS）导入：属于另一条产品线，本轮不做。
- 语音播报提醒：需要 TTS 依赖，破坏离线包体积约束。
- 番茄统计图表（周/月热力图）：等 P4 之后单独评估。

---

## 附：新旧对比总表

| 维度 | 旧（现状） | 新（Reminder 2.0） |
| --- | --- | --- |
| 通道数量 | 自定义提醒、外部信号、专注、任务、成就五套逻辑 | 一个卡片队列，五种 `kind` |
| 弹窗形态 | 表单卡或信号卡二选一，占满窗口 | 卡片栈，最多 3 张，可滚动 |
| 可执行动作 | 仅「收到」/「保存」 | 完成、稍后 5/10/30、丢弃、休息 5 分钟、再来一轮、打开任务板 |
| 稍后/延后 | 无 | 有，单卡最多 3 次，到点重排栈顶 |
| 专注闭环 | 结束只能回小屋点按钮 | 结束就地三选一，休息结束再回专注 |
| 专注时长 | 25/45/60 硬上限 60 | 25/45/60 + 自定义 5–120 |
| 专注统计 | 累计轮数、连续天数 | 增加今日分钟、本周轮数、30 天历史 |
| 任务能力 | 标题 + 四类 + 勾选 | 子任务、截止、优先级、进度、XP/物品奖励 |
| 任务提醒 | 无 | 提前 10 分钟、到期、逾期每日各一次 |
| 成就反馈 | 只刷新小屋格子 | 解锁即弹卡，可稍后，显示分类/稀有度/进度 |
| 打扰控制 | 到点抢焦点弹窗，无静默时段 | 不抢焦点、夜间静默合并、5 分钟去重、全屏不弹 |
| 数据模型 | `Reminder` 裸数组、`notices` 独立队列 | `ReminderCard` v2 + 偏好文件，旧数据自动迁移 |
| 窗口数量 | 4 个（pet/world/dashboard/reminder） | 仍是 4 个，不新增常驻进程 |
| 外部信号兼容 | `signals/` 推送 | 接口不变，落成 `kind:'signal'` 卡片 |



