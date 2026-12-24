// 存档监控（Minecraft 配套模组 → 桌宠）共享类型与纯函数。
// 这里不依赖 electron / main / renderer，main 与 renderer 都可安全引用。

export type McMonitorRuleType = 'item' | 'fluid' | 'energy';
export type McMonitorRuleOp = 'above' | 'below';

export interface McMonitorRuleSnapshot {
  type: McMonitorRuleType;
  id: string;
  label: string;
  op: McMonitorRuleOp;
  threshold: number;
  unit: string;
  value: number;
  applicable: boolean;
  triggered: boolean;
}

/** 可写回模组的规则：与规则快照同构，但只含用户可编辑的字段（阈值按整数存 NBT long）。 */
export interface McMonitorRuleInput {
  type: McMonitorRuleType;
  id: string;
  op: McMonitorRuleOp;
  threshold: number;
  unit: string;
}

/** 容器里当前可被添加为规则的候选物品/流体/能量（由模组随快照下发）。 */
export interface McMonitorCandidate {
  type: McMonitorRuleType;
  id: string;
  label: string;
  value: number;
  unit: string;
}

export interface McMonitorEntry {
  id: string;
  mode: string;
  source: string;
  containerType: string;
  label: string;
  dimension: string;
  x?: number;
  y?: number;
  z?: number;
  available: boolean;
  conflict: boolean;
  conflictReason?: string;
  rules: McMonitorRuleSnapshot[];
  /** 模组 v1.1.0 起随快照下发；旧模组没有这个字段时按空数组处理。 */
  candidates: McMonitorCandidate[];
}

export interface McSnapshotPayload {
  type: 'snapshot';
  version: number;
  ts: number;
  world: string;
  player: string;
  monitors: McMonitorEntry[];
}

export interface McMonitorSettings {
  /** 启用存档监控：监听本机 47800 端口并提醒。 */
  enabled: boolean;
  /** 规则未恢复时重复提醒间隔（分钟）；0 表示只提醒一次，恢复后重置。 */
  repeatMinutes: number;
  /** 已静音的监控器 id（只影响桌宠提醒，不改动游戏内监控器规则）。 */
  muted: string[];
}

export interface McMonitorState {
  enabled: boolean;
  listening: boolean;
  connected: boolean;
  world: string;
  player: string;
  lastSnapshotAt: string | null;
  repeatMinutes: number;
  monitors: McMonitorEntry[];
  /** 已静音的监控器 id（本地提醒开关，不写回游戏）。 */
  mutedIds: string[];
  error?: string;
}

export const MC_MONITOR_PORT = 47800;
export const MC_MONITOR_HOST = '127.0.0.1';
export const MC_MONITOR_MAX_LINE = 262144;
export const MC_MONITOR_TEXT_LIMIT = 80;
export const MC_MONITOR_TITLE_LIMIT = 40;
export const MC_MONITOR_RULE_LIMIT = 64;
export const MC_MONITOR_CANDIDATE_LIMIT = 80;
/** 桌宠发给模组的编辑指令等待回执的超时时间。 */
export const MC_MONITOR_CONTROL_TIMEOUT_MS = 3000;

function asString(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit) : clean;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseRule(raw: unknown): McMonitorRuleSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (type !== 'item' && type !== 'fluid' && type !== 'energy') return null;
  const id = asString(obj.id, 160);
  if (!id) return null;
  const op = obj.op === 'above' ? 'above' : 'below';
  const unit = asString(obj.unit, 12);
  const threshold = asFiniteNumber(obj.threshold);
  const value = asFiniteNumber(obj.value);
  const applicable = obj.applicable === true;
  return {
    type,
    id,
    label: asString(obj.label, 60) || id,
    op,
    threshold,
    unit,
    value,
    applicable,
    triggered: ruleTriggered({ op, threshold, value, applicable }),
  };
}

function parseCandidate(raw: unknown): McMonitorCandidate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (type !== 'item' && type !== 'fluid' && type !== 'energy') return null;
  const id = asString(obj.id, 160);
  if (!id) return null;
  return {
    type,
    id,
    label: asString(obj.label, 60) || id,
    value: asFiniteNumber(obj.value),
    unit: asString(obj.unit, 12),
  };
}

