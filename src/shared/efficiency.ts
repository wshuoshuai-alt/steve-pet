/** 效率中心共享契约：主进程、preload、小屋和效率坞共用。 */
import { ORB_LAYOUT_PRESET, petStageCenter } from './orb-layout';

export type EfficiencyCategory = 'launch' | 'file' | 'folder' | 'web' | 'mc-command' | 'mc-dir';

/** 效率功能和悬浮球共用的动作 id。 */
export const EFFICIENCY_ACTIONS = [
  'safe-boost', 'system-boost', 'search', 'screenshot', 'ocr', 'color', 'clipboard', 'dashboard',
] as const;
export type EfficiencyAction = typeof EFFICIENCY_ACTIONS[number];

export const EFFICIENCY_ACTION_LABELS: Record<EfficiencyAction, string> = {
  'safe-boost': '安全加速',
  'system-boost': '系统加速',
  search: '搜索',
  screenshot: '截图',
  ocr: 'OCR 识字',
  color: '屏幕取色',
  clipboard: '剪贴板',
  dashboard: '史蒂夫小屋',
};

export const DEFAULT_ORB_FUNCTIONS: readonly EfficiencyAction[] = ['safe-boost', 'search', 'screenshot'];

/**
 * 取色和识字只对“当前这张截图”有意义，所以只存在于截图窗口里
 * （工具栏的取色工具、结果栏的 OCR 按钮），不再作为悬浮球/快捷键的独立功能。
 * 这里保留动作本身是为了兼容旧的设置文件和内部调用，但不再对外暴露。
 */
export const SCREENSHOT_ONLY_ACTIONS: readonly EfficiencyAction[] = ['ocr', 'color'];
/** 可以挂到悬浮球和快捷键上的动作。 */
export const ORB_ACTIONS: readonly EfficiencyAction[] = EFFICIENCY_ACTIONS
  .filter((action) => !SCREENSHOT_ONLY_ACTIONS.includes(action));

export type EfficiencyHotkeys = Partial<Record<EfficiencyAction, string>>;

export type EfficiencyPaletteView = 'results' | 'boost' | 'clipboard';

export interface OrbBall {
  action: EfficiencyAction;
  /** 屏幕坐标（DIP）。 */
  x: number;
  y: number;
  size: number;
}

export interface OrbRenderState {
  enabled: boolean;
  /** 球层当前是否真正露出来；隐藏时渲染层清掉入场动画，下次浮出重新播。 */
  visible?: boolean;
  /** 入场动画起点：史蒂夫头部中心（球层窗口坐标）。球从脑后向各自位置飞出。 */
  origin?: { x: number; y: number };
  balls: Array<OrbBall & { label: string; hint: string }>;
  hovered: EfficiencyAction | null;
  cpuLoad: number;
  memPercent: number;
}

export const EFFICIENCY_CATEGORIES: readonly EfficiencyCategory[] = [
  'launch', 'file', 'folder', 'web', 'mc-command', 'mc-dir',
];

export const EFFICIENCY_CATEGORY_LABELS: Record<EfficiencyCategory, string> = {
  launch: '快捷启动',
  file: '文件',
  folder: '文件夹',
  web: '快捷网址',
  'mc-command': '快捷复制',
  'mc-dir': 'MC 目录',
};

/** 读取旧数据时把已合并的本地网页类型迁移到文件分类。 */
export function migrateEfficiencyCategory(value: unknown): unknown {
  return value === 'html' ? 'file' : value;
}

export const MAX_EFFICIENCY_ICON_LENGTH = 180_000;
const EFFICIENCY_ICON_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** 自定义图标：允许 1 个表情/短符号（≤16 个 UTF-16 单元）或压缩后的图片 data URL。 */
export function normalizeEfficiencyIcon(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean ? clean : undefined;
}

export function efficiencyIconProblem(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') return '自定义图标格式无效';
  const clean = value.trim();
  if (!clean) return null;
  if (clean.startsWith('data:')) {
    if (clean.length > MAX_EFFICIENCY_ICON_LENGTH || !EFFICIENCY_ICON_IMAGE.test(clean)) {
      return '自定义图片图标无效或超过大小限制（请用 PNG/JPG/WEBP，压缩到 100KB 内）';
    }
    return null;
  }
  if (clean.length > 16 || /[\r\n\t\u0000-\u001f]/.test(clean)) {
    return '自定义图标请填 1 个表情/短符号，或选择本地图片';
  }
  return null;
}

/** MC 指令模板里可编辑字段的种类：数字（带范围/步长）、下拉、开关、文本。 */
export type CommandFieldKind = 'number' | 'list' | 'toggle' | 'text';

/** 一个显示条件：当 field 字段的值等于 value 时成立。 */
export interface CommandFieldCondition {
  field: string;
  value: string;
}

export type CommandConditionMode = 'all' | 'any';

/**
 * 指令模板里的一个可编辑字段，正文里写作 $(字段名)。
 * 下拉选项和开关词都可以带备注，写成 `值 // 备注`；备注只给人看，填进指令的永远只有值。
 * 每种字段本身也可以写一句 note（字段备注），同样只给人看。
 */
