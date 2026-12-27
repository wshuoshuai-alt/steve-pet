# StevePet 云端中继复刻指南（跨网络）

> **仓库状态说明**：当前公开仓库只包含本操作与协议文档，**不包含云端中继的应用源码与安装包**。本文档用于让复刻者按相同协议自行实现，或在本地私有构建中启用后按步骤配置。公开仓库版本仍保持「局域网直连」，不会自动上传任何数据。

## 1. 它能做什么

让手机在**不同 Wi-Fi / 移动数据**下与电脑端 StevePet 互通，只同步四类数据：

| 能力 | 方向 | 说明 |
| --- | --- | --- |
| 桌宠监控 Agent 等通知 | 电脑 → 手机 | 最近 50 条通知；手机收到后弹本地通知 |
| 史蒂夫饥饿度与血量 | 电脑 → 手机 | 只包含 `health / maxHealth / hunger / saturation` |
| 喂食 / 喂药水 | 手机 → 电脑 | 只能使用云端快照里的食物、药水槽位 |
| 快捷复制（MC 指令）编辑与复制 | 双向 | 查看、新建、编辑、删除 `mc-command` 项，调字段并复制 |

**不在云端范围内**：完整背包与装备、猫狗伙伴、存档监控配置、动作菜单、剪贴板、文件/网页入口、桌面窗口控制、任意 MC 指令执行等。电脑端仍是唯一权威数据源，手机不直接改电脑文件。

## 2. 总体架构

```
┌──────────────┐   MQTT over WSS (QoS1)   ┌────────────────┐   MQTT over WSS (QoS1)   ┌──────────────┐
│  手机 App    │ ───────────────────────► │  MQTT Broker   │ ◄─────────────────────── │ 桌面端 StevePet │
│  云端模式    │ ◄─────────────────────── │ 公共或自建     │ ───────────────────────► │  云端中继客户端  │
└──────────────┘                          └────────────────┘                          └──────────────┘
```

- 不需要公网 IP、路由器端口映射或自建 HTTP 服务器。
- 使用 **MQTT 3.1.1 over WebSocket**，所有同步消息走 QoS1；客户端与桌面端均使用 `cleanSession=false` 持久会话。
- 一个随机**通道密钥**（`channel`）就是这条通道的能力凭证；没有账号密码体系。

### 可选 Broker

| 方案 | 地址 | 说明 |
| --- | --- | --- |
| 公共 EMQX（默认） | `wss://broker.emqx.io:8084/mqtt` | 零部署、免费；无 SLA，数据经第三方中转；**实测公共节点不保证下发 retained 消息**，协议已用「订阅后发 ping 拉取」规避 |
| 自建 EMQX | 例：`wss://<你的域名>:8084/mqtt` | 推荐长期使用；在 EMQX 5 启用 WebSocket/TLS 监听器（默认 WSS 8084，路径 `/mqtt`）并配置证书 |
| 自建 Mosquitto | 例：`wss://<你的域名>:8081/mqtt` | 需在 `mosquitto.conf` 配置 `listener 8081`、`protocol websockets` 与 TLS 证书 |

自建时可把 Broker 放在内网服务器并通过反向代理终止 TLS；客户端地址填 `wss://` 即可。

## 3. 主题与消息协议

协议版本：`stevepet/v1`。通道规则：`[A-Za-z0-9_-]{16,64}`，桌面端默认生成 32 位随机 hex（128 bit）。

根路径：`stevepet/v1/<channel>`

| 主题 | 方向 | QoS | Retain | 用途 |
| --- | --- | --- | --- | --- |
| `.../desktop/snapshot` | 电脑 → 手机 | 1 | 是（但不依赖） | 裁剪后的最新状态快照 |
| `.../desktop/status` | 电脑 → 手机 | 1 | 是（但不依赖） | 电脑在线/离线状态；桌面遗嘱消息也发这里 |
| `.../desktop/ack` | 电脑 → 手机 | 1 | 否 | 命令执行结果 |
| `.../phone/command` | 手机 → 电脑 | 1 | 否 | 手机命令与 `ping` 拉取请求 |

