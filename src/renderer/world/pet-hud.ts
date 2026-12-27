// 猫/狼悬停面板：鼠标指到动物，就在它头顶显示原版的爱心（生命）和鸡腿（饥饿），
// 下面直接给四个互动按钮，不用再右键开菜单。
// 图标全部从原版 gui/icons.png 裁出来（和史蒂夫脚下 HUD 同一套切片），不自己画。
import { MC_GUI_TEXTURES } from '../../shared/mc-assets';
import {
  PET_AFFINITY_MAX, PET_MAX_HUNGER, affinityTier, petMaxHealth,
} from '../../shared/pet-stats';
import type { PetState } from '../../shared/mc-catalog';
import { isLivestockSpecies, PET_SPECIES_LABELS } from '../../shared/mc-catalog';

const HUD_RECTS: Record<string, [number, number]> = {
  heartEmpty: [16, 0], heartFull: [52, 0], heartHalf: [61, 0],
  foodEmpty: [16, 27], foodFull: [52, 27], foodHalf: [61, 27],
};

export interface PetHudBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type PetHudAction = 'feed' | 'pet' | 'carry' | 'putdown';
export interface PetHudResult {
  ok?: boolean;
  message?: string;
}
export interface PetHudHost {
  interact: (id: string, action: PetHudAction) => Promise<PetHudResult | undefined>;
  sit: (id: string, sitting: boolean) => Promise<PetHudResult | undefined>;
  follow: (id: string, follow: boolean) => Promise<PetHudResult | undefined>;
  layer: (id: string, layer: 'desktop' | 'top') => Promise<PetHudResult | undefined>;
}

const iconCache: Record<string, string> = {};
let iconsReady = false;
let iconsStarted = false;

function ensureIcons(): void {
  if (iconsStarted) return;
  iconsStarted = true;
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 9;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    for (const [name, [x, y]] of Object.entries(HUD_RECTS)) {
      context.clearRect(0, 0, 9, 9);
      context.drawImage(image, x, y, 9, 9, 0, 0, 9, 9);
      iconCache[name] = canvas.toDataURL('image/png');
    }
    iconsReady = true;
  };
  image.src = MC_GUI_TEXTURES['gui/icons.png'] || '';
}

function iconImage(name: string): HTMLImageElement {
  const image = document.createElement('img');
  image.alt = '';
  image.className = 'pet-hud-icon';
  if (iconCache[name]) image.src = iconCache[name]!;
  return image;
}

/** 原版是 2 点一颗心：整颗 / 半颗 / 空。 */
function fillBar(container: HTMLDivElement, points: number, maxPoints: number, full: string, half: string, empty: string): void {
  container.replaceChildren();
  const count = Math.ceil(maxPoints / 2);
  for (let index = 0; index < count; index += 1) {
    const threshold = index * 2;
    const name = points > threshold + 1 ? full : points > threshold ? half : empty;
    container.appendChild(iconImage(name));
  }
}

export class PetHud {
  private host: PetHudHost;
  private root: HTMLDivElement;
  private title: HTMLDivElement;
  private hearts: HTMLDivElement;
  private hunger: HTMLDivElement;
  private affinity: HTMLDivElement;
  private affinityLabel: HTMLSpanElement;
  private affinityPips: HTMLDivElement;
  private hint: HTMLDivElement;
  private buttons: Record<'pet' | 'carry' | 'feed' | 'sit', HTMLButtonElement>;
  private followButton: HTMLButtonElement;
  private layerButton: HTMLButtonElement;
  private actions: HTMLDivElement;
  private followRow: HTMLDivElement;
  private visible = false;
  private placed: PetHudBox | null = null;
  private signature = '';
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;

