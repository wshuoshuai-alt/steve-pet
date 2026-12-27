#!/usr/bin/env node
// Codex CLI hook：PermissionRequest → 需要授权，Stop → 任务完成；兼容 agent-turn-complete 回调。
import { mapConversationEvent, runHook } from './hook-core.mjs';

runHook('codex', (event) => mapConversationEvent(event, { title: 'Codex 任务' }));