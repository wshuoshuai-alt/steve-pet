# StevePet 代码优化评审（2026-11-27）

> 评审对象：`C:\Users\wangshuoshuai\Doubao\chats\2026-11-17\new-chat\steve-pet`
> 方式：只读代码静态审查（未运行、未改任何文件）。所有结论都标了 `文件:行号`，可逐条核对。

## 0. 结论

这个项目**没有必须马上修的 bug**，工程质量在同类个人项目里偏高：

- `strict` + `noUncheckedIndexedAccess`，全仓 0 个 `any`、0 个 `@ts-ignore`；
- 97 个 IPC 通道全部做了 `assertSender` 角色白名单；
- 23 个单测文件 + e2e + 5 分钟 soak，`npm run check` 有 7 道门禁；
- 落盘是原子写 + 300ms 防抖，不是"每次操作全量写盘"。

真正值得动的是三件事：

1. **结构收敛**：`main.ts` 一个文件 3,134 行、156 个函数、97 个 handler、50 个模块级 `let`，业务逻辑目前一条单测都覆盖不到。
2. **常驻渲染成本**：4 个窗口统一 `backgroundThrottling: false`，pet/world 两条 rAF 常驻，world 是全屏 1920×1080 透明画布每帧全量重绘。
3. **契约保护**：通道名在 main 与 preload 各写一遍，没有共享常量表，也没有一致性校验，改通道只能靠运行时/e2e 发现。

## 1. 基线数据（实测）

| 项目 | 数值 |
| --- | --- |
| TS 源码 | 18,391 行 / 544 个 src 文件 |
| 最大文件 | `src/main.ts` 3,134 行 / 156 个函数 / 97 个 `ipcMain.handle` / 50 个模块级 `let` |
| 渲染层单文件 | dashboard 1,222 行、world 1,044 行、pet 683 行 |
| IPC | 97 个通道 / preload 98 个 `invoke` / 22 个事件订阅；无通道常量表 |
| 定时器 | world tick 50ms、survival 500ms、桌面遮罩 400ms、坐窗跟随 16ms、signals 轮询 |
| 包体 | pet_window 1,113KB、world_window 1,049KB（含 three.js 与 279KB base64 贴图），主进程 207KB |
| 测试 | 23 个单测文件 + e2e + soak（5 分钟，RSS 118.6MB→130.0MB，+7.9MB，判定通过） |
| 工程化 | 无 ESLint/Prettier；根目录 25 个 `.doubao-pet-builder.pre-*.json`（1.4MB）；release 323MB、node_modules 560MB 与源码同目录 |

## 2. 逐模块评价

| 模块 | 文件（行数） | 现状评价 | 优化点 |
| --- | --- | --- | --- |
| 主进程入口 | `main.ts` 3,134 | 窗口、托盘、业务动作、IPC 注册全混在一起 | 拆"组装层 + 服务层"，见 P0-1 |
| 世界模拟 | `main/world.ts` 1,420 | 引擎化、version + emit + 防抖落盘，设计正确 | 空间索引（P1-4）、tick 全表遍历 |
| 宠物 AI | `main/pet-ai.ts` 366 | 纯函数 `stepBrain`，易测 | 保持 |
| 背包/生存 | `inventory.ts` 408、`survival.ts` 385 | Store 化、原子写、上限校验齐全 | 保持 |
| 提醒中枢 | `reminder-center.ts` 226 + `renderer/reminder` 333 | 卡片队列、5 分钟去重、夜间静默、旧数据迁移都已落地 | 卡片定时器统一调度（现在是逐卡 `setTimeout`） |
| 陪伴/任务 | `companion.ts` 340 + dashboard | 专注/休息/任务/成就状态机清晰 | 奖励体系接上后要防"成就重复解锁"竞态 |
| 3D 模型 | `renderer/pet/model3d.ts` 1,642 | 原版皮肤 UV、姿态插值、装备/盔甲都完整；贴图与几何都有缓存 | `preserveDrawingBuffer`（P1-3）、未来换皮肤时补 `dispose()` |
| 世界渲染 | `renderer/world/index.ts` 1,044 + `shapes.ts` 475 + `fluid.ts` 244 | 原版流体、遮罩、粒子效果好 | 全量重绘 → 分层缓存（P1-2） |
| 仪表盘 | `renderer/dashboard/index.ts` 1,222 + CSS 1,132 | `replaceChildren` 全量重建，量大但可控 | 按面板拆文件（P2-1） |
| 桥接/契约 | `preload.ts` 202、`contracts.ts` 555 | 类型完整、`contextIsolation`/`sandbox` 都对 | 通道常量化（P0-2） |