  constructor(host: PetHudHost) {
    this.host = host;
    ensureIcons();
    this.root = document.createElement('div');
    this.root.id = 'entity-hud';
    this.root.hidden = true;

    this.title = document.createElement('div');
    this.title.className = 'pet-hud-title';
    this.hearts = document.createElement('div');
    this.hearts.className = 'pet-hud-row';
    this.hunger = document.createElement('div');
    this.hunger.className = 'pet-hud-row';

    const bar = document.createElement('div');
    bar.className = 'pet-hud-bars';
    bar.append(this.hearts, this.hunger);

    // 亲密度：文字给精确数值和分段名，10 格小方块给一眼能扫的进度。
    this.affinity = document.createElement('div');
    this.affinity.className = 'pet-hud-affinity';
    this.affinityLabel = document.createElement('span');
    this.affinityLabel.className = 'pet-hud-affinity-label';
    this.affinityPips = document.createElement('div');
    this.affinityPips.className = 'pet-hud-pips';
    this.affinity.append(this.affinityLabel, this.affinityPips);

    const actions = document.createElement('div');
    actions.className = 'pet-hud-actions';
    this.actions = actions;
    this.buttons = {
      pet: this.button('🤚 摸摸头', () => this.act('pet')),
      carry: this.button('🤗 抱起', () => this.act('carry')),
      feed: this.button('🍖 喂食', () => this.act('feed')),
      sit: this.button('🪑 坐下', () => this.act('sit')),
    };
    actions.append(this.buttons.pet, this.buttons.carry, this.buttons.feed, this.buttons.sit);

    // 跟随开关：整行一个按钮，显示当前模式（跟随中 / 游荡中），点一下切换。
    const followRow = document.createElement('div');
    followRow.className = 'pet-hud-follow';
    this.followRow = followRow;
    this.followButton = this.button('🔗 跟随中', () => this.toggleFollow());
    this.followButton.classList.add('pet-hud-follow-btn');
    followRow.append(this.followButton);

    // 层级开关：默认只留桌面（被窗口盖住），点一下浮到所有窗口之上。
    const layerRow = document.createElement('div');
    layerRow.className = 'pet-hud-layer';
    this.layerButton = this.button('🖥 只留桌面', () => this.toggleLayer());
    this.layerButton.classList.add('pet-hud-layer-btn');
    layerRow.append(this.layerButton);

    this.hint = document.createElement('div');
    this.hint.className = 'pet-hud-hint';
    this.hint.hidden = true;

    this.root.append(this.title, bar, this.affinity, actions, followRow, layerRow, this.hint);
    document.body.appendChild(this.root);
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'pet-hud-btn';
    element.textContent = label;
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      onClick();
    });
    return element;
  }

  private current: { id: string; pet: PetState; layer: 'desktop' | 'top' } | null = null;

  private act(action: 'pet' | 'carry' | 'feed' | 'sit'): void {
    const current = this.current;
    if (!current || this.busy) return;
    const pet = current.pet;
    this.busy = true;
    const done = (result: PetHudResult | undefined): void => {
      this.busy = false;
      if (result && result.message) this.flash(result.message);
    };
    if (action === 'sit') {
      void this.host.sit(current.id, !pet.sitting).then(done).catch(() => { this.busy = false; });
      return;
    }
    const mapped: PetHudAction = action === 'carry' && pet.interaction === 'carry' ? 'putdown'
      : action === 'carry' ? 'carry'
        : action;
    void this.host.interact(current.id, mapped).then(done).catch(() => { this.busy = false; });
  }

  private toggleFollow(): void {
    const current = this.current;
    if (!current || this.busy) return;
    const following = current.pet.followEnabled !== false;
    this.busy = true;
    void this.host.follow(current.id, !following).then((result) => {
      this.busy = false;
      if (result && result.ok === false && result.message) this.flash(result.message);
    }).catch(() => { this.busy = false; });
  }

  private toggleLayer(): void {
    const current = this.current;
    if (!current || this.busy) return;
    const next = current.layer === 'top' ? 'desktop' : 'top';
    this.busy = true;
    void this.host.layer(current.id, next).then((result) => {
      this.busy = false;
      if (result && result.ok === false && result.message) this.flash(result.message);
    }).catch(() => { this.busy = false; });
  }

  private flash(message: string): void {
    this.hint.textContent = message;
    this.hint.hidden = false;
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => { this.hint.hidden = true; }, 2600);
  }

  /** 每帧调用：hoverId 是宠物就更新内容并钉在它头顶，否则收起。 */
  update(id: string, pet: PetState, box: PetHudBox, layer: 'desktop' | 'top' = 'desktop'): void {
    this.current = { id, pet, layer };
    // 内容只在数值变化时重建，避免每帧 replaceChildren 造成闪烁。
    const signature = `${id}|${pet.species}|${pet.tame}|${pet.sitting}|${pet.baby ? 1 : 0}|${pet.health}|${pet.hunger}|${pet.affinity}|${pet.followEnabled !== false}|${pet.interaction ?? ''}|${layer}`;
    if (signature !== this.signature) {
      this.signature = signature;
      this.refresh(id, pet, layer);
    }
    const width = this.root.offsetWidth || 168;
    const height = this.root.offsetHeight || 92;
    // 面板变高之后头顶常常放不下：优先头顶，放不下就贴到宠物右边（右边不够再翻到左边），
    // 保证整块面板不会盖住动物本身。
    let left = Math.round(Math.min(Math.max(4, box.left + box.width / 2 - width / 2), Math.max(4, innerWidth - width - 4)));
    let top = Math.round(Math.max(4, box.top - height - 6));
    if (box.top - height - 6 < 4) {
      const right = box.left + box.width + 8;
      left = right + width + 4 <= innerWidth ? right : Math.max(4, box.left - width - 8);
      top = Math.round(Math.min(Math.max(4, box.top + box.height / 2 - height / 2), Math.max(4, innerHeight - height - 4)));
    }
    if (!this.placed || Math.abs(this.placed.left - left) > 1 || Math.abs(this.placed.top - top) > 1) {
      this.placed = { left, top, width, height };
      this.root.style.left = `${left}px`;
      this.root.style.top = `${top}px`;
    }
    if (!this.visible) {
      this.visible = true;
      this.root.hidden = false;
    }
  }

  private refresh(id: string, pet: PetState, layer: 'desktop' | 'top'): void {
    const livestock = isLivestockSpecies(pet.species);
    const name = livestock ? PET_SPECIES_LABELS[pet.species] : (pet.species === 'wolf' ? '狼' : '猫');
    this.title.textContent = livestock
      ? `${name} · ${pet.baby ? '幼崽' : '成年'}`
      : `${name} · ${pet.tame ? '已驯服' : '野生'}`;
    const maxHealth = petMaxHealth(pet.species);
    fillBar(this.hearts, pet.health, maxHealth, 'heartFull', 'heartHalf', 'heartEmpty');
    fillBar(this.hunger, pet.hunger, PET_MAX_HUNGER, 'foodFull', 'foodHalf', 'foodEmpty');
    // 家畜没有亲密度、跟随、坐下、摸头、抱起；只保留喂食繁殖与层级。
    this.affinity.hidden = livestock;
    this.followRow.hidden = livestock;
    this.buttons.pet.hidden = livestock;
    this.buttons.carry.hidden = livestock;
    this.buttons.sit.hidden = livestock;
    if (livestock) {
      this.buttons.feed.textContent = pet.baby ? '🍼 幼崽不能繁殖' : '🍖 喂食繁殖';
      this.buttons.feed.disabled = Boolean(pet.baby);
      return;
    }
    this.renderAffinity(pet.affinity ?? 0);
    const carried = pet.interaction === 'carry';
    this.buttons.pet.textContent = '🤚 摸摸头';
    this.buttons.carry.textContent = carried ? '🤗 放下' : '🤗 抱起';
    this.buttons.feed.textContent = pet.tame ? '🍖 喂食' : '🍖 驯服';
    this.buttons.sit.textContent = pet.sitting ? '🐾 站起' : '🪑 坐下';
    // 没驯服的只能喂食驯服；被抱在怀里时不能坐下、不能摸头。
    this.buttons.pet.disabled = !pet.tame || carried;
    this.buttons.carry.disabled = !pet.tame && !carried;
    this.buttons.feed.disabled = carried;
    this.buttons.sit.disabled = !pet.tame || carried;
    this.buttons.sit.dataset.petId = id;
    // 跟随开关：只有驯服的宠物会听（野生本来就是自己游荡）。
    const following = pet.followEnabled !== false;
    this.followButton.textContent = following ? '🔗 跟随中' : '🚶 游荡中';
    this.followButton.dataset.on = following ? '1' : '0';
    this.followButton.disabled = !pet.tame || carried;
    // 层级：默认只留桌面（会被窗口盖住），切成置顶后浮在所有窗口之上。
    this.layerButton.textContent = layer === 'top' ? '📌 置顶显示中' : '🖥 只留桌面';
    this.layerButton.dataset.on = layer === 'top' ? '1' : '0';
  }

  /** 亲密度：文字 + 10 格（每格 10 点，5 点以上算半格）。挚爱段整条转金色。 */
  private renderAffinity(value: number): void {
    const tier = affinityTier(value);
    const clamped = Math.max(0, Math.min(PET_AFFINITY_MAX, Math.round(value) || 0));
    this.affinityLabel.textContent = `亲密度 ${clamped} · ${tier.label}`;
    this.affinity.dataset.tier = tier.id;
    this.affinityPips.replaceChildren();
    for (let index = 0; index < 10; index += 1) {
      const pip = document.createElement('span');
      pip.className = 'pet-hud-pip';
      if (clamped >= (index + 1) * 10) pip.classList.add('on');
      else if (clamped > index * 10) pip.classList.add('half');
      this.affinityPips.appendChild(pip);
    }
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.hidden = true;
    this.current = null;
    this.signature = '';
  }

  get active(): boolean {
    return this.visible;
  }

  /** 面板当前的屏幕矩形：指针落在面板上也要算"还停在宠物身上"，否则窗口会立刻变成鼠标穿透。 */
  box(): PetHudBox | undefined {
    return this.visible ? this.placed ?? undefined : undefined;
  }

  dispose(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.root.remove();
  }
}
