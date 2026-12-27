import './index.css';
import '../theme/bloom.css';
import './bloom.css';
import type {
  CommandField, CommandFieldCondition, CommandFieldKind, EfficiencyItem, EfficiencyPaletteView, EfficiencySearchResult, EfficiencyState, HeavyProcess,
} from '../../shared/efficiency';
import {
  commandConditionChoices, commandFieldsForTarget, commandOptionValues, joinCommandOption, renderCommandWithFields, resultActionsFor,
  splitCommandOption, type EfficiencyResultAction,
} from '../../shared/efficiency';
import { createInlineCommand, type InlineCommand } from '../shared/command-inline';

type View = EfficiencyPaletteView;

const pet = window.petAPI;
const api = pet?.efficiency;
/** 每条带字段的指令在结果行里的行内控件，复制时按 itemId 取当前值。 */
const inlineCommands = new Map<string, InlineCommand>();
const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing palette element: ${id}`);
  return element as T;
};

const dock = $('dock');
const search = $<HTMLInputElement>('search');
const resultList = $('result-list');
const resultsTitle = $('results-title');
const resultCount = $('result-count');
const paletteTitle = $('palette-title');
const viewResults = $('view-results');
const viewBoost = $('view-boost');
const viewClipboard = $('view-clipboard');
const confirmLayer = $('confirm-layer');
const confirmText = $('confirm-text');
const toast = $('toast');

let currentView: View = 'results';
let state: EfficiencyState = { items: [], clipboard: [], minecraftDirs: [] };
let results: EfficiencySearchResult[] = [];
let activeIndex = 0;
let searchSequence = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let confirmAction: (() => Promise<void>) | undefined;
let editingItemId: string | undefined;

const ICONS: Record<string, string> = {
  launch: '⚡', file: '▤', folder: '▣', web: '◎', 'mc-command': '⌨', 'mc-dir': '⛏', tool: '✦', settings: '⚙',
};
const ACTION_LABELS: Record<EfficiencyResultAction, string> = {
  open: '打开', reveal: '定位', 'open-with': '打开方式', edit: '编辑', copy: '复制', run: '执行',
};

function bytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.max(0, Math.round(value / 1024))} KB`;
}

function timeLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function percentageClass(percent: number): string {
  if (percent >= 85) return 'var(--mc-red)';
  if (percent >= 65) return 'var(--mc-yellow)';
  return 'var(--mc-green)';
}

function showToast(message: string, error = false): void {
  if (!message) return;
  if (toastTimer) clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  toast.classList.add('show');
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
    toast.hidden = true;
  }, 3200);
}