export interface CommandField {
  name: string;
  kind: CommandFieldKind;
  /** 默认值，同时也是这次要复制的值。 */
  value: string;
  /** 字段备注：说明这个字段是干什么的，只给人看，不填进指令。 */
  note?: string;
  step?: number;
  min?: number;
  max?: number;
  /** kind='list'：可选值，value 必须落在其中；每项可写成 `值 // 备注`。 */
  options?: string[];
  /** kind='toggle'：填进指令的两个词。 */
  onText?: string;
  offText?: string;
  /** kind='toggle'：两个词各自的一句备注，只给人看。 */
  onNote?: string;
  offNote?: string;
  /** 显示条件：满足后才显示并参与复制；不填表示始终显示。 */
  conditions?: CommandFieldCondition[];
  /** 多条条件之间的关系：all=全部满足，any=任一满足；默认 all。 */
  conditionMode?: CommandConditionMode;
}

/** 下拉选项/开关词拆开后的一对：值 + 备注。 */
export interface CommandOptionPart {
  value: string;
  note: string;
}

const COMMAND_NOTE_SEPARATORS = [' // ', '//', ' # ', '#'];

/** 把 `值 // 备注` 拆成两段；没有分隔符时备注为空。 */
export function splitCommandOption(raw: string): CommandOptionPart {
  const text = raw.trim();
  for (const separator of COMMAND_NOTE_SEPARATORS) {
    const at = text.indexOf(separator);
    if (at < 0) continue;
    return { value: text.slice(0, at).trim(), note: text.slice(at + separator.length).trim() };
  }
  return { value: text, note: '' };
}

/** 值与备注合成存盘用的字符串；没有备注就只存值。 */
export function joinCommandOption(value: string, note?: string): string {
  const cleanValue = value.trim();
  const cleanNote = (note ?? '').trim();
  return cleanNote ? `${cleanValue} // ${cleanNote}` : cleanValue;
}

/** 下拉选项里的纯值（按选项顺序）。 */
export function commandOptionValues(options?: string[]): string[] {
  return (options ?? []).map((option) => splitCommandOption(option).value).filter(Boolean);
}

export interface EfficiencyItemInput {
  name: string;
  category: EfficiencyCategory;
  target: string;
  args?: string[];
  note?: string;
  /** 可选自定义图标：单个表情/短符号，或压缩后的图片 data URL；未设置时用分类默认图标。 */
  icon?: string;
  /** 只有 MC 指令用：指令里 $(字段名) 的定义，顺序与占位出现顺序一致。 */
  fields?: CommandField[];
}

export interface EfficiencyItem extends EfficiencyItemInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  useCount: number;
}

export interface MinecraftDirectory {
  id: string;
  name: string;
  path: string;
  kind: 'game' | 'launcher';
}

export interface ClipboardEntry {
  id: string;
  text: string;
  kind: 'clip' | 'snippet';
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
}

export interface EfficiencyState {
  items: EfficiencyItem[];
  clipboard: ClipboardEntry[];
  minecraftDirs: MinecraftDirectory[];
}

export type BuiltinTool = 'boost' | 'capture' | 'ocr' | 'color' | 'dashboard' | 'clipboard';

export interface EfficiencySearchResult {
  id: string;
  /** 有 itemId 表示来自用户录入的快捷项，否则是内置工具。 */
  itemId?: string;
  builtin?: BuiltinTool;
  /** 设置分组结果：点击后打开小屋并定位到该分组。 */
  settingsGroup?: string;
  name: string;
  category: EfficiencyCategory | 'tool' | 'settings';
  categoryLabel: string;
  icon?: string;
  detail: string;
  keywords: string;
  lastUsedAt?: string;
  useCount: number;
}

export interface SystemSnapshot {
  cpuLoad: number;
  cpuCores: number;
  memUsed: number;
  memTotal: number;
  memPercent: number;
  uptimeSeconds: number;
  sampledAt: string;
}

export interface HeavyProcess {
  pid: number;
  name: string;
  cpuPercent: number;
  memBytes: number;
  critical: boolean;
}

export interface BoostResult {
  mode: 'safe' | 'system';
  message: string;
  freedBytes: number;
  trimmedCount: number;
  killedCount: number;
}

export interface CaptureOverlay {
  /** 单独抓到的宠物/世界层 PNG（保留透明背景）；仅在拿不到原始像素时使用。 */
  dataUrl?: string;
  /** 原始像素（BGRA，预乘 alpha），优先于 dataUrl。 */
  bitmap?: Uint8Array;
  width: number;
  height: number;
  /** 这一层在屏幕上的 DIP 矩形，截图页按 displayBounds 换算后叠回底图。 */
  bounds: { x: number; y: number; width: number; height: number };
}

/** 截图页用来做窗口吸附的矩形，坐标是屏幕 DIP。 */
export interface CaptureWindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 进程可执行文件名，仅用于角标提示。 */
  process?: string;
}

export interface CapturePayload {
  mode: 'screenshot' | 'color';
  /** PNG / dataUrl 兜底。 */
  dataUrl?: string;
  /** BMP 原始字节：截图页解码成 <img>，省掉 PNG 压缩与 base64。 */
  bitmap?: Uint8Array;
  width: number;
  height: number;
  scaleFactor: number;
  displayBounds: { x: number; y: number; width: number; height: number };
  /** 应用内截图合成层：世界层在下，史蒂夫层在上。 */
  overlays?: CaptureOverlay[];
  /** 当前屏幕上的可见窗口（z 序从上到下），用于单击选窗。 */
  windows?: CaptureWindowRect[];
  /** 当前模式下截图窗内可用的子功能；缺省视为全部可用。 */
  features?: { ocr: boolean; colorPick: boolean };
}

export type CaptureFinish =
  | { mode: 'copy'; dataUrl: string }
  // 识字不再走“截完直接写剪贴板”：截图窗拿到文本后先弹面板给人校对，再决定要不要复制。
  | { mode: 'color'; hex: string; dataUrl?: string };

