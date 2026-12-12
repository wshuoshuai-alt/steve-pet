import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ITEM_CATALOG, EFFECT_ICONS, EFFECT_NAMES, type SurvivalEffect, type SurvivalSnapshot } from '../shared/mc-catalog';

interface PersistedSurvival {
  health: number;
  hunger: number;
  saturation: number;
  exhaustion: number;
  air: number;
  absorption: number;
  fireTicks: number;
  effects: Array<{ id: string; amplifier: number; endsAt: string }>;
  dead: boolean;
  respawnAt?: string;
}

export interface SurvivalEnvironment {
  inWater: boolean;
  inLava: boolean;
}

export interface SurvivalEvents {
  onChange?: (snapshot: SurvivalSnapshot) => void;
  onDamage?: (amount: number, source: string, health: number) => void;
  onDeath?: () => void;
  onRespawn?: () => void;
}

const MAX_HEALTH = 20;
const MAX_HUNGER = 20;
const MAX_AIR_MS = 15_000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function nowIso(): string { return new Date().toISOString(); }

export class SurvivalEngine {
  private health = MAX_HEALTH;
  private hunger = MAX_HUNGER;
  private saturation = 5;
  private exhaustion = 0;
  private air = MAX_AIR_MS;
  private absorption = 0;
  private fireTicks = 0;
  private effects: Array<{ id: string; amplifier: number; endsAt: number; name: string; icon: string }> = [];
  private dead = false;
  private respawnAt = 0;
  private armorPoints = 0;
  private armorToughness = 0;
  private environment: SurvivalEnvironment = { inWater: false, inLava: false };
  private lastRegenAt = 0;
  private lastNaturalRegenAt = 0;
  private lastStarveAt = 0;
  private lastFireDamageAt = 0;
  private lastPoisonAt = 0;
  private lastMetabolicAt = 0;
  private lastPersistAt = 0;
  /** 办公模式暂停：代谢、伤害、状态效果全部冻结，退出后从原数值继续。 */
  private paused = false;
  private pausedAt = 0;

  constructor(private readonly file: string, private readonly events: SurvivalEvents = {}) {}

