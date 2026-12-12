/**
 * 批量导入对话框：粘贴 JSON / 逐行「名称 | 指令」，逐条校验后入库。
 * 独立成模块，小屋工具栏只负责打开它。
 */
import {
  coerceEfficiencyImportItem,
  efficiencyImportTemplateCsv,
  parseEfficiencyImportPayload,
  type EfficiencyImportFailure,
} from '../../shared/efficiency-import';
import type { EfficiencyCategory } from '../../shared/efficiency';

const api = window.petAPI;

export interface EfficiencyImportDialogOptions {
  defaultCategory?: EfficiencyCategory;
  /** 全部处理完后回调（无论成功几条），用来刷新列表。 */
  onDone?: () => void | Promise<void>;
}

function failureLine(failure: EfficiencyImportFailure): string {
  const name = failure.name ? `「${failure.name}」` : '';
  return `第 ${failure.index} 条${name}：${failure.message}`;
}

export function openEfficiencyImportDialog(options: EfficiencyImportDialogOptions = {}): void {
  const defaultCategory = options.defaultCategory ?? 'mc-command';
  if (typeof document === 'undefined') return;
  const dialog = document.createElement('dialog');
  dialog.className = 'eff-dialog eff-import-dialog';
  dialog.innerHTML = `
    <div class="eff-dialog-form">
      <div class="mc-section-title">批量导入</div>
      <div class="mc-hint eff-import-hint">Excel 表格一行一条指令：同一指令的「名称 / 指令原文」只写在第一行，下面几行只填字段名、类型和默认值；没有字段的指令写一行就够。也可以直接把 Excel 里选中的单元格 Ctrl+C 粘进来。</div>
      <textarea class="mc-input eff-import-text" spellcheck="false" placeholder="名称&#9;指令原文&#9;条目备注&#9;字段名&#9;类型&#9;默认值&#9;字段备注&#9;下拉选项&#9;最小值&#9;最大值&#9;步长&#9;开值&#9;关值&#9;开备注&#9;关备注"></textarea>
      <div class="eff-import-preview" data-role="preview" hidden></div>
      <div class="eff-import-tools">
        <label class="mc-button mc-button-quiet eff-import-file">选择 CSV 文件<input type="file" accept=".csv,.tsv,.txt,.json,text/csv,text/plain,application/json" hidden></label>
        <button type="button" class="mc-button mc-button-quiet" data-role="template">下载 Excel 模板</button>
        <button type="button" class="mc-button mc-button-quiet" data-role="edit-again" hidden>手动编辑</button>
        <span class="mc-hint">Excel 里「另存为 → CSV UTF-8」，或在表格里选中区域复制后直接粘到上面。</span>
      </div>
      <div class="eff-import-report" data-role="report" hidden></div>
      <div class="mc-form-actions">
        <span class="mc-hint" data-role="hint">导入前逐条校验，失败的那条不会入库。</span>
        <div class="mc-row">
          <button type="button" class="mc-button mc-button-quiet" data-role="cancel">关闭</button>
          <button type="button" class="mc-button" data-role="import">开始导入</button>
        </div>
      </div>
    </div>
  `;

  const textarea = dialog.querySelector<HTMLTextAreaElement>('.eff-import-text');
  const report = dialog.querySelector<HTMLElement>('[data-role="report"]');
  const hint = dialog.querySelector<HTMLElement>('[data-role="hint"]');
  const importButton = dialog.querySelector<HTMLButtonElement>('[data-role="import"]');
  const cancelButton = dialog.querySelector<HTMLButtonElement>('[data-role="cancel"]');
  const fileInput = dialog.querySelector<HTMLInputElement>('input[type="file"]');
  const preview = dialog.querySelector<HTMLElement>('[data-role="preview"]');
  const editAgain = dialog.querySelector<HTMLButtonElement>('[data-role="edit-again"]');
  if (!textarea || !report || !hint || !importButton || !cancelButton) return;

  const setHint = (text: string, error = false): void => {
    hint.textContent = text;
    hint.classList.toggle('error', error);
  };

  let pendingEntries: unknown[] | null = null;

  const clearPreview = (): void => {
    pendingEntries = null;
    if (preview) {
      preview.hidden = true;
      preview.textContent = '';
    }
    textarea.hidden = false;
    if (editAgain) editAgain.hidden = true;
  };

  const showPreview = (entries: unknown[], label: string): void => {
    pendingEntries = entries;
    if (preview) {
      preview.hidden = false;
      preview.textContent = '';
      const title = document.createElement('div');
      title.className = 'eff-import-preview-title';
      title.textContent = `${label}：共 ${entries.length} 条`;
      preview.append(title);
      entries.forEach((entry, index) => {
        const source = entry as Record<string, unknown> | undefined;
        const name = typeof source?.name === 'string' && source.name.trim() ? source.name.trim() : `第 ${index + 1} 条`;
        const fieldCount = Array.isArray(source?.fields) ? source.fields.length : 0;
        const line = document.createElement('div');
        line.textContent = `${index + 1}. ${name}${fieldCount ? ` · ${fieldCount} 个字段` : ' · 无字段'}`;
        preview.append(line);
      });
    }
    textarea.hidden = true;
    if (editAgain) editAgain.hidden = false;
    setHint('已解析，确认无误后点「开始导入」。');
  };

  dialog.querySelector('[data-role="template"]')?.addEventListener('click', () => {
    clearPreview();
    const csv = efficiencyImportTemplateCsv();
    textarea.value = csv;
    textarea.scrollTop = 0;
    textarea.scrollLeft = 0;
    try {
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'MC指令导入模板.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setHint('模板已填入，同时在下载目录生成了一份 CSV，直接用 Excel 打开改。');
    } catch {
      setHint('模板已填入上面的文本框，复制到 Excel 里改就行。');
    }
  });

  textarea.addEventListener('input', () => {
    if (pendingEntries) clearPreview();
  });

  textarea.addEventListener('paste', () => {
    requestAnimationFrame(() => {
      textarea.scrollTop = 0;
      textarea.scrollLeft = 0;
    });
  });

  editAgain?.addEventListener('click', () => {
    clearPreview();
    textarea.focus();
  });

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void file.text().then((content) => {
      try {
        const entries = parseEfficiencyImportPayload(content, defaultCategory);
        showPreview(entries, file.name);
      } catch (error) {
        clearPreview();
        textarea.value = content;
        setHint(error instanceof Error ? error.message : String(error), true);
      }
    }).catch((error: unknown) => setHint(error instanceof Error ? error.message : String(error), true));
  });

  cancelButton.addEventListener('click', () => dialog.close());

  let running = false;
  importButton.addEventListener('click', () => {
    if (running) return;
    let entries: unknown[];
    try {
      entries = pendingEntries ?? parseEfficiencyImportPayload(textarea.value, defaultCategory);
    } catch (error) {
      setHint(error instanceof Error ? error.message : String(error), true);
      return;
    }
    if (entries.length > 60) {
      setHint(`一次最多 60 条，当前 ${entries.length} 条，先拆开再导入。`, true);
      return;
    }
    if (!api) {
      setHint('桌宠接口还没准备好，稍后再试。', true);
      return;
    }

    running = true;
    importButton.disabled = true;
    cancelButton.disabled = true;
    importButton.textContent = '导入中…';
    report.hidden = true;
    report.textContent = '';
    void (async () => {
      const failures: EfficiencyImportFailure[] = [];
      let added = 0;
      for (let index = 0; index < entries.length; index += 1) {
        const raw = entries[index] as Record<string, unknown> | undefined;
        const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
        setHint(`正在导入 ${index + 1}/${entries.length}…`);
        try {
          const input = coerceEfficiencyImportItem(entries[index], defaultCategory);
          await api.efficiency.addItem(input);
          added += 1;
        } catch (error) {
          failures.push({
            index: index + 1,
            name,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      running = false;
      importButton.disabled = false;
      cancelButton.disabled = false;
      importButton.textContent = '开始导入';
      report.hidden = false;
      report.textContent = '';
      const summary = document.createElement('div');
      summary.className = failures.length ? 'eff-import-summary error' : 'eff-import-summary';
      summary.textContent = failures.length
        ? `已导入 ${added} 条，失败 ${failures.length} 条（共 ${entries.length} 条）`
        : `已导入 ${added} 条`;
      report.append(summary);
      for (const failure of failures) {
        const line = document.createElement('div');
        line.className = 'eff-import-failure';
        line.textContent = failureLine(failure);
        report.append(line);
      }
      setHint(failures.length ? '有失败的条目，看下面原因；修正后再导一次。' : '全部导入完成。', failures.length > 0);
      if (!failures.length) {
        pendingEntries = null;
        textarea.value = '';
        importButton.disabled = true;
        importButton.textContent = '已导入';
      }
      try {
        await options.onDone?.();
      } catch {
        // 刷新失败不影响导入结果
      }
    })();
  });

  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('cancel', () => dialog.close());
  document.body.append(dialog);
  dialog.showModal();
  textarea.focus();
}
