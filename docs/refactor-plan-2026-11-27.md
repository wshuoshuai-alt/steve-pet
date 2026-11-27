# StevePet 返工与优化实施计划（2026-11-27）

> 依据：`docs/optimization-review-2026-11-27.md` 的三条"换思路"项 + 全部"不返工"的优化项。
> 执行结果与偏差说明见 `docs/optimization-execution-2026-11-27.md`。

## 0. 范围与边界

**做**：

| 编号 | 内容 | 来源 |
| --- | --- | --- |
| R1 | world 层渲染模型改为 20 tps 定量步进 + 脏标记 + 静态层缓存 | 换思路 1 |
| R2 | 宠物精灵按姿态节拍生成帧，多宠物共用渲染器 | 换思路 2 |
| R3 | IPC 97 通道 → 单通道 RPC 表 | 换思路 3 |
| O1 | `main.ts` 拆分（组装层 + 服务层） | P0-1 |
| O2 | handler 统一校验/错误归一化/慢调用观测 | P0-3 |
| O3 | 主进程广播与持久化管线统一 | P0-4 |
| O4 | 窗口节流分级 + 渲染自适应节拍 | P1-1 |
| O5 | world 空间索引（tick / 命中 O(1)） | P1-4 |
| O6 | 贴图资源按类别分包 | P1-5 |
| O7 | pet 窗口 `preserveDrawingBuffer` 关闭 | P1-3 |
| O8 | renderer 按面板/图层拆文件 | P2-1 |
| O9 | 动作反馈文案集中 | P2-2 |
| O10 | 日志轮转 5MB×3 | P2-4 |
| O11 | 仓库卫生：备份归档、release 清理脚本 | P2-5 |
| O12 | 1 小时 soak + 内存斜率断言 | P2-6 |
| O13 | 导入边界校验（无新依赖的脚本版） | P2-3 替代方案 |

**不做**：换技术栈（Electron/Tauri/原生）、换渲染库（PixiJS）、JSON 换 SQLite、dashboard 换框架、任何视觉风格改动、任何新功能。理由见评审报告第 6 节。

## 1. 先解决"没有版本控制"这个前置问题

项目现在没有 `.git`。3 个返工要动 30+ 文件，必须先有回滚能力：

1. 整包备份：`..\steve-pet-backup-2026-11-27.zip`（排除 `node_modules` / `release` / `.webpack` / `.build`，约 20–40MB）。
2. 本地 `git init`（不开远端、不推送），`.gitignore` 补 `.webpack/`、`.build/`、`release/`、`.backup/`。
3. 每批开工前打一个 tag（`batch0`、`batchA`…），每批结束一个 commit，出问题 `git diff` 一眼能看出改了什么。
4. 确认 `.doubao-pet-builder.json` 的生成器会不会重写 `src/`（你之前用桌宠生成器建的项目）。如果会，先把它那套生成产物和手写代码的边界标出来，避免返工被覆盖。

## 2. 架构改动（新文件清单）

### 主进程

```
src/main.ts  →  删除，webpack.main.config.js 的 entry 改为 ./src/main/index.ts
src/main/index.ts              启动顺序、单实例、生命周期（目标 ≤250 行）
src/main/context.ts            AppContext：窗口/store/logger/broadcast 依赖注入
src/main/ipc/registry.ts       registerHandler(method, roles, parse, run)
src/main/ipc/dispatch.ts       单通道 'rpc' 分发 + 错误归一化 + 慢调用日志
src/main/ipc/broadcast.ts      统一广播（替代 12 个手写 broadcast*）
src/main/domains/profile.ts    profile / settings / system
src/main/domains/reminders.ts  reminders / cards / notices / prefs
src/main/domains/companion.ts  companion / 任务 / 成就
src/main/domains/inventory.ts  inventory / equipment / creative
src/main/domains/actions.ts    feed / drink / place / sleep / bucket / 农事
src/main/domains/world.ts      world:* 与右键菜单动作
src/main/domains/windows.ts    4 窗口、托盘、拖拽、坐窗、桌面遮罩
```

