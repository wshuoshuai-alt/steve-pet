// 世界层绘制的分层规则。抽成纯函数是为了能单测"静态层 + 动态层"的合成顺序
// 与原来整屏 y 排序逐像素等价——这是静态层缓存不改变观感的前提。
import type { WorldObject } from '../../shared/mc-catalog';

export interface WorldPartition {
  /** layer === 'top' 的物件，永远最后画。 */
  top: WorldObject[];
  /** 流体。原逻辑就是先把所有流体组铺在非流体对象之下。 */
  fluids: WorldObject[];
  /** y 小于所有宠物 y 的桌面物件：一定先于宠物绘制，可以整层缓存。 */
  staticObjects: WorldObject[];
  /** 宠物、被宠物压住的方块、点燃的 TNT：必须逐帧按 y 排序绘制。 */
  dynamic: WorldObject[];
  minPetY: number;
  hasPet: boolean;
  hasPrimedTnt: boolean;
}

/**
 * objects 必须已按 (y, x) 升序排好（与 drawObjectLayer 的绘制顺序一致）。
 * 返回值里 staticObjects / dynamic 都保持输入顺序。
 */
export function partitionWorldObjects(objects: WorldObject[]): WorldPartition {
  const top: WorldObject[] = [];
  const desktop: WorldObject[] = [];
  for (const object of objects) {
    if (object.layer === 'top') top.push(object); else desktop.push(object);
  }
  const pets = desktop.filter((object) => object.kind === 'pet');
  const minPetY = pets.length > 0 ? Math.min(...pets.map((pet) => pet.y)) : Number.POSITIVE_INFINITY;
  const fluids = desktop.filter((object) => object.kind === 'fluid');
  const staticObjects = desktop.filter((object) =>
    object.kind !== 'pet'
    && object.kind !== 'fluid'
    && !(object.kind === 'tnt' && object.primedAt)
    && object.y < minPetY);
  const staticIds = new Set(staticObjects.map((object) => object.id));
  const dynamic = desktop.filter((object) => object.kind !== 'fluid' && !staticIds.has(object.id));
  return {
    top,
    fluids,
    staticObjects,
    dynamic,
    minPetY,
    hasPet: pets.length > 0,
    hasPrimedTnt: desktop.some((object) => object.kind === 'tnt' && object.primedAt),
  };
}
