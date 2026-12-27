// 生成跨 AI Agent 的 StevePet 监控技能包（zip）与 manifest.json。
// 零第三方依赖：直接读取 src/ 模板与 CLI，写到 integrations/stevepet-monitor-packs/。
// 用法：node tools/build-monitor-packs.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(REPO, 'integrations', 'stevepet-monitor-packs');
const SRC = path.join(ROOT, 'src');
const ICON = path.resolve(REPO, '..', 'stevepet-monitor-plugin', 'com.doubao', 'assets', 'icon.png');

const SKILL_TEMPLATE = `---
name: stevepet-monitor
description: 史蒂夫桌宠监控（跨 AI Agent 通用）。当用户说「开启桌宠监控 / 启用桌宠监控 / 桌宠监控」，或需要把「需要用户回答、需要用户确认授权、任务完成」三个关键节点实时提醒本机 StevePet 桌宠及手机端时使用。只写任务标题和简短说明，不读取聊天内容。
metadata:
  display_name: 史蒂夫桌宠监控
  display_description: 在需要用户回答、需要确认授权或任务完成时提醒本机史蒂夫桌宠，并同步到手机。
---

# 史蒂夫桌宠监控（{{agentLabel}}）

把 AI Agent 的三个关键节点通过本机信号目录报给 StevePet 桌宠；只写任务标题和简短说明，**不读取聊天内容、不联网**。本包默认来源标识：\`{{agentId}}\`。

## 先确认走 hooks 还是手动上报

- **已按 INSTALL.md 配好 hooks**：关键节点由 hooks 自动上报；收到通知后正常回复用户即可，不要每条消息重复调用命令。
- **未配 hooks（纯技能兜底）**：在每次发出最终回复前自检：本轮是否属于下面三类？是则先在回复前运行对应命令；同一节点只上报一次，没有变化不重复发；普通闲聊不上报。
- **不确定时**：先运行 \`status\` 查看通道状态，但不要为了测试反复发提醒。

## 本技能目录

本文件（SKILL.md）所在目录即 **<技能目录>**。执行命令前把下面的 \`<技能目录>\` 替换成你实际读到的路径（例如 \`~/.claude/skills/stevepet-monitor\`）；直接传给 shell 时保留引号。

## 必须上报的三个节点

1. **需要用户回答问题**：在发出含问题的最终回复之前，执行
   \`node "<技能目录>/bin/stevepet-monitor.mjs" ask --agent {{agentId}} --session "<会话或轮次标识>" --title "<任务标题>" --text "<问题摘要>"\`
2. **需要用户点击确认或授权**：在调用确认/授权动作或发出确认请求之前，执行
   \`node "<技能目录>/bin/stevepet-monitor.mjs" auth --agent {{agentId}} --session "<会话或轮次标识>" --title "<任务标题>" --text "<需要确认或授权什么>"\`
3. **任务完成**：在发出最终完成回复之前，执行
   \`node "<技能目录>/bin/stevepet-monitor.mjs" done --agent {{agentId}} --session "<会话或轮次标识>" --title "<任务标题>" --text "<结果摘要>"\`

\`--title\` 40 字内，\`--text\` 80 字内，写用户一眼能看懂的内容，不放长段日志、密钥或个人隐私。完成后若 hooks 也会触发同一节点，10 秒内自动去重。

## 管理命令

- \`node "<技能目录>/bin/stevepet-monitor.mjs" status\`：查看通道是否开启、最近来源、最近一次信号
- \`enable\` 开启 / \`disable\` 关闭
- \`--version\` 查看版本（当前 2.0.0）

首次可在任务开头静默执行一次 \`enable\`；即使不执行，首次上报也会自动把通道标记为开启。命令成功会输出 \`已发送 ...\`；失败时最多重试一次，仍失败就在回复里说明一次，不要声称已提醒用户。

## 写入位置与边界

- Windows 默认 \`%APPDATA%\\StevePet\\signals\` 与 \`%APPDATA%\\StevePet\\monitor-state.json\`；macOS 默认 \`~/Library/Application Support/StevePet/\`；Linux 默认 \`~/.config/StevePet/\`。可用 \`STEVE_PET_SIGNAL_DIR\` / \`STEVE_PET_MONITOR_STATE\` 覆盖。
- Node.js 不可用、桌宠没开或目录不存在时，不得编造“已提醒”；桌宠没开时信号会留在 signals 目录，等桌宠启动后读取。
- 不扫描 \`~/Downloads\`、\`~/Desktop\` 等目录，不跨设备查找；缺少必需参数时先问用户，不猜测。
`;

