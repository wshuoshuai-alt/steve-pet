import spec from '../../../pet-spec.json';
import type { EquipmentSnapshot, PetInteractionEvent, PetReaction, PetSkinPayload, PetSpec, StateActivity, SurvivalSnapshot } from '../../shared/contracts';
import { MC_GUI_TEXTURES, MC_SKINS } from '../../shared/mc-assets';
import { exceedsDragThreshold } from '../../shared/drag';
import { PET_ACTION_SPECS } from '../../shared/pet-actions';
import { SYNC_MIRRORED_PET_STATES } from '../../shared/sync-protocol';
import { PetStateMachine } from './state-machine';
import { PetModel, preloadPetTexturesWhenIdle } from './model3d';
import { greetingCategory, pickChatter, type ChatterCategory } from './chatter';
import './index.css';

const petSpec = spec as PetSpec;

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement;
const frames = document.getElementById('pet-frames') as HTMLDivElement;
const container = document.getElementById('pet-container') as HTMLDivElement;
const feedbackBubble = document.getElementById('feedback-bubble') as HTMLDivElement;

/** 办公模式：只留头，宠物互动/台词/气泡/动作全部停掉，HUD 也一起收掉。 */
let officeMode = false;
/** 0 = 全身，1 = 办公头；由主进程的 pet:office-mode 事件驱动一段过渡。 */
let officeMorph = 0;
let officeMorphFrom = 0;
let officeMorphTo = 0;
let officeMorphStart = 0;
let officeMorphFrame: number | null = null;
const OFFICE_MORPH_MS = 280;

