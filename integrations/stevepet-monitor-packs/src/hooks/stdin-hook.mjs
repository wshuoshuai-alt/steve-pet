#!/usr/bin/env node
// 通用 hook：任何支持“把 JSON 从 stdin 交给命令”的 Agent 都可调用。
// 输入示例：{"event":"ask","title":"任务","text":"需要你确认部署方式","session":"abc"}
// event 支持 ask / auth / done / progress / fail，也接受 wait-reply / need-auth / task-done / task-failed。
import { runHook } from './hook-core.mjs';

const ALIASES = {
  ask: 'wait-reply', question: 'wait-reply', 'wait-reply': 'wait-reply', wait: 'wait-reply',
  auth: 'need-auth', confirm: 'need-auth', 'need-auth': 'need-auth', approval: 'need-auth',
  done: 'task-done', complete: 'task-done', 'task-done': 'task-done',
  progress: 'progress', working: 'progress', start: 'progress',
  fail: 'task-failed', failed: 'task-failed', 'task-failed': 'task-failed',
};

runHook('generic', (event) => {
  const raw = String(event.event ?? event.eventName ?? event.kind ?? event.hook_event_name ?? '').toLowerCase();
  const kind = ALIASES[raw];
  if (!kind) return null;
  const session = String(event.session_id ?? event.session ?? '');
  const action = `${event.tool_name ?? event.toolName ?? event.action ?? ''}`;
  return {
    kind,
    title: String(event.title ?? event.task_title ?? 'AI 任务'),
    text: String(event.text ?? event.message ?? (action ? `${kind === 'need-auth' ? '需要确认' : '事件'}：${action}` : '')),
    session,
    key: `${session}|${kind}|${event.turn_id ?? event.id ?? event.text ?? ''}`,
  };
});