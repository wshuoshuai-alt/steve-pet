import { randomUUID } from 'node:crypto';
import type { NoticeKind, PetNotice } from '../shared/contracts';
import type { SignalPayload } from './signals';
import { SIGNAL_DEFAULT_TEXT } from './signals';

export const NOTICE_TITLE: Record<NoticeKind, string> = {
  'task-done': '任务完成',
  'task-failed': '任务失败',
  progress: '阶段进度',
  'wait-reply': '等你回复',
  'need-auth': '等你授权',
  focus: '专注完成',
  'mc-monitor': '存档监控',
};

export const NOTICE_EMOJI: Record<NoticeKind, string> = {
  'task-done': '✅',
  'task-failed': '❌',
  progress: '📌',
  'wait-reply': '🙋',
  'need-auth': '🔐',
  focus: '⏱️',
  'mc-monitor': '⛏️',
};

const KINDS: NoticeKind[] = ['task-done', 'task-failed', 'progress', 'wait-reply', 'need-auth', 'focus', 'mc-monitor'];

/** 从 signals 目录读到的原始信号，变成一条待确认提醒。 */
export function noticeFromSignal(signal: SignalPayload): PetNotice {
  return {
    id: randomUUID(),
    kind: signal.kind,
    text: (signal.text ?? SIGNAL_DEFAULT_TEXT[signal.kind]).slice(0, 80),
    ...(signal.title ? { taskTitle: signal.title.slice(0, 40) } : {}),
    ...(signal.percent === undefined ? {} : { percent: signal.percent }),
    createdAt: new Date().toISOString(),
  };
}

/** 读取 notices.json 时用：坏数据直接丢掉，不让一条脏记录把整个提醒队列弄挂。 */
export function parseNotices(value: unknown): PetNotice[] {
  if (!Array.isArray(value)) return [];
  const result: PetNotice[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id) continue;
    if (typeof record.kind !== 'string' || !KINDS.includes(record.kind as NoticeKind)) continue;
    if (typeof record.text !== 'string' || !record.text.trim()) continue;
    if (typeof record.createdAt !== 'string' || !Number.isFinite(Date.parse(record.createdAt))) continue;
    const percent = typeof record.percent === 'number' && Number.isFinite(record.percent)
      ? Math.max(0, Math.min(100, Math.round(record.percent)))
      : undefined;
    const taskTitle = typeof record.taskTitle === 'string' && record.taskTitle.trim()
      ? record.taskTitle.trim().slice(0, 40)
      : undefined;
    result.push({
      id: record.id,
      kind: record.kind as NoticeKind,
      text: record.text.slice(0, 80),
      ...(taskTitle === undefined ? {} : { taskTitle }),
      ...(percent === undefined ? {} : { percent }),
      createdAt: record.createdAt,
    });
  }
  return result.slice(-20);
}