// 素材仍然按 spec 全量解码并核对（这是桌宠工程的素材门禁），
// 但画面本身由 3D 模型渲染：原版 64×64 皮肤 + 六个体素盒子 + 关节旋转。
const assetMap = new Map<string, string>();
const assetContext = require.context('../../assets/pet', true, /\.png$/i);
for (const key of assetContext.keys()) {
  assetMap.set(key.replace(/^\.\//, ''), assetContext(key));
}
const expectedAssetNames = [...new Set([
  petSpec.character.coreAsset,
  ...petSpec.states.flatMap((state) => state.frames),
])];

const stateMachine = new PetStateMachine(petSpec.states, performance.now());
container.dataset.state = stateMachine.currentStateId();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let blinkTimer: ReturnType<typeof setTimeout> | null = null;
let animationFrame: number | null = null;
let model: PetModel | null = null;
const pinnedAssets: HTMLImageElement[] = [];
// 皮肤与「动作表情」开关由主进程推送；模型还在异步初始化时先存下来，创建后立刻补应用。
let pendingSkin: PetSkinPayload | null = null;
function applySkinPayload(payload: PetSkinPayload | string): void {
  const normalized: PetSkinPayload = typeof payload === 'string'
    ? { dataUrl: payload, faceExpressions: true }
    : payload;
  pendingSkin = normalized;
  model?.setSkin(normalized.dataUrl);
  model?.setFaceExpressionsEnabled(normalized.faceExpressions !== false);
}
window.petAPI?.events.onSkinChanged?.((payload) => applySkinPayload(payload));

// ---- 脚下 HUD：原版 gui/icons.png 里裁出的生命、饥饿、护甲和药水图标 ----
const hud = document.getElementById('pet-hud') as HTMLDivElement;
const hudHearts = document.getElementById('hud-hearts') as HTMLDivElement;
const hudHunger = document.getElementById('hud-hunger') as HTMLDivElement;
const hudArmor = document.getElementById('hud-armor') as HTMLDivElement;
const hudEffects = document.getElementById('hud-effects') as HTMLDivElement;
function syncHudScale(): void {
  const scale = innerWidth / 176;
  document.documentElement.style.setProperty('--hud-scale', String(scale));
  document.documentElement.style.setProperty('--hud-space', `${Math.round(20 * scale)}px`);
  const stage = document.getElementById('pet-stage');
  // HUD 只在悬停时显示，但给脚底始终预留同样的高度，避免悬停时整只史蒂夫上下跳。
  const hudHeight = Math.round(12 * scale);
  if (stage) stage.style.height = `${Math.max(0, Math.round(innerHeight - (hudHeight + 2)))}px`;
}
syncHudScale();
window.addEventListener('resize', syncHudScale);
const HUD_RECTS: Record<string, [number, number]> = {
  heartEmpty: [16, 0], heartFull: [52, 0], heartHalf: [61, 0], heartAbsorb: [70, 0],
  foodEmpty: [16, 27], foodFull: [52, 27], foodHalf: [61, 27],
  armorFull: [34, 9], armorHalf: [25, 9], armorEmpty: [16, 9],
};
const hudIcons: Record<string, string> = {};
let hudReady = false;
let lastSurvival: SurvivalSnapshot | null = null;
let lastEquipment: EquipmentSnapshot | null = null;
let hudHovered = false;
const hudIconImage = new Image();
hudIconImage.onload = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 9;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.imageSmoothingEnabled = false;
  for (const [name, [x, y]] of Object.entries(HUD_RECTS)) {
    context.clearRect(0, 0, 9, 9);
    context.drawImage(hudIconImage, x, y, 9, 9, 0, 0, 9, 9);
    hudIcons[name] = canvas.toDataURL('image/png');
  }
  hudReady = true;
  if (lastSurvival) renderHud(lastSurvival);
};
hudIconImage.src = MC_GUI_TEXTURES['gui/icons.png'] || '';

function hudIcon(name: string): HTMLImageElement {
  const image = document.createElement('img');
  image.alt = '';
  if (hudIcons[name]) image.src = hudIcons[name]!;
  return image;
}

function hudBar(container: HTMLElement, points: number, maxPoints: number, full: string, half: string, empty: string): void {
  container.replaceChildren();
  const count = Math.ceil(maxPoints / 2);
  for (let index = 0; index < count; index += 1) {
    const threshold = index * 2;
    let name = empty;
    if (points > threshold + 1) name = full;
    else if (points > threshold) name = half;
    container.appendChild(hudIcon(name));
  }
}

function renderHud(snapshot: SurvivalSnapshot): void {
  lastSurvival = snapshot;
  if (!hudReady) return;
  hud.hidden = !hudHovered || officeMode;
  hudBar(hudHearts, snapshot.health, snapshot.maxHealth, 'heartFull', 'heartHalf', 'heartEmpty');
  if (snapshot.absorption > 0) {
    for (let index = 0; index < Math.min(10, Math.ceil(snapshot.absorption / 2)); index += 1) {
      hudHearts.appendChild(hudIcon('heartAbsorb'));
    }
  }
  hudBar(hudHunger, snapshot.hunger, 20, 'foodFull', 'foodHalf', 'foodEmpty');
  hudArmor.hidden = snapshot.armorPoints <= 0;
  hudBar(hudArmor, snapshot.armorPoints, 20, 'armorFull', 'armorHalf', 'armorEmpty');
  hudEffects.replaceChildren();
  hudEffects.hidden = snapshot.effects.length === 0;
  for (const effect of snapshot.effects.slice(0, 6)) {
    const image = document.createElement('img');
    image.alt = effect.name;
    const source = MC_SKINS[`${effect.icon}.png`];
    if (source) image.src = source;
    hudEffects.appendChild(image);
  }
  syncHudScale();
}

function setHudHover(visible: boolean): void {
  hudHovered = visible;
  // 办公模式只剩一个头，没有脚，HUD 不再显示。
  if (hudReady) hud.hidden = !visible || officeMode;
  syncHudScale();
}

/** 进/出办公模式的过渡：相机和窗口尺寸用同一条 280ms 曲线。 */
function setOfficeMode(on: boolean): void {
  officeMode = on;
  if (on) clearFeedback();
  // 进/出办公都立刻收掉 HUD：缩窗途中不该有一条大血条跟着飞。
  officeMorphFrom = officeMorph;
  officeMorphTo = on ? 1 : 0;
  officeMorphStart = performance.now();
  hud.hidden = true;
  if (officeMorphFrame == null) officeMorphFrame = requestAnimationFrame(stepOfficeMorph);
}

function stepOfficeMorph(now: number): void {
  const k = Math.min(1, (now - officeMorphStart) / OFFICE_MORPH_MS);
  officeMorph = officeMorphFrom + (officeMorphTo - officeMorphFrom) * k;
  model?.setHeadMorph(officeMorph);
  if (k < 1) {
    officeMorphFrame = requestAnimationFrame(stepOfficeMorph);
    return;
  }
  officeMorphFrame = null;
  officeMorph = officeMorphTo;
  model?.setHeadMorph(officeMorph);
  syncHudScale();
  if (lastSurvival) renderHud(lastSurvival);
}
// 主进程按系统光标判定悬停（窗口在球区临时鼠标穿透时 DOM 的 pointerleave 会丢），
// 有主进程事件时以它为准，DOM 事件不再参与，避免两边打架把 HUD 又点亮。
if (window.petAPI?.events.onPetHover) {
  window.petAPI.events.onPetHover((hover) => setHudHover(hover));
} else {
  container.addEventListener('pointerenter', () => setHudHover(true));
  container.addEventListener('pointerleave', () => setHudHover(false));
}
// 悬浮球显示时由主进程通知：气泡与球簇在宠物窗口顶部重叠，球在的时候让气泡隐去。
window.petAPI?.events.onOrbsVisible?.((visible) => {
  container.classList.toggle('orbs-visible', visible);
});

function applyEquipment(equipment: EquipmentSnapshot): void {
  lastEquipment = equipment;
  if (!model) return;
  model.setHeldItem(equipment.mainHand?.id ?? null);
  model.setOffhandItem(equipment.offhand?.id ?? null);
  model.setArmor(equipment.armor);
}

const breathing = petSpec.motion.breathing;
if (breathing.enabled) {
  document.documentElement.style.setProperty('--breath-period', `${breathing.periodMs}ms`);
  document.documentElement.style.setProperty('--breath-scale-x', `${1 + breathing.scaleX}`);
  document.documentElement.style.setProperty('--breath-scale-y', `${1 + breathing.scaleY}`);
}

function playSquash(): void {
  if (!petSpec.motion.squashStretch.enabled) return;
  const squash = petSpec.motion.squashStretch;
  document.documentElement.style.setProperty('--squash-duration', `${squash.durationMs}ms`);
  document.documentElement.style.setProperty('--squash-intensity', `${squash.intensity}`);
  frames.classList.remove('squash');
  void frames.offsetWidth;
  frames.classList.add('squash');
}

let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
function showFeedback(text: string, durationMs = 2000): void {
  feedbackBubble.textContent = text;
  feedbackBubble.classList.add('show');
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    feedbackBubble.classList.remove('show');
    feedbackTimer = undefined;
  }, durationMs);
}