export interface OcrResult {
  ok: boolean;
  text: string;
  message: string;
}

export interface EfficiencyDockState {
  mode: 'bar' | 'avatar';
  x?: number;
  y?: number;
  visible: boolean;
}

export interface EfficiencyRunResult {
  ok: boolean;
  message: string;
}

export interface EfficiencyPickResult {
  ok: boolean;
  item?: EfficiencyItem;
  message: string;
}

export interface CaptureStartResult {
  ok: boolean;
  message: string;
}

const CATEGORY_SET: ReadonlySet<string> = new Set(EFFICIENCY_CATEGORIES);

const COMMAND_FIELD_TOKEN = /\$\(([^()\s]{1,24})\)/g;
const COMMAND_FIELD_NAME = /^[\w\u4e00-\u9fff.-]{1,24}$/;
const COMMAND_NUMBER_LITERAL = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
/** 独立数字：前面不能紧贴标识符/中文/路径符号，后面不能接字母或属性访问。 */
const COMMAND_NUMBER_TOKEN = /(?<![\w\u4e00-\u9fff.:$-])-?(?:\d+(?:\.\d+)?|\.\d+)(?![\w.:\u4e00-\u9fff])/g;

/** 字段名能否直接当占位用。 */
export function isValidCommandFieldName(name: string): boolean {
  return COMMAND_FIELD_NAME.test(name);
}

