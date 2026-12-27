#!/usr/bin/env node
// Claude Code hook：Notification → 提问/授权，PermissionRequest → 授权，Stop → 任务完成。
// 在 ~/.claude/settings.json 的 hooks 中调用本文件；不阻塞、不改写宿主输出。
import { mapConversationEvent, runHook } from './hook-core.mjs';

runHook('claude-code', (event) => mapConversationEvent(event, { title: 'Claude Code 任务' }));