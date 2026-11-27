#!/usr/bin/env node
/**
 * 往史蒂夫的信号箱里丢一条提醒。
 *
 * 用法：
 *   node tools-local/push-signal.cjs task-done   "原版材质和 3D 模型都换好了"
 *   node tools-local/push-signal.cjs progress    "正在打包安装包" 76
 *   node tools-local/push-signal.cjs wait-reply  "方案改好了，等你确认"
 *   node tools-local/push-signal.cjs need-auth   "需要你同意写入 D 盘目录"
 *
 * 信号只会弹一次，提醒窗会一直留在桌面上，必须点「收到」才关闭。
 * 桌宠没开也没关系：JSON 会留在 signals 目录，下次启动时被读到。
 */
const fs = require('node:fs');
const path = require('node:path');

const KINDS = ['task-done', 'progress', 'wait-reply', 'need-auth'];
const kind = process.argv[2];
const text = process.argv[3] || '';
const percentArg = process.argv[4];

if (!KINDS.includes(kind)) {
  console.error(`用法: node tools-local/push-signal.cjs <${KINDS.join('|')}> [文字] [进度 0-100]`);
  process.exit(2);
}

const appData = process.env.APPDATA;
if (!appData) {
  console.error('找不到 APPDATA，无法定位史蒂夫的信号目录。');
  process.exit(2);
}

const directory = path.join(appData, 'StevePet', 'signals');
fs.mkdirSync(directory, { recursive: true });

const payload = { kind };
if (text.trim()) payload.text = text.trim().slice(0, 80);
if (percentArg !== undefined && percentArg !== '') {
  const percent = Number(percentArg);
  if (Number.isFinite(percent)) payload.percent = Math.max(0, Math.min(100, Math.round(percent)));
}

const stamp = `${Date.now()}-${process.pid}-${Math.random().toString(16).slice(2, 8)}`;
const file = path.join(directory, `${stamp}.json`);
fs.writeFileSync(file, `${JSON.stringify(payload)}\n`, 'utf8');
console.log(`已发送 ${kind} 信号: ${file}`);
