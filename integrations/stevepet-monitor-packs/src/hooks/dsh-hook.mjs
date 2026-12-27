#!/usr/bin/env node
// DeepSeek Harness（dsh）hook：通过 @deepseek-ai/dsh-hooks-claude-code 桥接 Claude 风格事件。
import { mapConversationEvent, runHook } from './hook-core.mjs';

runHook('dsh', (event) => mapConversationEvent(event, { title: 'DeepSeek Harness 任务' }));