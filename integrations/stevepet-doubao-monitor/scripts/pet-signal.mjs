#!/usr/bin/env node
// StevePet 本地信号 CLI：把一条状态信号写进桌宠的 signals 目录，并把监控通道状态写到 monitor-state.json。
// 不联网、不读聊天内容；桌宠读取 signals 下的 JSON 后会自动删除。
// v2：支持 --agent / --session，供豆包、Claude Code、Codex、WorkBuddy、DeepSeek Harness 等任意 AI Agent 共用。
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI_VERSION = '2.0.0';
const KINDS = new Set(['progress', 'wait-reply', 'need-auth', 'task-done', 'task-failed']);
const ALIASES = new Map([
  ['start', 'progress'],
  ['working', 'progress'],
  ['progress', 'progress'],
  ['ask', 'wait-reply'],
  ['question', 'wait-reply'],
  ['wait', 'wait-reply'],
  ['wait-reply', 'wait-reply'],
  ['auth', 'need-auth'],
  ['confirm', 'need-auth'],
  ['need-auth', 'need-auth'],
  ['done', 'task-done'],
  ['complete', 'task-done'],
  ['task-done', 'task-done'],
  ['fail', 'task-failed'],
  ['failed', 'task-failed'],
  ['task-failed', 'task-failed'],
]);
const COMMANDS = new Set(['enable', 'disable', 'status', 'version']);

export function normalizeAgent(raw) {
  const value = String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return value.slice(0, 24) || 'doubao';
}

export function normalizeSession(raw) {
  return String(raw ?? '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 120);
}

export function defaultSignalDir(env = process.env, platform = process.platform) {
  if (env.STEVE_PET_SIGNAL_DIR) return path.resolve(env.STEVE_PET_SIGNAL_DIR);
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'StevePet', 'signals');
  }
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'StevePet', 'signals');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'StevePet', 'signals');
}

export function defaultMonitorStatePath(env = process.env, platform = process.platform) {
  if (env.STEVE_PET_MONITOR_STATE) return path.resolve(env.STEVE_PET_MONITOR_STATE);
  return path.join(path.dirname(defaultSignalDir(env, platform)), 'monitor-state.json');
}

export function usage() {
  return [
    '用法：stevepet-monitor <ask|auth|done> [--title 任务标题] [--text 说明] [--agent 来源] [--session 会话]',
    '      stevepet-monitor <enable|disable|status>',
    '',
    '关键节点（推荐）：',
    '  ask    需要用户回答问题（wait-reply）',
    '  auth   需要用户点击确认或授权（need-auth）',
    '  done   任务完成（task-done）',
    '',
    '兼容命令：progress（进行中）、fail（任务失败）',
    '管理命令：enable 开启监控 / disable 关闭监控 / status 查看状态 / --version 查看版本',
    '可选参数：--title 任务标题（40 字内）、--text 说明（80 字内）、--percent 0-100',
    '         --agent 来源 Agent（默认环境变量 STEVE_PET_AGENT 或 doubao）',
    '         --session 会话/轮次标识（仅用于区分来源，不读取聊天内容）',
    '         --dir 信号目录、--state 状态文件路径',
    '默认目录：%APPDATA%\\StevePet\\signals（Windows）；状态文件：%APPDATA%\\StevePet\\monitor-state.json',
    '也可用环境变量 STEVE_PET_SIGNAL_DIR / STEVE_PET_MONITOR_STATE 覆盖。',
  ].join('\n');
}

function takeValue(argv, index, flag) {
  const next = argv[index + 1];
  if (next === undefined || next.startsWith('--')) throw new Error(`缺少 ${flag} 的值`);
  return next;
}

export function parseArgs(argv, env = process.env) {
  const options = {
    action: '', kind: '', title: '', text: '', percent: undefined, dir: '', state: '',
    agent: env.STEVE_PET_AGENT || 'doubao', session: env.STEVE_PET_SESSION || '',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--version' || arg === '-v') return { version: true };
    if (arg === '--title') { options.title = takeValue(argv, index, '--title'); index += 1; continue; }
    if (arg === '--text') { options.text = takeValue(argv, index, '--text'); index += 1; continue; }
    if (arg === '--dir') { options.dir = takeValue(argv, index, '--dir'); index += 1; continue; }
    if (arg === '--state') { options.state = takeValue(argv, index, '--state'); index += 1; continue; }
    if (arg === '--agent') { options.agent = takeValue(argv, index, '--agent'); index += 1; continue; }
    if (arg === '--session') { options.session = takeValue(argv, index, '--session'); index += 1; continue; }
    if (arg === '--percent') {
      const raw = takeValue(argv, index, '--percent');
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error('--percent 必须是数字（0-100）');
      options.percent = Math.max(0, Math.min(100, Math.round(value)));
      index += 1;
      continue;
    }
    if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    if (!options.action) { options.action = arg.toLowerCase(); continue; }
    throw new Error(`多余参数：${arg}`);
  }
  options.agent = normalizeAgent(options.agent);
  options.session = normalizeSession(options.session);
  if (!options.action) throw new Error('缺少命令（ask / auth / done / enable / disable / status）');
  if (COMMANDS.has(options.action)) {
    options.kind = options.action;
    return options;
  }
  const kind = ALIASES.get(options.action);
  if (!kind || !KINDS.has(kind)) throw new Error(`未知命令：${options.action}`);
  options.kind = kind;
  options.title = options.title.trim().slice(0, 40);
  options.text = options.text.trim().slice(0, 80);
  return options;
}

