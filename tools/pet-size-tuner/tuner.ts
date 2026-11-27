// 宠物尺寸调节器：把世界层那张 2D 宠物精灵按 1:1 像素画在网格上，
// 让用户能在"1 格 = 64px、史蒂夫 1.8 格、原版狼 0.85 格 / 猫 0.7 格"的参照下把体型调到满意为止。
//
// 渲染完全复用 app 里的 pet-sprite 管线：同一个 SIZE=128 画布、同一组正交相机（站姿 ±12 / 坐姿 ±16）、
// 同一套 tuned-poses 站/坐姿态。唯一的变量是 rig.root.scale = k，所以这里看到的像素尺寸
// 就是"把 k 写进 pet-sprite 之后桌面上会出现的样子"，不是另画一版。
import * as THREE from 'three';
import { MC_SKINS } from '../../src/shared/mc-assets';
import { buildPetRig, type PetRig, type PetSpecies } from '../../src/renderer/pet/geo-rig';
import { applyTunedPose, tunedPose, type TunedSlot } from '../../src/renderer/pet/tuned-poses';

const SIZE = 128;          // 与 pet-sprite.ts 的渲染画布一致
const BLOCK = 64;          // 世界层一格 = 64px
const HALF: Record<TunedSlot, number> = { stand: 12, sit: 16 }; // 与 pet-sprite.ts 的正交相机一致
const VANILLA: Record<PetSpecies, number> = { wolf: 0.85, cat: 0.70 }; // 原版碰撞箱身高（格）
// 互动画面里那只的实际高度（以 3D 场景实测包围盒换算，史蒂夫 32 单位 = 1.8 格 → 17.78 单位/格）：
// 狼 11.87 单位 ≈ 0.67 格，猫 10.58 单位 ≈ 0.60 格。
const INTERACTION: Record<PetSpecies, number> = { wolf: 0.67, cat: 0.60 };

interface Subject {
  species: PetSpecies;
  slot: TunedSlot;
  title: string;
  key: string;
}

const SUBJECTS: Subject[] = [
  { species: 'wolf', slot: 'stand', title: '狼 · 站姿', key: 'wolfStand' },
  { species: 'wolf', slot: 'sit', title: '狼 · 坐姿', key: 'wolfSit' },
  { species: 'cat', slot: 'stand', title: '猫 · 站姿', key: 'catStand' },
  { species: 'cat', slot: 'sit', title: '猫 · 坐姿', key: 'catSit' },
];

function textureFor(species: PetSpecies, onReady: () => void): THREE.Texture {
  const key = species === 'wolf' ? 'entity/wolf/wolf_tame.png' : 'entity/cat/red.png';
  const texture = new THREE.TextureLoader().load(MC_SKINS[`${key}.png`] ?? MC_SKINS[key] ?? '', onReady);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeCamera(x: number, half: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 200);
  camera.position.set(x, 12, -44);
  camera.lookAt(0, 8, 0);
  return camera;
}

interface Measurement {
  widthPx: number;
  heightPx: number;
  widthBlocks: number;
  heightBlocks: number;
}

const EMPTY: Measurement = { widthPx: 0, heightPx: 0, widthBlocks: 0, heightBlocks: 0 };

class Preview {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly rig: PetRig;
  private readonly scan: HTMLCanvasElement;
  private readonly scanContext: CanvasRenderingContext2D | null;

  constructor(species: PetSpecies, slot: TunedSlot, onReady: () => void) {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(SIZE, SIZE, false);
    this.renderer.setClearColor(0x000000, 0);
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'pet-canvas';

    this.scene = new THREE.Scene();
    this.scene.add(new THREE.AmbientLight(0xffffff, 2.2));
    this.rig = buildPetRig(species, textureFor(species, onReady));
    this.scene.add(this.rig.root);
    applyTunedPose(this.rig, species, tunedPose(species, slot), {});

    this.camera = makeCamera(44, HALF[slot]);
    this.scan = document.createElement('canvas');
    this.scan.width = SIZE;
    this.scan.height = SIZE;
    this.scanContext = this.scan.getContext('2d', { willReadFrequently: true });
  }