function clearFeedback(): void {
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = undefined;
  feedbackBubble.classList.remove('show');
}

// ---- 互动粒子：用原版 gui/icons.png 里裁出的心形，音符用文本 ----
function spawnParticles(kind: 'heart' | 'note' | 'crumb', count = 3): void {
  const layer = document.getElementById('pet-particles');
  if (!layer) return;
  for (let index = 0; index < count; index += 1) {
    const particle = document.createElement('img');
    particle.alt = '';
    particle.className = 'pet-particle';
    const dx = Math.round((Math.random() - 0.5) * 30);
    const delay = Math.round(Math.random() * 120);
    particle.style.setProperty('--dx', `${dx}px`);
    particle.style.left = `${54 + Math.random() * 12}%`;
    particle.style.top = `${46 + Math.random() * 16}%`;
    particle.style.animationDelay = `${delay}ms`;
    if (kind === 'heart' && hudIcons.heartFull) particle.src = hudIcons.heartFull;
    else if (kind === 'crumb') particle.style.background = index % 2 ? '#c98d52' : '#e7c07a';
    else {
      particle.removeAttribute('src');
      particle.className = 'pet-particle note';
      particle.textContent = '♪';
    }
    layer.appendChild(particle);
    setTimeout(() => particle.remove(), 1600 + delay);
  }
}

// ---- 话痨模式：一口气准备了几百句，最近 10 句不重复 ----
const recentChatter: string[] = [];
let chatterTimer: ReturnType<typeof setTimeout> | undefined;
let followupTimer: ReturnType<typeof setTimeout> | undefined;
let feedbackDelayTimer: ReturnType<typeof setTimeout> | undefined;

function say(category: ChatterCategory): void {
  if (officeMode) return;
  if (dragVisualActive || workVisualActive) return;
  if (category === 'idle' && performance.now() < dragCooldownUntil) return;
  const line = pickChatter(category, recentChatter);
  if (!line) return;
  recentChatter.push(line);
  if (recentChatter.length > 14) recentChatter.shift();
  showFeedback(line, 2600);
}

/** 没事的时候隔几分钟说一句；正在播动作/气泡时往后顺延，避免抢话。 */
function scheduleChatter(delayMs = 120_000): void {
  if (chatterTimer) clearTimeout(chatterTimer);
  chatterTimer = setTimeout(() => {
    if (dragVisualActive) {
      scheduleChatter(20_000);
      return;
    }
    if (workVisualActive) {
      scheduleChatter(30_000);
      return;
    }
    if (stateMachine.currentStateId() !== 'idle' || feedbackBubble.classList.contains('show')) {
      scheduleChatter(30_000);
      return;
    }
    say('idle');
    scheduleChatter(180_000 + Math.random() * 120_000);
  }, delayMs);
}

function chatterCategoryFor(stateId: string | undefined): ChatterCategory {
  if (stateId === 'mine') return 'mine';
  if (stateId === 'place') return 'place';
  if (stateId === 'eat') return 'eat';
  return 'idle';
}

let visualTimer: ReturnType<typeof setTimeout> | undefined;
let actionItemTimer: ReturnType<typeof setTimeout> | undefined;
let visualToken = 0;
let visualHold: string | null = null;
let workVisualActive = false;
let idleEventsPaused = false;
let dragVisualActive = false;
let dragCooldownUntil = 0;
let dragSettleUntil = 0;

function clearVisual(silent = false): void {
  const hadVisual = visualHold !== null || workVisualActive || visualTimer !== undefined;
  visualToken += 1;
  if (visualTimer) clearTimeout(visualTimer);
  if (actionItemTimer) clearTimeout(actionItemTimer);
  visualTimer = undefined;
  actionItemTimer = undefined;
  visualHold = null;
  workVisualActive = false;
  activeVisualItem = null;
  model?.setActionItem(null);
  delete container.dataset.visual;
  // 之前停在某个 visual 上，现在被清掉（新状态/拖拽/办公变形）→ 把回到的状态补报给手机。
  if (hadVisual && !silent) reportPetStateToSync(stateMachine.currentStateId());
}

/** 当前动作期间临时举在手里的物品（挖矿=镐、进食=食物…），随状态一起报给手机。 */
let activeVisualItem: string | null = null;

function setState(stateId: string, durationMs?: number, visualItem?: string): void {
  if (dragVisualActive) return;
  const startedAt = performance.now();
  if (!stateMachine.start(stateId, startedAt, durationMs)) return;
  clearVisual(true);
  activeVisualItem = visualItem ?? null;
  if (visualItem) {
    model?.setActionItem(visualItem);
    actionItemTimer = setTimeout(() => {
      actionItemTimer = undefined;
      model?.setActionItem(null);
    }, durationMs ?? 1800);
  }
  model?.setState(stateId, startedAt, durationMs);
  reportPetStateToSync(stateId, durationMs, activeVisualItem);
}

/**
 * 不是 pet-spec 素材状态的纯 3D 动作（喝药、睡觉、受伤……）。
 * durationMs = 0 表示一直保持，直到下一次动作或唤醒。
 */
