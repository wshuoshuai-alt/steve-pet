// 主进程 IPC 单通道 RPC。
//
// 原来 97 个通道各自 ipcMain.handle(...)，preload 里 98 个 invoke 字符串，
// 两边任何一边改名/漏改都只能等运行时才炸。现在：
//   - 处理器用 rpcHandle(IpcChannel, listener) 登记进一张表，通道名由 shared/ipc-channels 的联合类型约束；
//   - Electron 只注册一个 'rpc:call' 通道，参数是 (channel, args[])；
//   - 通道白名单校验在分发器入口完成，每个处理器里的 assertSender 仍然照旧执行，
//     所以"哪个窗口能调哪个通道"没有被放宽。
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isIpcChannel, type IpcChannel } from '../../shared/ipc-channels';

export const RPC_CALL_CHANNEL = 'rpc:call';

type RpcListener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

const handlers = new Map<IpcChannel, RpcListener>();

export function rpcHandle(channel: IpcChannel, listener: RpcListener): void {
  if (handlers.has(channel)) throw new Error(`Duplicate IPC handler: ${channel}`);
  handlers.set(channel, listener);
}

/** 注册唯一真通道。必须在所有 rpcHandle 之后调用一次。 */
export function installRpcDispatcher(): void {
  ipcMain.handle(RPC_CALL_CHANNEL, async (event, channel: unknown, args: unknown) => {
    if (!isIpcChannel(channel)) throw new TypeError('Unknown IPC channel');
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`No IPC handler registered: ${channel}`);
    if (!Array.isArray(args)) throw new TypeError('Invalid IPC arguments');
    return await handler(event, ...args);
  });
}

/** 排障/测试用：当前登记过的通道。 */
export function registeredChannels(): IpcChannel[] {
  return [...handlers.keys()];
}