  render(scale: number): Measurement {
    this.rig.root.scale.setScalar(scale);
    this.rig.root.updateMatrixWorld(true);
    this.renderer.render(this.scene, this.camera);

    const context = this.scanContext;
    if (!context) return EMPTY;
    context.clearRect(0, 0, SIZE, SIZE);
    context.drawImage(this.canvas, 0, 0);
    const pixels = context.getImageData(0, 0, SIZE, SIZE).data;
    let minX = SIZE;
    let minY = SIZE;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (pixels[(y * SIZE + x) * 4 + 3] > 16) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return EMPTY;
    const widthPx = maxX - minX + 1;
    const heightPx = maxY - minY + 1;
    return {
      widthPx,
      heightPx,
      widthBlocks: Math.round((widthPx / BLOCK) * 100) / 100,
      heightBlocks: Math.round((heightPx / BLOCK) * 100) / 100,
    };
  }
}

interface Card {
  subject: Subject;
  preview: Preview;
  readout: HTMLParagraphElement;
  slider: HTMLInputElement;
  scaleLabel: HTMLElement;
  scale: number;
  base: Measurement;
}

const cards: Card[] = [];
let pendingReadySync = false;

function buildCard(host: HTMLElement, subject: Subject): Card {
  const card = document.createElement('section');
  card.className = 'card';

  const title = document.createElement('h2');
  title.textContent = subject.title;

  const stage = document.createElement('div');
  stage.className = 'stage';

  const grid = document.createElement('div');
  grid.className = 'grid';

  // 史蒂夫：1.8 格高、0.6 格宽，虚线条当"人"的比例尺。
  const steve = document.createElement('div');
  steve.className = 'ref-steve';
  steve.style.height = `${Math.round(1.8 * BLOCK)}px`;
  steve.style.width = `${Math.round(0.5 * BLOCK)}px`;
  steve.dataset.label = '史蒂夫 1.8 格';

  // 原版碰撞箱：狼 0.85 格 / 猫 0.7 格高，0.6 格宽。
  const vanilla = document.createElement('div');
  vanilla.className = 'ref-vanilla';
  vanilla.style.height = `${Math.round(VANILLA[subject.species] * BLOCK)}px`;
  vanilla.style.width = `${Math.round(0.6 * BLOCK)}px`;
  vanilla.dataset.label = `原版 ${VANILLA[subject.species]} 格`;

  // 互动画面里那只的高度：这是"和你互动时看到的大小"对照尺。
  const interaction = document.createElement('div');
  interaction.className = 'ref-interaction';
  interaction.style.height = `${Math.round(INTERACTION[subject.species] * BLOCK)}px`;
  interaction.style.width = `${Math.round(0.6 * BLOCK)}px`;
  interaction.dataset.label = `互动中 ${INTERACTION[subject.species]} 格`;

  const petHost = document.createElement('div');
  petHost.className = 'pet-host';

  const preview = new Preview(subject.species, subject.slot, () => {
    // 贴图是异步加载的：加载完再量一遍基准尺寸，否则初始读数会是空的。
    if (pendingReadySync) return;
    pendingReadySync = true;
    requestAnimationFrame(() => {
      pendingReadySync = false;
      for (const item of cards) item.base = item.preview.render(1);
      refresh();
    });
  });
  // 128px 画布 = 2 格，底边压在 256px 那条格线上，脚底就踩在格子底。
  petHost.append(preview.canvas);

  stage.append(grid, vanilla, interaction, steve, petHost);

  const readout = document.createElement('p');
  readout.className = 'readout';

  // 三条参照用图例说明，不压在方格上看，避免文字互相打架。
  const legend = document.createElement('div');
  legend.className = 'legend';
  const legendItem = (color: string, text: string): HTMLElement => {
    const span = document.createElement('span');
    const chip = document.createElement('i');
    chip.style.borderColor = color;
    chip.style.background = `${color}1a`;
    span.append(chip, document.createTextNode(text));
    return span;
  };
  legend.append(
    legendItem('#f59e0b', `原版 ${VANILLA[subject.species]} 格`),
    legendItem('#10b981', `互动中 ${INTERACTION[subject.species]} 格`),
    legendItem('#3b82f6', '史蒂夫 1.8 格'),
  );

  const control = document.createElement('div');
  control.className = 'card-control';
  const label = document.createElement('label');
  const scaleLabel = document.createElement('b');
  scaleLabel.textContent = '1.00';
  label.append('整体缩放 ', scaleLabel);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0.40';
  slider.max = '1.30';
  slider.step = '0.01';
  slider.value = '1';
  const vanillaButton = document.createElement('button');
  vanillaButton.textContent = '按原版';
  const interactionButton = document.createElement('button');
  interactionButton.textContent = '对齐互动';
  control.append(label, slider, vanillaButton, interactionButton);

  card.append(title, stage, readout, legend, control);
  host.append(card);

  const item: Card = {
    subject, preview, readout, slider, scaleLabel,
    scale: 1,
    base: EMPTY,
  };

  slider.addEventListener('input', () => {
    item.scale = Number(slider.value);
    refresh();
  });
  vanillaButton.addEventListener('click', () => {
    if (!item.base.heightBlocks) return;
    item.scale = clampScale(VANILLA[subject.species] / item.base.heightBlocks);
    slider.value = String(item.scale);
    refresh();
  });
  interactionButton.addEventListener('click', () => {
    if (!item.base.heightBlocks) return;
    item.scale = clampScale(INTERACTION[subject.species] / item.base.heightBlocks);
    slider.value = String(item.scale);
    refresh();
  });

  return item;
}