function playVisual(stateId: string, durationMs: number, visualItem?: string): void {
  if (!model || dragVisualActive) return;
  const token = ++visualToken;
  if (visualTimer) clearTimeout(visualTimer);
  if (actionItemTimer) clearTimeout(actionItemTimer);
  visualTimer = undefined;
  actionItemTimer = undefined;
  visualHold = durationMs > 0 ? null : stateId;
  workVisualActive = stateId.startsWith('work_');
  container.dataset.visual = stateId;
  activeVisualItem = visualItem ?? null;
  model.setActionItem(visualItem ?? null);
  const startedAt = performance.now();
  model.setState(stateId, startedAt, durationMs || undefined);
  // 表情动作 / 喝药等 visual 也要实时镜像到手机（durationMs=0 保持到下一次上报）。
  reportPetStateToSync(stateId, durationMs, visualItem);
  if (durationMs > 0) {
    visualTimer = setTimeout(() => {
      if (token !== visualToken) return;
      visualTimer = undefined;
      visualHold = null;
      workVisualActive = false;
      activeVisualItem = null;
      model?.setActionItem(null);
      delete container.dataset.visual;
      const fallbackState = stateMachine.currentStateId();
      model?.setState(fallbackState, performance.now());
      // 限时动作结束 → 通知手机回到状态机当前状态（通常 idle）。
      reportPetStateToSync(fallbackState);
    }, durationMs);
  }
}

let lastStateLabel = '';
let viewportWidth = 0;
let viewportHeight = 0;
let viewportRatio = 0;

function syncViewport(): void {
  if (!model) return;
  const width = canvas.clientWidth || 176;
  const height = canvas.clientHeight || 176;
  const ratio = window.devicePixelRatio || 1;
  if (width === viewportWidth && height === viewportHeight && ratio === viewportRatio) return;
  viewportWidth = width;
  viewportHeight = height;
  viewportRatio = ratio;
  model.resize(width, height, ratio);
}

let lastModelRenderAt = 0;
const IDLE_RENDER_INTERVAL_MS = 30;

/** 手机端 3D 渲染器实时镜像：mirrored 集合（7 基础状态 + drink + 19 个表情动作）内的状态原样上报，其余按 idle。 */
const MIRRORED_PET_STATE_SET: ReadonlySet<string> = new Set(SYNC_MIRRORED_PET_STATES);
let lastReportedPetState = '';
let lastReportedPetDuration = -1;
let lastReportedPetItem = '';
function reportPetStateToSync(stateId: string, durationMs?: number, itemId?: string | null): void {
  const mirrored = MIRRORED_PET_STATE_SET.has(stateId) ? stateId : 'idle';
  const duration = mirrored === stateId && durationMs && durationMs > 0 ? Math.round(durationMs) : 0;
  const item = mirrored === stateId && mirrored !== 'idle' && itemId ? itemId : '';
  if (mirrored === lastReportedPetState && duration === lastReportedPetDuration && item === lastReportedPetItem) return;
  lastReportedPetState = mirrored;
  lastReportedPetDuration = duration;
  lastReportedPetItem = item;
  void window.petAPI?.runtime.reportState(mirrored, duration || undefined, item || undefined).catch(() => {});
}

function animate(timestamp: number): void {
  const snapshot = stateMachine.tick(timestamp);
  if (snapshot.stateId !== lastStateLabel) {
    const previous = lastStateLabel;
    lastStateLabel = snapshot.stateId;
    container.dataset.state = snapshot.stateId;
    reportPetStateToSync(snapshot.stateId, undefined, activeVisualItem);
    // 一次性动作/眨眼到点后状态机会自己回落 idle（或被高优先级状态顶掉），但 3D 模型不会跟着走：
    // 手持物已经切回背包里的东西了，身体还停在吃东西/放方块的循环里。这里把模型同步切到新状态。
    // 持续型 visual（限时 visual、常驻 visualHold、工作动作、拖动、办公变形）各自管模型，不在这里抢。
    if (previous && model && !dragVisualActive && visualHold === null && !workVisualActive && visualTimer === undefined && officeMorphFrame === null) {
      model.setState(snapshot.stateId, timestamp);
    }
  }
  syncViewport();
  // 待机/办公头状态只保留 30fps，拖动、动作、交互、命中检测和变形过渡仍按 60fps。
  const busy = dragVisualActive || visualHold !== null || workVisualActive
    || snapshot.stateId !== 'idle' || visualTimer !== undefined
    || officeMorphFrame !== null || Boolean(model?.hasPendingHitTest());
  const interval = busy ? 16 : IDLE_RENDER_INTERVAL_MS;
  if (!lastModelRenderAt || timestamp - lastModelRenderAt >= interval || model?.hasPendingHitTest()) {
    lastModelRenderAt = timestamp;
    model?.update(timestamp);
  }
  animationFrame = requestAnimationFrame(animate);
}

// 窗口被隐藏（隐藏桌宠）时停掉渲染循环，回来再继续。
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = null;
  } else if (!animationFrame) {
    animationFrame = requestAnimationFrame(animate);
  }
});

function scheduleIdleMicroTimer(): void {
  const idleMin = petSpec.motion.idleIntervalMs.min;
  const idleMax = petSpec.motion.idleIntervalMs.max;
  const idleDelay = idleMin + Math.random() * (idleMax - idleMin);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    maybePlayIdleMicroAction();
    if (!idleEventsPaused) scheduleIdleMicroTimer();
  }, idleDelay);
}