## 3. P0 结构性问题

### P0-1 把 `main.ts` 拆成「组装层 + 服务层」

现状证据：`main.ts` 3,134 行；`ipcMain.handle` 从 `main.ts:2536` 一直到文件尾；156 个函数里既有 `createWindows()` 这种窗口逻辑，也有 `mineCore()`、`dropSlotCore()` 这种纯业务动作；50 个模块级 `let`（`main.ts:91~`）。

建议目标结构：

```ts
src/main/index.ts          // 启动顺序、单实例锁、托盘（目标 ≤300 行）
src/main/ipc/registry.ts   // registerHandler(channel, roles, validate, run)
src/main/ipc/channels.ts   // 通道常量，与 preload 共用
src/main/features/profile.ts      // profile / settings
src/main/features/reminders.ts    // reminders / cards / notices
src/main/features/inventory.ts    // inventory / equipment / creative
src/main/features/actions.ts      // feed / drink / place / sleep / bucket
src/main/features/world-commands.ts // world:* 与菜单动作
src/main/features/windows.ts      // 4 个窗口、托盘、拖拽、坐窗
```

做法：**先原样搬家，再改签名**，一次搬一个域，`tsc --noEmit` 兜底；每个 feature 暴露 `register(ctx)`，`ctx` 注入 `store / broadcast / logger / windows`，不要再用全局单例互相 import，否则会出现环形依赖。

收益：
- 97 个 handler 目前一条单测都测不到，只能靠 e2e；拆出来后 `mineCore`、`dropSlotCore`、`placeBlockCore` 都能直接跑单测。
- 新增动作从"改 3 处全局状态 + 加 1 个 handler"变成"加 1 个文件 + 注册 1 行"。

工作量：8–12h（建议分 2–3 次提交），风险中等。

### P0-2 统一通道表，做到编译期 + 校验期双重保护

现状证据：通道名在 `main.ts` 与 `preload.ts` 各写一遍；`preload.ts` 里 `world.get` 和 `world.state` 都指向 `world:get`（冗余别名）；`tools/validate-dev-contract.mjs` 只校验 preload 里出现过 `runtime:renderer-ready`，不校验通道集合是否一致。

做法：

```ts
// src/shared/channels.ts
export const CH = {
  profileGet: 'profile:get',
  profileUpdate: 'profile:update',
  // ...97 个
} as const;
export type ChannelName = (typeof CH)[keyof typeof CH];
```

- `preload` 全部改成 `invoke(CH.profileGet)`；
- `main` 改成 `registerHandler(CH.profileGet, roles, validate, run)`；
- 新增 `tools/validate-ipc-parity.mjs`：从 `CH` 提取全部值，分别与 main 的注册集合、preload 的调用集合比对，缺一报错，并挂进 `npm run check`。

收益：通道改名从"运行时才发现"变成 `tsc` 报错；新增通道忘了 preload 暴露会被 `check` 拦住。

工作量：3–4h。

### P0-3 handler 统一包装：校验、错误归一化、慢调用观测

现状：每个 handler 3–6 行样板（`assertSender` + 手写 `typeof` 检查 + `throw`），97 个 handler 各写一遍；错误直接 `throw`，Electron 序列化会丢自定义字段；39 处 `console.*` 分散在各处。

做法：

```ts
function registerHandler<In, Out>(
  channel: ChannelName,
  roles: Role[],
  parse: (raw: unknown) => In,     // 复用现有 assert*，逐步换 zod/valibot
  run: (input: In, event: IpcMainInvokeEvent) => Promise<Out> | Out,
) { /* sender 白名单 + parse + try/catch → {ok:false, code} + 慢调用日志 */ }
```

收益：新增功能少 10 行样板；错误能在 UI 展示成一句话而不是 `Error: ...`；超过 50ms 的 handler 自动记日志，卡顿能定位到通道。

工作量：4–6h（97 个 handler 迁移是机械活）。

### P0-4 主进程状态收敛成 Store

现状：50 个模块级 `let`，12 个 `broadcast*()` 函数靠人工调用（`broadcastProfile`、`broadcastWorld`、`broadcastStats`…），"改状态"和"广播"是两件独立的事。

做法：`PersistedStore<T>` 统一负责 `load / save（防抖 + 原子写）/ 变更事件`，每个域一个 store；窗口订阅只发生在 store 的 change 上，业务代码只改 store，不再手动调 broadcast。

收益：消除"改了状态忘了广播""一次操作广播两遍"这类只能靠 e2e 抓的 bug；落盘策略只维护一处。

工作量：6–10h，风险中等（要逐个域迁移并回归）。