### 渲染层

```
src/renderer/world/frame-scheduler.ts   三级节拍（idle 15 / active 20 / smooth 60）+ 脏标记
src/renderer/world/static-layer.ts      静态层离屏缓存（按结构签名失效）
src/renderer/world/pet-sprite-pool.ts   共用 WebGL 渲染器 + 每宠物帧缓存
src/renderer/dashboard/panels/*.ts      profile / inventory / survival / companion / creative
src/renderer/world/layers/*.ts          blocks / entities / mask
```

### 共享与工具

```
src/shared/rpc.ts              RPC 方法名 + 入参/出参类型（只导出类型与常量）
src/shared/channels.ts         事件通道常量（22 个订阅）
tools/validate-ipc-parity.mjs  RPC 表 ↔ preload ↔ main 注册三方一致
tools/validate-import-boundaries.mjs  renderer 禁 node:*/主进程 API；main 禁 renderer
tools/clean.mjs                release/.webpack/.build 清理
```

## 3. 关键技术设计

### R1 world 渲染节拍

- `FrameScheduler`：rAF 驱动 + 累积器；三档 `idle 66ms / active 50ms / smooth 16ms`。
- 脏标记来源：`world:state` 新快照、hover 变化、选区/菜单、桌面遮罩、粒子生成、拖拽。`requestFrame({ immediate: true })` 用于 hover，保证指针反馈不延迟。
- 平滑档：拖拽、菜单操作、有粒子时临时 60fps，结束后回落。
- 静态层：把"非宠物、非流体"的对象画到离屏 canvas；失效条件用结构签名（对象 id/kind/block/col/row/layer/作物阶段/门状态）比对，而不是 `version`——`version` 会被宠物走路刷爆。帧内顺序保持现在的语义：
  `静态层 + 动态桌面层 → clearMasked → 选区 → clearMasked → 顶置层 → HUD/粒子`
- 粒子按真实 dt 推进，clamp 到 50ms，避免掉帧时爆炸。
- 保留 `PET_WORLD_RENDER=legacy` 环境开关，出问题一条命令回到旧主循环。

### R2 精灵节拍

- 一个 `WebGLRenderer` + 多 `Scene`；每只宠物各自 128×128 的 2D 缓存画布。
- 帧键 = `物种|驯服|坐姿|朝向|活动|手持/装备|相位(50ms)`；键没变直接返回缓存画布，不做 WebGL 绘制。
- 位置变化不触发重渲：世界层只是 `drawImage` 到不同坐标。
- 互动期间（抱起/喂食/摸头）世界层隐藏该精灵、由 pet 窗口 3D 接管，所以 20fps 量化不会让互动变卡。
- `prunePetSprites` 时释放该宠物的材质/几何，避免共用渲染器后泄漏。

### R3 RPC 表

```ts
// shared/rpc.ts
export interface RpcMap {
  'profile:get': { input: void; output: PetProfile };
  'world:place-block': { input: { blockId?: string; cell?: Cell }; output: ActionResult };
  // …97 项
}
```

- preload 只暴露一个 `invoke(method, payload)`，但 `petAPI` 外观保持不变，渲染层零改动。
- main 只注册 `ipcMain.handle('rpc')`，内部按表分发：方法白名单 → 角色白名单 → 入参 parse → 执行 → `{ok:true,value}` / `{ok:false,code,message}`。
- preload 对 `ok:false` 抛带 code 的 Error，保持现有 `try/catch` 语义。
- 事件订阅仍走独立通道，但通道名收进 `shared/channels.ts`，与 RPC 表一起做一致性校验。

### O3 广播管线

不做大而全的 Store 重写，改为"统一出口"：`broadcast.ts` 订阅各引擎（world/inventory/survival/companion/reminders）的变更事件，按"角色 → 通道"映射统一发送，删除 main.ts 里 12 个手写 `broadcast*()`。持久化仍由各引擎自己的原子写 + 防抖负责，不重复包一层。

## 4. 分批实施与验收

