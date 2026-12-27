import type { DoubaoMonitorState, PetNotice } from '../shared/contracts';
import type { SignalPayload } from './signals';

/** 本地兜底只重复提示这三类关键节点，进度/失败不反复打扰。 */
export const CRITICAL_NOTICE_KINDS: ReadonlySet<PetNotice['kind']> = new Set(['wait-reply', 'need-auth', 'task-done']);

/** 在没有确认的提醒里找最新一条关键节点提醒；没有则返回 undefined。 */
export function latestUnackCriticalNotice(notices: readonly PetNotice[]): PetNotice | undefined {
  for (let index = notices.length - 1; index >= 0; index -= 1) {
    const notice = notices[index];
    if (notice && CRITICAL_NOTICE_KINDS.has(notice.kind)) return notice;
  }
  return undefined;
}

export const IDLE_DOUBAO_MONITOR_STATE: DoubaoMonitorState = {
  status: 'idle',
  taskTitle: '',
  detail: '',
  updatedAt: null,
};

/**
 * 纯状态机：把一条豆包信号合并进当前监控状态，方便单测，不直接碰窗口/IO。
 * progress 表示工作中；wait-reply / need-auth 表示卡在用户这一侧；done / failed 表示终态。
 */
export function applyDoubaoMonitorSignal(
  state: DoubaoMonitorState,
  signal: SignalPayload,
  now = new Date(),
): DoubaoMonitorState {
  const taskTitle = signal.title?.trim() || state.taskTitle;
  const detail = signal.text?.trim() || '';
  const updatedAt = now.toISOString();
  const sourceAgent = signal.agent || state.sourceAgent;
  const source = sourceAgent ? { sourceAgent } : {};
  switch (signal.kind) {
    case 'progress':
      return {
        status: 'working',
        ...source,
        taskTitle,
        detail: detail || '任务进行中',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'wait-reply':
      return {
        status: 'waiting-reply',
        ...source,
        taskTitle,
        detail: detail || '在等你回复',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'need-auth':
      return {
        status: 'need-auth',
        ...source,
        taskTitle,
        detail: detail || '在等你授权',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'task-done':
      return {
        status: 'done',
        ...source,
        taskTitle,
        detail: detail || '任务跑完了',
        percent: 100,
        updatedAt,
      };
    case 'task-failed':
      return {
        status: 'failed',
        ...source,
        taskTitle,
        detail: detail || '任务失败了',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
  }
}