## 4. P1 性能

### P1-1 常驻渲染的 idle 成本（最大头）

证据：
- `backgroundThrottling: false` 写在 `secureWindow()` 的公共 `webPreferences`（`main.ts:357`），4 个窗口（pet/reminder/dashboard/world，调用点 615/651/677/694）全部继承，等于隐藏或遮挡也照样 60fps；
- pet 窗口 rAF 常驻（`renderer/pet/index.ts:338`），world 窗口 rAF 常驻（`renderer/world/index.ts:552-578`）；
- world 窗口是整块工作区（默认 1920×1080，`main.ts:126`）的透明画布，每帧 `clearRect` 整屏再逐对象 `drawImage`。

做法（按顺序做）：
1. 只有 pet 窗口保留 `backgroundThrottling: false`（`main.ts:356` 的注释已说明不聚焦会掉到 1fps），world/reminder/dashboard 恢复默认节流；
2. 渲染层加自适应节拍：用 rAF + 时间累积自己控帧——静止且无悬停 15fps，常态 30fps，有粒子/流体流动/拖拽/菜单 60fps；`document.hidden || !document.hasFocus()` 时再降一档；
3. world 静止时跳过整帧（事件驱动一个 `needsRender` 标记），别靠"反正画了也没变化"。

预期：idle CPU 预计降 30–60%（**这是估算，必须在你机器上用任务管理器或 `Get-Counter` 做前后各 10 分钟对比才算数**）。
工作量：2–3h，风险低。

### P1-2 world 层分层缓存（大屏收益最大）

证据：`renderer/world/index.ts:552` 的 `render()` 每帧做四件事——整屏 `clearRect`、`[...snapshot.objects].sort()`（562 行附近）、两次 `filter` 分层、逐对象 `drawImage`；流体和粒子也在每帧重画。

做法：
- `sortedCache`：按 `snapshot.version` 缓存"排序 + 分层"结果，版本没变直接复用（现在只有宠物 prune 用了 version，见 `world/index.ts:570` 附近）；
- 静态层：方块/地面/床/门等只在 version 变化时画到离屏 canvas，帧内只 `drawImage` 一次；
- 动态层：流体、宠物精灵、粒子、选区、遮罩照旧每帧画。

预期：对象数 100+ 时帧时间预计降 50% 以上（同样需要截图对比 + 帧耗时实测）。
工作量：4–6h，风险中等（要回归 `qa-ui` 和截图）。

### P1-3 关掉 pet 窗口的 `preserveDrawingBuffer`

证据：`renderer/pet/model3d.ts:875` 为 `true`；pet 窗口没有任何读像素路径（`getImageData` 只出现在离屏 2D 贴图与精灵扫描里）。
做法：只改 `PetModel` 这一处。**`renderer/world/pet-sprite.ts:71` 的 renderer 必须保留 `true`**，它要把 WebGL 画布 `drawImage` 到 2D 扫描画布算命中框。

收益：每帧少一次后备缓冲拷贝，小窗口收益几个百分点，零风险；改完跑 `test:e2e`，肉眼确认宠物不闪黑。

### P1-4 空间索引替代全表扫描

证据：`main/world.ts:696` 的 `tick()` 每 50ms 全量遍历对象；`tickPets()` 对每只宠物执行 `[...this.objects.values()].some(...)`（O(宠物×物件)）；hover 命中同样是线性扫描。

做法：维护 `Map<"col:row", objectId>`，放置/移动/删除时增量更新，`restore()` 时重建一次；`objectAtCell`、占位判断、命中测试全走这张表。

预期：物件 200+、宠物 2+ 时 tick 从线性降到接近常数；hover 也顺带变快。
工作量：3h，风险低。

### P1-5 贴图资源分包

证据：`shared/mc-assets.ts` 279KB base64，被 9 处 import（dashboard/reminder/world/pet 全都要）。
做法：按类别拆 `mc-assets/blocks.ts`、`items.ts`、`gui.ts`、`skins.ts`；reminder 只用 `gui`，dashboard 只需 `gui + item`。
收益：reminder 窗口包体可少约 200KB 解析量，各窗口首帧更轻。

## 5. P2 工程与可维护性

