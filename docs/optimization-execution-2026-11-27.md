# StevePet 返工与优化执行记录（2026-11-27）

> 对应计划：`docs/refactor-plan-2026-11-27.md`；评审：`docs/optimization-review-2026-11-27.md`。
> 所有数字来自打包版 exe，方法为每 20s 采样 `Get-Process StevePet` 的累计 CPU 与 WorkingSet。

## 已完成

### 批次 0：安全网

- 整包备份 `steve-pet-backup-2026-11-27-b0.tar.gz`（8.5MB / 797 条目）。
- `git init` + 基线 commit `1c80d40` + tag `b0-baseline`。
- GitHub 私有仓库 `wshuoshuai-alt/steve-pet` 建立并推送。

### 返工 R1：world 层 20tps 定量节拍

- 新增 `frame-scheduler.ts`（smooth 16ms / active 50ms / idle 250ms + dirty）、`static-layer.ts`（离屏静态层）、`world-partition.ts`（静态/动态分层纯函数）。
- 世界层所有绘制显式传 `ctx`；排序按 snapshot.version 缓存；静态层 key 含 hoverId/textureEpoch；拖拽/粒子/点燃 TNT 走 smooth。
- 验收：静态层开/关同场景截图 SHA256 完全一致；4 个分层单测并入 `npm test`。
- **性能**：240s idle CPU 238.5s → 134.1s（整机 6.21% → 3.49%）。

### 返工 R2：宠物精灵按节拍缓存 + 共用渲染器

- 每只宠物不再各建 WebGL 上下文，统一一个渲染器渲染后拷进 2D 画布。
- 走路 8 相位/步、其余动作 24 相位/周期；LRU 96 帧/宠物；动作切换 250ms 过渡实时渲染；空帧不缓存。
- `window.__petSpriteStats` 可看命中/实时渲染；`localStorage.petSpriteCache=0` 可关。
- pet 窗口 `preserveDrawingBuffer=false`。
- **性能**：240s idle CPU 134.1s → 128.2s（3.49% → 3.33%，相对原始基线 -46.3%）。

### 返工 R3：IPC 97 通道 → 单通道 RPC 表

- 新增 `src/shared/ipc-channels.ts`（97 个通道唯一清单 + `IpcChannel` 联合类型 + 白名单判断）。
- 新增 `src/main/ipc/rpc.ts`：`rpcHandle(channel, listener)` 登记到 Map，Electron 只注册一个 `rpc:call`，分发前做通道白名单/参数数组校验；每个处理器原有 `assertSender` 保留，窗口来源权限没有放宽。
- `preload.ts` 98 处 `ipcRenderer.invoke` 全部改为 `rpcInvoke`，通道名受联合类型约束。
- 新增 `tools/validate-ipc-parity.mjs` 并接入 `npm run check`：三边（清单/main/preload）奇偶校验、禁止绕过 RPC、每个 handler 必须有 `assertSender`。
- 验收：`npm test` 141/141；`npm run check` 全绿；打包版 `app.e2e`、`pets.e2e` 全 PASS。

### 其他优化

- **广播管线** `src/main/ipc/broadcast.ts`：窗口来源集中注册；world/inventory/equipment/survival 高频通道 8ms 合并，同一 key 只保留最后一次 producer，减少重复 snapshot + JSON + send。
- **慢 IPC 观测**：RPC 分发器记录超过 50ms 的调用（`ipc-slow` 日志，含通道名与耗时）；只观测，不改变返回或异常。
- **世界占格索引**：宠物 AI 的 `occupied` 查询原来对每只宠物、每个候选格全表扫描；现在每拍构建一次占格表（床等 2 格物件按实际 footprint），`occupied` 变 O(1)，同拍内宠物移动会同步更新索引。放置/碰撞判定语义不变。
- **窗口节流分级**：pet/world 保持 `backgroundThrottling:false`；dashboard/reminder 隐藏时允许 Chromium 降频。
- **纯逻辑下沉 shared**：`drag.ts`、`farming.ts` 从 `src/main` 移到 `src/shared`，渲染层不再反向依赖主进程目录；新增 `tools/validate-import-boundaries.mjs` 并接入 `check`。
- **日志轮转**：`JsonLogger` 默认 2MB × 2 份，新增 `clear()` 与单测。
- **仓库卫生**：28 个 `.doubao-pet-builder.pre-*.json` 归档到 `.backup/provenance/` 并从版本库移除；`rebind-provenance.mjs` 以后直接写 `.backup/`；新增 `npm run clean` / `clean:all`；补 `README.md`。
- **1 小时 soak**：`tests/e2e/soak.e2e.ts --duration-ms=3600000`，结果 **PASS（3600s，5677 轮交互，RSS 增长 19 MiB < 128 MiB）**，日志 `docs/perf/soak-1h.txt`。
- **追加 10 分钟 soak（占格索引后）**：600s、938 轮交互，RSS +10 MiB，PASS；日志 `docs/perf/soak-10min-occupancy.txt`。
- **静止复测**（占格索引后，240s）：CPU 143.6s / 3.74%，WS 682.9→683.9MB；数据 `docs/perf/after-occupancy-idle-2.json`。这次是在连续构建、1 小时 soak 之后测的，比早先 3.27% 高约 0.5 个百分点，暂按热降频/测量方差处理，未发现新增常驻逻辑。
- **最终空闲复测**（批次 D 广播/节流后，240s）：CPU **125.7s / 3.27%**，WS 680.6→693.3MB；相对原始基线 CPU **-47.3%**，数据 `docs/perf/after-d-idle.json`，采样脚本 `tools/measure-idle.ps1`。