function scheduleIdleEvents(): void {
  if (idleEventsPaused) return;
  if (blinkTimer) clearTimeout(blinkTimer);
  if (idleTimer) clearTimeout(idleTimer);

  const blinkDelay = 2200 + Math.random() * 4500;
  blinkTimer = setTimeout(() => {
    // 眨眼只是待机环境状态：任何持续动作（限时 visual、常驻 visual、工作、拖拽）期间都不能触发。
    // 否则 setState('blink') 会 clearVisual(true) 清掉 visualTimer，8 秒的驱魔人姿势被随机眨眼
    // 截断并提前切回 idle，看起来就是“有时能转头、有时不能”。
    const idleNow = !visualHold && visualTimer === undefined && !workVisualActive && !dragVisualActive;
    if (idleNow && stateMachine.currentStateId() === 'idle') {
      setState('blink');
    }
    scheduleIdleEvents();
  }, blinkDelay);

  scheduleIdleMicroTimer();
}

// 待机小动作：每 7–13 秒掷一次约 35% 概率（平均 25–35 秒一次），只在桌面本地播放，不上报手机。
const IDLE_MICRO_ACTIONS: Array<{ stateId: string; durationMs: number; needsFreeHands: boolean; weight: number }> = [
  { stateId: 'idle_look', durationMs: 1800, needsFreeHands: false, weight: 2 },
  { stateId: 'idle_weight', durationMs: 2000, needsFreeHands: false, weight: 2 },
  { stateId: 'idle_stretch', durationMs: 2600, needsFreeHands: true, weight: 1 },
  { stateId: 'idle_yawn', durationMs: 2600, needsFreeHands: true, weight: 1 },
  { stateId: 'idle_scratch', durationMs: 1900, needsFreeHands: true, weight: 1 },
];
let lastIdleMicroState = '';
function maybePlayIdleMicroAction(): void {
  if (idleEventsPaused || officeMode || document.hidden || dragVisualActive || workVisualActive) return;
  if (visualHold || visualTimer !== undefined) return;
  if (stateMachine.currentStateId() !== 'idle' || feedbackBubble.classList.contains('show')) return;
  if (Math.random() > 0.35) return;
  const freeHands = !lastEquipment?.mainHand && !lastEquipment?.offhand;
  const candidates = IDLE_MICRO_ACTIONS.filter((action) => (
    (!action.needsFreeHands || freeHands) && action.stateId !== lastIdleMicroState
  ));
  if (!candidates.length) return;
  const total = candidates.reduce((sum, action) => sum + action.weight, 0);
  let roll = Math.random() * total;
  let chosen = candidates[candidates.length - 1]!;
  for (const action of candidates) {
    roll -= action.weight;
    if (roll <= 0) {
      chosen = action;
      break;
    }
  }
  lastIdleMicroState = chosen.stateId;
  playVisual(chosen.stateId, chosen.durationMs);
}

// 点击随机反馈：保留原版“打招呼”里的点头/wave，再加小跳与点头，连续两次不重复。
const CLICK_REACTIONS: Array<{ stateId: string; durationMs: number }> = [
  { stateId: 'happy', durationMs: 1200 },
  { stateId: 'wave', durationMs: 1500 },
  { stateId: 'click_hop', durationMs: 900 },
  { stateId: 'click_nod', durationMs: 1000 },
];
let lastClickReaction = '';
function pickClickReaction(): { stateId: string; durationMs: number } {
  const candidates = CLICK_REACTIONS.filter((reaction) => reaction.stateId !== lastClickReaction);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? CLICK_REACTIONS[0]!;
  lastClickReaction = chosen.stateId;
  return chosen;
}

container.addEventListener('click', () => {
  if (officeMode) return;
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (workVisualActive) {
    void window.petAPI?.world.stopWork();
    clearVisual();
    setState('idle');
    say('click');
    return;
  }
  playSquash();
  const reaction = pickClickReaction();
  playVisual(reaction.stateId, reaction.durationMs);
  // 偶尔冒一颗爱心/音符，和“点击/待机反馈更丰富”配合，不刷屏。
  if (Math.random() < 0.45) {
    const kind = hudIcons.heartFull && Math.random() < 0.5 ? 'heart' : 'note';
    spawnParticles(kind, 2);
  }
  say('click');
  scheduleIdleEvents();
});

let isDragging = false;
let pointerStart = { x: 0, y: 0 };
let activePointerId: number | undefined;
let suppressNextClick = false;
let dragBegin: Promise<void> | undefined;

function beginDragPose(): void {
  if (workVisualActive) void window.petAPI?.world.stopWork();
  dragVisualActive = true;
  idleEventsPaused = true;
  dragCooldownUntil = performance.now() + 5000;
  dragSettleUntil = performance.now() + 1200;
  clearVisual();
  clearFeedback();
  if (blinkTimer) clearTimeout(blinkTimer);
  if (idleTimer) clearTimeout(idleTimer);
  if (chatterTimer) clearTimeout(chatterTimer);
  if (followupTimer) clearTimeout(followupTimer);
  if (feedbackDelayTimer) clearTimeout(feedbackDelayTimer);
  blinkTimer = null;
  idleTimer = null;
  chatterTimer = undefined;
  followupTimer = undefined;
  feedbackDelayTimer = undefined;
  container.dataset.drag = 'true';
  model?.setState('drag', performance.now());
}

