/**
 * MC 指令填值面板：小屋效率页和效率坞共用。
 * 只负责"把 $(字段) 填好再复制"这一步，复制走 onCopy 回调（主进程写剪贴板并记住这次的值）。
 */
import {
  commandFieldIssues, renderCommandText, type CommandField, type EfficiencyItem,
} from '../../shared/efficiency';
import './command-panel.css';

export interface CommandPanelOptions {
  item: EfficiencyItem;
  onCopy: (values: Record<string, string>) => Promise<{ ok: boolean; message: string }>;
  onToast?: (message: string, isError?: boolean) => void;
  onClosed?: () => void;
}

let activeMask: HTMLElement | undefined;
let activeEscape: ((event: KeyboardEvent) => void) | undefined;

export function closeCommandPanel(): void {
  if (activeEscape) {
    document.removeEventListener('keydown', activeEscape, true);
    activeEscape = undefined;
  }
  activeMask?.remove();
  activeMask = undefined;
}

export function isCommandPanelOpen(): boolean {
  return Boolean(activeMask);
}

function decimalsOf(step: number): number {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

function clampNumber(value: number, field: CommandField): number {
  const min = typeof field.min === 'number' ? field.min : -Infinity;
  const max = typeof field.max === 'number' ? field.max : Infinity;
  return Math.min(max, Math.max(min, value));
}

function sanitizeNumericInput(text: string): string {
  const stripped = text.replace(/[^0-9.\-]/g, '');
  const negative = stripped.startsWith('-');
  const body = stripped.replace(/-/g, '');
  const dot = body.indexOf('.');
  const digits = dot < 0 ? body : `${body.slice(0, dot)}.${body.slice(dot + 1).replace(/\./g, '')}`;
  return negative ? `-${digits}` : digits;
}

function spacerNode(): HTMLElement {
  const spacer = document.createElement('span');
  spacer.className = 'cmdc-step cmdc-step-spacer';
  spacer.setAttribute('aria-hidden', 'true');
  return spacer;
}

function kindTag(text: string): HTMLElement {
  const tag = document.createElement('span');
  tag.className = 'cmdc-kindtag';
  tag.textContent = text;
  return tag;
}

const KIND_WORD: Record<string, string> = {
  number: '数字', list: '下拉', toggle: '开关', text: '文本',
};

function previewInto(target: HTMLElement, command: string, values: Record<string, string>, fields: CommandField[]): void {
  target.textContent = '';
  const label = document.createElement('span');
  label.className = 'cmdc-preview-label';
  label.textContent = '复制出去的就是这一条';
  target.append(label);
  const line = document.createElement('div');
  const pattern = /\$\(([^()\s]{1,24})\)/g;
  let cursor = 0;
  for (const match of command.matchAll(pattern)) {
    const index = match.index ?? 0;
    line.append(command.slice(cursor, index));
    cursor = index + match[0].length;
    const name = match[1] ?? '';
    const filled = (values[name] ?? '').trim();
    if (filled) {
      line.append(filled);
      continue;
    }
    // 只有空着的字段才标出来，填好的值跟指令正文同一个颜色。
    const gap = document.createElement('span');
    gap.className = 'cmdc-gap';
    gap.textContent = `$(${name})`;
    const field = fields.find((entry) => entry.name === name);
    gap.title = `字段「${name}」${field ? `（${KIND_WORD[field.kind] ?? '文本'}）` : ''}还没填`;
    line.append(gap);
  }
  line.append(command.slice(cursor));
  target.append(line);
}

export function openCommandPanel(options: CommandPanelOptions): void {
  const fields = options.item.fields ?? [];
  if (!fields.length) return;
  closeCommandPanel();

  const values: Record<string, string> = {};
  for (const field of fields) values[field.name] = field.value;

  const mask = document.createElement('div');
  mask.className = 'cmdc-mask';

  const panel = document.createElement('div');
  panel.className = 'cmdc-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'cmdc-head';
  const title = document.createElement('div');
  title.className = 'cmdc-title';
  title.textContent = '填好再用';
  const subtitle = document.createElement('span');
  subtitle.className = 'cmdc-subtitle';
  subtitle.textContent = `· ${options.item.name}`;
  title.append(subtitle);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cmdc-close';
  close.title = '关闭（Esc）';
  close.textContent = '×';
  close.addEventListener('click', () => finish());
  head.append(title, close);

  const body = document.createElement('div');
  body.className = 'cmdc-body';
  const preview = document.createElement('div');
  preview.className = 'cmdc-preview';

  // 首次聚焦落在第一个可操作控件上；开关的同步函数也在这里登记，改完值统一刷新按钮态。
  const focusables: HTMLElement[] = [];
  const syncers: Array<() => void> = [];

  let busy = false;

  const refresh = (): void => {
    previewInto(preview, options.item.target, values, fields);
    for (const sync of syncers) sync();
    // 数字超范围、下拉/开关值不合法、空着——一律拦住，不许复制出去脏指令。
    const problems = commandFieldIssues(fields.map((field) => ({ ...field, value: values[field.name] ?? '' })));
    copy.disabled = busy || problems.length > 0;
    if (problems.length) {
      hint.textContent = `${problems.length} 个字段还不对：${problems[0]!.name} ${problems[0]!.problem}`;
      hint.dataset.warn = '1';
    } else {
      hint.textContent = '回车复制，Esc 关闭；这里填的值下次会记住';
      hint.dataset.warn = '0';
    }
  };

  for (const field of fields) {
    const row = document.createElement('div');
    row.className = 'cmdc-row';
    const label = document.createElement('label');
    label.className = 'cmdc-label';
    label.textContent = field.name;
    label.htmlFor = `cmdc-input-${field.name}`;
    label.title = field.kind === 'number' ? '数字字段，可用 − / + 或直接输入'
      : field.kind === 'list' ? '下拉字段，从固定选项里挑一个'
        : field.kind === 'toggle' ? '开关字段，两边各一个词'
          : '文本字段';

    if (field.kind === 'list') {
      const wrapper = document.createElement('div');
      wrapper.className = 'cmdc-stepper';
      const select = document.createElement('select');
      select.className = 'cmdc-input cmdc-select';
      select.id = `cmdc-input-${field.name}`;
      const options = field.options ?? [];
      for (const option of options) {
        const entry = document.createElement('option');
        entry.value = option;
        entry.textContent = option;
        select.append(entry);
      }
      if (options.includes(field.value)) select.value = field.value;
      else if (options[0]) select.value = options[0];
      values[field.name] = select.value;
      select.addEventListener('change', () => {
        values[field.name] = select.value;
        refresh();
      });
      select.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        if (!copy.disabled) void submit();
      });
      wrapper.append(spacerNode(), select, kindTag('下拉'));
      row.append(label, wrapper);
      focusables.push(select);
    } else if (field.kind === 'toggle') {
      const on = field.onText?.trim() || 'true';
      const off = field.offText?.trim() || 'false';
      if (values[field.name] !== on && values[field.name] !== off) values[field.name] = on;
      const wrapper = document.createElement('div');
      wrapper.className = 'cmdc-stepper';
      const group = document.createElement('div');
      group.className = 'cmdc-toggle';
      group.id = `cmdc-input-${field.name}`;
      const buttons = [off, on].map((word) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cmdc-toggle-option';
        button.textContent = word;
        button.addEventListener('click', () => {
          values[field.name] = word;
          refresh();
        });
        return button;
      });
      syncers.push(() => {
        for (const button of buttons) {
          button.classList.toggle('is-on', button.textContent === (values[field.name] ?? ''));
        }
      });
      group.append(...buttons);
      wrapper.append(spacerNode(), group, kindTag('开关'));
      row.append(label, wrapper);
      focusables.push(buttons[0]!);
    } else {
      const input = document.createElement('input');
      input.className = 'cmdc-input';
      input.id = `cmdc-input-${field.name}`;
      input.value = field.value;
      input.spellcheck = false;
      input.autocomplete = 'off';
      if (field.kind === 'number') {
        input.inputMode = 'numeric';
        input.addEventListener('input', () => {
          const cleaned = sanitizeNumericInput(input.value);
          if (cleaned !== input.value) input.value = cleaned;
          values[field.name] = cleaned;
          refresh();
        });
        const step = field.step && Number.isFinite(field.step) ? field.step : 1;
        const applyDelta = (direction: 1 | -1): void => {
          const current = Number(input.value.trim());
          const base = Number.isFinite(current) ? current : 0;
          const next = clampNumber(base + direction * Math.abs(step), field);
          input.value = next.toFixed(decimalsOf(step));
          values[field.name] = input.value;
          refresh();
        };
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.className = 'cmdc-step';
        minus.textContent = '−';
        minus.title = `减 ${step}`;
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'cmdc-step';
        plus.textContent = '+';
        plus.title = `加 ${step}`;
        for (const [button, direction] of [[minus, -1], [plus, 1]] as Array<[HTMLButtonElement, 1 | -1]>) {
          button.addEventListener('click', () => applyDelta(direction));
          // 按住连点：400ms 后每 90ms 一步，长按改数值不用点很多下。
          let timer: number | undefined;
          let repeat: number | undefined;
          const stop = (): void => {
            if (timer !== undefined) window.clearTimeout(timer);
            if (repeat !== undefined) window.clearInterval(repeat);
            timer = undefined;
            repeat = undefined;
          };
          button.addEventListener('pointerdown', () => {
            stop();
            timer = window.setTimeout(() => {
              repeat = window.setInterval(() => applyDelta(direction), 90);
            }, 400);
          });
          for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'blur'] as const) {
            button.addEventListener(event, stop);
          }
        }
        const stepper = document.createElement('div');
        stepper.className = 'cmdc-stepper';
        stepper.append(minus, input, plus);
        row.append(label, stepper);
      } else {
        input.addEventListener('input', () => {
          values[field.name] = input.value;
          refresh();
        });
        // 文本字段也套一层，左侧留出和 − 按钮等宽的空白，输入框和数字行严格对齐。
        const wrapper = document.createElement('div');
        wrapper.className = 'cmdc-stepper';
        wrapper.append(spacerNode(), input, kindTag('文本'));
        row.append(label, wrapper);
      }
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        if (!copy.disabled) void submit();
      });
      focusables.push(input);
    }
    body.append(row);
  }

  body.append(preview);

  const foot = document.createElement('div');
  foot.className = 'cmdc-foot';
  const hint = document.createElement('span');
  hint.className = 'cmdc-hint';
  const actions = document.createElement('div');
  actions.className = 'cmdc-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'cmdc-button';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => finish());
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'cmdc-button cmdc-button-primary';
  copy.textContent = '复制';
  copy.addEventListener('click', () => void submit());
  actions.append(cancel, copy);
  foot.append(hint, actions);

  panel.append(head, body, foot);
  mask.append(panel);

  async function submit(): Promise<void> {
    if (busy) return;
    busy = true;
    copy.disabled = true;
    try {
      const result = await options.onCopy({ ...values });
      options.onToast?.(result.message || (result.ok ? '已复制指令' : '复制失败'), !result.ok);
      if (result.ok) finish();
    } catch (error) {
      options.onToast?.(error instanceof Error ? error.message : String(error), true);
    } finally {
      busy = false;
      refresh();
    }
  }

  function finish(): void {
    closeCommandPanel();
    options.onClosed?.();
  }

  mask.addEventListener('pointerdown', (event) => {
    if (event.target === mask) finish();
  });
  activeEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish();
  };
  document.addEventListener('keydown', activeEscape, true);

  document.body.append(mask);
  activeMask = mask;
  refresh();
  const first = focusables[0];
  if (first) {
    first.focus();
    if (first instanceof HTMLInputElement) first.select();
  }
}

/** 渲染默认值后的指令文本，列表里展示时用。 */
export function commandPreviewText(item: EfficiencyItem): string {
  const values: Record<string, string> = {};
  for (const field of item.fields ?? []) values[field.name] = field.value;
  return renderCommandText(item.target, values);
}
