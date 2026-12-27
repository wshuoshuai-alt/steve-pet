#!/usr/bin/env node
// WorkBuddy / CodeBuddy Code hook：Notification → 提问/授权，PermissionRequest → 授权，Elicitation → 提问，Stop → 任务完成。
import { mapConversationEvent, runHook } from './hook-core.mjs';

runHook('workbuddy', (event) => mapConversationEvent(event, { title: 'WorkBuddy 任务' }));