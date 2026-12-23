import type { DoubaoMonitorState } from '../shared/contracts';
import type { SignalPayload } from './signals';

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
  switch (signal.kind) {
    case 'progress':
      return {
        status: 'working',
        taskTitle,
        detail: detail || '任务进行中',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'wait-reply':
      return {
        status: 'waiting-reply',
        taskTitle,
        detail: detail || '在等你回复',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'need-auth':
      return {
        status: 'need-auth',
        taskTitle,
        detail: detail || '在等你授权',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
    case 'task-done':
      return {
        status: 'done',
        taskTitle,
        detail: detail || '任务跑完了',
        percent: 100,
        updatedAt,
      };
    case 'task-failed':
      return {
        status: 'failed',
        taskTitle,
        detail: detail || '任务失败了',
        ...(signal.percent === undefined ? {} : { percent: signal.percent }),
        updatedAt,
      };
  }
}