function setMeter(): void {
  if (!api) return;
  void api.systemSnapshot().then((snapshot) => {
    const boostCpu = document.getElementById('boost-cpu');
    const boostMem = document.getElementById('boost-mem');
    const boostUptime = document.getElementById('boost-uptime');
    const boostCpuBar = document.getElementById('boost-cpu-bar');
    const boostMemBar = document.getElementById('boost-mem-bar');
    if (boostCpu) boostCpu.textContent = `${snapshot.cpuLoad.toFixed(1)}% · ${snapshot.cpuCores} 核`;
    if (boostMem) boostMem.textContent = `${snapshot.memPercent.toFixed(0)}% · ${bytes(snapshot.memUsed)} / ${bytes(snapshot.memTotal)}`;
    if (boostUptime) {
      const hours = Math.floor(snapshot.uptimeSeconds / 3600);
      const minutes = Math.floor((snapshot.uptimeSeconds % 3600) / 60);
      boostUptime.textContent = hours > 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时` : `${hours} 小时 ${minutes} 分`;
    }
    if (boostCpuBar) {
      boostCpuBar.style.setProperty('--fill', `${snapshot.cpuLoad}%`);
      boostCpuBar.style.background = percentageClass(snapshot.cpuLoad);
    }
    if (boostMemBar) {
      boostMemBar.style.setProperty('--fill', `${snapshot.memPercent}%`);
      boostMemBar.style.background = percentageClass(snapshot.memPercent);
    }
  }).catch(() => undefined);
}

function itemForResult(result: EfficiencySearchResult): EfficiencyItem | undefined {
  return result.itemId ? state.items.find((item) => item.id === result.itemId) : undefined;
}

const FIELD_KIND_LABELS: Array<{ kind: CommandField['kind']; label: string }> = [
  { kind: 'list', label: '下拉' },
  { kind: 'toggle', label: '开关' },
  { kind: 'number', label: '数字' },
  { kind: 'text', label: '文本' },
];

function fieldKindLabel(kind: CommandFieldKind): string {
  return FIELD_KIND_LABELS.find((entry) => entry.kind === kind)?.label ?? '文本';
}

function defaultConditionFieldValue(field: CommandField): string {
  if (field.kind === 'list') return commandOptionValues(field.options)[0] ?? '';
  if (field.kind === 'toggle') {
    const on = field.onText?.trim() || 'true';
    const off = field.offText?.trim() || 'false';
    return field.value === off ? off : on;
  }
  if (field.kind === 'number') return field.value.trim() || '0';
  return field.value.trim();
}

/** 编辑整条指令时的字段区：类型、默认值、下拉选项（值 // 备注）、开关两个词和备注、数字范围都能改。 */
function commandFieldEditor(
  item: EfficiencyItem,
  targetInput: HTMLInputElement,
  fields: CommandField[],
  onChange?: () => void,
): HTMLElement {
  const box = document.createElement('div');
  box.className = 'field-editor';
  const head = document.createElement('div');
  head.className = 'field-editor-head';
  head.innerHTML = '可编辑字段 <span>下拉选项和开关词写成 <code>值 // 备注</code>，备注只显示给人看</span>';
  const list = document.createElement('div');
  list.className = 'field-editor-list';
  box.append(head, list);

  const refresh = (): void => {
    list.innerHTML = '';
    if (!fields.length) {
      const empty = document.createElement('p');
      empty.className = 'field-editor-empty';
      empty.textContent = '这条指令没有可编辑字段；需要现场填参数就先在卡片里插入字段。';
      list.append(empty);
    } else {
      fields.forEach((field, index) => list.append(fieldRow(field, index)));
    }
    onChange?.();
  };

  const fieldRow = (field: CommandField, index: number): HTMLElement => {
    const row = document.createElement('div');
    row.className = 'field-item';
    const top = document.createElement('div');
    top.className = 'field-top';
    const tag = document.createElement('code');
    tag.className = 'field-name';
    tag.textContent = `$(${field.name})`;
    tag.title = field.note ? `字段名：${field.name} · ${field.note}` : '字段名，来自指令原文里的占位';

    const kind = document.createElement('select');
    kind.className = 'field-kind';
    for (const entry of FIELD_KIND_LABELS) {
      const option = document.createElement('option');
      option.value = entry.kind;
      option.textContent = entry.label;
      kind.append(option);
    }
    kind.value = field.kind;

    const value = document.createElement('input');
    value.className = 'field-value';
    value.value = field.value;
    value.placeholder = '默认值';
    value.spellcheck = false;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'field-remove';
    remove.textContent = '删';
    remove.title = '删掉这个字段，指令原文里还原成它的值';
    remove.addEventListener('click', () => {
      fields.splice(index, 1);
      targetInput.value = targetInput.value.split(`$(${field.name})`).join(field.value);
      refresh();
    });

    kind.addEventListener('change', () => {
      field.kind = kind.value as CommandField['kind'];
      if (field.kind === 'list') {
        delete field.step;
        delete field.min;
        delete field.max;
        delete field.onText;
        delete field.offText;
        delete field.onNote;
        delete field.offNote;
        const options = (field.options ?? []).length ? field.options! : [`${field.value} // `];
        field.options = options;
        field.value = splitCommandOption(options[0]!).value;
      } else if (field.kind === 'toggle') {
        delete field.step;
        delete field.min;
        delete field.max;
        delete field.options;
        field.onText = field.onText || field.value || 'true';
        field.offText = field.offText || (field.value && field.value !== field.onText ? field.value : 'false');
        if (field.value !== field.onText && field.value !== field.offText) field.value = field.onText;
      } else if (field.kind === 'number') {
        delete field.options;
        delete field.onText;
        delete field.offText;
        delete field.onNote;
        delete field.offNote;
        field.step = field.step ?? 1;
      } else {
        delete field.step;
        delete field.min;
        delete field.max;
        delete field.options;
        delete field.onText;
        delete field.offText;
        delete field.onNote;
        delete field.offNote;
      }
      refresh();
    });
    value.addEventListener('input', () => {
      field.value = value.value;
      if (field.kind === 'toggle') {
        // 默认值必须落在开关的两个词里，跟着"开"走。
        field.onText = value.value;
      }
      onChange?.();
    });

    top.append(tag, kind, value, remove);
    row.append(top);

    const detail = document.createElement('div');
    detail.className = 'field-detail';
    if (field.kind === 'list') {
      // 每个选项一行：值 + 备注 + 删除，和开关的两个词一样各写各的。
      const list = document.createElement('div');
      list.className = 'field-option-list';
      const rows: Array<{ value: HTMLInputElement; note: HTMLInputElement }> = [];
      const collect = (): string[] => rows
        .map((entry) => joinCommandOption(entry.value.value, entry.note.value))
        .filter((entry) => splitCommandOption(entry).value);
      const writeBack = (): void => {
        const next = collect();
        if (next.length) field.options = next;
        const values = commandOptionValues(field.options);
        if (values.length && !values.includes(field.value)) {
          field.value = values[0]!;
          value.value = field.value;
        }
        onChange?.();
      };
      for (const raw of field.options ?? []) {
        const part = splitCommandOption(raw);
        const line = document.createElement('div');
        line.className = 'field-pair field-option';
        const optionValue = document.createElement('input');
        optionValue.className = 'field-value field-option-value';
        optionValue.value = part.value;
        optionValue.maxLength = 40;
        optionValue.placeholder = '值';
        optionValue.spellcheck = false;
        const optionNote = document.createElement('input');
        optionNote.className = 'field-note field-option-note';
        optionNote.value = part.note;
        optionNote.maxLength = 40;
        optionNote.placeholder = '备注（只显示给人看）';
        optionNote.spellcheck = false;
        const row = { value: optionValue, note: optionNote };
        rows.push(row);
        optionValue.addEventListener('input', writeBack);
        optionNote.addEventListener('input', writeBack);
        const drop = document.createElement('button');
        drop.type = 'button';
        drop.className = 'field-remove field-option-remove';
        drop.textContent = '×';
        drop.title = '删掉这个选项';
        drop.addEventListener('click', () => {
          if (rows.length <= 1) return;
          rows.splice(rows.indexOf(row), 1);
          field.options = collect();
          if (!commandOptionValues(field.options).includes(field.value)) {
            field.value = commandOptionValues(field.options)[0] ?? field.value;
          }
          refresh();
        });
        line.append(optionValue, optionNote, drop);
        list.append(line);
      }
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'field-add';
      add.textContent = '＋ 选项';
      add.addEventListener('click', () => {
        const next = `选项${(field.options?.length ?? 0) + 1}`;
        field.options = [...(field.options ?? []), next];
        field.value = next;
        refresh();
      });
      list.append(add);
      detail.append(list);
    } else if (field.kind === 'toggle') {
      const on = document.createElement('input');
      on.className = 'field-word';
      on.value = field.onText ?? 'true';
      on.placeholder = '开';
      const onNote = document.createElement('input');
      onNote.className = 'field-note';
      onNote.value = field.onNote ?? '';
      onNote.placeholder = '开 / 备注';
      const off = document.createElement('input');
      off.className = 'field-word';
      off.value = field.offText ?? 'false';
      off.placeholder = '关';
      const offNote = document.createElement('input');
      offNote.className = 'field-note';
      offNote.value = field.offNote ?? '';
      offNote.placeholder = '关 / 备注';
      on.addEventListener('input', () => {
        field.onText = on.value;
        if (field.value === field.offText) { onChange?.(); return; }
        field.value = on.value;
        value.value = on.value;
        onChange?.();
      });
      onNote.addEventListener('input', () => { field.onNote = onNote.value; onChange?.(); });
      off.addEventListener('input', () => {
        field.offText = off.value;
        if (field.value !== field.onText && field.value !== field.offText) {
          field.value = off.value;
          value.value = off.value;
        }
        onChange?.();
      });
      offNote.addEventListener('input', () => { field.offNote = offNote.value; onChange?.(); });
      const pairOn = document.createElement('div');
      pairOn.className = 'field-pair';
      pairOn.append(on, onNote);
      const pairOff = document.createElement('div');
      pairOff.className = 'field-pair';
      pairOff.append(off, offNote);
      detail.append(pairOn, pairOff);
    } else if (field.kind === 'number') {
      const min = document.createElement('input');
      min.className = 'field-num';
      min.type = 'number';
      min.placeholder = '最小';
      min.value = field.min === undefined ? '' : String(field.min);
      const max = document.createElement('input');
      max.className = 'field-num';
      max.type = 'number';
      max.placeholder = '最大';
      max.value = field.max === undefined ? '' : String(field.max);
      const step = document.createElement('input');
      step.className = 'field-num';
      step.type = 'number';
      step.placeholder = '步长';
      step.value = field.step === undefined ? '' : String(field.step);
      const read = (input: HTMLInputElement): number | undefined => {
        const parsed = Number(input.value);
        return input.value.trim() === '' || !Number.isFinite(parsed) ? undefined : parsed;
      };
      min.addEventListener('input', () => { field.min = read(min); onChange?.(); });
      max.addEventListener('input', () => { field.max = read(max); onChange?.(); });
      step.addEventListener('input', () => { field.step = read(step); onChange?.(); });
      // 三个数字框放进一行，否则在纵向容器里会被拉成整宽大块。
      const numPair = document.createElement('div');
      numPair.className = 'field-pair';
      numPair.append(min, max, step);
      detail.append(numPair);
    } else {
      detail.remove();
    }
    if (detail.childElementCount || field.kind === 'list') row.append(detail);

    // 显示条件：满足后才显示并参与复制；多条条件可选全部满足或任一满足。
    const otherFields = fields.filter((entry) => entry.name !== field.name);
    const rules = Array.isArray(field.conditions) ? field.conditions : [];
    const condBox = document.createElement('div');
    condBox.className = 'field-conditions';
    const condHead = document.createElement('div');
    condHead.className = 'field-condition-head';
    const condLabel = document.createElement('span');
    condLabel.className = 'field-cond-label';
    condLabel.textContent = rules.length ? `显示条件（${rules.length}）` : '显示条件：始终显示';
    condHead.append(condLabel);
    const addCondition = document.createElement('button');
    addCondition.type = 'button';
    addCondition.className = 'field-add field-cond-add';
    addCondition.textContent = '＋ 条件';
    addCondition.disabled = !otherFields.length || rules.length >= 8;
    addCondition.title = otherFields.length ? '添加一条显示条件' : '至少还需要另一个字段才能设置条件';
    addCondition.addEventListener('click', () => {
      const source = otherFields.find((entry) => entry.kind !== 'text') ?? otherFields[0];
      if (!source) return;
      field.conditions = [...(field.conditions ?? []), { field: source.name, value: defaultConditionFieldValue(source) }];
      if (!field.conditionMode) field.conditionMode = 'all';
      refresh();
    });
    condHead.append(addCondition);
    condBox.append(condHead);

    if (rules.length > 1) {
      const modeRow = document.createElement('div');
      modeRow.className = 'field-pair field-cond-row';
      const modeLabel = document.createElement('span');
      modeLabel.className = 'field-cond-label';
      modeLabel.textContent = '组合';
      const modeSelect = document.createElement('select');
      modeSelect.className = 'field-select field-cond-mode';
      for (const [value, label] of [['all', '全部满足'], ['any', '任一满足']] as const) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        modeSelect.append(option);
      }
      modeSelect.value = field.conditionMode === 'any' ? 'any' : 'all';
      modeSelect.addEventListener('change', () => {
        field.conditionMode = modeSelect.value === 'any' ? 'any' : 'all';
        onChange?.();
      });
      modeRow.append(modeLabel, modeSelect);
      condBox.append(modeRow);
    }

    rules.forEach((rule: CommandFieldCondition, index: number) => {
      const condRow = document.createElement('div');
      condRow.className = 'field-pair field-cond-row';
      const whenLabel = document.createElement('span');
      whenLabel.className = 'field-cond-label';
      whenLabel.textContent = '当';
      const sourceSelect = document.createElement('select');
      sourceSelect.className = 'field-select field-cond-source';
      for (const entry of otherFields) {
        const option = document.createElement('option');
        option.value = entry.name;
        option.textContent = `${entry.name} · ${fieldKindLabel(entry.kind)}`;
        option.title = entry.note ? `${entry.name} · ${entry.note}` : entry.name;
        sourceSelect.append(option);
      }
      if (!otherFields.some((entry) => entry.name === rule.field) && otherFields[0]) {
        rule.field = otherFields[0].name;
        rule.value = defaultConditionFieldValue(otherFields[0]);
      }
      sourceSelect.value = rule.field;
      sourceSelect.addEventListener('change', () => {
        rule.field = sourceSelect.value;
        const nextSource = fields.find((entry) => entry.name === rule.field);
        rule.value = nextSource ? defaultConditionFieldValue(nextSource) : '';
        refresh();
      });
      const eqLabel = document.createElement('span');
      eqLabel.className = 'field-cond-label';
      eqLabel.textContent = '=';
      condRow.append(whenLabel, sourceSelect, eqLabel);

      const source = fields.find((entry) => entry.name === rule.field);
      if (source && (source.kind === 'list' || source.kind === 'toggle')) {
        const choices = commandConditionChoices(source);
        const choiceValues = choices.map((choice) => choice.value);
        if (!choiceValues.includes(rule.value)) rule.value = choices[0]?.value ?? '';
        const valueSelect = document.createElement('select');
        valueSelect.className = 'field-select field-cond-value';
        for (const choice of choices) {
          const option = document.createElement('option');
          option.value = choice.value;
          option.textContent = choice.note ? `${choice.value} · ${choice.note}` : choice.value;
          option.title = choice.note || choice.value;
          valueSelect.append(option);
        }
        valueSelect.value = rule.value;
        valueSelect.addEventListener('change', () => {
          rule.value = valueSelect.value;
          onChange?.();
        });
        condRow.append(valueSelect);
      } else {
        const valueInput = document.createElement('input');
        valueInput.className = 'field-note field-cond-value';
        valueInput.value = rule.value;
        valueInput.placeholder = source?.kind === 'number' ? '等于这个数字' : '等于这段文字';
        valueInput.spellcheck = false;
        valueInput.autocomplete = 'off';
        valueInput.addEventListener('input', () => {
          rule.value = valueInput.value;
          onChange?.();
        });
        condRow.append(valueInput);
      }

      const dropCondition = document.createElement('button');
      dropCondition.type = 'button';
      dropCondition.className = 'field-remove field-cond-remove';
      dropCondition.textContent = '×';
      dropCondition.title = '删掉这条显示条件';
      dropCondition.addEventListener('click', () => {
        const next = (field.conditions ?? []).filter((_, position) => position !== index);
        if (next.length) {
          field.conditions = next;
          if (next.length < 2) delete field.conditionMode;
        } else {
          delete field.conditions;
          delete field.conditionMode;
        }
        refresh();
      });
      condRow.append(dropCondition);
      condBox.append(condRow);
    });
    row.append(condBox);

    // 四种字段都能写一句字段备注：说明这个字段是干什么的，只显示给人看。
    const noteRow = document.createElement('div');
    noteRow.className = 'field-note-row';
    const noteInput = document.createElement('input');
    noteInput.className = 'field-note field-field-note';
    noteInput.value = field.note ?? '';
    noteInput.maxLength = 40;
    noteInput.placeholder = '字段备注（只给人看，不填进指令）';
    noteInput.spellcheck = false;
    noteInput.addEventListener('input', () => {
      field.note = noteInput.value.trim() || undefined;
      onChange?.();
    });
    noteRow.append(noteInput);
    row.append(noteRow);
    return row;
  };

  refresh();
  return box;
}