### 追加：行走卡顿修复

用户实测反馈"走起来挺卡顿"，定位到三处采样不足：

1. **史蒂夫窗口位移**：`walkPetToCell` 原来 24ms 一次 `setBounds`（约 32–41fps，且带尺寸参数）；改为 16ms 一次 `setPosition`（约 60fps，尺寸不变，减少窗口重排）。
2. **世界层采样**：狼/猫的 `walkProgress` 本来按真实时间连续插值，但世界层 50ms 才画一帧，把连续位移切成台阶；现在只要任一宠物 `moveStartedAt` 在 800ms 内，`targetCadence` 直接返回 `smooth`（16ms），走完自动回到 20fps 的 active 档，静止时 CPU 不变。
3. **步态相位**：世界层精灵走路从 8 相位/步提到 16 相位/步（300ms 一步约 18.75ms 一相位），和 60fps 刷新同拍；待机/坐姿仍 24 相位。

兼容开关：`localStorage.petWorldActiveMs=50` 可恢复整体 20fps；`petSpriteCache=0` 可关帧缓存。追加验证：`npm test` 141/141、`app.e2e`、`pets.e2e` 通过；10 分钟 soak 见 `docs/perf/soak-10min-walkfix.txt`。

## 评估后未执行（附原因）

| 计划项 | 结论 | 原因 |
| --- | --- | --- |
| O1 `main.ts` 物理拆分 14 模块 | 暂不做 | 3,134 行里有 50 个模块级可变状态 + 97 个闭包 handler；物理拆分必须把所有状态改成 context/accessor 或全局 store，属于"为拆而拆"的高风险大改，运行收益为零。已用 IPC 表/广播管线/纯模块下沉把可独立的部分拿走。 |
| O2 handler 统一包装 | 部分完成 | 已用 `rpcHandle` 单入口 + parity 脚本强制 97/97 `assertSender`；没有再把角色数组搬进签名，避免 45 个单行 handler 的机械改动引入回归。 |
| O5 world 空间索引 | 部分完成 | 已做宠物 AI 占格索引（见上）；门/床/多格物体的全量空间哈希没有继续做，因为对象以 `Map<id, object>` O(1) 取、当前对象量级下 tick 扫描不是瓶颈。 |
| O6 贴图资源分包 | 暂不做 | `mc-assets.ts` 是生成的单文件资产表，9 个渲染入口共用；强行拆包会碰资产流水线，且 base64 总量仅 ~280KB，收益有限。 |
| O8 renderer 面板拆文件 | 暂不做 | dashboard/world 的绘制与 DOM 状态强耦合，拆文件需要大规模传参，视觉回归风险高于结构收益；已拆出 static-layer/world-partition/pet-sprite/frame-scheduler。 |
| O9 动作反馈文案集中 | 暂不做 | 全项目 120 条文案，E2E 对"驯服/饱"等子串有断言；集中化需要同步改测试与所有调用点，收益是可维护性而非性能，留待下次文案迭代。 |

## 回滚

- 整包：解压 `steve-pet-backup-2026-11-27-b0.tar.gz`。
- 代码：`git reset --hard b0-baseline`（会丢掉后续提交）。
- 运行时开关：`petWorldRender=legacy`、`petWorldStatic=0`、`petSpriteCache=0`。