function parseCandidates(raw: unknown): McMonitorCandidate[] {
  if (!Array.isArray(raw)) return [];
  const list: McMonitorCandidate[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MC_MONITOR_CANDIDATE_LIMIT)) {
    const candidate = parseCandidate(item);
    if (!candidate) continue;
    const key = `${candidate.type}|${candidate.id}|${candidate.unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(candidate);
  }
  return list;
}

function parseMonitorEntry(raw: unknown): McMonitorEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asString(obj.id, 120);
  if (!id) return null;
  const rules: McMonitorRuleSnapshot[] = [];
  if (Array.isArray(obj.rules)) {
    for (const item of obj.rules.slice(0, MC_MONITOR_RULE_LIMIT)) {
      const rule = parseRule(item);
      if (rule) rules.push(rule);
    }
  }
  const entry: McMonitorEntry = {
    id,
    mode: asString(obj.mode, 16) || 'container',
    source: asString(obj.source, 16) || 'block',
    containerType: asString(obj.containerType, 24) || 'block',
    label: asString(obj.label, 60) || '未知容器',
    dimension: asString(obj.dimension, 80),
    available: obj.available !== false,
    conflict: obj.conflict === true,
    rules,
    candidates: parseCandidates(obj.candidates),
  };
  const reason = asString(obj.conflictReason, 80);
  if (reason) entry.conflictReason = reason;
  if (typeof obj.x === 'number' && Number.isFinite(obj.x)) entry.x = obj.x;
  if (typeof obj.y === 'number' && Number.isFinite(obj.y)) entry.y = obj.y;
  if (typeof obj.z === 'number' && Number.isFinite(obj.z)) entry.z = obj.z;
  return entry;
}

/** 严格解析一条要写回模组的规则；手机/桌面 IPC 都先过这里，不合法直接抛 TypeError。 */
export function parseMcMonitorRuleInput(raw: unknown): McMonitorRuleInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Invalid monitor rule');
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (type !== 'item' && type !== 'fluid' && type !== 'energy') throw new TypeError('Invalid monitor rule type');
  if (typeof obj.id !== 'string') throw new TypeError('Invalid monitor rule id');
  const id = obj.id.trim();
  if (!id || id.length > 160 || /[\u0000-\u001f\u007f]/.test(id)) throw new TypeError('Invalid monitor rule id');
  const op = obj.op;
  if (op !== 'above' && op !== 'below') throw new TypeError('Invalid monitor rule op');
  const threshold = obj.threshold;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || !Number.isInteger(threshold) || Math.abs(threshold) > 1e12) {
    throw new TypeError('Invalid monitor rule threshold');
  }
  let unit = '';
  if (type === 'fluid') {
    if (obj.unit !== undefined && obj.unit !== 'bucket' && obj.unit !== 'mb') throw new TypeError('Invalid monitor rule unit');
    unit = obj.unit === 'bucket' ? 'bucket' : 'mb';
  }
  return { type, id, op, threshold, unit };
}

/** 解析整组规则（最多 64 条）。 */
export function parseMcMonitorRuleInputs(value: unknown): McMonitorRuleInput[] {
  if (!Array.isArray(value) || value.length > MC_MONITOR_RULE_LIMIT) throw new TypeError('Invalid monitor rules');
  return value.map((item) => parseMcMonitorRuleInput(item));
}

/** 解析模组推送的一行快照 JSON；非法内容返回 null（不抛异常）。 */
export function parseMcSnapshotPayload(raw: string): McSnapshotPayload | null {
  if (!raw || raw.length > MC_MONITOR_MAX_LINE) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.type !== 'snapshot') return null;
  const monitors: McMonitorEntry[] = [];
  if (Array.isArray(obj.monitors)) {
    for (const item of obj.monitors.slice(0, 128)) {
      const entry = parseMonitorEntry(item);
      if (entry) monitors.push(entry);
    }
  }
  return {
    type: 'snapshot',
    version: Math.max(0, Math.floor(asFiniteNumber(obj.version, 1))),
    ts: Math.max(0, Math.floor(asFiniteNumber(obj.ts, Date.now()))),
    world: asString(obj.world, 80),
    player: asString(obj.player, 40),
    monitors,
  };
}

export function ruleTriggered(input: Pick<McMonitorRuleSnapshot, 'op' | 'threshold' | 'value' | 'applicable'>): boolean {
  if (!input.applicable) return false;
  return input.op === 'above' ? input.value > input.threshold : input.value < input.threshold;
}

export function ruleUnitSuffix(rule: Pick<McMonitorRuleSnapshot, 'type' | 'unit'>): string {
  if (rule.type === 'fluid') return rule.unit === 'bucket' ? ' 桶' : ' mB';
  if (rule.type === 'energy') return ' FE';
  return '';
}

export function formatRuleLine(rule: McMonitorRuleSnapshot): string {
  const suffix = ruleUnitSuffix(rule);
  const opLabel = rule.op === 'above' ? '多于' : '低于';
  return `${rule.label} ${rule.value}${suffix}（${opLabel} ${rule.threshold}${suffix}）`;
}

export function clampRepeatMinutes(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.max(0, Math.min(1440, n));
}

/**
 * 同一条监控器多个触发规则合并为一条提醒；超长时按整条规则截断并补「等N项」，
 * 保证标题 ≤ 40 字、正文 ≤ 80 字（与桌宠提醒卡校验一致）。
 */
export function buildMonitorAlert(monitorLabel: string, activeRules: McMonitorRuleSnapshot[]): { title: string; text: string } {
  const label = asString(monitorLabel, MC_MONITOR_TITLE_LIMIT) || '存档监控';
  const lines = activeRules.map((rule) => formatRuleLine(rule));
  if (lines.length === 0) return { title: label, text: '监控规则已触发' };
  const joined = lines.join('；');
  if (joined.length <= MC_MONITOR_TEXT_LIMIT) return { title: label, text: joined };
  let text = '';
  let used = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const remaining = lines.length - i - 1;
    const tail = remaining > 0 ? `；等${lines.length - i}项` : '';
    const piece = `${used > 0 ? '；' : ''}${lines[i]}`;
    if (text.length + piece.length + tail.length > MC_MONITOR_TEXT_LIMIT) break;
    text += piece;
    used += 1;
  }
  if (!text) {
    const first = lines[0] ?? '监控规则已触发';
    return { title: label, text: `${first.slice(0, MC_MONITOR_TEXT_LIMIT - 1)}…` };
  }
  const omitted = lines.length - used;
  const suffix = omitted > 0 ? `；等${omitted}项` : '';
  // 若只落下一条还要保留「等N项」，需要把前面已放入的条目让出空间。
  let finalText = text + suffix;
  if (finalText.length > MC_MONITOR_TEXT_LIMIT && omitted > 0) {
    finalText = `${text.slice(0, MC_MONITOR_TEXT_LIMIT - suffix.length)}${suffix}`;
  }
  return { title: label, text: finalText };
}