#!/usr/bin/env node
// StevePet 本地信号 CLI：把一条状态信号写进桌宠的 signals 目录，不联网、不读聊天内容。
import { mkdir, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KINDS = new Set(['progress', 'wait-reply', 'need-auth', 'task-done', 'task-failed']);
const ALIASES = new Map([
  ['start', 'progress'],
  ['working', 'progress'],
  ['wait', 'wait-reply'],
  ['auth', 'need-auth'],
  ['done', 'task-done'],
  ['failed', 'task-failed'],
]);

export function defaultSignalDir(env = process.env, platform = process.platform) {
  if (env.STEVE_PET_SIGNAL_DIR) return path.resolve(env.STEVE_PET_SIGNAL_DIR);
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'StevePet', 'signals');
  }
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'StevePet', 'signals');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'StevePet', 'signals');
}

export function usage() {
  return [
    '用法：node pet-signal.mjs <类型> [--title 任务标题] [--text 说明] [--percent 0-100] [--dir 信号目录]',
    '',
    '类型：progress（开始/进度）、wait-reply（等待回复）、need-auth（等待授权）、task-done（完成）、task-failed（失败）',
    '别名：start/working → progress，wait → wait-reply，auth → need-auth，done → task-done，failed → task-failed',
    '--dir 默认 %APPDATA%\\StevePet\\signals（Windows）；也可用环境变量 STEVE_PET_SIGNAL_DIR 覆盖。',
  ].join('\n');
}

function takeValue(argv, index, flag) {
  const next = argv[index + 1];
  if (next === undefined || next.startsWith('--')) throw new Error(`缺少 ${flag} 的值`);
  return next;
}

export function parseArgs(argv) {
  const options = { kind: '', title: '', text: '', percent: undefined, dir: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--title') { options.title = takeValue(argv, index, '--title'); index += 1; continue; }
    if (arg === '--text') { options.text = takeValue(argv, index, '--text'); index += 1; continue; }
    if (arg === '--dir') { options.dir = takeValue(argv, index, '--dir'); index += 1; continue; }
    if (arg === '--percent') {
      const raw = takeValue(argv, index, '--percent');
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error('--percent 必须是数字（0-100）');
      options.percent = Math.max(0, Math.min(100, Math.round(value)));
      index += 1;
      continue;
    }
    if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    if (!options.kind) { options.kind = arg; continue; }
    throw new Error(`多余参数：${arg}`);
  }
  if (!options.kind) throw new Error('缺少信号类型');
  const kind = ALIASES.get(options.kind) || options.kind;
  if (!KINDS.has(kind)) throw new Error(`未知信号类型：${options.kind}`);
  options.kind = kind;
  options.title = options.title.trim().slice(0, 40);
  options.text = options.text.trim().slice(0, 80);
  return options;
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`错误：${error instanceof Error ? error.message : String(error)}\n\n${usage()}`);
    return 2;
  }
  if (options.help) { console.log(usage()); return 0; }
  const directory = options.dir ? path.resolve(options.dir) : defaultSignalDir(env);
  await mkdir(directory, { recursive: true });
  const payload = { kind: options.kind };
  if (options.title) payload.title = options.title;
  if (options.text) payload.text = options.text;
  if (options.percent !== undefined) payload.percent = options.percent;
  payload.sentAt = new Date().toISOString();
  const name = `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.json`;
  const target = path.join(directory, name);
  const temp = `${target}.tmp`;
  await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await rename(temp, target);
  console.log(`已发送 ${payload.kind}${payload.title ? ` · ${payload.title}` : ''} → ${directory}`);
  return 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const code = await run(process.argv.slice(2));
  if (code !== 0) process.exitCode = code;
}