function clampScale(value: number): number {
  return Math.round(Math.min(1.3, Math.max(0.4, value)) * 100) / 100;
}

function refresh(): void {
  for (const item of cards) {
    const measure = item.preview.render(item.scale);
    item.scaleLabel.textContent = item.scale.toFixed(2);
    item.readout.textContent = measure.heightPx === 0
      ? '正在载入贴图…'
      : `整体高度 ${measure.heightBlocks} 格（${measure.heightPx}px）　身长 ${measure.widthBlocks} 格（${measure.widthPx}px）`;
  }
  const summary = document.getElementById('summary');
  if (summary) {
    summary.textContent = cards
      .map((item) => `${item.subject.title} ${item.scale.toFixed(2)}`)
      .join('　|　');
  }
  const code = document.getElementById('params');
  if (code) {
    code.textContent = cards
      .map((item) => `${item.subject.key}: ${item.scale.toFixed(2)}`)
      .join('\n');
  }
}

function setup(): void {
  const host = document.getElementById('cards');
  if (!host) return;
  for (const subject of SUBJECTS) cards.push(buildCard(host, subject));

  document.getElementById('reset')?.addEventListener('click', () => {
    for (const item of cards) {
      item.scale = 1;
      item.slider.value = '1';
    }
    refresh();
  });

  document.getElementById('vanillaAll')?.addEventListener('click', () => {
    for (const item of cards) {
      if (!item.base.heightBlocks) continue;
      item.scale = clampScale(VANILLA[item.subject.species] / item.base.heightBlocks);
      item.slider.value = String(item.scale);
    }
    refresh();
  });

  document.getElementById('interactionAll')?.addEventListener('click', () => {
    for (const item of cards) {
      if (!item.base.heightBlocks) continue;
      item.scale = clampScale(INTERACTION[item.subject.species] / item.base.heightBlocks);
      item.slider.value = String(item.scale);
    }
    refresh();
  });

  refresh();
}

setup();
