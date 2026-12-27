// 手机端镜像桌面史蒂夫动作：v2.1.29 起覆盖 8 个基础状态 + drink + 点击反馈 + 32 个动作菜单（与桌面 sync-protocol 同步）。
import '../data/catalog.dart';

/// 宠物帧解码宽度（原始帧 384px，预加载与展示都用同一缓存键）。
const int kPetFrameDecodeWidth = 384;

/// 桌面「动作」菜单 32 个动作 id（与桌面 shared/pet-actions.ts / SYNC_PET_ACTION_IDS 一致）。
const List<String> kPetActionIds = [
  'wave', 'yes', 'no', 'point', 'clap', 'bow', 'salute',
  'cheer', 'think', 'shrug', 'facepalm', 'weep', 'angry', 'smug',
  'headbang', 'dance', 'dab', 'tpose', 'jet', 'exorcist', 'zombie',
  'jump', 'stretch', 'swim', 'heavy_punch',
  'sit', 'yawn', 'doze',
  'work_crafting', 'work_anvil', 'work_enchanting', 'work_brewing',
];

/// 与桌面端 src/shared/sync-protocol.ts 的 SYNC_MIRRORED_PET_STATES 保持一致。
const List<String> kMirroredPetStates = [
  'idle', 'eat', 'happy', 'mine', 'notify', 'peek', 'place', 'drink', 'click_hop', 'click_nod', ...kPetActionIds,
];

String mirrorPetState(String? raw) {
  if (raw == null) return 'idle';
  if (!kMirroredPetStates.contains(raw)) return 'idle';
  return raw;
}

String petStateLabel(String stateId) {
  switch (stateId) {
    case 'eat':
      return '吃东西';
    case 'drink':
      return '喝药水';
    case 'happy':
      return '开心';
    case 'mine':
      return '挖方块';
    case 'notify':
      return '提醒';
    case 'peek':
      return '探头';
    case 'place':
      return '搭方块';
    case 'wave':
      return '挥手打招呼';
    case 'yes':
      return '点头';
    case 'no':
      return '摇头';
    case 'point':
      return '向前指';
    case 'clap':
      return '鼓掌';
    case 'bow':
      return '鞠躬';
    case 'salute':
      return '敬礼';
    case 'cheer':
      return '欢呼';
    case 'think':
      return '思考';
    case 'shrug':
      return '耸肩';
    case 'facepalm':
      return '捂脸';
    case 'weep':
      return '哭泣';
    case 'angry':
      return '叉腰生气';
    case 'smug':
      return '叉腰得意';
    case 'headbang':
      return '甩头';
    case 'dance':
      return '跳舞';
    case 'dab':
      return '嘻哈超人手势';
    case 'tpose':
      return 'T 型姿势';
    case 'jet':
      return '冲天姿势';
    case 'exorcist':
      return '驱魔人姿势';
    case 'zombie':
      return '模仿僵尸';
    case 'jump':
      return '原地起跳';
    case 'stretch':
      return '伸懒腰';
    case 'swim':
      return '游泳';
    case 'heavy_punch':
      return '蓄力重击';
    case 'sit':
      return '盘腿坐地';
    case 'yawn':
      return '打哈欠';
    case 'doze':
      return '站着打盹';
    case 'work_crafting':
      return '工作台制作';
    case 'work_anvil':
      return '铁砧锻造';
    case 'work_enchanting':
      return '附魔台附魔';
    case 'work_brewing':
      return '酿造台酿造';
    case 'click_hop':
      return '开心小跳';
    case 'click_nod':
      return '点头示意';
    default:
      return '待机';
  }
}

/// 某动作的首帧资源路径（小组件静态展示用；表情动作没有预渲帧，回落到 idle 首帧）。
String petFrameAsset(String stateId) {
  final frames = Catalog.instance.frames[mirrorPetState(stateId)] ?? Catalog.instance.frames['idle'];
  return (frames != null && frames.isNotEmpty) ? frames.first : 'assets/pet/idle-01.png';
}

/// 某动作播完一整遍需要的毫秒数（非循环动作在手机端停一会儿后回落待机用）。
int petStatePlayMs(String stateId) {
  final catalog = Catalog.instance;
  final id = mirrorPetState(stateId);
  final frames = catalog.frames[id]?.length ?? 0;
  final motion = catalog.motion[id] ?? const MotionInfo(frameDurationMs: 220, loop: true);
  return frames * motion.frameDurationMs;
}