function endDragPose(): void {
  if (!dragVisualActive) return;
  dragVisualActive = false;
  idleEventsPaused = false;
  dragSettleUntil = performance.now() + 1200;
  dragCooldownUntil = performance.now() + 5000;
  clearVisual();
  clearFeedback();
  if (followupTimer) clearTimeout(followupTimer);
  if (feedbackDelayTimer) clearTimeout(feedbackDelayTimer);
  followupTimer = undefined;
  feedbackDelayTimer = undefined;
  delete container.dataset.drag;
  const now = performance.now();
  stateMachine.start('idle', now);
  model?.setState('idle', now);
  scheduleIdleEvents();
  scheduleChatter(90_000 + Math.random() * 30_000);
}

container.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || activePointerId !== undefined) return;
  activePointerId = event.pointerId;
  pointerStart = { x: event.clientX, y: event.clientY };
  container.setPointerCapture(event.pointerId);
});

container.addEventListener('pointermove', (event) => {
  if (event.pointerId !== activePointerId) return;
  if (!isDragging && exceedsDragThreshold(pointerStart, { x: event.clientX, y: event.clientY })) {
    isDragging = true;
    beginDragPose();
    dragBegin = window.petAPI?.window.beginDrag() ?? Promise.resolve();
  }
  // 拖动中的窗口跟随由主进程按系统光标统一驱动，不再每帧发 updateDrag 重复推窗口。
});

function finishPointer(event: PointerEvent): void {
  if (event.pointerId !== activePointerId) return;
  if (container.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
  activePointerId = undefined;
  const dragged = isDragging;
  isDragging = false;
  if (dragged) {
    suppressNextClick = true;
    void (dragBegin ?? Promise.resolve())
      .then(() => window.petAPI?.window.endDrag())
      .catch(() => {});
    endDragPose();
    setTimeout(() => say('drag'), 260);
  }
  dragBegin = undefined;
}

container.addEventListener('pointerup', finishPointer);
container.addEventListener('pointercancel', finishPointer);

container.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.petAPI?.window.showContextMenu(event.clientX, event.clientY).catch(() => {});
});

// ---- 贴身命中：窗口透明区域把鼠标穿给下层，只有史蒂夫身体像素接住鼠标 ----
let bodyHoverState: boolean | null = null;
let hitTestPending = false;
let lastPointerPos = { x: 0, y: 0 };

function reportBodyHover(over: boolean): void {
  if (bodyHoverState === over) return;
  bodyHoverState = over;
  void window.petAPI?.window.bodyHover(over).catch(() => {});
}

function scheduleHitTest(event: MouseEvent): void {
  lastPointerPos = { x: event.clientX, y: event.clientY };
  if (hitTestPending) return;
  hitTestPending = true;
  requestAnimationFrame(() => {
    hitTestPending = false;
    void model?.requestHitTest(lastPointerPos.x, lastPointerPos.y)
      .then(reportBodyHover)
      .catch(() => undefined);
  });
}

document.addEventListener('mousemove', scheduleHitTest, { passive: true });
// 主进程还会按系统光标位置复核；这里兜住光标直接离开窗口的情况。
window.addEventListener('mouseout', (event) => {
  if (!event.relatedTarget) reportBodyHover(false);
});

window.petAPI?.events.onStateActivity((activity: StateActivity) => {
  if (officeMode) return;
  // 坐上/跳下窗口的动作紧跟在松手之后，会被"拖拽后 1.2 秒静默"吞掉，这里单独放行。
  const windowPosture = activity.visual === 'sit_edge' || activity.visual === 'fall' || activity.visual === 'land';
  // 用户主动点的互动（挖矿、搭方块、喂食……）同样要越过静默窗，否则拖完史蒂夫立刻点互动像卡死。
  // 动作类指令的 stateId 可能是 idle（只带 visual 的表情动作，如驱魔人姿势），也要按 visual 放行。
  const userTriggered = activity.kind === 'interaction'
    || (activity.kind === 'action' && Boolean(activity.visual))
    || (activity.kind === 'action' && Boolean(activity.stateId) && activity.stateId !== 'idle' && activity.stateId !== 'walk');
  if (dragVisualActive) return;
  if (!windowPosture && !userTriggered && performance.now() < dragSettleUntil) return;
  // 互动期间由前景宠物的接触解算独占姿态；只放行气泡反馈，避免别的动作把手臂抢回去。
  if (model?.foregroundActive) {
    if (activity.feedback) showFeedback(activity.feedback, 2000);
    return;
  }
  if (activity.stateId === 'mine') clearFeedback();
  const visual = activity.visual;
  const catalogAction = Boolean(visual && Object.prototype.hasOwnProperty.call(PET_ACTION_SPECS, visual));
  const visualOnly = catalogAction || visual === 'sleep' || visual === 'drink' || visual === 'wake'
    || visual === 'walk'
    || visual === 'wave' || visual === 'sit' || visual === 'heavy_punch' || visual === 'mine'
    || visual === 'no' || visual === 'yes' || visual === 'cheer' || visual === 'clap'
    || visual === 'think' || visual === 'point' || visual === 'shrug' || visual === 'headbang'
    || visual === 'weep' || visual === 'facepalm' || visual === 'dab' || visual === 'tpose'
    || visual === 'dance' || visual === 'zombie' || visual === 'exorcist' || visual === 'jet'
    || visual === 'pickup' || visual === 'putdown' || visual === 'carry' || visual === 'carry_walk'
    || visual === 'feed_pet' || visual === 'pet_head' || visual === 'shoulder'
    || visual === 'sit_edge' || visual === 'fall' || visual === 'land'
    || Boolean(visual?.startsWith('work_'))
    || (activity.kind === 'work-stop' && visual === 'idle');
  if (visual && visualOnly) {
    playVisual(visual, visual === 'sleep' ? 0 : (activity.durationMs ?? 1200), activity.visualItem);
  } else if (activity.stateId) {
    setState(activity.stateId, activity.durationMs, activity.visualItem);
  }
  scheduleIdleEvents();
  if (activity.feedback) {
    if (followupTimer) clearTimeout(followupTimer);
    if (feedbackDelayTimer) clearTimeout(feedbackDelayTimer);
    const durationMs = activity.kind === 'notify' ? Math.max(3000, activity.durationMs ?? 0) : 2000;
    // 挖矿时等挥镐落到低点再冒气气泡，别把镐头挡住（一次挥臂 300ms，220ms 时已经抡到身前）。
    const feedbackDelay = activity.stateId === 'mine' ? 220 : 0;
    const show = () => showFeedback(activity.feedback as string, durationMs);
    if (feedbackDelay > 0) feedbackDelayTimer = setTimeout(show, feedbackDelay);
    else show();
    // 动作反馈先给结果，过一会儿再补一句台词，别把「放好了」顶掉。
    if (activity.kind !== 'notify') {
      followupTimer = setTimeout(() => say(chatterCategoryFor(activity.stateId)), durationMs + feedbackDelay + 700);
    }
  } else if (activity.stateId === 'mine' || activity.stateId === 'place' || activity.stateId === 'eat') {
    // 挖矿台词等挥镐演完再冒泡，不然气泡会正好盖住举起的镐头。
    const chatterDelay = activity.stateId === 'mine' ? 220 : 0;
    if (chatterDelay > 0) {
      if (feedbackDelayTimer) clearTimeout(feedbackDelayTimer);
      feedbackDelayTimer = setTimeout(() => say(chatterCategoryFor(activity.stateId)), chatterDelay);
    } else {
      say(chatterCategoryFor(activity.stateId));
    }
  }
  scheduleChatter(Math.max(90_000, (activity.durationMs ?? 0) + 60_000));
});

