/**
 * 批量导入快捷项：把 JSON（或「名称 | 指令」行）解析成 EfficiencyItemInput。
 * 只做纯数据转换，不碰 DOM / IPC，方便单测和小屋、命令行共用。
 */
import {
  isEfficiencyCategory,
  normalizeEfficiencyItemInput,
  type CommandField,
  type CommandFieldKind,
  type EfficiencyCategory,
  type EfficiencyItemInput,
} from './efficiency';

export interface EfficiencyImportFailure {
  index: number;
  name: string;
  message: string;
}

export interface EfficiencyImportOutcome {
  total: number;
  added: number;
  failures: EfficiencyImportFailure[];
}

const NUMERIC_LITERAL = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function coerceFieldKind(raw: unknown, value: string): CommandFieldKind {
  if (raw === 'number' || raw === 'list' || raw === 'toggle' || raw === 'text') return raw;
  return NUMERIC_LITERAL.test(value) ? 'number' : 'text';
}

function coerceField(raw: unknown): CommandField {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('字段必须是对象');
  const source = raw as Record<string, unknown>;
  const name = asTrimmedString(source.name);
  if (!name) throw new Error('字段缺少 name');
  const value = source.value === undefined || source.value === null ? '' : String(source.value);
  const kind = coerceFieldKind(source.kind, value.trim());
  const field: CommandField = { name, kind, value };
  const note = asTrimmedString(source.note);
  if (note) field.note = note;

  if (kind === 'number') {
    field.step = isFiniteNumber(source.step) ? source.step : 1;
    if (isFiniteNumber(source.min)) field.min = source.min;
    if (isFiniteNumber(source.max)) field.max = source.max;
  } else if (kind === 'list') {
    const options = Array.isArray(source.options)
      ? source.options.map((option) => String(option).trim()).filter(Boolean)
      : [];
    field.options = options.length ? options : [value.trim()].filter(Boolean);
    if (!field.options.length) throw new Error(`字段「${name}」的下拉需要至少一个选项`);
  } else if (kind === 'toggle') {
    field.onText = asTrimmedString(source.onText) || 'true';
    field.offText = asTrimmedString(source.offText) || 'false';
    const onNote = asTrimmedString(source.onNote);
    const offNote = asTrimmedString(source.offNote);
    if (onNote) field.onNote = onNote;
    if (offNote) field.offNote = offNote;
  }
  if (Array.isArray(source.conditions)) {
    const conditions = source.conditions
      .map((rawRule) => {
        if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) return undefined;
        const rule = rawRule as Record<string, unknown>;
        const controller = asTrimmedString(rule.field);
        if (!controller) return undefined;
        const value = rule.value === undefined || rule.value === null ? '' : String(rule.value).trim();
        return { field: controller, value };
      })
      .filter((rule): rule is { field: string; value: string } => Boolean(rule));
    if (conditions.length) field.conditions = conditions;
  }
  if (source.conditionMode === 'all' || source.conditionMode === 'any') {
    field.conditionMode = source.conditionMode;
  }
  return field;
}

/** 把一条原始 JSON 补全成可入库的 EfficiencyItemInput；缺 category 时用默认分类。 */
export function coerceEfficiencyImportItem(
  raw: unknown,
  defaultCategory: EfficiencyCategory = 'mc-command',
): EfficiencyItemInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('每条必须是一个对象');
  const source = raw as Record<string, unknown>;
  const name = asTrimmedString(source.name);
  const target = asTrimmedString(source.target);
  if (!name) throw new Error('缺少 name（名称）');
  if (!target) throw new Error('缺少 target（指令原文 / 目标）');
  const rawCategory = source.category;
  // 旧版「本地网页」已并入「文件」，老 JSON 导入时自动迁移。
  const category = rawCategory === 'html' ? 'file' : isEfficiencyCategory(rawCategory) ? rawCategory : defaultCategory;
  const note = asTrimmedString(source.note);
  const input: EfficiencyItemInput = { name, category, target };
  if (note) input.note = note;
  if (typeof source.icon === 'string' && source.icon) input.icon = source.icon;
  if (Array.isArray(source.args)) {
    const args = source.args.map((arg) => String(arg).trim()).filter(Boolean);
    if (args.length) input.args = args;
  }
  if (Array.isArray(source.fields) && source.fields.length) {
    input.fields = source.fields.map(coerceField);
  }
  return normalizeEfficiencyItemInput(input);
}