const HOOK_JSON_CLAUDE = `{
  "hooks": {
    "Notification": [
      { "hooks": [ { "type": "command", "command": "node \\"__HOOK_PATH__\\"", "timeout": 5 } ] }
    ],
    "PermissionRequest": [
      { "hooks": [ { "type": "command", "command": "node \\"__HOOK_PATH__\\"", "timeout": 5 } ] }
    ],
    "Stop": [
      { "hooks": [ { "type": "command", "command": "node \\"__HOOK_PATH__\\"", "timeout": 5 } ] }
    ]
  }
}`;

const HOOK_JSON_CODEX = `{
  "hooks": {
    "PermissionRequest": [
      { "hooks": [ { "type": "command", "command": "node \\"__HOOK_PATH__\\"", "timeout": 5 } ] }
    ],
    "Stop": [
      { "hooks": [ { "type": "command", "command": "node \\"__HOOK_PATH__\\"", "timeout": 5 } ] }
    ]
  }
}`;

const HOOK_JSON_DSH = HOOK_JSON_CLAUDE;

const AGENTS = [
  {
    id: 'doubao-skill',
    agentId: 'doubao',
    name: '豆包 · 用户 Skill',
    badge: 'Skill 包',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-doubao-skill.zip',
    description: '解压后交给豆包（或你自己）放进豆包用户技能目录；在对话里说「开启桌宠监控」即启用，纯技能上报三个关键节点。',
    installPath: '%LOCALAPPDATA%\\Doubao\\User Data\\Default\\.doubao\\agent_mode\\workspace\\.user_skills\\stevepet-monitor\\',
    installPathNote: 'Windows 通用模板；macOS 把前缀换成 ~/Library/Application Support/Doubao/User Data/Default/.doubao/agent_mode/workspace/.user_skills/stevepet-monitor/',
    hookFiles: [],
    kind: 'skill',
  },
  {
    id: 'doubao-plugin',
    agentId: 'doubao',
    name: '豆包 · 个人插件',
    badge: '插件包',
    folder: 'stevepet-monitor-plugin',
    fileName: 'stevepet-monitor-doubao-plugin.zip',
    description: '豆包个人插件源码包：含 plugin.json、图标与内嵌 CLI 的监控技能；交给豆包（启用插件开发助手时）或按 INSTALL.md 导入/上传为个人插件。',
    installPath: '豆包「插件管理」导入/上传该插件包（或交给已启用插件开发助手的豆包会话安装）',
    installPathNote: '插件被选中时常驻上下文，覆盖率高于单独 Skill；若无法导入插件，请改用同页的「豆包 · 用户 Skill」包。',
    hookFiles: [],
    kind: 'plugin',
  },
  {
    id: 'claude-code',
    agentId: 'claude-code',
    name: 'Claude Code',
    badge: 'Skill + Hooks',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-claude-code.zip',
    description: '技能 + hooks：Notification / PermissionRequest 映射提问与授权，Stop 映射任务完成；不阻塞宿主。',
    installPath: '~/.claude/skills/stevepet-monitor/',
    installPathNote: 'Windows 对应 %USERPROFILE%\\.claude\\skills\\stevepet-monitor\\；hooks 合并进 ~/.claude/settings.json。',
    hookFiles: ['claude-code-hook.mjs'],
    kind: 'skill',
    hookConfig: HOOK_JSON_CLAUDE,
    hookSettingsFile: '~/.claude/settings.json',
  },
  {
    id: 'codex',
    agentId: 'codex',
    name: 'Codex CLI',
    badge: 'Skill + Hooks',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-codex.zip',
    description: '技能 + hooks：PermissionRequest 映射授权，Stop 映射任务完成；兼容旧版 agent-turn-complete 通知。',
    installPath: '~/.agents/skills/stevepet-monitor/',
    installPathNote: 'Codex 新版个人技能目录是 ~/.agents/skills/（旧版 ~/.codex/skills/ 仍读取但已弃用）；hooks 写入 ~/.codex/hooks.json。',
    hookFiles: ['codex-hook.mjs'],
    kind: 'skill',
    hookConfig: HOOK_JSON_CODEX,
    hookSettingsFile: '~/.codex/hooks.json',
  },
  {
    id: 'workbuddy',
    agentId: 'workbuddy',
    name: 'WorkBuddy',
    badge: 'Skill + Hooks',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-workbuddy.zip',
    description: '技能 + hooks：Notification / PermissionRequest / Elicitation / Stop 映射关键节点；需在 /hooks 面板审核启用。',
    installPath: '~/.codebuddy/skills/stevepet-monitor/',
    installPathNote: 'Windows 对应 %USERPROFILE%\\.codebuddy\\skills\\stevepet-monitor\\；hooks 合并进 ~/.codebuddy/settings.json。',
    hookFiles: ['workbuddy-hook.mjs'],
    kind: 'skill',
    hookConfig: HOOK_JSON_CLAUDE,
    hookSettingsFile: '~/.codebuddy/settings.json',
    reviewNote: 'WorkBuddy Code v1.16+ 的 hooks 为 Beta，外部写入配置后需要打开 /hooks 面板审核并启用。',
  },
  {
    id: 'dsh',
    agentId: 'dsh',
    name: 'DeepSeek Harness（dsh）',
    badge: 'Skill + 可选 Hooks',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-dsh.zip',
    description: '技能放进 $DSH_HOME/skills；可选通过 @deepseek-ai/dsh-hooks-claude-code 桥接 Claude 风格 hooks 自动上报。',
    installPath: '$DSH_HOME/skills/stevepet-monitor/',
    installPathNote: 'DSH_HOME 未设置时是 ~/.dsh；hooks 为可选，配置前先核对本机 dsh 的 cordis.patch.yml 结构。',
    hookFiles: ['dsh-hook.mjs'],
    kind: 'skill',
    hookJson: HOOK_JSON_DSH,
  },
  {
    id: 'generic',
    agentId: 'generic',
    name: '通用 Agent',
    badge: 'Skill + 通用 Hook',
    folder: 'stevepet-monitor',
    fileName: 'stevepet-monitor-generic.zip',
    description: '任何支持技能或“把 JSON 从 stdin 交给命令”的 Agent：用 SKILL.md 兜底，或接入 hooks/stdin-hook.mjs。',
    installPath: '~/.agents/skills/stevepet-monitor/',
    installPathNote: '个人技能通用目录（Codex / WorkBuddy / dsh 等也读取 ~/.agents/skills）；其他 Agent 可放到自己的技能目录并告知安装助手实际路径。',
    hookFiles: ['stdin-hook.mjs'],
    kind: 'skill',
  },
];