window.petAPI?.events.onReaction((reaction: PetReaction) => {
  if (dragVisualActive || performance.now() < dragSettleUntil) return;
  if (reaction.kind === 'hurt' || reaction.kind === 'explosion') {
    playVisual('hurt', 900);
    return;
  }
  if (reaction.kind === 'die') {
    playVisual('die', 0);
    return;
  }
  if (reaction.kind === 'respawn') {
    playVisual('respawn', 1000);
    return;
  }
  if (reaction.kind === 'sleep') {
    playVisual('sleep', 0);
    return;
  }
  if (reaction.kind === 'wake') {
    playVisual('wake', 1200);
    return;
  }
  if (reaction.kind === 'ignite') {
    playVisual('ignite', 1200);
  }
});

// ---- 狼/猫互动：主进程已经结算好数值，这里只负责双端动作编排 ----
let interactionToken = 0;
const interactionTimers = new Set<ReturnType<typeof setTimeout>>();

function later(action: () => void, delayMs: number): void {
  const timer = setTimeout(() => {
    interactionTimers.delete(timer);
    action();
  }, delayMs);
  interactionTimers.add(timer);
}

function clearInteractionTimers(): void {
  for (const timer of interactionTimers) clearTimeout(timer);
  interactionTimers.clear();
}

window.petAPI?.events.onPetInteraction((event: PetInteractionEvent) => {
  const token = ++interactionToken;
  clearInteractionTimers();
  if (event.feedback) showFeedback(event.feedback, 2000);
  if (!model) return;
  const placement = event.placement;
  const mode = event.action === 'feed' || event.action === 'pet'
    ? event.action
    : event.action === 'putdown' ? 'putdown' : 'carry';
  const pet = () => model!.showForegroundPet(
    event.species,
    event.tamed !== false,
    mode,
    event.action === 'carry' ? 0 : event.durationMs,
    placement,
    performance.now(),
    event.catVariant,
  );

  if (event.action === 'feed') {
    // 身体基准交给互动层（单膝跪地），这里只把食物挂到右手。
    setState('idle');
    if (event.itemId) {
      model.setActionItem(event.itemId);
      if (actionItemTimer) clearTimeout(actionItemTimer);
      actionItemTimer = setTimeout(() => {
        actionItemTimer = undefined;
        model?.setActionItem(null);
      }, event.durationMs + 500);
    }
    pet();
    later(() => { if (token === interactionToken) spawnParticles('crumb', 4); }, 780);
    later(() => { if (token === interactionToken && event.tamed) spawnParticles('heart', 2); }, 1150);
    return;
  }
  if (event.action === 'pet') {
    setState('idle');
    pet();
    later(() => { if (token === interactionToken) spawnParticles(event.species === 'cat' ? 'note' : 'heart', 3); }, 620);
    later(() => { if (token === interactionToken) spawnParticles('heart', 2); }, 1050);
    return;
  }
  if (event.action === 'carry') {
    playVisual('pickup', event.durationMs);
    pet();
    later(() => { if (token === interactionToken) playVisual('carry', 0); }, event.durationMs);
    return;
  }
  // 放下：宠物从怀里落到脚边，动画结束收掉前景层。
  playVisual('putdown', event.durationMs);
  model.showForegroundPet(event.species, event.tamed !== false, 'putdown', event.durationMs, placement, performance.now(), event.catVariant);
  later(() => { if (token === interactionToken) model?.hideForegroundPet(); }, event.durationMs);
});