| 批次 | 内容 | 工期 | 验收 |
| --- | --- | --- | --- |
| 0 安全网 | 备份、git init、基线测量（idle CPU/内存、world 帧耗时、6 张基准截图） | 0.5 天 | 备份可解压；基线数据落表 |
| A 渲染节拍 | R1 + O4 部分（world 20tps、静态层、脏标记、boost） | 2 天 | 6 张截图逐像素比对无差异；帧耗时 P95 ≤ 4ms；idle CPU 对比 |
| B 精灵与缓冲 | R2 + O7 + 精灵缓存 | 1 天 | 宠物狼/猫各状态截图一致；WebGL 上下文数 = 2；e2e 宠物互动通过 |
| C 主进程重构 | R3 + O1 + O2 + 一致性/边界校验脚本 | 3–4 天 | tsc 0 错；97 个方法全部有注册与类型；`check` 新增 2 项全绿；e2e 通过 |
| D 引擎优化 | O3 + O5 + O6 | 2 天 | 200 对象场景 tick 耗时对比；reminder 包体下降；单测补齐 |
| E 收尾 | O8 + O9 + O10 + O11 + O12 + O13 | 2 天 | 面板拆分后 UI 截图一致；1h soak 通过（RSS 斜率断言）；日志轮转生效 |

总计约 **10–11 个工作日**。每批结束我出一份结果（改了什么、测了什么、截图与数据），你点头再进下一批。

## 5. 验收标准（每批都跑）

1. `npx tsc --noEmit` 0 错；`npm run check` 7 项全绿；`npm test` 全通过；`test:e2e` PASS。
2. 视觉：固定 6 个场景截图（桌面方块+水、菜单展开、拖拽中、宠物走路、提醒卡、仪表盘），与批次 0 基准逐像素比对，允许 0 差异。
3. 性能：`PET_PERF=1` 下 world 帧耗时 p50/p95；`Get-Counter` 采 10 分钟 idle CPU；前后对比表。
4. 功能：97 个 RPC 方法逐个冒烟（新写 `tests/unit/rpc-parity.test.ts` + 现有 e2e 覆盖）。
5. 回归：任何一批失败，回滚该批 commit，不带着问题进下一批。

## 6. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 桌宠生成器重写 `src/` | 返工被覆盖 | 先确认生成边界；生成产物只改生成器，不手改 |
| 20fps 让拖拽/粒子变卡 | 体感退步 | 拖拽、粒子、菜单期间强制 60fps；hover 立即出帧 |
| 单通道 RPC 削弱角色校验 | 安全问题 | 角色白名单写进表；新增三方一致性校验；e2e 覆盖越权调用 |
| 无 git | 改坏无法回滚 | 批次 0 建本地仓库 + 每批 tag |
| e2e 对时间敏感 | 改帧率后测试抖动 | 先跑基线，改后逐批跑；必要时给 e2e 加等待容差 |
| release 目录被移动 | 桌面快捷方式失效 | **默认不移动**，只加清理脚本；如要移动，单独确认并同步改快捷方式 |
| Windows 透明窗口 20fps 重绘 | DWM 残影/闪烁 | 只在你的机器上实测；静态层用不透明离屏画布合成 |

## 7. 需要你拍板的三件事

1. **参数校验**：继续用现有 `assert*`，统一进 `registerHandler`（推荐，不引依赖）；还是引入 `valibot`（约 10KB，schema 更好维护）？
2. **`release/` 位置**：保持不动（推荐，桌面快捷方式不受影响，只加清理脚本）；还是搬出源码目录（需要同步改快捷方式与 npm scripts）？
3. **本地 git**：同意 `git init`（仅本地、不推远端）并把 25 个 `.doubao-pet-builder.pre-*.json` 移到 `.backup/` 吗？如果不想动这些备份文件，我就原地保留。

## 8. 开工顺序

你点头后我先做 **批次 0 + 批次 A**（约 2.5 天）：先把基线测出来、把 world 主循环换掉，拿截图和帧耗时给你看。A 批过了再动 B 批。这样每一步都有可验证的产物，不会一口气改到底才发现方向不对。
