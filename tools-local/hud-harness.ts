// 临时排障用：把悬停面板单独打包成静态页面，脱离 Electron 也能看样式。
import { PetHud } from '../src/renderer/world/pet-hud';
import type { PetState } from '../src/shared/mc-catalog';

declare global {
  interface Window {
    __hudDemo?: (species: 'wolf' | 'cat', tame: boolean, sitting: boolean, health: number, hunger: number) => void;
  }
}

const hud = new PetHud({
  interact: async () => ({ ok: true, message: '' }),
  sit: async () => ({ ok: true, message: '' }),
});

window.__hudDemo = (species, tame, sitting, health, hunger): void => {
  const pet: PetState = { species, tame, sitting, mood: 'neutral', health, hunger, facing: 1 };
  hud.update(`demo-${species}`, pet, { left: 120, top: 320, width: 128, height: 128 });
};