function inlineEditor(result: EfficiencySearchResult): HTMLDivElement {
  const item = itemForResult(result);
  const box = document.createElement('div');
  box.className = 'result-inline';
  if (!item) {
    editingItemId = undefined;
    box.textContent = '快捷项已不存在，刷新后再试。';
    return box;
  }
  const name = document.createElement('input');
  name.value = item.name;
  name.maxLength = 40;
  name.placeholder = '名称';
  const target = document.createElement('input');
  target.value = item.target;
  target.maxLength = 4096;
  target.placeholder = '目标路径或网页地址';
  target.spellcheck = false;
  const note = document.createElement('input');
  note.value = item.note ?? '';
  note.maxLength = 200;
  note.placeholder = '备注（可选）';
  const nameLabel = document.createElement('label');
  nameLabel.append('名称', name);
  const targetLabel = document.createElement('label');
  targetLabel.append(item.category === 'mc-command' ? '指令原文' : '目标', target);
  const noteLabel = document.createElement('label');
  noteLabel.append('备注', note);
  const actions = document.createElement('div');
  actions.className = 'inline-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'mc-action';
  cancel.textContent = '取消';
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'mc-action';
  save.textContent = '保存';
  actions.append(cancel, save);
  box.append(nameLabel, targetLabel, noteLabel);

  // MC 指令：编辑整条，包括每个 $(字段) 的类型、默认值、下拉选项和开关词。
  const dialogFields = item.category === 'mc-command'
    ? commandFieldsForTarget(item.target, (item.fields ?? []).map((field) => ({ ...field })))
    : [];
  let preview: HTMLParagraphElement | undefined;
  if (item.category === 'mc-command') {
    preview = document.createElement('p');
    preview.className = 'inline-preview';
    const syncPreview = (): void => {
      if (!preview) return;
      const current = commandFieldsForTarget(target.value, dialogFields);
      preview.textContent = renderCommandWithFields(target.value, current);
    };
    box.append(commandFieldEditor(item, target, dialogFields, syncPreview), preview);
    target.addEventListener('input', syncPreview);
    syncPreview();
  }
  box.append(actions);

  const stop = (next: boolean): void => {
    editingItemId = next ? item.id : undefined;
    renderResults();
  };
  cancel.addEventListener('click', () => stop(false));
  const commit = async (): Promise<void> => {
    if (!api) return;
    if (!name.value.trim() || !target.value.trim()) { showToast('名称和目标都不能为空', true); return; }
    const nextTarget = target.value.trim();
    const nextFields = item.category === 'mc-command'
      ? commandFieldsForTarget(nextTarget, dialogFields)
      : undefined;
    try {
      state = await api.updateItem(item.id, {
        name: name.value.trim(),
        category: item.category,
        target: nextTarget,
        args: item.args,
        icon: item.icon,
        note: note.value.trim() || undefined,
        // 字段定义按编辑后的来，缺了它只改名字会把 $(字段) 一起丢掉。
        fields: nextFields,
      });
      editingItemId = undefined;
      showToast('已保存修改');
      await refreshResults();
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), true);
    }
  };
  save.addEventListener('click', () => { void commit(); });
  for (const input of [name, target, note]) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); void commit(); }
      if (event.key === 'Escape') { event.preventDefault(); stop(false); }
    });
  }
  setTimeout(() => name.focus(), 0);
  return box;
}

