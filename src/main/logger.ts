import { appendFile, mkdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_KEEP = 2;

// 追加式 JSONL 日志。原来只 append 不轮转，跑久了会无限长；
// 现在按大小滚动（app.log → app.log.1 → app.log.2），最多保留 keep 份旧文件。
export class JsonLogger {
  private filePath: string;
  private initialized = false;
  private maxBytes: number;
  private keep: number;

  constructor(filePath: string, maxBytes = DEFAULT_MAX_BYTES, keep = DEFAULT_KEEP) {
    this.filePath = filePath;
    this.maxBytes = maxBytes;
    this.keep = keep;
  }

  private async ensureDir(): Promise<void> {
    if (this.initialized) return;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    this.initialized = true;
  }

  private async rotateIfNeeded(): Promise<void> {
    const current = await stat(this.filePath).catch(() => undefined);
    if (!current || current.size < this.maxBytes) return;
    for (let index = this.keep - 1; index >= 1; index -= 1) {
      await rename(`${this.filePath}.${index}`, `${this.filePath}.${index + 1}`).catch(() => undefined);
    }
    await rename(this.filePath, `${this.filePath}.1`).catch(() => undefined);
  }

  async write(level: string, event: string, data: Record<string, unknown> = {}): Promise<void> {
    try {
      await this.ensureDir();
      await this.rotateIfNeeded();
      const entry = {
        timestamp: new Date().toISOString(),
        level,
        event,
        ...data,
      };
      await appendFile(this.filePath, JSON.stringify(entry) + '\n', 'utf8');
    } catch {
      // 日志写入失败不应该影响主程序
    }
  }

  /** 测试/维护用：删掉当前日志和所有滚动副本。 */
  async clear(): Promise<void> {
    await unlink(this.filePath).catch(() => undefined);
    for (let index = 1; index <= this.keep; index += 1) {
      await unlink(`${this.filePath}.${index}`).catch(() => undefined);
    }
  }
}
