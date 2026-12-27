// 把同步指令翻译成一句人话：排队列表、超时提示共用。
import '../data/catalog.dart';

String _itemName(Object? id) {
  final raw = id?.toString();
  if (raw == null || raw.isEmpty) return '食物';
  return Catalog.current?.itemName(raw) ?? raw;
}

String _slotName(Object? ref) {
  if (ref is! Map) return '物品格';
  final area = ref['area']?.toString() ?? 'main';
  final index = (ref['index'] as num?)?.toInt() ?? 0;
  switch (area) {
    case 'armor':
      const names = ['头盔', '胸甲', '护腿', '靴子'];
      return '护甲·${index >= 0 && index < names.length ? names[index] : '第 ${index + 1} 格'}';
    case 'offhand':
      return '副手';
    default:
      return index < 9 ? '快捷栏第 ${index + 1} 格' : '背包第 ${index + 1} 格';
  }
}

String _cardAction(Object? action) {
  switch (action) {
    case 'complete':
      return '完成';
    case 'snooze':
      return '稍后提醒';
    case 'dismiss':
      return '忽略';
    default:
      return '处理';
  }
}

String describeCommand(Map<String, dynamic> cmd) {
  final op = cmd['op']?.toString() ?? '';
  switch (op) {
    case 'interact':
      return '互动 ${cmd['id'] ?? ''}'.trim();
    case 'pet-action':
      return '让史蒂夫做动作 ${cmd['id'] ?? ''}'.trim();
    case 'office-mode':
      return cmd['active'] == true ? '进入办公模式' : '切回默认模式';
    case 'feed':
      return '喂食 ${_itemName(cmd['itemId'])}';
    case 'drink':
      return '喝 ${_itemName(cmd['itemId'])}';
    case 'profile-update':
      return '修改档案';
    case 'inv-move':
      return '移动 ${_slotName(cmd['from'])} → ${_slotName(cmd['to'])}';
    case 'inv-quick-move':
      return '快速转移 ${_slotName(cmd['ref'])}';
    case 'inv-select':
      return '设为手持 快捷栏第 ${((cmd['index'] as num?)?.toInt() ?? 0) + 1} 格';
    case 'inv-give':
      return '拿出 ${_itemName(cmd['itemId'])} ×${cmd['count'] ?? 1}';
    case 'inv-drop':
      return '丢出 ${_slotName(cmd['ref'])} ×${cmd['count'] ?? 1}';
    case 'inv-destroy':
      return '销毁 ${_slotName(cmd['ref'])} ×${cmd['count'] ?? 1}';
    case 'pet-interact': {
      final action = cmd['action']?.toString();
      final verb = action == 'feed' ? '喂食' : (action == 'pet' ? '摸头' : (action == 'carry' ? '抱起' : '放下'));
      return '$verb 伙伴';
    }
    case 'pet-sit':
      return cmd['sitting'] == true ? '让伙伴坐下' : '让伙伴站起';
    case 'pet-follow':
      return cmd['follow'] == true ? '让伙伴跟随' : '让伙伴自己游荡';
    case 'pet-rename':
      return '给伙伴改名';
    case 'pet-store':
      return '收回伙伴';
    case 'pet-release':
      return '放出伙伴';
    case 'alarm-save':
      return '保存闹钟';
    case 'alarm-remove':
      return '删除闹钟';
    case 'alarm-toggle':
      return cmd['enabled'] == true ? '打开闹钟' : '关闭闹钟';
    case 'countdown-start':
      return '开始倒计时';
    case 'countdown-pause':
      return '暂停倒计时';
    case 'countdown-resume':
      return '继续倒计时';
    case 'countdown-reset':
      return '重置倒计时';
    case 'anniversary-add':
      return '新建纪念日';
    case 'anniversary-update':
      return '修改纪念日';
    case 'anniversary-remove':
      return '删除纪念日';
    case 'reminder-add':
      return '新建提醒';
    case 'reminder-remove':
      return '删除提醒';
    case 'card-action':
      return '${_cardAction(cmd['action'])}提醒卡';
    case 'focus-start':
      return '开始专注 ${cmd['minutes'] ?? ''} 分钟'.trim();
    case 'focus-cancel':
      return '结束专注';
    case 'clip-add':
      return '保存剪贴板文字';
    case 'clip-pin':
      return '固定 / 取消固定剪贴板';
    case 'clip-remove':
      return '删除剪贴板条目';
    case 'clip-clear':
      return '清空未固定剪贴板';
    case 'mc-monitor-config': {
      if (cmd['enabled'] == true) return '开启存档监控';
      if (cmd['enabled'] == false) return '关闭存档监控';
      return '修改存档监控重复提醒间隔';
    }
    case 'mc-monitor-rules':
      return '修改存档监控规则';
    case 'mc-monitor-mute':
      return cmd['muted'] == true ? '静音这个存档监控器' : '取消静音这个存档监控器';
    case 'eff-item-save': {
      final input = cmd['input'];
      final name = input is Map ? (input['name']?.toString() ?? '') : '';
      final verb = cmd['id'] == null ? '添加快捷入口' : '修改快捷入口';
      return name.isEmpty ? verb : '$verb $name';
    }
    case 'eff-item-remove':
      return '删除快捷入口';
    case 'eff-item-open':
      return '在电脑上打开快捷入口';
    case 'eff-command-copy':
      return '把指令复制到电脑剪贴板';
    default:
      return op.isEmpty ? '操作' : op;
  }
}