function buildInstall(a) {
  const skillDirTemplate = a.kind === 'plugin' ? '<插件内 skills/stevepet-monitor 目录>' : a.installPath;
  const lines = [];
  lines.push(`# 安装说明 · ${a.name}`);
  lines.push('');
  lines.push('> 这份说明是写给**收到压缩包的 AI Agent** 的：请你在本机完成安装并自检，再向用户汇报结果。');
  lines.push('> 包内不含任何个人绝对路径；下面的目录都是通用模板，请解析成当前系统的真实主目录路径。');
  lines.push('');
  lines.push('## 0. 安全与边界');
  lines.push('- 只安装 `stevepet-monitor` 这一个技能/插件与监控 hooks；不要改动其它技能或 hooks。');
  lines.push('- 修改已有配置文件前先读取原文件并备份为 `.bak`，合并 JSON 时保留其它键；文件损坏时恢复备份。');
  lines.push('- 不要读取聊天记录，不要把用户真实主目录写进 README、回复或仓库示例。');
  lines.push('- 桌宠未启动时信号会留在 signals 目录，不算安装失败；安装完成向用户说明是否连 hooks 一起启用。');
  lines.push('');
  lines.push('## 1. 安装技能文件');
  lines.push(`- 通用安装位置：\`${a.installPath}\``);
  lines.push(`- 补充：${a.installPathNote}`);
  if (a.kind === 'plugin') {
    lines.push('- 本包目录名为 `stevepet-monitor-plugin`，包含 `plugin.json`、`com.doubao/assets/icon.png`、`skills/stevepet-monitor/`（SKILL.md + bin CLI）。');
    lines.push('- 若宿主提供插件导入/上传入口，直接导入解压后的 `stevepet-monitor-plugin` 目录；若宿主是启用插件开发助手（dbx）的豆包会话，按其插件开发规范上传为个人插件并确认启用。');
    lines.push('- 如果当前宿主无法导入插件，改用「豆包 · 用户 Skill」包安装到豆包用户技能目录，不要强行复制到未知目录。');
  } else {
    lines.push('- 把压缩包内的 `stevepet-monitor/` 整个目录复制/解压到上面的技能目录（最终路径形如 `<技能目录>/SKILL.md` 与 `<技能目录>/bin/stevepet-monitor.mjs`）。');
    lines.push('- 如果目标目录已存在旧版，先保留旧的 `SKILL.md` 备份再覆盖本包文件。');
  }
  lines.push('');
  lines.push('## 2. 自检 CLI');
  lines.push(`- 技能目录解析为真实路径后，运行 \`node "<技能目录>/bin/stevepet-monitor.mjs" --version\`，应输出 \`stevepet-monitor 2.0.0\`。`);
  lines.push('- 用临时目录做一次不打扰桌宠的测试：设置环境变量 `STEVE_PET_SIGNAL_DIR` 与 `STEVE_PET_MONITOR_STATE` 指向临时目录，执行 `node "<技能目录>/bin/stevepet-monitor.mjs" done --agent ' + a.agentId + ' --title "安装自检"`，再运行 `status` 应看到 `lastKind=task-done`；测试后删除临时目录。');
  lines.push('');
  if (a.id === 'generic') {
    lines.push('## 3. 可选 hooks');
    lines.push('- 如果宿主支持把 JSON 从 stdin 交给命令，把命令配置为 `node "<技能目录>/hooks/stdin-hook.mjs"`。');
    lines.push('- 输入格式示例：`{"event":"ask|auth|done","title":"任务标题","text":"说明","session":"会话ID"}`；事件会自动映射为 wait-reply / need-auth / task-done 并加上 `--agent generic`。');
    lines.push('- 宿主没有 hook 机制时跳过本节，使用 SKILL.md 手动兜底即可。');
    lines.push('');
  } else if (a.hookFiles && a.hookFiles.length > 0) {
    lines.push('## 3. 接入 hooks（推荐，自动上报）');
    lines.push('hooks 的作用：宿主在「需要用户回答 / 需要授权 / 任务完成」时自动运行本包脚本，不再依赖模型记得调用 CLI。脚本只读宿主事件里的会话 ID 与提示文案，不读聊天记录，不阻塞宿主，重复事件 10 秒内去重。');
    lines.push('');
    if (a.id === 'claude-code') {
      lines.push('- 合并下面的配置到 `~/.claude/settings.json`（把 `__HOOK_PATH__` 替换成解析后的绝对路径，JSON 里反斜杠要转义）；保留已有 `hooks` 和其它顶层键。');
      lines.push('- 若已有同名事件 hooks，追加到对应数组，不要覆盖。新开 Claude Code 会话后可在 hooks 列表确认已加载。');
    } else if (a.id === 'codex') {
      lines.push('- 合并下面的配置到 `~/.codex/hooks.json`（把 `__HOOK_PATH__` 替换成解析后的绝对路径，JSON 里反斜杠要转义）；如果更习惯 TOML，也可写到 `~/.codex/config.toml` 的 `[hooks]` 表，二选一不要同时写两份。');
      lines.push('- Codex 会记录 hook 信任哈希：安装后在 Codex 里打开 `/hooks` 审核并信任新 hook，否则会被跳过。');
    } else if (a.id === 'workbuddy') {
      lines.push('- 合并下面的配置到 `~/.codebuddy/settings.json` 的 `hooks` 字段（把 `__HOOK_PATH__` 替换成解析后的绝对路径）；Windows 上 hook 命令由 Git Bash 执行，路径建议使用正斜杠或 Git Bash 可识别的形式。');
      lines.push('- WorkBuddy Code v1.16+ 的 hooks 为 Beta：重启后在 `/hooks` 面板审核并启用（外部修改需要面板确认才生效）。');
    } else if (a.id === 'dsh') {
      lines.push('- 技能本身已可直接使用（手动兜底）。若本机 dsh 已安装 `@deepseek-ai/dsh-hooks-claude-code` 桥：把下面的 Claude 风格 JSON 写到 `~/.dsh/hooks/stevepet-monitor.json`（`__HOOK_PATH__` 替换成解析后的绝对路径）。');
      lines.push('- 在 dsh 当前 active profile 的 `cordis.patch.yml` 里按 `@deepseek-ai/dsh-hooks-claude-code` 的插件配置方式挂载该 JSON 的 `configPath`（常见结构是 `- insert: [{ id: ..., name: "@deepseek-ai/dsh-hooks-claude-code", config: { configPath: <绝对路径> } }]`）；先 `dsh --profile <profile> --dump-config` 核对结构，不确定就跳过 hooks，仅保留技能。');
      lines.push('- dsh 为预览版，插件/配置结构可能随版本变化；若挂载失败不要破坏原配置。');
    }
    lines.push('');
    lines.push('配置模板：');
    lines.push('```json');
    lines.push(a.hookConfig || a.hookJson || '');
    lines.push('```');
    lines.push('');
    lines.push(`- 验证 hook 脚本：\`echo '{"hook_event_name":"Stop","session_id":"install-test"}' | node "<技能目录>/hooks/${a.hookFiles[0]}"\` 应静默退出 0；再跑一次 \`status\` 查看最近信号。`);
    lines.push('- 若宿主不支持 hooks、权限被拦或配置失败：保留已安装的技能即可，在对话里对 Agent 说「开启桌宠监控」走手动兜底，并在汇报里说明 hooks 未启用及原因。');
    lines.push('');
  } else if (a.id === 'generic') {
    lines.push('## 3. 可选 hooks');
    lines.push('- 如果宿主支持把 JSON 从 stdin 交给命令，把命令配置为 `node "<技能目录>/hooks/stdin-hook.mjs"`。');
    lines.push('- 输入格式示例：`{"event":"ask|auth|done","title":"任务标题","text":"说明","session":"会话ID"}`；事件会自动映射为 wait-reply / need-auth / task-done 并加上 `--agent generic`。');
    lines.push('- 宿主没有 hook 机制时跳过本节，使用 SKILL.md 手动兜底即可。');
    lines.push('');
  }
  if (a.reviewNote || a.id === 'workbuddy') {
    lines.push('## 4. 注意事项');
    if (a.reviewNote) lines.push(`- ${a.reviewNote}`);
    if (a.id === 'workbuddy') lines.push('- WorkBuddy hooks 配置与命令执行环境以本机实际版本为准；若 `/hooks` 面板不显示或命令执行失败，保留技能并说明。');
    lines.push('');
  }
  lines.push('## 卸载');
  lines.push('- 删除技能目录 `stevepet-monitor/`（插件包则在插件管理里停用/移除个人插件），并从对应 hooks 配置中删除指向本包脚本的条目即可；`%APPDATA%/StevePet` 下的信号目录与桌宠配置不受影响。');
  lines.push('');
  return lines.join('\n');
}

