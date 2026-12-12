/**
 * 给 Agent 用的批量收编入口：把 Excel/CSV/JSON 里的 MC 指令写进桌宠指令库。
 *
 * 用法：
 *   npx tsx tools/import-efficiency.ts --file 指令.csv
 *   npx tsx tools/import-efficiency.ts --file 指令.csv --dry-run
 *   npx tsx tools/import-efficiency.ts --file 指令.csv --user-data "C:\Users\me\AppData\Roaming\StevePet"
 *
 * 写库前请先退出桌宠，写完再启动，避免运行实例用内存里的旧列表覆盖。
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertEfficiencyItemInput, type EfficiencyItemInput } from '../src/shared/efficiency';
import { coerceEfficiencyImportItem, parseEfficiencyImportPayload } from '../src/shared/efficiency-import';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

const file = option('--file');
if (!file) {
  console.error('用法: npx tsx tools/import-efficiency.ts --file <csv|tsv|json|txt> [--user-data <目录>] [--dry-run]');
  process.exit(1);
}

const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const entries = parseEfficiencyImportPayload(text, 'mc-command');
const userData = option('--user-data') ?? path.join(process.env.APPDATA ?? '', 'StevePet');
const itemsPath = path.join(userData, 'efficiency', 'items.json');
const items = JSON.parse(fs.readFileSync(itemsPath, 'utf8')) as Array<Record<string, unknown>>;

const now = new Date().toISOString();
const imported: Array<EfficiencyItemInput & Record<string, unknown>> = [];
for (const entry of entries) {
  const input = coerceEfficiencyImportItem(entry, 'mc-command');
  assertEfficiencyItemInput(input);
  imported.push({ ...input, id: randomUUID(), createdAt: now, updatedAt: now, useCount: 0 });
}

if (args.includes('--dry-run')) {
  console.log(JSON.stringify(imported, null, 2));
  process.exit(0);
}

const stamp = now.replace(/[:.]/g, '-');
fs.copyFileSync(itemsPath, path.join(path.dirname(itemsPath), `items.json.bak-${stamp}`));
items.push(...imported);
const tmp = `${itemsPath}.tmp`;
fs.writeFileSync(tmp, `${JSON.stringify(items, null, 2)}\n`, 'utf8');
fs.renameSync(tmp, itemsPath);
console.log(`imported ${imported.length} item(s) -> ${itemsPath}`);
console.log('如果桌宠正在运行：先退出再重新打开，否则内存里的旧列表会覆盖这次写入。');