function resultRow(result: EfficiencySearchResult, index: number): HTMLElement {
  if (editingItemId && result.itemId === editingItemId) return inlineEditor(result);
  const row = document.createElement('div');
  row.className = `result-row${index === activeIndex ? ' active' : ''}`;
  row.dataset.index = String(index);
  row.tabIndex = -1;
  const icon = document.createElement('span');
  icon.className = 'result-icon';
  if (result.icon?.startsWith('data:image/')) {
    const img = document.createElement('img');
    img.src = result.icon;
    img.alt = '';
    img.draggable = false;
    icon.append(img);
  } else {
    icon.textContent = result.icon || ICONS[result.category] || '▪';
  }
  const main = document.createElement('span');
  main.className = 'result-main';
  const name = document.createElement('span');
  name.className = 'result-name';
  name.textContent = result.name;
  const category = document.createElement('span');
  category.className = 'result-cat';
  category.textContent = result.categoryLabel;
  name.append(category);
  const detail = document.createElement('span');
  detail.className = 'result-detail';
  const item = itemForResult(result);
  const inline = item && item.category === 'mc-command' && item.fields?.length
    ? createInlineCommand(item, { alwaysInteractive: true })
    : undefined;
  if (item && inline) {
    detail.classList.add('result-detail-inline');
    detail.title = item.target;
    detail.append(inline.element);
    inlineCommands.set(item.id, inline);
  } else {
    detail.textContent = result.detail || result.keywords;
  }
  main.append(name, detail);

  const actions = document.createElement('span');
  actions.className = 'result-actions';
  for (const action of resultActionsFor(result)) {
    if (action === 'open' || action === 'run') continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'result-action';
    button.dataset.action = action;
    button.textContent = action === 'copy' && result.category === 'web' ? '复制链接'
      : action === 'copy' ? '复制指令' : ACTION_LABELS[action];
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      void performAction(result, action);
    });
    actions.append(button);
  }
  row.append(icon, main, actions);
  row.addEventListener('mouseenter', () => {
    activeIndex = index;
    for (const item of resultList.querySelectorAll('.result-row')) {
      item.classList.toggle('active', Number((item as HTMLElement).dataset.index) === index);
    }
  });
  row.addEventListener('click', () => {
    // 带字段的 MC 指令点整行等同点「复制指令」：用行内当前值，别走 runItem 拿默认值。
    void performAction(result, result.builtin ? 'run' : result.category === 'mc-command' ? 'copy' : 'open');
  });
  return row;
}