window.petAPI?.events.onSurvival((snapshot: SurvivalSnapshot) => renderHud(snapshot));
window.petAPI?.events.onEquipment((equipment: EquipmentSnapshot) => applyEquipment(equipment));

async function loadEquipment(): Promise<void> {
  try {
    const equipment = await window.petAPI?.inventory.equipment();
    if (equipment) applyEquipment(equipment);
  } catch (error) {
    console.error('Failed to load equipment:', error);
  }
}

async function loadSurvival(): Promise<void> {
  try {
    const snapshot = await window.petAPI?.survival.get();
    if (snapshot) renderHud(snapshot);
  } catch (error) {
    console.error('Failed to load survival:', error);
  }
}

async function init(): Promise<void> {
  try {
    // 3D 模型已取代旧的逐帧贴图渲染：只解码一张核心素材作为运行时校验基准，
    // 其余 39 张历史动作帧不再在启动阶段全量解码占内存/抢主线程，但仍检查资源存在。
    const missingAsset = expectedAssetNames.find((name) => !assetMap.has(name));
    if (missingAsset) throw new Error(`Missing runtime asset: ${missingAsset}`);
    const coreName = petSpec.character.coreAsset;
    const coreUrl = assetMap.get(coreName);
    if (!coreUrl) throw new Error(`Missing runtime asset: ${coreName}`);
    const reference = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        if (image.naturalWidth <= 0 || image.naturalHeight <= 0) reject(new Error(`Runtime asset has invalid dimensions: ${coreName}`));
        else resolve(image);
      };
      image.onerror = () => reject(new Error(`Runtime asset failed to decode: ${coreName}`));
      image.src = coreUrl;
    });
    pinnedAssets.push(reference);

    model = new PetModel(canvas);
    if (pendingSkin) applySkinPayload(pendingSkin);
    // 办公模式：切成只渲染一个头，同时停掉气泡与台词。
    window.petAPI?.events.onOfficeMode?.((on: boolean) => {
      setOfficeMode(on);
    });
    (window as unknown as { __petModel?: PetModel }).__petModel = model;
    model.setState('idle', performance.now());
    if (lastEquipment) applyEquipment(lastEquipment);
    syncViewport();
    model.update(performance.now());
    await Promise.all([loadEquipment(), loadSurvival()]);

    scheduleIdleEvents();
    // 开机先按时间段打个招呼，然后进入「几分钟说一句」的话痨节奏。
    setTimeout(() => say(greetingCategory(new Date().getHours())), 1200);
    scheduleChatter(120_000 + Math.random() * 60_000);
    animationFrame = requestAnimationFrame(animate);
    preloadPetTexturesWhenIdle();

    // 本地预览/排障用的钩子：只暴露切换动作，不碰任何用户数据。
    (window as unknown as { __petDebug?: {
      setState: (id: string) => void;
      setElapsed: (id: string, elapsedMs: number) => void;
      setPose: (pose: Record<string, number> | null) => void;
      pose: () => unknown;
      legs: () => unknown;
      interact: (species: 'wolf' | 'cat', action: 'feed' | 'pet' | 'carry' | 'putdown', elapsedMs?: number, side?: number, sitting?: boolean) => void;
      stopInteract: () => void;
      inspect: () => unknown;
      showPet: (visible: boolean) => void;
    } }).__petDebug = {
      setState: (id: string) => setState(id),
      setPose: (pose: Record<string, number> | null) => model?.setDebugPose(pose),
      // 只给截图核对用：把动作定格到指定进度，方便逐帧检查握持和裁切。
      setElapsed: (id: string, elapsedMs: number) => {
        const startedAt = performance.now() - elapsedMs;
        stateMachine.start(id, startedAt);
        model?.setState(id, startedAt);
      },
      pose: () => model?.debugPose(),
      legs: () => model?.debugLegs(),
      // 互动截图：直接按进度起一个前景宠物，不经过 IPC。
      interact: (species, action, elapsedMs = 0, side = 1, sitting = false) => {
        const duration = action === 'carry' ? 0 : action === 'feed' ? 1500 : action === 'pet' ? 1600 : 1300;
        setState('idle');
        model?.setActionItem(action === 'feed' ? (species === 'wolf' ? 'beef' : 'cod') : null);
        model?.showForegroundPet(species, true, action, duration, { side, offsetPx: 0, facing: 1, sitting }, performance.now() - elapsedMs);
      },
      stopInteract: () => model?.hideForegroundPet(),
      inspect: () => model?.debugInteraction(),
      showPet: (visible: boolean) => model?.setForegroundVisible(visible),
    };

    await window.petAPI?.runtime.ready({
      status: 'ready',
      stateId: 'idle',
      frame: petSpec.states.find((state) => state.id === 'idle')?.frames[0] ?? '',
      assetCount: expectedAssetNames.length,
      expectedAssetCount: expectedAssetNames.length,
      naturalWidth: reference.naturalWidth,
      naturalHeight: reference.naturalHeight,
      petVisible: true,
      ipcReady: true,
    });
  } catch (error) {
    window.petAPI?.runtime.fail({
      message: error instanceof Error ? error.message : String(error),
    }).catch(() => {});
  }
}

init();