- **P2-1 renderer 按面板拆文件**：dashboard 1,222 行 → `panels/profile.ts`、`panels/inventory.ts`、`panels/survival.ts`、`panels/companion.ts`、`panels/creative.ts`；world 1,044 行 → `layers/blocks.ts`、`layers/entities.ts`、`layers/mask.ts`。符合你定的"不同功能不同文件"。
- **P2-2 反馈文案集中**：`main.ts` 39 处 `sendActivity({...})`、16 处 `result.ok ? ...` 三元，emoji、stateId、duration 手写。抽 `presentResult(result, { okText, failText, visual, duration })` 或动作结果表，顺带为以后多语言留口。
- **P2-3 加 ESLint + import 边界**：不用上风格规则，只要两条硬约束——renderer 不得 import `node:*` / 主进程 `electron` API；main 不得 import renderer。比 tsc 更能防"渲染层偷偷用 fs"。
- **P2-4 日志轮转**：`main/logger.ts` 只 append 不轮转，`app.jsonl` 会无限长；按 5MB × 3 份轮转。
- **P2-5 仓库卫生**：根目录 25 个 `.doubao-pet-builder.pre-*.json`（1.4MB）移到 `.backup/` 并 gitignore；`release/`（323MB）和 `node_modules/`（560MB）与源码分离，打包输出改到源码目录之外。
- **P2-6 长时压测**：soak 现在 5 分钟、RSS +7.9MB（+2%）。建议 1 小时版，并加两条断言——"RSS 斜率 < 8MB/h""对象数/贴图缓存数不增长"，用来兜住贴图与几何缓存的慢泄漏。

## 6. 不建议动（避免过度重构）

- 原子写 + 300ms 防抖（`main/world.ts:1497`、`persistence.ts`）——已经是对的做法，别再包队列。
- 世界引擎的 `version + emit` 机制——比"每帧推全量"好得多，保持。
- 严格 TS 配置与手写 `assert*`——这是项目最大资产，不要为了省事放宽。
- 共享骨架模块 `geo-rig` / `pet-pose` / `tuned-poses`——pet 3D 与世界精灵已经共用，别拆。
- preload 的 `contextIsolation` / `sandbox` / fuses——安全基线。
- `PetModel` 不写 `dispose()`——目前一个窗口只 `new` 一次（`renderer/pet/index.ts:671`），没有泄漏；等以后做换皮肤/热重载时再补。

## 7. 建议实施顺序

| 批次 | 内容 | 工时 | 风险 | 验收 |
| --- | --- | --- | --- | --- |
| A（半天） | P1-3、P2-4、P2-5、P1-1 第 1 步 | 4–6h | 低 | `test:e2e` 绿；idle CPU 前后对比表 |
| B（1–2 天） | P0-2、P0-3、P1-2 | 8–14h | 中 | `tsc` 0 错、`check` 七项绿、world 截图对比 |
| C（2–3 天） | P0-1、P0-4、P2-1 | 16–24h | 中高 | 23 个单测全绿 + 新增 6–8 个 handler 单测 |

## 8. 需要你拍板的三件事

1. **拆 `main.ts` 的力度**：只拆 IPC 注册（保守，约 4h）？还是连业务动作一起拆（彻底，12h）？
2. **参数校验**：继续用现有 `assert*` 手写，还是趁机换 `zod` / `valibot`（统一 schema，但要多一个依赖）？
3. **打包产物位置**：要不要把 `release/` 移出源码目录（会改 npm scripts 和桌面快捷方式指向）？

## 附：证据索引

| 结论 | 位置 |
| --- | --- |
| 主进程单文件 3,134 行 / 97 个 handler | `src/main.ts:2536`（第一个 handle）至文件尾 |
| 50 个模块级可变状态 | `src/main.ts:91` 起 |
| 4 个窗口统一关闭后台节流 | `src/main.ts:357`（`secureWindow` 公共配置），调用点 615/651/677/694 |
| world 全屏画布 | `src/main.ts:126` 默认 1920×1080 |
| world 每帧全量重绘 + 排序 | `src/renderer/world/index.ts:552`、562 |
| pet 常驻 rAF | `src/renderer/pet/index.ts:338`、683 |
| world 常驻 rAF | `src/renderer/world/index.ts:552`、578 |
| `preserveDrawingBuffer: true`（pet） | `src/renderer/pet/model3d.ts:875` |
| `preserveDrawingBuffer: true`（world 精灵，需保留） | `src/renderer/world/pet-sprite.ts:71` |
| world tick 50ms | `src/main.ts:3155` |
| 桌面遮罩轮询 400ms | `src/main.ts:3243` |
| 坐窗跟随 16ms | `src/main.ts:138`、546 |
| 世界落盘防抖 300ms | `src/main/world.ts:1497` |
| 无通道常量表 | `src/preload.ts` 全文 / `src/shared/contracts.ts` 无 channel 定义 |
| 贴图内联 279KB | `src/shared/mc-assets.ts` |
| 日志只 append 不轮转 | `src/main/logger.ts` |