> 公共 EMQX 实测不会在订阅时下发 retained 消息，因此**手机端每次连上并订阅成功后必须立即发一次 `ping`**；桌面端收到 `ping` 后立刻发布一次在线状态与最新快照。不能只依赖 retained 或桌面端首次上线时的发布。

### 3.1 配对信息

桌面端生成、二维码/剪贴板共用同一段 JSON：

```json
{
  "v": 1,
  "mode": "cloud",
  "name": "我的电脑",
  "url": "wss://broker.emqx.io:8084/mqtt",
  "channel": "替换为16到64位随机通道密钥"
}
```

手机端解析要求：`v === 1`、`mode === 'cloud'`、URL 为 `ws://` 或 `wss://`、通道符合长度与字符规则。也支持在手机配对页手动填写「Broker 地址 + 通道密钥」。

### 3.2 快照 `desktop/snapshot`

```json
{
  "kind": "snapshot",
  "cloud": 1,
  "v": 1,
  "rev": 12,
  "generatedAt": "2026-12-27T10:00:00.000Z",
  "serverName": "我的电脑",
  "serverVersion": "3.1.0",
  "serverBootId": "每次桌面启动随机生成",
  "survival": { "health": 17, "maxHealth": 20, "hunger": 14, "saturation": 3 },
  "notices": [
    { "id": "n1", "kind": "task-done", "text": "Agent 任务完成", "createdAt": "2026-12-27T09:59:00.000Z" }
  ],
  "inventory": {
    "main": [
      { "id": "apple", "count": 5 },
      null
    ]
  },
  "efficiency": {
    "items": [
      {
        "id": "c1",
        "name": "给苹果",
        "category": "mc-command",
        "target": "/give @s apple $(数量)",
        "fields": [{ "name": "数量", "kind": "number", "value": "1", "min": 1, "max": 64 }]
      }
    ]
  }
}
```

裁剪规则（由电脑端完成）：

- `notices` 只保留最近 **50 条**。
- `inventory.main` 固定 **36 格**，非空格只保留 `{ id, count }`，且仅保留可喂食的食物、药水与可清除效果的物品；物品 ID 使用图鉴键（不带 `minecraft:` 命名空间，如 `apple`、`potion-regeneration`）。
- `efficiency.items` 只保留 `category === 'mc-command'` 的项；`data:` 开头的本地图片图标会被剔除，普通短 Emoji/短图标保留；`fields` 等字段定义完整保留。
- `rev` 每次发布递增；桌面重启后 `rev` 会重新计数，`serverBootId` 变化时手机应无条件采纳新快照。

### 3.3 在线状态 `desktop/status`

```json
{ "kind": "status", "online": true, "name": "我的电脑", "at": "2026-12-27T10:00:00.000Z" }
```

- 桌面连上 Broker 后发布 `online:true`，并设置 MQTT 遗嘱为同一主题的 `online:false`（retain、QoS1）。
- 桌面主动停用/退出时先发一次 `online:false` 再断开。
- **手机端不得把遗嘱写到 `desktop/status`**，否则手机自己断线时会把电脑误标为离线；手机仅订阅该主题。

### 3.4 命令信封与 `ack`

手机发到 `phone/command`：

```json
{ "kind": "command", "id": "唯一命令id", "cmd": { "op": "feed", "itemId": "apple" }, "sentAt": "2026-12-27T10:05:00.000Z" }
```

电脑执行后发到 `desktop/ack`：

```json
{ "kind": "ack", "id": "唯一命令id", "ok": true, "message": "已喂食", "at": "2026-12-27T10:05:01.000Z" }
```

- 同一 `id` 最多缓存最近 128 条结果；重复到达时直接重发 ack，不重复执行。
- 手机端 5 秒未收到 ack 则用**同一个 `id`** 重发，最多 3 次；电脑离线期间只保留队列，不消耗重试次数。
- 云端允许的命令白名单：