function readmeForAgent(a) {
  if (a.kind === 'plugin') {
    return `# stevepet-monitor-plugin\n\n豆包个人插件包：在需要用户回答、需要确认授权、任务完成时提醒本机 StevePet 桌宠。\n\n- 安装说明见 \`INSTALL.md\`（写给收到压缩包的 AI Agent）。\n- 插件被选中即视为开启监控；技能内嵌零依赖 CLI（\`skills/stevepet-monitor/bin/stevepet-monitor.mjs\`），不需要全局 npm 安装，也不含任何本机绝对路径。\n- 不读取聊天内容、不联网；只写 \`%APPDATA%\\StevePet\\signals\` 与 \`monitor-state.json\`。\n`;
  }
  return `# stevepet-monitor（${a.name}）\n\n跨 AI Agent 的 StevePet 桌宠监控技能包。\n\n- \`SKILL.md\`：给 Agent 的技能说明（三个关键节点：需要用户回答 / 需要确认授权 / 任务完成）。\n- \`bin/stevepet-monitor.mjs\`：零依赖单文件 CLI（Node.js），默认写入桌宠 signals 目录，支持 \`--agent\` / \`--session\`。\n- \`hooks/\`：宿主 hooks 适配脚本（如果本包包含）。\n- \`INSTALL.md\`：安装步骤、通用目录与 hooks 配置模板。\n\n不读取聊天内容、不联网；不包含任何个人绝对路径。\n`;
}

