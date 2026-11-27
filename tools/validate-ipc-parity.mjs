// IPC 契约三方一致性校验：shared/ipc-channels.ts（清单）↔ main.ts（rpcHandle）↔ preload.ts（rpcInvoke）。
// 任何一边加通道漏登记、改名、手写字符串，这里都会失败；npm run check 会调用它。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function collect(text, pattern) {
  const found = new Set();
  for (const match of text.matchAll(pattern)) found.add(match[1]);
  return found;
}

const channelsText = read('src/shared/ipc-channels.ts');
const mainText = read('src/main.ts');
const preloadText = read('src/preload.ts');

const channels = collect(channelsText, /^\s*'([^']+)',\s*$/gm);
const mainHandlers = collect(mainText, /rpcHandle\('([^']+)'/g);
const preloadCalls = collect(preloadText, /rpcInvoke(?:<[^>]*>)?\('([^']+)'/g);
const directInvokes = collect(preloadText, /ipcRenderer\.invoke\('([^']+)'/g);

const errors = [];
const report = (label, set, reference) => {
  const missing = [...reference].filter((channel) => !set.has(channel));
  const extra = [...set].filter((channel) => !reference.has(channel));
  if (missing.length) errors.push(`${label} 缺少: ${missing.join(', ')}`);
  if (extra.length) errors.push(`${label} 多出: ${extra.join(', ')}`);
};

report('main.ts rpcHandle', mainHandlers, channels);
report('preload.ts rpcInvoke', preloadCalls, channels);

if (channels.size === 0) errors.push('ipc-channels.ts 没有解析到任何通道');
if (/ipcMain\.handle\(/.test(mainText)) errors.push('main.ts 仍有直接 ipcMain.handle，应全部走 rpcHandle');
for (const channel of directInvokes) {
  if (channel !== 'rpc:call') errors.push(`preload.ts 绕过 RPC 直接 invoke: ${channel}`);
}

// 每个处理器都必须先做窗口来源校验；漏一个就是权限缺口。
for (const part of mainText.split(/rpcHandle\('/).slice(1)) {
  const channel = part.slice(0, part.indexOf("'"));
  if (!part.includes('assertSender(event')) errors.push(`handler 缺少 assertSender: ${channel}`);
}

if (errors.length) {
  console.error('IPC parity failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`IPC parity ok: ${channels.size} channels, main/preload 一致`);