| `cmd.op` | 参数 | 说明 |
| --- | --- | --- |
| `feed` | `{ itemId?: string }` | 喂食；用快照里的食物槽位 |
| `drink` | `{ itemId?: string }` | 喂药水/饮品 |
| `eff-command-copy` | `{ id: string, values?: Record<string,string> }` | 填充字段并复制快捷复制指令 |
| `eff-item-save` | `{ id?: string, input: { name, category: 'mc-command', target, note?, icon?, fields? } }` | 新建/编辑快捷复制项；`id` 为空为新建 |
| `eff-item-remove` | `{ id: string }` | 删除已存在的 `mc-command` 项 |

其他任何命令（互动、动作、模式切换、文件/网页分类编辑等）一律返回 `ok:false` 且不执行。局域网同步的手机编辑权限保持不变，不因云端实现而放开。

### 3.5 Ping 拉取

手机订阅完成后发：

```json
{ "kind": "ping", "at": "2026-12-27T10:00:00.000Z" }
```

不带 `id`、不执行任何业务命令；电脑收到后回复 `online:true` 的 `desktop/status`，并重新发布一份新 `rev` 的 `desktop/snapshot`。这是公共 Broker 不下发 retained 时的关键补偿。

## 4. 桌面端启用步骤（已有云端版构建时）

1. 打开史蒂夫小屋 →「设置」→「连接与扩展」→「手机同步」。
2. 找到「云端中继（跨网络）」卡片。
3. MQTT over WSS 地址保持默认 `wss://broker.emqx.io:8084/mqtt`，或填写自建地址。
4. 点击「随机生成」生成通道密钥（也可手动输入 16–64 位）。
5. 点击「保存并启用」，徽标变为「云端已连接」。
6. 点「复制云端配对信息」发给手机，或让手机扫描卡片中的二维码。
7. 停用：点「停用云端中继」并确认；会先发布离线状态再断开。

配置文件：`%APPDATA%\StevePet\cloud-relay.json`，内容为 `{ "enabled": true, "url": "...", "channel": "..." }`；通道密钥等同于密码，不要截图或发到公开群聊。默认初始为禁用状态，需手动启用。

## 5. 手机端使用步骤（云端版 App）

1. 打开 App，在配对页扫描桌面二维码，或粘贴云端配对 JSON / 手动填写 Broker 地址与通道密钥。
2. 进入云端模式后，三页精简界面：
   - **状态**：在线状态、饥饿度/血量/饱和度、最近通知、重连、连接诊断、后台保活开关。
   - **喂食**：只显示云端快照里可用的食物/药水，点击即发 `feed/drink`。
   - **快捷复制**：仅显示 `mc-command` 项；支持新建、编辑、删除、调字段、复制到手机或发送到电脑剪贴板。
3. 后台保活：允许通知权限，并在系统电池设置中允许后台耗电/设为无限制；App 使用 MQTT 长连接与心跳，断线按 1/2/4/8/15/30 秒退避自动重连，重连后重新订阅并发送 `ping`。
4. 电脑离线时操作只排队，不重试；收到 `online:true` 后自动补发，直到收到 ack。
5. 更换通道或解除配对会清空旧快照、缓存与离线队列。

## 6. 自行复刻的最小实现清单

### 6.1 桌面端

- **配置**：`cloud-relay.json` 原子写入；默认禁用；校验 URL（`ws://` 或 `wss://`）与通道正则（16–64 位 `[A-Za-z0-9_-]`）。
- **协议模块**：实现 `buildCloudSnapshot` 裁剪规则与 `cloudTopics(channel)`。
- **MQTT 客户端**：MQTT 3.1.1 over WebSocket（子协议 `mqtt`）；CONNECT 持久会话 + 遗嘱（Will Message 的 MQTT 字符串必须带两字节长度前缀）；SUBSCRIBE、QoS1 PUBLISH/PUBACK、PINGREQ/PINGRESP、DISCONNECT；10 秒 CONNECT 超时、12 秒 PINGRESP 超时、指数退避重连。
- **中继客户端**：
  - 连接后订阅 `phone/command`，发布 `online:true` 与快照；
  - 快照发布做防抖（普通变化约 500ms，紧急约 250ms；命令执行后立刻补发）；
  - 处理 `ping`：回在线状态 + 新快照；
  - 命令解析走「云端允许编辑 `mc-command`」选项，再经白名单过滤；执行成功/失败都 ack，同 id 幂等；
  - 停用时发布离线状态并断开。