  async restore(): Promise<void> {
    try {
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedSurvival>;
      if (typeof parsed.health === 'number') this.health = clamp(parsed.health, 0, MAX_HEALTH);
      if (typeof parsed.hunger === 'number') this.hunger = clamp(parsed.hunger, 0, MAX_HUNGER);
      if (typeof parsed.saturation === 'number') this.saturation = clamp(parsed.saturation, 0, MAX_HUNGER);
      if (typeof parsed.exhaustion === 'number') this.exhaustion = clamp(parsed.exhaustion, 0, 40);
      if (typeof parsed.air === 'number') this.air = clamp(parsed.air, 0, MAX_AIR_MS);
      if (typeof parsed.absorption === 'number') this.absorption = clamp(parsed.absorption, 0, 40);
      if (typeof parsed.fireTicks === 'number') this.fireTicks = clamp(parsed.fireTicks, 0, 400);
      if (Array.isArray(parsed.effects)) {
        this.effects = parsed.effects
          .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.endsAt === 'string' && EFFECT_ICONS[entry.id])
          .map((entry) => ({ id: entry.id, amplifier: Math.max(0, Math.floor(entry.amplifier)), endsAt: Date.parse(entry.endsAt), name: EFFECT_NAMES[entry.id] ?? entry.id, icon: EFFECT_ICONS[entry.id]! }))
          .filter((entry) => Number.isFinite(entry.endsAt) && entry.endsAt > Date.now());
      }
      this.dead = Boolean(parsed.dead);
      this.respawnAt = parsed.respawnAt ? Date.parse(parsed.respawnAt) : 0;
      if (this.dead && (!this.respawnAt || this.respawnAt < Date.now())) {
        this.respawnAt = Date.now() + 3000;
      }
      this.health = clamp(this.health, 0, MAX_HEALTH);
    } catch { /* 首次启动使用新角色状态 */ }
    this.emit();
  }

  snapshot(): SurvivalSnapshot {
    const effects: SurvivalEffect[] = this.effects.map((effect) => ({
      id: effect.id,
      name: effect.name,
      amplifier: effect.amplifier,
      endsAt: new Date(effect.endsAt).toISOString(),
      icon: effect.icon,
    }));
    return {
      health: Math.max(0, Math.round(this.health * 10) / 10),
      maxHealth: MAX_HEALTH,
      absorption: Math.round(this.absorption * 10) / 10,
      hunger: Math.max(0, Math.round(this.hunger * 10) / 10),
      saturation: Math.max(0, Math.round(this.saturation * 10) / 10),
      exhaustion: Math.max(0, Math.round(this.exhaustion * 10) / 10),
      air: Math.max(0, Math.round(this.air)),
      maxAir: MAX_AIR_MS,
      armorPoints: this.armorPoints,
      armorToughness: this.armorToughness,
      effects,
      dead: this.dead,
      inWater: this.environment.inWater,
      inLava: this.environment.inLava,
      onFire: this.fireTicks > 0,
      respawnAt: this.dead && this.respawnAt ? new Date(this.respawnAt).toISOString() : undefined,
    };
  }

  setArmor(points: number, toughness: number): void {
    this.armorPoints = Math.max(0, Math.round(points));
    this.armorToughness = Math.max(0, toughness);
    this.emit();
  }

  setEnvironment(environment: SurvivalEnvironment): void {
    const changed = environment.inWater !== this.environment.inWater || environment.inLava !== this.environment.inLava;
    this.environment = environment;
    if (changed) this.emit();
  }

  setPaused(paused: boolean, now = Date.now()): void {
    if (paused === this.paused) return;
    if (paused) {
      this.paused = true;
      this.pausedAt = now;
      this.lastMetabolicAt = now;
      return;
    }
    const pausedFor = Math.max(0, now - this.pausedAt);
    this.paused = false;
    this.pausedAt = 0;
    this.lastMetabolicAt = now;
    // 把依赖绝对时间的计时点整体后移，办公期间状态效果、自然回血和伤害冷却都不流逝。
    this.lastRegenAt += pausedFor;
    this.lastNaturalRegenAt += pausedFor;
    this.lastStarveAt += pausedFor;
    this.lastFireDamageAt += pausedFor;
    this.lastPoisonAt += pausedFor;
    if (this.respawnAt) this.respawnAt += pausedFor;
    for (const effect of this.effects) effect.endsAt += pausedFor;
    this.emit();
  }

  tick(now = Date.now()): void {
    if (this.paused) {
      this.lastMetabolicAt = now;
      return;
    }
    if (this.dead) {
      if (this.respawnAt && now >= this.respawnAt) this.respawn(now);
      return;
    }
    this.pruneEffects(now);

    // 桌面版轻量代谢：满饥饿约 15 分钟掉 1 点（约 5 小时见底）；活动额外消耗见 addExhaustion。
    if (!this.lastMetabolicAt) this.lastMetabolicAt = now;
    const metabolicMs = Math.min(2000, now - this.lastMetabolicAt);
    this.lastMetabolicAt = now;
    this.addExhaustionRaw(0.0045 * metabolicMs / 1000);
    this.applyHungerEffect(metabolicMs);

    if (this.environment.inLava) {
      this.damage(4, 'lava');
      this.fireTicks = Math.max(this.fireTicks, 300);
    } else if (this.environment.inWater) {
      if (!this.hasEffect('water_breathing')) {
        this.air = Math.max(0, this.air - 500);
        if (this.air <= 0 && now - this.lastStarveAt >= 1000) {
          this.lastStarveAt = now;
          this.damage(2, 'drown');
        }
      } else {
        this.air = Math.min(MAX_AIR_MS, this.air + 1000);
      }
    } else {
      this.air = Math.min(MAX_AIR_MS, this.air + 2500);
    }

    if (this.fireTicks > 0) {
      this.fireTicks = Math.max(0, this.fireTicks - 500);
      if (now - this.lastFireDamageAt >= 1000) {
        this.lastFireDamageAt = now;
        if (!this.hasEffect('fire_resistance')) this.damage(1, 'fire');
      }
    }

    this.applyRegeneration(now);
    this.applyPoison(now);
    this.applyNaturalRegeneration(now);
    this.starvation(now);

    if (now - this.lastPersistAt >= 10_000) {
      this.lastPersistAt = now;
      void this.persist();
    }
    this.emit();
  }

  addExhaustion(amount: number): void {
    this.addExhaustionRaw(amount);
    this.emit();
  }

  feed(itemId: string): { ok: boolean; message: string } {
    const def = ITEM_CATALOG[itemId];
    if (!def || def.kind !== 'food' || !def.food) return { ok: false, message: '这不是能吃的食物' };
    if (this.dead) return { ok: false, message: '史蒂夫现在没法吃东西' };
    if (this.hunger >= MAX_HUNGER && !def.food.alwaysEdible) return { ok: false, message: '史蒂夫已经吃饱了' };
    this.hunger = clamp(this.hunger + def.food.hunger, 0, MAX_HUNGER);
    this.saturation = clamp(this.saturation + def.food.saturation, 0, this.hunger);
    for (const effect of def.food.effects ?? []) this.applyEffect(effect.id, effect.durationSec, effect.amplifier);
    this.emit();
    void this.persist();
    return { ok: true, message: `吃掉了${def.name}` };
  }

  drink(itemId: string): { ok: boolean; message: string } {
    const def = ITEM_CATALOG[itemId];
    if (!def) return { ok: false, message: '未知物品' };
    if (def.clearEffects) {
      this.effects = [];
      this.absorption = 0;
      this.emit();
      void this.persist();
      return { ok: true, message: '喝掉了奶，所有状态效果被清除' };
    }
    if (!def.potion) return { ok: false, message: '这不是药水' };
    for (const effect of def.potion.effects) {
      if (effect.id === 'instant_health') {
        this.heal(effect.amplifier >= 1 ? 8 : 4);
      } else if (effect.id === 'instant_damage') {
        this.damage(effect.amplifier >= 1 ? 12 : 6, 'potion');
      } else {
        this.applyEffect(effect.id, effect.durationSec, effect.amplifier);
      }
    }
    this.emit();
    void this.persist();
    return { ok: true, message: `喝下了${def.name}` };
  }

  useTotem(): boolean {
    if (!this.dead) return false;
    this.dead = false;
    this.health = 10;
    this.absorption = Math.max(this.absorption, 8);
    this.applyEffect('regeneration', 40, 1);
    this.applyEffect('fire_resistance', 40, 0);
    this.emit();
    void this.persist();
    return true;
  }

  damage(rawAmount: number, source: string): void {
    if (this.dead || rawAmount <= 0) return;
    let amount = rawAmount;
    if (this.hasEffect('resistance')) amount *= 1 - 0.2 * (this.effectAmplifier('resistance') + 1);
    amount = this.applyArmor(amount);
    if (amount <= 0) return;
    if (this.absorption > 0) {
      const absorbed = Math.min(this.absorption, amount);
      this.absorption -= absorbed;
      amount -= absorbed;
    }
    this.health = Math.max(0, this.health - amount);
    this.events.onDamage?.(amount, source, this.health);
    if (this.health <= 0) {
      this.dead = true;
      this.respawnAt = Date.now() + 3000;
      this.events.onDeath?.();
    }
    this.emit();
    void this.persist();
  }

  heal(amount: number): void {
    if (this.dead || amount <= 0) return;
    this.health = Math.min(MAX_HEALTH, this.health + amount);
    this.emit();
  }

  applyEffect(id: string, durationSec: number, amplifier = 0): void {
    if (!EFFECT_ICONS[id]) return;
    if (id === 'absorption') {
      const points = 4 * (amplifier + 1);
      this.absorption = Math.max(this.absorption, points);
      if (durationSec <= 0) return;
    }
    if (id === 'instant_health') {
      this.heal(amplifier >= 1 ? 8 : 4);
      return;
    }
    if (id === 'instant_damage') {
      this.damage(amplifier >= 1 ? 12 : 6, 'effect');
      return;
    }
    if (id === 'saturation') {
      this.saturation = Math.min(this.hunger, this.saturation + 1 + amplifier);
      this.hunger = Math.max(this.hunger, 1);
      return;
    }
    if (id === 'health_boost') {
      this.health = Math.min(MAX_HEALTH, this.health + 4 * (amplifier + 1));
    }
    if (durationSec <= 0) { this.emit(); return; }
    const endsAt = Date.now() + durationSec * 1000;
    const existing = this.effects.find((effect) => effect.id === id && effect.amplifier === amplifier);
    if (existing) existing.endsAt = Math.max(existing.endsAt, endsAt);
    else {
      this.effects.push({ id, amplifier, endsAt, name: EFFECT_NAMES[id] ?? id, icon: EFFECT_ICONS[id]! });
    }
    this.emit();
    void this.persist();
  }

  hasEffect(id: string): boolean {
    return this.effects.some((effect) => effect.id === id);
  }

  effectAmplifier(id: string): number {
    return this.effects.filter((effect) => effect.id === id).reduce((max, effect) => Math.max(max, effect.amplifier), 0);
  }

  private respawn(now: number): void {
    this.dead = false;
    this.health = MAX_HEALTH;
    this.hunger = MAX_HUNGER;
    this.saturation = 5;
    this.exhaustion = 0;
    this.air = MAX_AIR_MS;
    this.absorption = 0;
    this.fireTicks = 0;
    this.effects = [];
    this.respawnAt = 0;
    this.lastRegenAt = now;
    this.events.onRespawn?.();
    this.emit();
    void this.persist();
  }

  private applyArmor(amount: number): number {
    if (this.armorPoints <= 0) return amount;
    const toughness = this.armorToughness;
    const reduction = Math.min(20, Math.max(this.armorPoints / 5, this.armorPoints - 4 * amount / (toughness + 8))) / 25;
    return amount * (1 - Math.min(0.8, reduction));
  }

  private addExhaustionRaw(amount: number): void {
    this.exhaustion += amount;
    while (this.exhaustion >= 4) {
      this.exhaustion -= 4;
      if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1);
      else this.hunger = Math.max(0, this.hunger - 1);
    }
  }

  private applyHungerEffect(metabolicMs: number): void {
    if (!this.hasEffect('hunger')) return;
    this.addExhaustionRaw(0.01 * (this.effectAmplifier('hunger') + 1) * metabolicMs / 1000);
  }

  private pruneEffects(now: number): void {
    const hadAbsorption = this.hasEffect('absorption');
    const before = this.effects.length;
    this.effects = this.effects.filter((effect) => effect.endsAt > now);
    if (hadAbsorption && !this.hasEffect('absorption')) this.absorption = 0;
    if (before !== this.effects.length) this.emit();
  }

  private applyRegeneration(now: number): void {
    const amp = this.effectAmplifier('regeneration');
    if (!this.hasEffect('regeneration')) return;
    const interval = amp >= 1 ? 1000 : 2500;
    if (now - this.lastRegenAt < interval) return;
    this.lastRegenAt = now;
    if (this.health < MAX_HEALTH) this.health = Math.min(MAX_HEALTH, this.health + 1);
  }

  private applyPoison(now: number): void {
    const poison = this.effectAmplifier('poison');
    const wither = this.effectAmplifier('wither');
    if (!this.hasEffect('poison') && !this.hasEffect('wither')) return;
    if (now - this.lastPoisonAt < 1000) return;
    this.lastPoisonAt = now;
    if (this.health > 1) {
      const amount = this.hasEffect('wither') ? Math.max(1, wither + 1) : 1;
      this.health = Math.max(1, this.health - amount);
      this.emit();
    }
    void poison;
  }

  private applyNaturalRegeneration(now: number): void {
    if (this.hunger < 18 || this.health >= MAX_HEALTH) return;
    const interval = this.saturation > 0 ? 500 : 4000;
    if (now - this.lastNaturalRegenAt < interval) return;
    this.lastNaturalRegenAt = now;
    this.health = Math.min(MAX_HEALTH, this.health + 1);
    if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1.5);
    else this.addExhaustionRaw(0.5);
  }

  private starvation(now: number): void {
    if (this.hunger > 0) return;
    if (now - this.lastStarveAt < 4000) return;
    this.lastStarveAt = now;
    if (this.health > 1) {
      this.health = Math.max(1, this.health - 1);
      this.emit();
    }
  }

  private emit(): void {
    this.events.onChange?.(this.snapshot());
  }

  private async persist(): Promise<void> {
    const payload: PersistedSurvival = {
      health: this.health,
      hunger: this.hunger,
      saturation: this.saturation,
      exhaustion: this.exhaustion,
      air: this.air,
      absorption: this.absorption,
      fireTicks: this.fireTicks,
      effects: this.effects.map((effect) => ({ id: effect.id, amplifier: effect.amplifier, endsAt: new Date(effect.endsAt).toISOString() })),
      dead: this.dead,
      respawnAt: this.dead && this.respawnAt ? new Date(this.respawnAt).toISOString() : undefined,
    };
    const temporary = `${this.file}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(payload, null, 2), 'utf8');
      await rename(temporary, this.file);
    } catch {
      await writeFile(this.file, JSON.stringify(payload, null, 2), 'utf8').catch(() => {});
    }
  }
}

export function survivalFilePath(base: string): string { return path.join(base, 'survival.json'); }
export { nowIso };
