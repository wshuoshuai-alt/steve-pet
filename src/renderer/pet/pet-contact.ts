// 互动姿态增量：不是另一套独立动画，而是在用户固化的站/坐姿上做"接触驱动"的骨骼增量。
// 输出仍走 applyTunedPose 的 delta 通道（bone 旋转用弧度，位移用模型像素），
// 因此宠物永远保持用户调好的基准形态，只是被手/食物推着动。
import type { PetSpecies } from '../../shared/mc-catalog';
import type { RigPose } from './pet-pose';
import type { ForegroundPetMode } from './foreground-pet';

const D = Math.PI / 180;
const TAU = Math.PI * 2;

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** 0→1→0 的按压脉冲：用于摸头下压、喂食低头这类"有节拍的接触"。 */
export function pulse(progress: number, from: number, to: number): number {
  if (progress <= from || progress >= to) return 0;
  const local = (progress - from) / (to - from);
  return Math.sin(local * Math.PI);
}

function tailBone(species: PetSpecies): string {
  return species === 'wolf' ? 'tail' : 'tail1';
}

function frontLegs(species: PetSpecies): string[] {
  return species === 'wolf' ? ['leg2', 'leg3'] : ['frontLegL', 'frontLegR'];
}

function backLegs(species: PetSpecies): string[] {
  return species === 'wolf' ? ['leg0', 'leg1'] : ['backLegL', 'backLegR'];
}

export interface ContactInput {
  species: PetSpecies;
  mode: ForegroundPetMode;
  /** 整个互动的进度 0..1（抱起/放下用）。 */
  progress: number;
  /** 循环相位 0..1（呼吸/摇尾用）。 */
  phase: number;
  /** 摸头按压 0..1；喂食低头 0..1；由编排层按时间给。 */
  press: number;
  bite: number;
  /** 抱持权重 0..1：0=站在地上，1=完全挂在怀里。 */
  held: number;
  /** 宠物位于史蒂夫的哪一侧（+1 屏幕右，-1 屏幕左），用来歪头看人。 */
  side: number;
}

export function contactDelta(input: ContactInput): RigPose {
  const { species, phase, press, bite, held, side } = input;
  const wave = (ampDeg: number, offset = 0): number => Math.sin(phase * TAU + offset) * ampDeg * D;
  const pose: RigPose = {};
  const tail = tailBone(species);
  // 猫的头和身体在 geo 里本来就只靠一小段贴合（脖子没有补块），任何位移都会把那点重叠拉断。
  // 所以猫一律不做头部平移，只让头绕自己的 pivot 转（点头/歪头），位移全部留给狼。
  const neckY = species === 'cat' ? 0 : 1;
  const neckZ = species === 'cat' ? 0 : 1;

  // 呼吸：躯干轻微起伏，所有模式都有，幅度随抱持略收。
  const breath = wave(1.6);
  pose.body = { x: breath * (1 - held * 0.6), y: 0, z: 0, bone: true };

  // 尾巴：放松慢摆；被抱时摆得更轻、更靠后。
  pose[tail] = {
    // 猫尾巴长，垂下去会一直盖到史蒂夫的裤腿（看着像牵着绳），抱起来时让它卷起来。
    x: held * (species === 'cat' ? 12 : 14) * D,
    y: wave(7),
    z: wave(14 * (1 - held * 0.35), 0.8) + held * (species === 'cat' ? -24 : 0) * D,
    bone: true,
  };
  // 猫尾第二节在固化姿态里是绝对坐标摆的，一旦根节点被挪动就会漂到史蒂夫身上（像根木棍）。
  if (species === 'cat') pose.tail2 = { x: 0, y: 0, z: 0, hidden: true };

  // 被抱：前爪自然下垂、后腿收起、头抬起来靠向人。
  if (held > 0.01) {
    const k = smooth(held);
    for (const name of frontLegs(species)) {
      pose[name] = { x: -16 * D * k, y: 0, z: wave(4, 1.2) + side * 6 * D * k, bone: true };
    }
    for (const name of backLegs(species)) {
      pose[name] = { x: 22 * D * k, y: 0, z: wave(3, 0.4) - side * 8 * D * k, bone: true };
    }
    pose.head = {
      x: -2 * D * k,
      // 抱在怀里时把头扭向外侧：头一抬就顶到史蒂夫下巴，看起来像在啃胡子。
      y: -side * 22 * D * k,
      z: (-side * 5 * D + wave(2.5, 0.5)) * k,
      dy: 1.2 * k * neckY,
      dz: -0.4 * k * neckZ,
    };
    return pose;
  }

  // 摸头：头抬到掌下、被按下去时整颗头下沉，顺带歪向史蒂夫。
  if (input.mode === 'pet') {
    pose.head = {
      x: -6 * D,
      y: -side * 6 * D,
      z: (4 * D + wave(2.5, 0.3)) * side,
      dy: (1.5 - press * 1.15) * neckY,
      dz: -0.7 * neckZ,
    };
    pose.body.x = -1.2 * D + breath * 0.8;
    for (const name of frontLegs(species)) {
      pose[name] = { x: -3 * D + wave(2, 0.2), y: 0, z: 0, bone: true };
    }
    return pose;
  }

  // 喂食：前身抬起、脖子前伸把嘴送到食物高度，每口低头咬一下。
  if (input.mode === 'feed') {
    pose.head = {
      x: (-10 + bite * 11) * D,
      y: -side * 4 * D,
      z: wave(2, 0.6),
      dy: (2.9 - bite * 0.9) * neckY,
      dz: (-2.1 + bite * 0.5) * neckZ,
    };
    // 猫不能靠抬头去够手（会断脖子），改成整条前身向上抬：头仍然长在躯干上。
    pose.body.x = (species === 'cat' ? 9 : -2.2) * D + breath * 0.7;
    for (const name of frontLegs(species)) {
      pose[name] = { x: (-4 + bite * 3) * D, y: 0, z: 0, bone: true };
    }
    for (const name of backLegs(species)) {
      pose[name] = { x: 2 * D, y: 0, z: 0, bone: true };
    }
    pose[tail].z = wave(20, 0.4);
    return pose;
  }

  return pose;
}