export function parseMonitorState(value) {
  if (!value || typeof value !== 'object') return { enabled: false };
  const record = value;
  const state = { enabled: record.enabled === true };
  if (typeof record.updatedAt === 'string' && Number.isFinite(Date.parse(record.updatedAt))) state.updatedAt = record.updatedAt;
  if (typeof record.lastSignalAt === 'string' && Number.isFinite(Date.parse(record.lastSignalAt))) state.lastSignalAt = record.lastSignalAt;
  if (typeof record.lastKind === 'string' && KINDS.has(record.lastKind)) state.lastKind = record.lastKind;
  if (typeof record.taskTitle === 'string' && record.taskTitle.trim()) state.taskTitle = record.taskTitle.trim().slice(0, 40);
  if (typeof record.lastAgent === 'string' && record.lastAgent.trim()) state.lastAgent = normalizeAgent(record.lastAgent);
  return state;
}

export async function readMonitorState(file) {
  try {
    return parseMonitorState(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return { enabled: false };
  }
}

async function writeJsonAtomic(file, payload) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

async function writeMonitorState(file, patch) {
  const current = await readMonitorState(file);
  const next = { ...current, ...patch };
  await writeJsonAtomic(file, next);
  return next;
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  let options;
  try {
    options = parseArgs(argv, env);
  } catch (error) {
    console.error(`错误：${error instanceof Error ? error.message : String(error)}\n\n${usage()}`);
    return 2;
  }
  if (options.help) { console.log(usage()); return 0; }
  if (options.version) { console.log(`stevepet-monitor ${CLI_VERSION}`); return 0; }

  const directory = options.dir ? path.resolve(options.dir) : defaultSignalDir(env);
  const stateFile = options.state ? path.resolve(options.state) : defaultMonitorStatePath(env);

  if (options.kind === 'status') {
    const state = await readMonitorState(stateFile);
    console.log(state.enabled ? 'enabled' : 'disabled');
    if (state.lastAgent) console.log(`lastAgent=${state.lastAgent}`);
    if (state.lastSignalAt) {
      const title = state.taskTitle ? ` · ${state.taskTitle}` : '';
      console.log(`lastSignalAt=${state.lastSignalAt}${state.lastKind ? ` kind=${state.lastKind}` : ''}${title}`);
    }
    return 0;
  }
  if (options.kind === 'enable' || options.kind === 'disable') {
    const enabled = options.kind === 'enable';
    const now = new Date().toISOString();
    await writeMonitorState(stateFile, { enabled, updatedAt: now });
    console.log(enabled ? '桌宠监控已开启' : '桌宠监控已关闭');
    return 0;
  }

  await mkdir(directory, { recursive: true });
  const now = new Date().toISOString();
  const payload = { kind: options.kind, agent: options.agent };
  if (options.session) payload.session = options.session;
  if (options.title) payload.title = options.title;
  if (options.text) payload.text = options.text;
  if (options.percent !== undefined) payload.percent = options.percent;
  payload.sentAt = now;
  const name = `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.json`;
  const target = path.join(directory, name);
  await writeJsonAtomic(target, payload);
  await writeMonitorState(stateFile, {
    enabled: true,
    updatedAt: now,
    lastSignalAt: now,
    lastKind: options.kind,
    lastAgent: options.agent,
    ...(options.title ? { taskTitle: options.title } : {}),
  });
  console.log(`已发送 ${payload.kind}${payload.title ? ` · ${payload.title}` : ''} → ${directory}`);
  return 0;
}

const selfPath = fileURLToPath(import.meta.url);
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
let invokedRealPath = '';
try { invokedRealPath = invokedPath ? realpathSync(invokedPath) : ''; } catch { invokedRealPath = invokedPath; }
const normalizePath = (value) => (process.platform === 'win32' ? value.toLowerCase() : value);
const isMain = Boolean(invokedPath) && (
  normalizePath(selfPath) === normalizePath(invokedPath)
  || normalizePath(selfPath) === normalizePath(invokedRealPath)
);
if (isMain) {
  const code = await run(process.argv.slice(2));
  if (code !== 0) process.exitCode = code;
}