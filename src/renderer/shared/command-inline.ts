/**
 * 指令行内编辑：把 $(字段) 直接渲染成可点的控件，列表和效率坞共用。
 * 复制前的值就在这一行里改，不再弹「填写并复制」面板。
 */
import {
  commandFieldIssues, commandFieldVisibility, splitCommandOption,
  type CommandField, type EfficiencyItem,
} from '../../shared/efficiency';
import './command-inline.css';

export interface InlineCommand {
  element: HTMLElement;
  /** 当前行里选/填的值。 */
  values(): Record<string, string>;
  /** 复制前检查：有问题就返回，别把脏指令复制出去。 */
  issues(): { name: string; problem: string }[];
}

export interface InlineCommandOptions {
  /** 卡片太窄时只把前 N 个字段渲染成控件，其余按当前值显示成静态小标签，点「编辑」才能改。 */
  maxControls?: number;
  /** 指定哪些字段必须保留成控件（优先级高于 maxControls），例如「数值」不能让用户去弹窗里填。 */
  controlNames?: string[];
  /** 所有字段都必须可操作时置 true：像 base/GET 这种短值下拉再窄也保留，不做静态化。 */
  alwaysInteractive?: boolean;
}

const FIELD_TOKEN = /\$\(([^()\s]{1,24})\)/g;

