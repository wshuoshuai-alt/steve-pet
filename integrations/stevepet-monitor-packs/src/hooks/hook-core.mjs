// StevePet 监控 hook 公共核心：读取宿主 stdin 事件 → 映射关键节点 → 去重 → 调本地 CLI 写信号。
// 设计原则：绝不阻塞宿主、不读聊天内容之外的字段、失败静默退出 0。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(HERE, '..', 'bin', 'stevepet-monitor.mjs');
const DEDUP_WINDOW_MS = 10_000;

function readStdin() {
  try {
    const raw = readFileSync(0, 'utf8');
    if (!raw.trim()) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function clip(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function shortHash(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function isDuplicate(agent, key) {
  if (!key) return false;
  const dir = path.join(os.tmpdir(), 'stevepet-monitor-hooks');
  const file = path.join(dir, `${agent}.json`);
  const now = Date.now();
  let store = {};
  try {
    if (existsSync(file)) store = JSON.parse(readFileSync(file, 'utf8')) || {};
  } catch {
    store = {};
  }
  for (const [entry, at] of Object.entries(store)) {
    if (typeof at !== 'number' || now - at > 86_400_000) delete store[entry];
  }
  const last = store[key];
  if (typeof last === 'number' && now - last < DEDUP_WINDOW_MS) return true;
  store[key] = now;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(store), 'utf8');
  } catch {
    // 去重状态写不了不影响上报
  }
  return false;
}

function sendSignal(agent, signal) {
  if (!existsSync(CLI_PATH)) return;
  const args = [CLI_PATH, signal.kind, '--agent', agent];
  if (signal.session) args.push('--session', signal.session);
  if (signal.title) args.push('--title', signal.title);
  if (signal.text) args.push('--text', signal.text);
  if (signal.percent !== undefined) args.push('--percent', String(signal.percent));
  try {
    spawnSync(process.execPath, args, {
      timeout: 1800,
      windowsHide: true,
      stdio: 'ignore',
      env: process.env,
    });
  } catch {
    // 桌宠没开、node 不可用等都不应阻塞宿主
  }
}

/**
 * @param {string} agent 来源标识（claude-code / codex / workbuddy / dsh / generic）
 * @param {(event: Record<string, unknown>) => ({kind: string, title?: string, text?: string, session?: string, key?: string} | null)} mapper
 */
export function runHook(agent, mapper) {
  try {
    const event = readStdin();
    if (!event) return;
    const mapped = mapper(event);
    if (!mapped || !mapped.kind) return;
    const session = clip(
      event.session_id ?? event.sessionId ?? event.thread_id ?? event.threadId ?? event.conversation_id ?? event.conversationId ?? '',
      100,
    );
    const key = mapped.key || `${session}|${mapped.kind}|${shortHash(`${event.turn_id ?? ''}|${mapped.title ?? ''}|${mapped.text ?? ''}`)}`;
    if (isDuplicate(agent, key)) return;
    sendSignal(agent, {
      kind: mapped.kind,
      title: clip(mapped.title ?? '', 40),
      text: clip(mapped.text ?? '', 80),
      session: clip(mapped.session ?? session, 100),
    });
  } catch {
    // hook 永不阻塞宿主
  }
}

/** 把宿主事件名 + 文案映射成三个关键节点（ask / auth / done）。 */
export function mapConversationEvent(event, labels = {}) {
  const name = String(event.hook_event_name ?? event.hookEventName ?? event.event ?? event.type ?? '');
  const message = String(event.message ?? event.notification ?? event.reason ?? event.prompt ?? '');
  const lower = message.toLowerCase();
  const titleBase = typeof event.cwd === 'string' ? path.basename(event.cwd) : '';
  const title = labels.title || titleBase || 'AI 任务';
  const authLike = /permission|approve|approval|allow|authorize|authorization|confirm|授权|确认|批准|允许/.test(lower);
  const askLike = /waiting for your input|needs your input|idle|question|answer|回复|回答|输入/.test(lower);
  const sessionKey = event.session_id ?? event.sessionId ?? event.thread_id ?? event.turn_id ?? '';
  switch (name) {
    case 'PermissionRequest':
    case 'PermissionDenied':
      if (name === 'PermissionDenied') return null;
      return {
        kind: 'need-auth',
        title,
        text: event.tool_name ? `需要你确认：${event.tool_name}` : (message || '需要你确认或授权'),
        key: `${sessionKey}|need-auth|${event.turn_id ?? event.tool_use_id ?? message}`,
      };
    case 'Elicitation':
      return { kind: 'wait-reply', title, text: message || '需要你补充信息', key: `${sessionKey}|wait-reply|${message}` };
    case 'Notification':
      if (authLike) {
        return { kind: 'need-auth', title, text: message || '需要你确认或授权', key: `${sessionKey}|need-auth|${event.title ?? ''}|${message}` };
      }
      if (askLike || !message) {
        return { kind: 'wait-reply', title, text: message || '在等你回复', key: `${sessionKey}|wait-reply|${event.title ?? ''}|${message}` };
      }
      return null;
    case 'Stop':
      // 子代理结束不冒充主任务完成；Stop 只在主代理一轮结束时触发。
      return {
        kind: 'task-done',
        title,
        text: message || (typeof event.last_assistant_message === 'string' ? event.last_assistant_message.slice(0, 80) : '任务完成'),
        key: `${sessionKey}|task-done|${event.turn_id ?? event.turnId ?? shortHash(String(event.last_assistant_message ?? ''))}`,
      };
    default:
      // Codex 旧式 notify 回调：{ type: 'agent-turn-complete', ... }
      if (String(event.type ?? '') === 'agent-turn-complete') {
        return {
          kind: 'task-done',
          title,
          text: typeof event['last-assistant-message'] === 'string' ? event['last-assistant-message'] : '任务完成',
          key: `${sessionKey}|task-done|${event['turn-id'] ?? ''}`,
        };
      }
      return null;
  }
}