function renderResults(): void {
  resultList.textContent = '';
  inlineCommands.clear();
  resultsTitle.textContent = search.value.trim() ? `搜索结果 · ${results.length}` : '常用与工具';
  resultCount.textContent = results.length ? `${results.length} 项` : '';
  if (!results.length) {
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    if (!state.items.length) {
      empty.innerHTML = '还没有快捷项。<br><b>去史蒂夫的小屋 → 效率</b> 添加快捷启动、文件、文件夹、快捷网址或快捷复制。';
    } else {
      empty.textContent = '没有匹配的内容，换个中文、全拼或更短的关键词试试。';
    }
    resultList.append(empty);
    return;
  }
  results.forEach((result, index) => resultList.append(resultRow(result, index)));
}

async function refreshResults(): Promise<void> {
  if (!api) return;
  const query = search.value.trim();
  const seq = ++searchSequence;
  const next = query ? await api.searchAll(query).catch(() => []) : await api.defaultResults().catch(() => []);
  if (seq !== searchSequence) return;
  results = next;
  activeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));
  renderResults();
}

function setView(view: View): void {
  currentView = view;
  dock.dataset.view = view;
  viewResults.hidden = view !== 'results';
  viewBoost.hidden = view !== 'boost';
  viewClipboard.hidden = view !== 'clipboard';
  paletteTitle.textContent = view === 'boost' ? '系统状态与一键加速' : view === 'clipboard' ? '剪贴板与文本片段' : '';
  editingItemId = undefined;
  if (view === 'results') {
    void refreshResults();
    setTimeout(() => search.focus(), 40);
  } else if (view === 'boost') {
    setMeter();
  } else if (view === 'clipboard') {
    renderClipboard();
  }
}