// ---------- 最小 ZIP 写入器（deflate，UTF-8 文件名） ----------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() / 2) & 0x1f);
  const dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);
  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const compressed = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

async function main() {
  await mkdir(ROOT, { recursive: true });
  const cli = await readFile(path.join(SRC, 'bin', 'stevepet-monitor.mjs'), 'utf8');
  const hookCore = await readFile(path.join(SRC, 'hooks', 'hook-core.mjs'), 'utf8');
  const hookSources = {};
  for (const name of ['claude-code-hook.mjs', 'codex-hook.mjs', 'workbuddy-hook.mjs', 'dsh-hook.mjs', 'stdin-hook.mjs']) {
    hookSources[name] = await readFile(path.join(SRC, 'hooks', name), 'utf8');
  }
  let icon = null;
  try { icon = await readFile(ICON); } catch { icon = null; }

  const manifest = [];
  for (const agent of AGENTS) {
    const skill = SKILL_TEMPLATE
      .replaceAll('{{agentLabel}}', agent.name)
      .replaceAll('{{agentId}}', agent.agentId);
    const install = buildInstall(agent);
    const readme = readmeForAgent(agent);
    const entries = [];
    if (agent.kind === 'plugin') {
      entries.push(
        { name: `${agent.folder}/plugin.json`, data: JSON.stringify({
          $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
          name: 'stevepet-monitor-plugin',
          description: '在豆包工作模式中把三个关键节点实时上报给本机 StevePet 桌宠：需要用户回答问题、需要用户点击确认或授权、任务完成。选中本插件即视为开启监控，不读取聊天内容。',
          extensions: {
            'com.doubao': {
              displayName: { zh: '史蒂夫桌宠监控' },
              displayDescription: { zh: '选中即开启：当你需要回答、需要确认授权或任务完成时，提醒本机 StevePet 桌宠并同步到手机；只写任务标题和简短说明，不读取聊天内容。' },
              icon: './com.doubao/assets/icon.png',
            },
          },
        }, null, 2) + '\n' },
        { name: `${agent.folder}/README.md`, data: readme },
        { name: `${agent.folder}/INSTALL.md`, data: install },
        { name: `${agent.folder}/skills/stevepet-monitor/SKILL.md`, data: skill },
        { name: `${agent.folder}/skills/stevepet-monitor/bin/stevepet-monitor.mjs`, data: cli },
      );
      if (icon) entries.push({ name: `${agent.folder}/com.doubao/assets/icon.png`, data: icon });
    } else {
      entries.push(
        { name: `${agent.folder}/SKILL.md`, data: skill },
        { name: `${agent.folder}/INSTALL.md`, data: install },
        { name: `${agent.folder}/README.md`, data: readme },
        { name: `${agent.folder}/bin/stevepet-monitor.mjs`, data: cli },
      );
      if (agent.hookFiles.length > 0) {
        entries.push({ name: `${agent.folder}/hooks/hook-core.mjs`, data: hookCore });
        for (const hook of agent.hookFiles) {
          entries.push({ name: `${agent.folder}/hooks/${hook}`, data: hookSources[hook] || '' });
        }
      }
    }
    const zip = makeZip(entries);
    await writeFile(path.join(ROOT, agent.fileName), zip);
    manifest.push({
      id: agent.id,
      name: agent.name,
      badge: agent.badge,
      description: agent.description,
      fileName: agent.fileName,
      size: zip.length,
      installPath: agent.installPath,
      installPathNote: agent.installPathNote,
      hookNote: agent.hookSettingsFile
        ? `hooks 配置：${agent.hookSettingsFile}（详见包内 INSTALL.md）`
        : (agent.hookFiles.length > 0 ? '包内 INSTALL.md 含 hooks 接入说明' : ''),
    });
    console.log(`built ${agent.fileName} (${zip.length} bytes, ${entries.length} files)`);
  }
  await writeFile(path.join(ROOT, 'manifest.json'), JSON.stringify({ version: '2.0.0', packs: manifest }, null, 2) + '\n', 'utf8');
  console.log(`manifest.json: ${manifest.length} packs`);
}

await main();