/**
 * 解析导入内容：
 * 1. JSON 数组、单个对象，或 `{ "items": [...] }`；
 * 2. 纯文本行：`名称 | 指令原文`，可再加 `| 备注`（# 和 // 开头的行会跳过）。
 */
export function parseEfficiencyImportPayload(
  text: string,
  defaultCategory: EfficiencyCategory = 'mc-command',
): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('内容为空：先粘贴 JSON，或每行写「名称 | 指令」');
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      throw new Error(`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      const wrapped = (parsed as Record<string, unknown>).items;
      if (Array.isArray(wrapped)) return wrapped;
      return [parsed];
    }
    throw new Error('JSON 顶层需要是对象或数组');
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'));
  if (!lines.length) throw new Error('内容为空：先粘贴 JSON，或每行写「名称 | 指令」');

  // Excel 复制出来的表格是 Tab 分隔；另存为 CSV 则是逗号。首行像表头就走表格解析。
  const firstLine = lines[0] ?? '';
  if (firstLine.includes('\t') || looksLikeImportHeader(firstLine)) {
    return parseEfficiencyImportTable(trimmed, defaultCategory);
  }

  return lines.map((line, index) => {
    const parts = line.split('|').map((part) => part.trim());
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      throw new Error(`第 ${index + 1} 行缺少「名称 | 指令」：${line}`);
    }
    const item: Record<string, unknown> = {
      name: parts[0],
      target: parts[1],
      category: defaultCategory,
    };
    const note = parts.slice(2).join(' | ').trim();
    if (note) item.note = note;
    return item;
  });
}

function normalizeHeader(value: string): string {
  return value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_\-（）()]/g, '');
}

function looksLikeImportHeader(line: string): boolean {
  const delimiter = line.includes('\t') ? '\t' : ',';
  const cells = (parseDelimitedRows(line, delimiter)[0] ?? []).map(normalizeHeader);
  const hasName = cells.some((cell) => ['名称', '条目', '条目名称', 'name'].includes(cell));
  const hasTarget = cells.some((cell) => ['指令原文', '指令', '命令', 'target'].includes(cell));
  return hasName && hasTarget;
}

/** 最小 CSV/TSV 解析：支持引号、"" 转义和引号内的换行。 */
function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell);
      cell = '';
      if (row.some((part) => part.trim())) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((part) => part.trim())) rows.push(row);
  }
  return rows;
}

function pickColumn(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const at = normalized.indexOf(normalizeHeader(alias));
    if (at >= 0) return at;
  }
  return -1;
}

function cellAt(row: string[], index: number): string {
  return index >= 0 ? (row[index] ?? '').trim() : '';
}

function numberAt(row: string[], index: number): number | undefined {
  const text = cellAt(row, index);
  if (!text) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

function normalizeFieldKind(text: string): string | undefined {
  const value = text.trim().toLowerCase();
  if (!value) return undefined;
  if (['数字', '数值', 'number'].includes(value)) return 'number';
  if (['下拉', '选项', 'list'].includes(value)) return 'list';
  if (['开关', '布尔', 'toggle', 'bool'].includes(value)) return 'toggle';
  if (['文本', '文字', 'text'].includes(value)) return 'text';
  return value;
}

function normalizeConditionMode(text: string): 'all' | 'any' | undefined {
  const value = text.trim().toLowerCase();
  if (!value) return undefined;
  if (['any', '任一', '任一满足', '或', 'or'].includes(value)) return 'any';
  if (['all', '全部', '全部满足', '且', 'and'].includes(value)) return 'all';
  return undefined;
}

/** Excel 里的显示条件：多条用 | 分隔，每条写 `字段=值`。 */
function parseConditionsCell(text: string): Array<{ field: string; value: string }> {
  const raw = text.trim();
  if (!raw) return [];
  return raw.split('|').map((part) => part.trim()).filter(Boolean).map((part) => {
    const at = part.indexOf('=');
    if (at <= 0) throw new Error(`显示条件「${part}」格式不对，应写成 字段=值，多条用 | 分隔`);
    const field = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (!field || !value) throw new Error(`显示条件「${part}」缺少字段名或值`);
    return { field, value };
  });
}

/**
 * Excel 表格导入。一行一个字段；同一条指令的后续行把「名称 / 指令原文」留空即可。
 * 表头也认英文 name / target / kind / value / options；下拉选项用 | 分隔，单项写成 `值 // 备注`。
 */
export function parseEfficiencyImportTable(
  text: string,
  defaultCategory: EfficiencyCategory = 'mc-command',
): unknown[] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = firstLine.includes('\t') ? '\t' : ',';
  const rows = parseDelimitedRows(text, delimiter);
  if (rows.length < 2) throw new Error('表格至少要有表头和一行数据');
  const headers = rows[0] ?? [];
  const cols = {
    name: pickColumn(headers, ['名称', '条目名称', '条目', 'name']),
    target: pickColumn(headers, ['指令原文', '指令', '命令', 'target']),
    note: pickColumn(headers, ['条目备注', '备注', 'note']),
    field: pickColumn(headers, ['字段名', '字段', 'field']),
    kind: pickColumn(headers, ['字段类型', '类型', 'kind']),
    value: pickColumn(headers, ['默认值', '值', 'value']),
    fieldNote: pickColumn(headers, ['字段备注', '字段说明']),
    options: pickColumn(headers, ['下拉选项', '选项', 'options']),
    min: pickColumn(headers, ['最小值', 'min']),
    max: pickColumn(headers, ['最大值', 'max']),
    step: pickColumn(headers, ['步长', 'step']),
    on: pickColumn(headers, ['开值', '开启值', 'onText']),
    off: pickColumn(headers, ['关值', '关闭值', 'offText']),
    onNote: pickColumn(headers, ['开备注', '开启备注', 'onNote']),
    offNote: pickColumn(headers, ['关备注', '关闭备注', 'offNote']),
    conditions: pickColumn(headers, ['显示条件', '条件', 'conditions']),
    conditionMode: pickColumn(headers, ['条件组合', '条件关系', 'conditionMode']),
  };
  if (cols.name < 0 || cols.target < 0) throw new Error('表头缺少「名称」或「指令原文」列');

  interface Group { name: string; target: string; note: string; fields: CommandField[] }
  const groups: Group[] = [];
  let last: Group | undefined;
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    const name = cellAt(row, cols.name) || last?.name || '';
    const target = cellAt(row, cols.target) || last?.target || '';
    if (!name || !target) throw new Error(`第 ${index + 1} 行缺少名称或指令原文`);
    const sameAsLast = last?.name === name && last?.target === target;
    const note = cellAt(row, cols.note) || (sameAsLast ? last?.note ?? '' : '');
    let group = groups.find((entry) => entry.name === name && entry.target === target);
    if (!group) {
      group = { name, target, note, fields: [] };
      groups.push(group);
    } else if (note && !group.note) {
      group.note = note;
    }
    last = group;

    const fieldName = cellAt(row, cols.field);
    if (!fieldName) continue;
    const fieldRaw: Record<string, unknown> = { name: fieldName };
    const value = cellAt(row, cols.value);
    if (value) fieldRaw.value = value;
    const kind = normalizeFieldKind(cellAt(row, cols.kind));
    if (kind) fieldRaw.kind = kind;
    const fieldNote = cellAt(row, cols.fieldNote);
    if (fieldNote) fieldRaw.note = fieldNote;
    const options = cellAt(row, cols.options);
    if (options) fieldRaw.options = options.split('|').map((option) => option.trim()).filter(Boolean);
    const min = numberAt(row, cols.min);
    const max = numberAt(row, cols.max);
    const step = numberAt(row, cols.step);
    if (min !== undefined) fieldRaw.min = min;
    if (max !== undefined) fieldRaw.max = max;
    if (step !== undefined) fieldRaw.step = step;
    const on = cellAt(row, cols.on);
    const off = cellAt(row, cols.off);
    if (on) fieldRaw.onText = on;
    if (off) fieldRaw.offText = off;
    const onNote = cellAt(row, cols.onNote);
    const offNote = cellAt(row, cols.offNote);
    if (onNote) fieldRaw.onNote = onNote;
    if (offNote) fieldRaw.offNote = offNote;
    const conditions = parseConditionsCell(cellAt(row, cols.conditions));
    if (conditions.length) fieldRaw.conditions = conditions;
    const conditionMode = normalizeConditionMode(cellAt(row, cols.conditionMode));
    if (conditionMode) fieldRaw.conditionMode = conditionMode;
    group.fields.push(coerceField(fieldRaw));
  }

  return groups.map((group) => {
    const item: Record<string, unknown> = { name: group.name, target: group.target, category: defaultCategory };
    if (group.note) item.note = group.note;
    if (group.fields.length) item.fields = group.fields;
    return item;
  });
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** 可直接用 Excel 打开的 CSV 模板（保存为 .csv，UTF-8）。 */
export function efficiencyImportTemplateCsv(): string {
  const rows: string[][] = [
    ['名称', '指令原文', '条目备注', '字段名', '类型', '默认值', '字段备注', '下拉选项', '最小值', '最大值', '步长', '开值', '关值', '开备注', '关备注', '显示条件', '条件组合'],
    ['嗜血本能', '/attribute $(目标) ageofmythology:blood_power base set $(数值)', '仅愚者整合包；提高最大生命值', '目标', '下拉', '@s', '施法对象', '@s // 自己|@a // 所有玩家|@p // 最近玩家|@r // 随机玩家', '', '', '', '', '', '', '', '', ''],
    ['嗜血本能', '/attribute $(目标) ageofmythology:blood_power base set $(数值)', '仅愚者整合包；提高最大生命值', '数值', '数字', '', '嗜血本能点数', '', '0', '1000', '1', '', '', '', '', '', ''],
    ['修改nbt', '/ftblibrary nbtedit item', '手持物品时打开 NBT 编辑器', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['游戏规则', '/gamerule $(选项) $(开关)', '', '选项', '下拉', 'keepInventory', '规则名', 'keepInventory // 死亡掉落|doDaylightCycle // 昼夜更替', '', '', '', '', '', '', '', '', ''],
    ['游戏规则', '/gamerule $(选项) $(开关)', '', '开关', '开关', 'true', '', '', '', '', '', 'true', 'false', '开', '关', '', ''],
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** 示例按当前导入分类生成，直接填进对话框，用户照着改。 */
export function efficiencyImportExample(defaultCategory: EfficiencyCategory = 'mc-command'): string {
  if (defaultCategory !== 'mc-command') {
    return JSON.stringify(
      [{ name: '示例网址', target: 'https://example.com', note: '可选备注' }],
      null,
      2,
    );
  }
  return JSON.stringify(
    [
      {
        name: '嗜血本能',
        target: '/attribute $(目标) ageofmythology:blood_power base set $(数值)',
        note: '仅愚者整合包；提高最大生命值',
        fields: [
          {
            name: '目标',
            kind: 'list',
            value: '@s',
            options: ['@s // 自己', '@a // 所有玩家', '@p // 最近玩家', '@r // 随机玩家'],
          },
          { name: '数值', kind: 'number', value: '', note: '嗜血本能点数', step: 1, min: 0, max: 1000 },
        ],
      },
    ],
    null,
    2,
  );
}