function closePalette(): void {
  editingItemId = undefined;
  search.blur();
  void api?.setDockVisible(false).catch(() => undefined);
}

async function runTool(tool: 'boost' | 'capture' | 'color' | 'ocr' | 'clipboard' | 'dashboard'): Promise<void> {
  if (tool === 'boost') { setView('boost'); return; }
  if (tool === 'clipboard') { setView('clipboard'); return; }
  if (tool === 'dashboard') {
    closePalette();
    await api?.runBuiltin('dashboard').catch(() => undefined);
    return;
  }
  if (!api) return;
  closePalette();
  const result = await api.runBuiltin(tool).catch((error: unknown) => ({
    ok: false, message: error instanceof Error ? error.message : String(error),
  }));
  if (!result.ok) showToast(result.message, true);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

async function performAction(result: EfficiencySearchResult, action: EfficiencyResultAction): Promise<void> {
  if (!api) return;
  activeIndex = Math.max(0, results.findIndex((item) => item.id === result.id));
  if (result.builtin) {
    await runTool(result.builtin);
    return;
  }
  if (result.category === 'settings') {
    if (!result.settingsGroup) return;
    await pet?.window.showDashboard(`settings#${result.settingsGroup}`);
    closePalette();
    return;
  }
  const item = itemForResult(result);
  if (!result.itemId) return;
  if (action === 'edit') {
    editingItemId = result.itemId;
    renderResults();
    return;
  }
  if (action === 'copy') {
    // 有字段的指令：值直接在结果行里选好了，这里只校验 + 复制，不再弹面板。
    const inline = item?.id ? inlineCommands.get(item.id) : undefined;
    if (item && inline) {
      const problems = inline.issues();
      if (problems.length) {
        showToast(`${problems.length} 个字段还不对：${problems[0]!.name} ${problems[0]!.problem}`, true);
        return;
      }
      const response = await api?.copyCommand(item.id, inline.values()).catch((error: unknown) => ({
        ok: false, message: error instanceof Error ? error.message : String(error),
      }));
      if (response) showToast(response.message, !response.ok);
      return;
    }
    const text = item?.target ?? '';
    if (!text) { showToast('找不到要复制的内容', true); return; }
    const ok = await copyText(text);
    showToast(ok ? (result.category === 'web' ? '已复制网页链接' : '已复制指令') : '复制失败', !ok);
    return;
  }
  if (action === 'reveal') {
    const response = await api.revealItem(result.itemId).catch((error: unknown) => ({
      ok: false, message: error instanceof Error ? error.message : String(error),
    }));
    showToast(response.message, !response.ok);
    return;
  }
  if (action === 'open-with') {
    const response = await api.openWithItem(result.itemId).catch((error: unknown) => ({
      ok: false, message: error instanceof Error ? error.message : String(error),
    }));
    showToast(response.message, !response.ok);
    if (response.ok) closePalette();
    return;
  }
  const response = await api.runItem(result.itemId).catch((error: unknown) => ({
    ok: false, message: error instanceof Error ? error.message : String(error),
  }));
  showToast(response.message, !response.ok);
  if (response.ok) {
    closePalette();
    await refreshResults();
  }
}

function renderProcessList(processes: HeavyProcess[]): void {
  const list = $('process-list');
  list.hidden = false;
  list.textContent = '';
  if (!processes.length) {
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    empty.textContent = '没有拿到进程列表。';
    list.append(empty);
    return;
  }
  for (const process of processes) {
    const row = document.createElement('div');
    row.className = 'process-row';
    const name = document.createElement('div');
    name.className = 'process-name';
    name.textContent = process.name;
    const small = document.createElement('small');
    small.textContent = `PID ${process.pid}`;
    name.append(small);
    if (process.critical) {
      const critical = document.createElement('span');
      critical.className = 'process-critical';
      critical.textContent = '受保护';
      name.append(critical);
    }
    const usage = document.createElement('div');
    usage.className = 'process-usage';
    usage.textContent = `${bytes(process.memBytes)} · ${process.cpuPercent.toFixed(0)}%`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'process-end';
    button.textContent = process.critical ? '受保护' : '结束';
    button.disabled = process.critical;
    button.addEventListener('click', () => askEndProcess(process));
    row.append(name, usage, button);
    list.append(row);
  }
}

function askEndProcess(process: HeavyProcess): void {
  confirmAction = async () => {
    if (!api) return;
    const result = await api.boostSystem([process.pid]).catch((error: unknown) => ({
      ok: false, message: error instanceof Error ? error.message : String(error), freedBytes: 0, trimmedCount: 0, killedCount: 0, mode: 'system' as const,
    }));
    showToast(result.message, result.killedCount === 0);
    const processes = await api.heavyProcesses().catch(() => []);
    renderProcessList(processes);
    setMeter();
  };
  confirmText.textContent = `将结束「${process.name}」（PID ${process.pid}，占用 ${bytes(process.memBytes)}，CPU ${process.cpuPercent.toFixed(0)}%）。只结束这一个进程，不会动系统关键进程。`;
  confirmLayer.hidden = false;
}

async function loadProcesses(): Promise<void> {
  if (!api) return;
  const list = $<HTMLElement>('process-list');
  list.hidden = false;
  list.textContent = '正在读取进程…';
  const processes = await api.heavyProcesses().catch(() => []);
  renderProcessList(processes);
}

function renderClipboard(): void {
  const list = $('clip-list');
  list.textContent = '';
  if (!state.clipboard.length) {
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    empty.textContent = '还没有记录。复制任意文字后会自动出现在这里；也可以把常用文字钉成片段。';
    list.append(empty);
    return;
  }
  const entries = [...state.clipboard].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'clip-row';
    const text = document.createElement('div');
    text.className = 'clip-text';
    text.textContent = entry.text;
    const meta = document.createElement('div');
    meta.className = 'clip-meta';
    const time = document.createElement('span');
    time.className = 'clip-time';
    time.textContent = entry.kind === 'snippet' ? '片段' : timeLabel(entry.createdAt);
    const buttons = document.createElement('div');
    buttons.className = 'clip-btns';
    const copy = document.createElement('button');
    copy.className = 'clip-mini';
    copy.textContent = '复制';
    copy.addEventListener('click', () => {
      void api?.clipboardCopy(entry.id).then((result) => showToast(result.message, !result.ok)).catch(() => undefined);
    });
    const pin = document.createElement('button');
    pin.className = `clip-mini${entry.pinned ? ' pinned' : ''}`;
    pin.textContent = entry.pinned ? '已钉' : '钉住';
    pin.addEventListener('click', () => {
      void api?.clipboardPin(entry.id).then((next) => { state = next; renderClipboard(); }).catch(() => undefined);
    });
    const remove = document.createElement('button');
    remove.className = 'clip-mini';
    remove.textContent = '删';
    remove.addEventListener('click', () => {
      void api?.clipboardRemove(entry.id).then((next) => { state = next; renderClipboard(); }).catch(() => undefined);
    });
    buttons.append(copy, pin, remove);
    meta.append(time, buttons);
    row.append(text, meta);
    list.append(row);
  }
}

