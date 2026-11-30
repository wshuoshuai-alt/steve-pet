import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  Alarm, AlarmInput, AlarmSoundAsset, AlarmSoundConfig, AlarmsSnapshot, CardAlarmSound, CountdownState,
} from '../shared/contracts';
import {
  DEFAULT_ALARM_SOUND,
  alarmOccurrenceKey,
  describeAlarmRepeat,
  nextAlarmOccurrence,
  normalizeAlarmSound,
  normalizeCountdown,
  parseAlarmDate,
  parseAlarmTime,
  validateAlarmInput,
} from '../shared/alarms';
import type { LunarDateParts } from '../shared/contracts';

interface AlarmFile {
  version: 1;
  alarms: Alarm[];
  sounds: AlarmSoundAsset[];
  countdown: CountdownState;
}

export interface AlarmFireEvent {
  kind: 'alarm' | 'countdown';
  sourceId: string;
  title: string;
  body: string;
  sound: CardAlarmSound;
}

type FireHandler = (event: AlarmFireEvent) => void;

function normalizeLunar(value: unknown): LunarDateParts | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const year = Number(record.year);
  const month = Number(record.month);
  const day = Number(record.day);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return undefined;
  return { year, month, day, leap: Boolean(record.leap) };
}

function normalizeAlarm(value: unknown): Alarm | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const label = typeof record.label === 'string' ? record.label.trim().slice(0, 24) : '';
  const time = typeof record.time === 'string' ? record.time : '';
  if (!label || !parseAlarmTime(time)) return undefined;
  const repeat = record.repeat === 'once' || record.repeat === 'daily' || record.repeat === 'weekdays'
    || record.repeat === 'weekly' || record.repeat === 'yearly' ? record.repeat : 'daily';
  const date = typeof record.date === 'string' && parseAlarmDate(record.date) ? record.date : undefined;
  const lunar = normalizeLunar(record.lunar);
  const weekdays = Array.isArray(record.weekdays)
    ? record.weekdays.map(Number).filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6)
    : undefined;
  return {
    id: typeof record.id === 'string' && record.id ? record.id : randomUUID(),
    label,
    time,
    repeat,
    ...(date ? { date } : {}),
    calendar: record.calendar === 'lunar' ? 'lunar' : 'solar',
    ...(lunar ? { lunar } : {}),
    ...(weekdays ? { weekdays } : {}),
    sound: normalizeAlarmSound(record.sound as AlarmSoundConfig | undefined),
    enabled: record.enabled !== false,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
    ...(typeof record.lastFiredKey === 'string' ? { lastFiredKey: record.lastFiredKey } : {}),
  };
}

function normalizeSoundAsset(value: unknown): AlarmSoundAsset | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.fileName !== 'string' || typeof record.name !== 'string') return undefined;
  return {
    id: record.id,
    name: record.name.slice(0, 24),
    fileName: path.basename(record.fileName),
    durationMs: Math.max(0, Number(record.durationMs ?? 0)),
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
  };
}

function countdownLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} 分${seconds > 0 ? ` ${seconds} 秒` : ''}` : `${seconds} 秒`;
}

export class AlarmCenter {
  private alarms: Alarm[] = [];
  private sounds: AlarmSoundAsset[] = [];
  private countdown: CountdownState = {
    durationMs: 5 * 60_000,
    remainingMs: 5 * 60_000,
    status: 'idle',
    updatedAt: new Date().toISOString(),
    sound: { ...DEFAULT_ALARM_SOUND },
  };
  private timer: NodeJS.Timeout | undefined;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly soundDir: string,
    private readonly onFire: FireHandler,
  ) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<AlarmFile>;
      this.alarms = Array.isArray(raw.alarms) ? raw.alarms.map(normalizeAlarm).filter((item): item is Alarm => Boolean(item)) : [];
      this.sounds = Array.isArray(raw.sounds) ? raw.sounds.map(normalizeSoundAsset).filter((item): item is AlarmSoundAsset => Boolean(item)) : [];
      this.countdown = normalizeCountdown(raw.countdown as CountdownState | undefined);
      if (this.countdown.status === 'running' && this.countdown.endsAt && Date.parse(this.countdown.endsAt) <= Date.now()) {
        this.countdown = { ...this.countdown, status: 'finished', remainingMs: 0, updatedAt: new Date().toISOString() };
        await this.persist();
      }
    } catch {
      await this.persist();
    }
    await mkdir(this.soundDir, { recursive: true });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  snapshot(): AlarmsSnapshot {
    return {
      alarms: this.alarms.map((alarm) => ({ ...alarm, sound: { ...alarm.sound } })),
      sounds: this.sounds.map((sound) => ({ ...sound })),
      countdown: { ...this.countdown, sound: { ...this.countdown.sound } },
    };
  }

  async saveAlarm(input: AlarmInput, id?: string): Promise<AlarmsSnapshot> {
    const error = validateAlarmInput(input);
    if (error) throw new TypeError(error);
    if (input.sound.preset === 'custom' && !this.sounds.some((sound) => sound.id === input.sound.customId)) {
      throw new TypeError('自定义铃声不存在，请重新选择。');
    }
    const sound = normalizeAlarmSound(input.sound);
    const existing = id ? this.alarms.find((alarm) => alarm.id === id) : undefined;
    const alarm: Alarm = {
      id: existing?.id ?? randomUUID(),
      label: input.label.trim().slice(0, 24),
      time: input.time,
      repeat: input.repeat,
      ...(input.date ? { date: input.date } : {}),
      calendar: input.calendar === 'lunar' ? 'lunar' : 'solar',
      ...(input.lunar ? { lunar: input.lunar } : {}),
      ...(input.weekdays?.length ? { weekdays: input.weekdays.slice(0, 7) } : {}),
      sound,
      enabled: true,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      ...(existing?.lastFiredKey ? { lastFiredKey: existing.lastFiredKey } : {}),
    };
    this.alarms = existing
      ? this.alarms.map((item) => (item.id === existing.id ? alarm : item))
      : [...this.alarms, alarm].slice(-100);
    await this.persist();
    return this.snapshot();
  }

  async removeAlarm(id: string): Promise<AlarmsSnapshot> {
    this.alarms = this.alarms.filter((alarm) => alarm.id !== id);
    await this.persist();
    return this.snapshot();
  }

  async setEnabled(id: string, enabled: boolean): Promise<AlarmsSnapshot> {
    this.alarms = this.alarms.map((alarm) => (alarm.id === id ? { ...alarm, enabled } : alarm));
    await this.persist();
    return this.snapshot();
  }

  async saveSound(name: string, wavBase64: string, durationMs: number): Promise<AlarmsSnapshot> {
    const cleanName = name.trim().slice(0, 24);
    if (!cleanName) throw new TypeError('给铃声起个名字。');
    if (!/^[A-Za-z0-9+/=]+$/.test(wavBase64)) throw new TypeError('音频数据无效。');
    if (wavBase64.length > 24 * 1024 * 1024) throw new TypeError('截取后的铃声太大，请缩短时长。');
    const id = randomUUID();
    const fileName = `${id}.wav`;
    await mkdir(this.soundDir, { recursive: true });
    await writeFile(path.join(this.soundDir, fileName), Buffer.from(wavBase64, 'base64'));
    this.sounds = [...this.sounds, {
      id, name: cleanName, fileName, durationMs: Math.max(0, Math.round(durationMs)), createdAt: new Date().toISOString(),
    }].slice(-30);
    await this.persist();
    return this.snapshot();
  }

  async removeSound(id: string): Promise<AlarmsSnapshot> {
    const target = this.sounds.find((sound) => sound.id === id);
    this.sounds = this.sounds.filter((sound) => sound.id !== id);
    if (target) {
      try {
        await unlink(path.join(this.soundDir, target.fileName));
      } catch {
        // 文件已经不在就忽略。
      }
    }
    const fallback = (sound: AlarmSoundConfig): AlarmSoundConfig => (
      sound.preset === 'custom' && sound.customId === id ? { preset: 'iphone', volume: sound.volume } : sound
    );
    this.alarms = this.alarms.map((alarm) => ({ ...alarm, sound: fallback(alarm.sound) }));
    this.countdown = { ...this.countdown, sound: fallback(this.countdown.sound) };
    await this.persist();
    return this.snapshot();
  }

  async countdownStart(durationMs: number, sound: AlarmSoundConfig): Promise<AlarmsSnapshot> {
    const duration = Math.max(1000, Math.min(24 * 60 * 60_000, Math.round(durationMs)));
    const now = new Date();
    this.countdown = {
      durationMs: duration,
      remainingMs: duration,
      status: 'running',
      endsAt: new Date(now.getTime() + duration).toISOString(),
      updatedAt: now.toISOString(),
      sound: normalizeAlarmSound(sound),
    };
    await this.persist();
    return this.snapshot();
  }

  async countdownPause(): Promise<AlarmsSnapshot> {
    if (this.countdown.status !== 'running') return this.snapshot();
    const remaining = Math.max(0, (Date.parse(this.countdown.endsAt ?? '') || Date.now()) - Date.now());
    this.countdown = {
      ...this.countdown, status: 'paused', remainingMs: remaining, updatedAt: new Date().toISOString(),
      endsAt: undefined,
    };
    await this.persist();
    return this.snapshot();
  }

  async countdownResume(): Promise<AlarmsSnapshot> {
    if (this.countdown.status !== 'paused' && this.countdown.status !== 'finished') return this.snapshot();
    const remaining = this.countdown.status === 'paused' ? Math.max(1000, this.countdown.remainingMs) : this.countdown.durationMs;
    this.countdown = {
      ...this.countdown,
      remainingMs: remaining,
      status: 'running',
      endsAt: new Date(Date.now() + remaining).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.persist();
    return this.snapshot();
  }

  async countdownReset(): Promise<AlarmsSnapshot> {
    this.countdown = {
      durationMs: this.countdown.durationMs,
      remainingMs: this.countdown.durationMs,
      status: 'idle',
      updatedAt: new Date().toISOString(),
      sound: this.countdown.sound,
    };
    await this.persist();
    return this.snapshot();
  }

  private tick(): void {
    const now = new Date();
    const lookback = new Date(now.getTime() - 59_000);
    for (const alarm of this.alarms) {
      if (!alarm.enabled) continue;
      const next = nextAlarmOccurrence(alarm, lookback);
      if (!next || next.getTime() > now.getTime() || now.getTime() - next.getTime() >= 60_000) continue;
      const key = alarmOccurrenceKey(alarm, next);
      if (alarm.lastFiredKey === key) continue;
      this.alarms = this.alarms.map((item) => (item.id === alarm.id ? { ...item, lastFiredKey: key } : item));
      void this.persist();
      this.onFire({
        kind: 'alarm',
        sourceId: alarm.id,
        title: `闹钟：${alarm.label}`,
        body: `${alarm.time} · ${describeAlarmRepeat(alarm)}`,
        sound: this.cardSound(alarm.sound),
      });
    }

    if (this.countdown.status === 'running' && this.countdown.endsAt && Date.parse(this.countdown.endsAt) <= now.getTime()) {
      const sound = this.countdown.sound;
      const duration = this.countdown.durationMs;
      this.countdown = { ...this.countdown, status: 'finished', remainingMs: 0, updatedAt: now.toISOString(), endsAt: undefined };
      void this.persist();
      this.onFire({
        kind: 'countdown',
        sourceId: 'countdown',
        title: '倒计时结束',
        body: `${countdownLabel(duration)}到了。点“完成”收起这张卡。`,
        sound: this.cardSound(sound),
      });
    }
  }

  private cardSound(sound: AlarmSoundConfig): CardAlarmSound {
    if (sound.preset === 'custom') {
      const asset = this.sounds.find((item) => item.id === sound.customId);
      if (asset) {
        return {
          preset: 'custom',
          customUrl: `pet-alarm://custom/${encodeURIComponent(asset.fileName)}`,
          volume: sound.volume,
        };
      }
      return { preset: 'iphone', volume: sound.volume };
    }
    return { preset: sound.preset, volume: sound.volume };
  }

  private async persist(): Promise<void> {
    const file = JSON.stringify({
      version: 1, alarms: this.alarms, sounds: this.sounds, countdown: this.countdown,
    } satisfies AlarmFile, null, 2);
    await mkdir(path.dirname(this.filePath), { recursive: true });
    this.writeChain = this.writeChain.then(async () => {
      const temp = `${this.filePath}.tmp`;
      await writeFile(temp, file, 'utf8');
      await rename(temp, this.filePath);
    }).catch(() => {});
    return this.writeChain;
  }
}