export function createInlineCommand(item: EfficiencyItem, options: InlineCommandOptions = {}): InlineCommand {
  const fields = item.fields ?? [];
  const byName = new Map(fields.map((field) => [field.name, field]));
  const values: Record<string, string> = {};
  for (const field of fields) values[field.name] = field.value;

  const box = document.createElement('span');
  box.className = 'cmd-inline';

  const stop = (event: Event): void => { event.stopPropagation(); };
  let refreshVisibility = (): void => {};

  const controlFor = (field: CommandField): HTMLElement => {
    const current = values[field.name] ?? '';
    if (field.kind === 'list') {
      const select = document.createElement('select');
      select.className = 'cmd-inline-select';
      const optionValues = (field.options ?? []).map((raw) => splitCommandOption(raw).value);
      if (optionValues.length <= 2 && optionValues.every((value) => value.length <= 6)) {
        select.classList.add('cmd-inline-select-compact');
      }
      select.title = `下拉：${field.name}${field.note ? ` · ${field.note}` : ''}`;
      for (const raw of field.options ?? []) {
        const part = splitCommandOption(raw);
        const option = document.createElement('option');
        option.value = part.value;
        option.textContent = part.note ? `${part.value} · ${part.note}` : part.value;
        option.title = part.note || part.value;
        select.append(option);
      }
      const known = (field.options ?? []).map((raw) => splitCommandOption(raw).value);
      select.value = known.includes(current) ? current : (known[0] ?? '');
      values[field.name] = select.value;
      select.addEventListener('change', () => {
        values[field.name] = select.value;
        refreshVisibility();
      });
      select.addEventListener('click', stop);
      select.addEventListener('pointerdown', stop);
      return select;
    }
    if (field.kind === 'toggle') {
      const on = field.onText?.trim() || 'true';
      const off = field.offText?.trim() || 'false';
      const group = document.createElement('span');
      group.className = 'cmd-inline-toggle';
      group.title = `开关：${field.name}${field.note ? ` · ${field.note}` : ''}`;
      const words: Array<{ word: string; note: string }> = [
        { word: off, note: field.offNote?.trim() ?? '' },
        { word: on, note: field.onNote?.trim() ?? '' },
      ];
      if (values[field.name] !== on && values[field.name] !== off) values[field.name] = on;
      const buttons = words.map(({ word, note }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cmd-inline-word';
        button.dataset.word = word;
        button.textContent = word;
        button.title = note ? `${word} · ${note}` : word;
        button.addEventListener('click', () => {
          values[field.name] = word;
          for (const other of buttons) other.classList.toggle('is-on', other.dataset.word === word);
          refreshVisibility();
        });
        button.addEventListener('pointerdown', stop);
        // click 也要拦住：只拦 pointerdown 时 click 仍会冒泡到行级「打开」处理器，
        // 主进程会拿旧默认值跑一遍并广播刷新，把刚改的值冲掉。
        button.addEventListener('click', stop);
        return button;
      });
      for (const button of buttons) {
        button.classList.toggle('is-on', button.dataset.word === values[field.name]);
      }
      group.append(...buttons);
      return group;
    }
    const input = document.createElement('input');
    input.className = 'cmd-inline-input';
    input.value = current;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.title = field.kind === 'number'
      ? `数字：${field.name}${typeof field.min === 'number' || typeof field.max === 'number'
        ? `（${typeof field.min === 'number' ? field.min : '不限'} – ${typeof field.max === 'number' ? field.max : '不限'}）`
        : ''}${field.note ? ` · ${field.note}` : ''}`
      : `文本：${field.name}${field.note ? ` · ${field.note}` : ''}`;
    if (!current) input.placeholder = field.name;
    if (field.kind === 'number') {
      input.inputMode = 'numeric';
      input.classList.add('cmd-inline-number');
    } else {
      input.classList.add('cmd-inline-text');
    }
    input.addEventListener('input', () => {
      values[field.name] = input.value;
      refreshVisibility();
    });
    input.addEventListener('click', stop);
    input.addEventListener('pointerdown', stop);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      // 行内改值按 Esc 只退出输入框，别把整个搜索面板关掉把改到一半的值丢了。
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); input.blur(); }
    });
    return input;
  };

  const fieldElements = new Map<string, HTMLElement[]>();
  const staticElements: Array<{ name: string; element: HTMLElement }> = [];
  const registerFieldElement = (name: string, element: HTMLElement): void => {
    const list = fieldElements.get(name) ?? [];
    list.push(element);
    fieldElements.set(name, list);
  };

  let cursor = 0;
  let controls = 0;
  for (const match of item.target.matchAll(FIELD_TOKEN)) {
    const index = match.index ?? 0;
    if (index > cursor) box.append(document.createTextNode(item.target.slice(cursor, index)));
    cursor = index + match[0].length;
    const name = match[1] ?? '';
    const field = byName.get(name);
    if (!field) {
      box.append(document.createTextNode(match[0]));
      continue;
    }
    const mustControl = options.alwaysInteractive || (options.controlNames?.includes(field.name) ?? false);
    if (!mustControl && options.maxControls !== undefined && controls >= options.maxControls) {
      const staticValue = document.createElement('span');
      staticValue.className = 'cmd-inline-static';
      staticValue.textContent = values[field.name] ?? '';
      staticValue.title = `字段：${field.name}${field.note ? ` · ${field.note}` : ''}（点「编辑」可改）`;
      registerFieldElement(field.name, staticValue);
      staticElements.push({ name: field.name, element: staticValue });
      box.append(staticValue);
      continue;
    }
    const control = controlFor(field);
    registerFieldElement(field.name, control);
    box.append(control);
    controls += 1;
  }
  if (cursor < item.target.length) box.append(document.createTextNode(item.target.slice(cursor)));

  refreshVisibility = (): void => {
    const visibility = commandFieldVisibility(fields, values);
    for (const [name, elements] of fieldElements) {
      const visible = visibility[name] !== false;
      for (const element of elements) {
        element.classList.toggle('cmd-inline-hidden', !visible);
        if (visible) element.removeAttribute('aria-hidden');
        else element.setAttribute('aria-hidden', 'true');
      }
    }
    for (const entry of staticElements) entry.element.textContent = values[entry.name] ?? '';
  };
  refreshVisibility();

  return {
    element: box,
    values: () => ({ ...values }),
    issues: () => commandFieldIssues(fields.map((field) => ({ ...field, value: values[field.name] ?? '' }))),
  };
}