function currentResult(): EfficiencySearchResult | undefined {
  return results[activeIndex];
}

function bind(): void {
  $('close-button').addEventListener('click', closePalette);
  $('back-button').addEventListener('click', () => setView('results'));
  search.addEventListener('input', () => { activeIndex = 0; void refreshResults(); });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = Math.min(results.length - 1, activeIndex + 1);
      renderResults();
      resultList.querySelector('.result-row.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 1);
      renderResults();
      resultList.querySelector('.result-row.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      const result = currentResult();
      if (result?.itemId) void performAction(result, event.shiftKey ? 'open-with' : 'reveal');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = currentResult();
      if (result) void performAction(result, result.builtin ? 'run' : result.category === 'mc-command' ? 'copy' : 'open');
    } else if (event.key === 'e' && event.altKey) {
      event.preventDefault();
      const result = currentResult();
      if (result?.itemId) void performAction(result, 'edit');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.activeElement !== search) closePalette();
  });
  $('safe-boost').addEventListener('click', () => {
    const button = $<HTMLButtonElement>('safe-boost');
    button.disabled = true;
    void api?.boostSafe().then((result) => {
      const box = $('boost-result');
      box.hidden = false;
      box.textContent = `${result.message}${result.freedBytes ? ` 估计释放 ${bytes(result.freedBytes)} 可用内存。` : ''}`;
      setMeter();
      showToast(result.message);
    }).catch((error: unknown) => showToast(error instanceof Error ? error.message : String(error), true))
      .finally(() => { button.disabled = false; });
  });
  $('system-boost').addEventListener('click', () => {
    $('boost-result').hidden = true;
    void loadProcesses();
  });
  $('snippet-add').addEventListener('click', () => {
    const input = $<HTMLInputElement>('snippet-input');
    const text = input.value.trim();
    if (!text) return;
    void api?.clipboardSnippet(text).then((next) => {
      input.value = '';
      state = next;
      renderClipboard();
      showToast('片段已钉住');
    }).catch((error: unknown) => showToast(error instanceof Error ? error.message : String(error), true));
  });
  $('snippet-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('snippet-add').click();
  });
  $('clipboard-clear').addEventListener('click', () => {
    void api?.clipboardClear().then((next) => {
      state = next;
      renderClipboard();
      showToast('已清空未固定的剪贴板记录');
    }).catch(() => undefined);
  });
  $('confirm-cancel').addEventListener('click', () => { confirmLayer.hidden = true; confirmAction = undefined; });
  $('confirm-ok').addEventListener('click', () => {
    const action = confirmAction;
    confirmLayer.hidden = true;
    confirmAction = undefined;
    if (action) void action();
  });
  let hadFocus = false;
  window.addEventListener('focus', () => { hadFocus = true; });
  window.addEventListener('blur', () => {
    if (!hadFocus) return;
    hadFocus = false;
    setTimeout(() => {
      if (!document.hasFocus() && confirmLayer.hidden) closePalette();
    }, 180);
  });
}

async function loadState(): Promise<void> {
  if (!api) return;
  try { state = await api.getState(); }
  catch { /* 首启空状态 */ }
}

bind();
void loadState().then(() => {
  void refreshResults();
  setMeter();
});
setInterval(() => { if (currentView === 'boost') setMeter(); }, 3000);

pet?.events.onEfficiencyPalette((view) => {
  setView(view);
});
pet?.events.onEfficiencyFocusSearch(() => {
  setView('results');
  setTimeout(() => search.focus(), 40);
});
pet?.events.onEfficiencyChanged((next) => {
  state = next;
  if (currentView === 'clipboard') renderClipboard();
  if (currentView === 'results') void refreshResults();
});
pet?.events.onEfficiencyToast((message) => showToast(message));