- **状态变化触发**：通知、生存值、库存、快捷复制任一变化时调用快照调度；桌面从睡眠恢复时主动重连/刷新。

### 6.2 手机端

- **配对解析**：兼容 `mode:'cloud'` 的 JSON 与手动输入。
- **MQTT 客户端**：WSS + 子协议 `mqtt`，持久会话、QoS1、PING/退避；**不要设置状态遗嘱**；每次重连成功后重新订阅三个桌面主题，然后发 `ping`。
- **状态处理**：`status` 维护电脑在线标记与名称；`snapshot` 校验 `kind:'snapshot' && cloud===1` 后覆盖本地缓存并驱动 UI/通知；通知按 `id` 去重，申请安卓通知权限。
- **命令队列**：电脑在线才发布；5 秒超时同 id 重发最多 3 次；收到 ack 清队列；离线保留；切换通道清空。
- **云端界面**：只暴露状态/通知、饥饿血量、喂食、快捷复制编辑与复制；不要暴露完整背包、文件编辑等超出范围的能力。
- **后台保活**：Android 电池优化白名单引导 + 前台可用的长连接心跳。

## 7. 安全边界与注意事项

当前版本**未实现账号密码**，安全依赖通道密钥：

1. **通道即能力**：任何知道 `url + channel` 的人都能订阅快照、发喂食/编辑快捷复制命令。通道默认 128 bit 随机值，不要用短字符串或容易猜测的密钥。
2. **传输加密**：必须使用 `wss://`（或 `mqtts` 网关），避免明文 WiFi 窃听；但公共 Broker 能解密查看 MQTT 载荷，敏感内容不要只依赖公共 Broker。
3. **数据范围**：电脑端只发裁剪后的四类数据，不发送完整背包、聊天记录、本地路径或钥匙串。
4. **命令白名单**：云端只接受表 3.4 中五类命令，并在桌面端再次校验；`eff-item-save/remove` 只允许 `mc-command`。不要把局域网全部控制能力直接暴露到公网主题。
5. **防重放/幂等**：命令 id 缓存 128 条，重复 id 不重复执行；建议以后增加时间戳窗口/账号体系。
6. **公共 Broker 限制**：无 SLA、可能限速或清理会话、保留消息不可靠；本实现已用 ping 弥补 retained，但不保证离线期间消息不丢。重要提醒请以桌面端本地记录为准。
7. **自建建议**：长期使用建议自建 EMQX/Mosquitto，启用 TLS、鉴权与主题 ACL；若只需局域网，请直接使用原有局域网同步，不开云端中继。

## 8. 自测建议

- 用 MQTTX / MQTT Explorer 连接同一 Broker，订阅 `stevepet/v1/<channel>/#`。
- 手机端连上后应先看到一条 `kind:"ping"` 发往 `phone/command`，随后收到 `desktop/status` 的 `online:true` 与 `desktop/snapshot`。
- 向 `phone/command` 发 `{ "kind":"command", "id":"test-1", "cmd":{ "op":"feed", "itemId":"apple" } }`，应收到同 id 的 `ack` 且 `ok:true/false` 明确。
- 断开电脑端（退出 App/停用中继），手机应在心跳窗口内收到 `online:false`（或重连后 ping 无响应保持离线）；重新打开电脑后手机自动恢复在线并拿到新快照。
- 本地私有实现的自动化覆盖：桌面端 `npm run check`、`npm test`；手机端 `flutter test`、`flutter analyze`、`flutter build apk --release`。

## 9. 已知限制

- 公共 EMQX 不保证 retained 下发，已通过 `ping` 拉取规避；手机首次连上或重连后需要一次往返才能拿到最新快照。
- 无账号密码、无多用户隔离；通道密钥泄露需要更换通道并重新配对。
- 只同步四类数据；手机端不能触发任意快捷项、互动动作或修改非 `mc-command` 分类。
- 云端没有历史消息数据库；`notices` 仅为桌面端内存/状态里的最近 50 条，电脑离线期间产生的通知会在下次快照补发（仍以桌面端保留范围为准）。