/** 按出现顺序取出指令里用到的字段名（去重）。 */
export function parseCommandFieldNames(target: string): string[] {
  const names: string[] = [];
  for (const match of target.matchAll(COMMAND_FIELD_TOKEN)) {
    const name = match[1];
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export interface RenderCommandOptions {
  /** 条件不满足而未显示的字段：复制结果里不拼入这些占位。 */
  hiddenFields?: Iterable<string>;
}

/** 把 $(字段) 换成给定值；没给值的字段保留占位原样；hiddenFields 里的占位直接删掉并清理多余空格。 */
export function renderCommandText(target: string, values?: Record<string, string>, options?: RenderCommandOptions): string {
  const hidden = new Set(options?.hiddenFields ?? []);
  if (!values && !hidden.size) return target;
  let out = '';
  let cursor = 0;
  for (const match of target.matchAll(COMMAND_FIELD_TOKEN)) {
    const index = match.index ?? 0;
    const name = match[1] ?? '';
    const whole = match[0];
    out += target.slice(cursor, index);
    const end = index + whole.length;
    if (hidden.has(name)) {
      const next = target[end];
      if (out.endsWith(' ') && (next === ' ' || next === undefined)) {
        out = out.slice(0, -1);
      } else if (out === '' && next === ' ') {
        cursor = end + 1;
        continue;
      }
      cursor = end;
      continue;
    }
    if (values && values[name] !== undefined) out += values[name];
    else out += whole;
    cursor = end;
  }
  out += target.slice(cursor);
  return out;
}

export function commandFieldValues(fields?: CommandField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields ?? []) values[field.name] = field.value;
  return values;
}

/** 控制字段的候选值（下拉选项或开关两个词），带备注供编辑界面展示。 */
export function commandConditionChoices(field: CommandField): CommandOptionPart[] {
  if (field.kind === 'list') {
    return (field.options ?? []).map((option) => splitCommandOption(option)).filter((part) => part.value);
  }
  if (field.kind === 'toggle') {
    const off = field.offText?.trim() || 'false';
    const on = field.onText?.trim() || 'true';
    return [
      { value: off, note: field.offNote?.trim() ?? '' },
      { value: on, note: field.onNote?.trim() ?? '' },
    ];
  }
  return [];
}

/** 判断一条显示条件是否成立：数字按数值比较，其余按文本比较。 */
export function commandConditionMatches(rule: CommandFieldCondition, source: CommandField, actualValue: string): boolean {
  const expected = rule.value.trim();
  const actual = actualValue.trim();
  if (source.kind === 'number') {
    if (COMMAND_NUMBER_LITERAL.test(expected) && COMMAND_NUMBER_LITERAL.test(actual)) {
      return Number(actual) === Number(expected);
    }
    return actual === expected;
  }
  return actual === expected;
}

/**
 * 算出每个字段当前是否显示。
 * 控制字段自身不显示时，依赖它的条件一律视为不成立；循环依赖按不显示兜底（保存时会被校验拦住）。
 */
export function commandFieldVisibility(fields: CommandField[], values?: Record<string, string>): Record<string, boolean> {
  const byName = new Map(fields.map((field) => [field.name, field]));
  const valueOf = (name: string): string => {
    if (values && values[name] !== undefined) return values[name] ?? '';
    return byName.get(name)?.value ?? '';
  };
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const resolve = (name: string): boolean => {
    const cached = memo.get(name);
    if (cached !== undefined) return cached;
    const field = byName.get(name);
    if (!field) return false;
    // 循环引用时先按隐藏处理，避免无限递归；真正的坏数据保存时会被校验拦下。
    if (visiting.has(name)) return false;
    visiting.add(name);
    let visible = true;
    const rules = Array.isArray(field.conditions)
      ? field.conditions.filter((rule) => rule && typeof rule.field === 'string' && rule.field !== name && typeof rule.value === 'string')
      : [];
    if (rules.length) {
      const evaluate = (rule: CommandFieldCondition): boolean => {
        const source = byName.get(rule.field);
        if (!source) return false;
        if (!resolve(rule.field)) return false;
        return commandConditionMatches(rule, source, valueOf(rule.field));
      };
      visible = field.conditionMode === 'any' ? rules.some(evaluate) : rules.every(evaluate);
    }
    visiting.delete(name);
    memo.set(name, visible);
    return visible;
  };
  const result: Record<string, boolean> = {};
  for (const field of fields) result[field.name] = resolve(field.name);
  return result;
}

/** 当前可见（满足显示条件）的字段。 */
export function visibleCommandFields(fields: CommandField[], values?: Record<string, string>): CommandField[] {
  const visibility = commandFieldVisibility(fields, values);
  return fields.filter((field) => visibility[field.name]);
}

/** 按当前字段值渲染整条指令：条件不满足的字段不参与复制，占位从结果里去掉。 */
export function renderCommandWithFields(target: string, fields?: CommandField[], values?: Record<string, string>): string {
  const effective = (fields ?? []).map((field) => (
    values && values[field.name] !== undefined ? { ...field, value: values[field.name] ?? '' } : field
  ));
  const visibility = commandFieldVisibility(effective);
  const visibleValues: Record<string, string> = {};
  const hiddenFields: string[] = [];
  for (const field of effective) {
    if (visibility[field.name]) visibleValues[field.name] = field.value;
    else hiddenFields.push(field.name);
  }
  return renderCommandText(target, visibleValues, { hiddenFields });
}

/** 按指令里的占位顺序整理字段；缺定义的补一条，指令里已经不存在的字段丢掉。 */
export function commandFieldsForTarget(target: string, fields?: CommandField[]): CommandField[] {
  const names = parseCommandFieldNames(target);
  if (!names.length) return [];
  const nameSet = new Set(names);
  const byName = new Map((fields ?? []).map((field) => [field.name, field]));
  return names.map((name) => {
    const field = byName.get(name);
    const value = field?.value ?? '';
    const kind: CommandFieldKind = field
      ? field.kind
      : (COMMAND_NUMBER_LITERAL.test(value.trim()) ? 'number' : 'text');
    const base: CommandField = { name, kind, value };
    if (field?.note?.trim()) base.note = field.note.trim();
    if (kind === 'number') {
      base.step = field?.step ?? 1;
      if (typeof field?.min === 'number') base.min = field.min;
      if (typeof field?.max === 'number') base.max = field.max;
    } else if (kind === 'list') {
      const options = (field?.options ?? []).map((option) => option.trim()).filter(Boolean);
      base.options = options.length ? options : [value.trim()].filter(Boolean);
      // 值不落在选项里就归到第一项：存进去永远能用，不会一保存就报错。
      if (!commandOptionValues(base.options).includes(value)) base.value = commandOptionValues(base.options)[0] ?? '';
    } else if (kind === 'toggle') {
      base.onText = field?.onText?.trim() || 'true';
      base.offText = field?.offText?.trim() || 'false';
      if (field?.onNote?.trim()) base.onNote = field.onNote.trim();
      if (field?.offNote?.trim()) base.offNote = field.offNote.trim();
      if (base.value !== base.onText && base.value !== base.offText) base.value = base.onText;
    }
    const conditions = Array.isArray(field?.conditions)
      ? field.conditions
        .filter((rule) => rule && typeof rule.field === 'string' && rule.field !== name && nameSet.has(rule.field) && typeof rule.value === 'string')
        .map((rule) => ({ field: rule.field, value: rule.value.trim() }))
      : [];
    if (conditions.length) {
      base.conditions = conditions;
      if (conditions.length > 1) base.conditionMode = field?.conditionMode === 'any' ? 'any' : 'all';
    }
    return base;
  });
}

/** 单个字段能不能直接用：返回问题描述，没问题返回 undefined。 */
export function commandFieldIssue(field: CommandField): string | undefined {
  const value = field.value.trim();
  if (field.kind === 'number') {
    if (value === '') return '还空着';
    if (!COMMAND_NUMBER_LITERAL.test(value)) return '不是数字';
    const numeric = Number(value);
    if (typeof field.min === 'number' && numeric < field.min) return `不能小于 ${field.min}`;
    if (typeof field.max === 'number' && numeric > field.max) return `不能大于 ${field.max}`;
    return undefined;
  }
  if (field.kind === 'list') {
    if (value === '') return '还空着';
    return commandOptionValues(field.options).includes(value) ? undefined : '不在下拉选项里';
  }
  if (field.kind === 'toggle') {
    const on = field.onText?.trim() || 'true';
    const off = field.offText?.trim() || 'false';
    return value === on || value === off ? undefined : '开关值不对';
  }
  return value === '' ? '还空着' : undefined;
}

/** 复制前的整体检查：只检查当前满足显示条件的字段，隐藏字段不拦复制。 */
export function commandFieldIssues(fields?: CommandField[], values?: Record<string, string>): { name: string; problem: string }[] {
  const effective = (fields ?? []).map((field) => (
    values && values[field.name] !== undefined ? { ...field, value: values[field.name] ?? '' } : field
  ));
  const visibility = commandFieldVisibility(effective);
  const issues: { name: string; problem: string }[] = [];
  for (const field of effective) {
    if (!visibility[field.name]) continue;
    const problem = commandFieldIssue(field);
    if (problem) issues.push({ name: field.name, problem });
  }
  return issues;
}

/** 把指令里的独立数字批量换成字段，原数字留作默认值；已在 $(占位) 里的内容不动。 */
export function expandCommandNumbers(target: string): { target: string; fields: CommandField[] } {
  const used = new Set(parseCommandFieldNames(target));
  const created: CommandField[] = [];
  let index = 0;
  const nextName = (): string => {
    let name: string;
    do {
      name = index === 0 ? '数量' : `数量${index + 1}`;
      index += 1;
    } while (used.has(name));
    used.add(name);
    return name;
  };
  // 按占位符切开，只处理非占位的纯文本段，避免把 $(数量2) 里的 2 又拆成字段。
  const pieces = target.split(/(\$\([^()\s]{1,24}\))/g);
  const nextTarget = pieces
    .map((piece, position) => {
      if (position % 2 === 1) return piece;
      return piece.replace(COMMAND_NUMBER_TOKEN, (literal: string) => {
        const name = nextName();
        created.push({ name, kind: 'number', value: literal, step: 1 });
        return `$(${name})`;
      });
    })
    .join('');
  return { target: nextTarget, fields: created };
}

export function isEfficiencyCategory(value: unknown): value is EfficiencyCategory {
  return typeof value === 'string' && CATEGORY_SET.has(value);
}

export function assertEfficiencyItemInput(value: unknown): asserts value is EfficiencyItemInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid efficiency item');
  const obj = value as Record<string, unknown>;
  const name = obj.name;
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 40) {
    throw new TypeError('快捷项名称需要 1–40 个字符');
  }
  if (!isEfficiencyCategory(obj.category)) throw new TypeError('Invalid efficiency category');
  const target = obj.target;
  if (typeof target !== 'string' || target.trim().length < 1 || target.length > 4096) {
    throw new TypeError('快捷项目标为空或过长');
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(target)) throw new TypeError('快捷项目标包含非法控制字符');
  if (obj.args !== undefined) {
    if (!Array.isArray(obj.args) || obj.args.length > 20) throw new TypeError('启动参数最多 20 个');
    for (const arg of obj.args) {
      if (typeof arg !== 'string' || arg.length > 200) throw new TypeError('启动参数过长');
    }
  }
  if (obj.note !== undefined && (typeof obj.note !== 'string' || obj.note.length > 200)) {
    throw new TypeError('备注不能超过 200 个字符');
  }
  const iconProblem = efficiencyIconProblem(obj.icon);
  if (iconProblem) throw new TypeError(iconProblem);
  if (obj.fields !== undefined) {
    if (!Array.isArray(obj.fields) || obj.fields.length > 24) throw new TypeError('可编辑字段最多 24 个');
    const names = new Set<string>();
    const rawFields: Record<string, unknown>[] = [];
    for (const raw of obj.fields) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('可编辑字段格式无效');
      const field = raw as Record<string, unknown>;
      const fieldName = field.name;
      if (typeof fieldName !== 'string' || !COMMAND_FIELD_NAME.test(fieldName)) {
        throw new TypeError('字段名只能包含中英文、数字、下划线、点和横线（1–24 个字符）');
      }
      if (names.has(fieldName)) throw new TypeError(`字段名「${fieldName}」重复了`);
      names.add(fieldName);
      rawFields.push(field);
      if (field.kind !== 'number' && field.kind !== 'text' && field.kind !== 'list' && field.kind !== 'toggle') {
        throw new TypeError('字段类型只能是数字、下拉、开关或文本');
      }
      if (typeof field.value !== 'string' || field.value.length > 200) throw new TypeError('字段默认值不能超过 200 个字符');
      if (field.note !== undefined) {
        if (typeof field.note !== 'string' || field.note.length > 40) {
          throw new TypeError(`字段「${fieldName}」的备注不能超过 40 个字符`);
        }
      }
      for (const key of ['step', 'min', 'max'] as const) {
        const number = field[key];
        if (number === undefined) continue;
        if (typeof number !== 'number' || !Number.isFinite(number)) throw new TypeError('字段步长或范围必须是数字');
      }
      if (typeof field.min === 'number' && typeof field.max === 'number' && field.min > field.max) {
        throw new TypeError(`字段「${fieldName}」的最小值大于最大值`);
      }
      if (field.kind === 'list') {
        if (!Array.isArray(field.options) || field.options.length < 1 || field.options.length > 64) {
          throw new TypeError(`字段「${fieldName}」的下拉选项需要 1–64 个`);
        }
        const seen = new Set<string>();
        for (const option of field.options) {
          if (typeof option !== 'string' || option.trim().length < 1 || option.length > 96) {
            throw new TypeError(`字段「${fieldName}」的下拉选项需要 1–96 个字符（含备注）`);
          }
          const part = splitCommandOption(option);
          if (!part.value || part.value.length > 64) {
            throw new TypeError(`字段「${fieldName}」的下拉值需要 1–64 个字符`);
          }
          if (part.note.length > 40) throw new TypeError(`字段「${fieldName}」的选项备注不能超过 40 个字符`);
          if (seen.has(part.value)) throw new TypeError(`字段「${fieldName}」的下拉值「${part.value}」重复了`);
          seen.add(part.value);
        }
      }
      if (field.kind === 'toggle') {
        for (const key of ['onText', 'offText'] as const) {
          const text = field[key];
          if (typeof text !== 'string' || text.trim().length < 1 || text.length > 24) {
            throw new TypeError(`字段「${fieldName}」的开关词需要 1–24 个字符`);
          }
        }
        if (String(field.onText).trim() === String(field.offText).trim()) {
          throw new TypeError(`字段「${fieldName}」开关的两边用了同一个词`);
        }
        for (const key of ['onNote', 'offNote'] as const) {
          const note = field[key];
          if (note === undefined) continue;
          if (typeof note !== 'string' || note.length > 40) {
            throw new TypeError(`字段「${fieldName}」的开关备注不能超过 40 个字符`);
          }
        }
      }
    }

    const fieldByName = new Map(rawFields.map((field) => [String(field.name), field]));
    const edges = new Map<string, string[]>();
    for (const field of rawFields) {
      const fieldName = String(field.name);
      if (field.conditionMode !== undefined && field.conditionMode !== 'all' && field.conditionMode !== 'any') {
        throw new TypeError(`字段「${fieldName}」的条件组合方式无效`);
      }
      if (field.conditions === undefined) continue;
      if (!Array.isArray(field.conditions) || field.conditions.length > 8) {
        throw new TypeError(`字段「${fieldName}」的显示条件最多 8 条`);
      }
      const sources: string[] = [];
      for (const rule of field.conditions) {
        if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
          throw new TypeError(`字段「${fieldName}」的显示条件格式无效`);
        }
        const condition = rule as Record<string, unknown>;
        if (typeof condition.field !== 'string' || !fieldByName.has(condition.field)) {
          throw new TypeError(`字段「${fieldName}」的显示条件引用了不存在的字段`);
        }
        if (condition.field === fieldName) throw new TypeError(`字段「${fieldName}」的显示条件不能引用自己`);
        if (typeof condition.value !== 'string' || condition.value.trim().length < 1 || condition.value.length > 200) {
          throw new TypeError(`字段「${fieldName}」的显示条件值需要 1–200 个字符`);
        }
        const expected = condition.value.trim();
        const source = fieldByName.get(condition.field)!;
        if (source.kind === 'number' && !COMMAND_NUMBER_LITERAL.test(expected)) {
          throw new TypeError(`字段「${fieldName}」的显示条件值不是数字`);
        }
        if (source.kind === 'list' && !commandOptionValues(source.options as string[]).includes(expected)) {
          throw new TypeError(`字段「${fieldName}」的显示条件值「${expected}」不在「${condition.field}」的选项里`);
        }
        if (source.kind === 'toggle') {
          const on = String(source.onText).trim();
          const off = String(source.offText).trim();
          if (expected !== on && expected !== off) {
            throw new TypeError(`字段「${fieldName}」的显示条件值「${expected}」不是「${condition.field}」的开关词`);
          }
        }
        sources.push(condition.field);
      }
      if (sources.length) edges.set(fieldName, sources);
    }

    // 显示条件不能形成环：A 依赖 B、B 又依赖 A 时永远算不出稳定结果。
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (fieldName: string): void => {
      if (visited.has(fieldName)) return;
      if (visiting.has(fieldName)) throw new TypeError(`字段「${fieldName}」的显示条件存在循环依赖`);
      visiting.add(fieldName);
      for (const next of edges.get(fieldName) ?? []) visit(next);
      visiting.delete(fieldName);
      visited.add(fieldName);
    };
    for (const fieldName of names) visit(fieldName);
  }
  if (obj.category === 'web') {
    let url: URL;
    try { url = new URL(target.trim()); } catch { throw new TypeError('网页地址格式无效'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('只支持 http/https 网页');
  }
}

export function normalizeEfficiencyItemInput(input: EfficiencyItemInput): EfficiencyItemInput {
  const target = input.target.trim();
  const fields = input.category === 'mc-command'
    ? commandFieldsForTarget(target, input.fields).map((field) => ({ ...field, value: field.value.trim() }))
    : [];
  return {
    name: input.name.trim(),
    category: input.category,
    target,
    args: input.args?.map((arg) => arg.trim()).filter(Boolean),
    note: input.note?.trim() || undefined,
    icon: normalizeEfficiencyIcon(input.icon),
    fields: fields.length ? fields : undefined,
  };
}

export function isCriticalProcessName(name: string): boolean {
  const normalized = name.trim().toLowerCase().replace(/\.exe$/, '');
  return new Set([
    'system', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass',
    'svchost', 'dwm', 'explorer', 'fontdrvhost', 'audiodg', 'sihost', 'taskhostw',
    'memory compression', 'secure system', 'system idle process', 'doubao', 'workbuddy',
  ]).has(normalized);
}

const ACTION_SET: ReadonlySet<string> = new Set(EFFICIENCY_ACTIONS);

export function isEfficiencyAction(value: unknown): value is EfficiencyAction {
  return typeof value === 'string' && ACTION_SET.has(value);
}

/** 允许空数组以外的 1–6 个，且动作不能重复；取色/识字只在截图窗里，不能当球。 */
export function assertOrbFunctions(value: unknown): asserts value is EfficiencyAction[] {
  if (!Array.isArray(value)) throw new TypeError('悬浮球功能必须是列表');
  if (value.length < 1 || value.length > ORB_ACTIONS.length) throw new TypeError(`悬浮球数量需要 1–${ORB_ACTIONS.length} 个`);
  const seen = new Set<EfficiencyAction>();
  for (const action of value) {
    if (!isEfficiencyAction(action)) throw new TypeError('悬浮球功能无效');
    if (SCREENSHOT_ONLY_ACTIONS.includes(action)) throw new TypeError('取色和识字只在截图窗口里使用');
    if (seen.has(action)) throw new TypeError('悬浮球功能不能重复');
    seen.add(action);
  }
}

export function normalizeOrbFunctions(value: unknown): EfficiencyAction[] {
  if (!Array.isArray(value)) return [...DEFAULT_ORB_FUNCTIONS];
  const seen = new Set<EfficiencyAction>();
  const result: EfficiencyAction[] = [];
  for (const item of value) {
    // 旧设置里可能还留着取色/识字这两个球：它们已经收回到截图窗口内，读档时直接丢掉。
    if (!isEfficiencyAction(item) || seen.has(item) || SCREENSHOT_ONLY_ACTIONS.includes(item)) continue;
    seen.add(item);
    result.push(item);
  }
  if (result.length) return result.slice(0, ORB_ACTIONS.length);
  return [...DEFAULT_ORB_FUNCTIONS];
}

/** 快捷键统一成 Electron accelerator 的常见形式；空串表示不绑定。 */
export function normalizeHotkey(value: string): string {
  return value.trim().replace(/\s+/g, '');
}

export function assertEfficiencyHotkeys(value: unknown): asserts value is EfficiencyHotkeys {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('快捷键配置格式无效');
  const used = new Map<string, EfficiencyAction>();
  for (const [action, hotkey] of Object.entries(value as Record<string, unknown>)) {
    if (!isEfficiencyAction(action)) throw new TypeError('快捷键动作无效');
    if (typeof hotkey !== 'string') throw new TypeError('快捷键必须是文本');
    const normalized = normalizeHotkey(hotkey);
    if (normalized.length > 80) throw new TypeError('快捷键过长');
    if (!normalized) continue;
    const lower = normalized.toLowerCase();
    const previous = used.get(lower);
    if (previous && previous !== action) throw new TypeError('快捷键不能重复绑定');
    used.set(lower, action);
  }
}

/** 球与球之间的最小间隙（像素）。 */
const ORB_GAP = 10;
/** 圆环与史蒂夫窗口边界之间的安全间隙（像素）。 */
const ORB_RING_CLEARANCE = 6;

export function orbDiameter(count: number): number {
  return count > 6 ? 42 : 48;
}

/**
 * 悬浮球布局：
 * - 1–3 个：头顶紧凑微弧排列，3 个时中间抬高 30px（不绕到史蒂夫两侧挡桌面）；
 * - 4 个及以上：以史蒂夫中心为圆心均匀环绕成圆（办公/游戏头模式以头为中心小圆），
 *   半径按“不压住史蒂夫 + 相邻球不重叠”自适应，圆环整体平移 clamp 在工作区内。
 */
export function computeOrbLayout(
  pet: { x: number; y: number; width: number; height: number },
  functions: readonly EfficiencyAction[],
  workArea: { x: number; y: number; width: number; height: number },
  /** body：全身史蒂夫；head：办公/游戏模式只剩头，圆环围绕头部。 */
  anchor: 'body' | 'head' = 'body',
): OrbBall[] {
  const count = Math.min(8, Math.max(0, functions.length));
  if (!count) return [];
  const size = orbDiameter(count);
  // 坐标原点统一取实际渲染舞台中心（史蒂夫身体正中），扣除底部 HUD 留白，与编辑台一致。
  const center = petStageCenter(pet);
  const centerX = center.x;
  const centerY = center.y;
  const margin = size / 2 + ORB_RING_CLEARANCE;
  const clampX = (x: number) => Math.min(workArea.x + workArea.width - margin, Math.max(workArea.x + margin, x));
  const clampY = (y: number) => Math.min(workArea.y + workArea.height - margin, Math.max(workArea.y + margin, y));

  const bottomCenterY = anchor === 'head' ? pet.y - size / 2 - 4 : pet.y + 10;
  const halfDiagonal = Math.hypot(pet.width, pet.height) / 2;
  const clearRadius = halfDiagonal + size / 2 + ORB_RING_CLEARANCE;
  const chordRadius = (size + ORB_GAP) / (2 * Math.sin(Math.PI / count));
  const radius = Math.max(clearRadius, chordRadius);

  const defaultOffset = (index: number): { offsetX: number; offsetY: number } => {
    if (count <= 3) {
      // 1–3 个保持头顶微弧，不打扰史蒂夫身体两侧桌面；3 个时中间一颗抬高 30px。
      const gap = 6;
      const pitch = size + gap;
      const rowWidth = count * pitch - gap;
      return {
        offsetX: -rowWidth / 2 + size / 2 + index * pitch,
        offsetY: bottomCenterY - (count === 3 && index === 1 ? 30 : 0) - centerY,
      };
    }
    // 4 个及以上圆环：半径 1 不压进史蒂夫窗口；半径 2 相邻球弦长 ≥ 球直径 + 间隙。
    // 第一颗在正上方，顺时针均匀分布，圆心保持在史蒂夫身体正中。
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
    return {
      offsetX: Math.cos(angle) * radius,
      offsetY: Math.sin(angle) * radius,
    };
  };

  // 预设按槽位（第 1 个球、第 2 个球…）生效；action 字段只用于编辑台展示与配色，
  // 这样用户在设置里调整悬浮球动作顺序时，球位布局仍然稳定可预期。
  const slots = ORB_LAYOUT_PRESET.layouts[anchor]?.[String(count)] ?? [];
  return functions.slice(0, count).map((action, index) => {
    const slot = slots[index];
    const offset = slot ? { offsetX: slot.offsetX, offsetY: slot.offsetY } : defaultOffset(index);
    return {
      action,
      x: Math.round(clampX(centerX + offset.offsetX)),
      y: Math.round(clampY(centerY + offset.offsetY)),
      size,
    };
  });
}

/**
 * 悬浮球操作结果（toast）的纵向位置：放在最高那颗球的上方，而不是球簇下方。
 * 球层平时压在史蒂夫窗口下面，toast 放到下方会正好落进他的头/身体范围被挡住。
 */
export function orbToastTop(
  balls: readonly Pick<OrbBall, 'y' | 'size'>[],
  toastHeight: number,
  gap = 10,
): number {
  if (!balls.length) return 8;
  const topEdge = Math.min(...balls.map((ball) => ball.y - ball.size / 2));
  return Math.max(8, Math.round(topEdge - toastHeight - gap));
}

export interface OrbToastPlacement {
  /** 以 toast 中心点为准的横坐标（配合 transform: translateX(-50%) 使用）。 */
  left: number;
  top: number;
  placement: 'above' | 'below' | 'center';
}

/**
 * 悬浮球操作结果 toast 的摆放：优先放在球簇上方（球簇贴屏幕顶时不和球重叠），
 * 上方放不下就改放球簇下方，并保证只在窗口安全边距内，左右不越界。
 */
export function orbToastPlacement(
  balls: readonly Pick<OrbBall, 'x' | 'y' | 'size'>[],
  toastWidth: number,
  toastHeight: number,
  viewport: { width: number; height: number },
  gap = 10,
): OrbToastPlacement {
  if (!balls.length) {
    return { left: Math.round(viewport.width / 2), top: Math.round(viewport.height * 0.56), placement: 'center' };
  }
  const leftEdge = Math.min(...balls.map((ball) => ball.x - ball.size / 2));
  const rightEdge = Math.max(...balls.map((ball) => ball.x + ball.size / 2));
  const topEdge = Math.min(...balls.map((ball) => ball.y - ball.size / 2));
  const bottomEdge = Math.max(...balls.map((ball) => ball.y + ball.size / 2));
  const half = Math.max(0, toastWidth) / 2 + 8;
  const minLeft = Math.min(half, viewport.width / 2);
  const maxLeft = Math.max(viewport.width - half, viewport.width / 2);
  const centerX = (leftEdge + rightEdge) / 2;
  const left = Math.round(Math.min(maxLeft, Math.max(minLeft, centerX)));
  let top = 8;
  let placement: 'above' | 'below' = 'above';
  if (topEdge - toastHeight - gap >= 8) {
    top = topEdge - toastHeight - gap;
  } else if (bottomEdge + gap + toastHeight <= viewport.height - 8) {
    top = bottomEdge + gap;
    placement = 'below';
  }
  const maxTop = Math.max(8, viewport.height - toastHeight - 8);
  top = Math.round(Math.min(maxTop, Math.max(8, top)));
  return { left, top, placement };
}

/**
 * 光标是否还在“史蒂夫 + 球簇”这块连续区域里。
 * 球在头顶外侧，光标从史蒂夫身上移向球时中间有一段空隙；把两者并成一个包围盒，
 * 悬浮球才不会在移动途中消失，第一次点击也就不会落空。
 */
export function orbHoverZone(
  point: { x: number; y: number },
  pet: { x: number; y: number; width: number; height: number },
  balls: readonly OrbBall[],
): boolean {
  const pad = 10;
  if (
    point.x >= pet.x - pad && point.x <= pet.x + pet.width + pad
    && point.y >= pet.y - pad && point.y <= pet.y + pet.height + pad
  ) return true;
  if (!balls.length) return false;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const ball of balls) {
    const radius = ball.size / 2 + pad + 4;
    left = Math.min(left, ball.x - radius);
    top = Math.min(top, ball.y - radius);
    right = Math.max(right, ball.x + radius);
    bottom = Math.max(bottom, ball.y + radius);
  }
  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
}

export function hitOrbBall(
  point: { x: number; y: number },
  balls: readonly OrbBall[],
): EfficiencyAction | undefined {
  for (const ball of balls) {
    const dx = point.x - ball.x;
    const dy = point.y - ball.y;
    // 视觉上 hover 会把球放大到 1.08 倍，点击热区要覆盖放大后的圆并再留一点余量，
    // 否则点在球边缘会穿透到宠物窗口，表现为"点了没反应、史蒂夫反而动了"。
    if (dx * dx + dy * dy <= (ball.size / 2 + 8) ** 2) return ball.action;
  }
  return undefined;
}

export type EfficiencyResultAction = 'open' | 'reveal' | 'open-with' | 'edit' | 'copy' | 'run';

export function resultActionsFor(
  result: Pick<EfficiencySearchResult, 'builtin' | 'category'>,
): EfficiencyResultAction[] {
  if (result.builtin) return ['run'];
  if (result.category === 'settings') return ['open'];
  switch (result.category) {
    case 'launch': return ['open', 'reveal', 'edit'];
    case 'file': return ['open', 'reveal', 'open-with', 'edit'];
    case 'folder': return ['open', 'reveal', 'edit'];
    case 'web': return ['open', 'copy', 'edit'];
    case 'mc-command': return ['copy', 'edit'];
    case 'mc-dir': return ['open', 'reveal', 'edit'];
    default: return ['open', 'edit'];
  }
}

export type CaptureSaveFormat = 'png' | 'jpg';

export interface CaptureSaveRequest {
  dataUrl: string;
  format: CaptureSaveFormat;
  /** 首次保存时是否弹出另存为对话框；之后 Ctrl+S 传同一路径直接覆盖。 */
  path?: string;
  saveAs?: boolean;
}

export interface CaptureSaveResult {
  ok: boolean;
  message: string;
  path?: string;
  directory?: string;
}
