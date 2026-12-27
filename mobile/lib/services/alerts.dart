// 从同步快照推算出手机本地要触发的提醒（纯函数，方便单测）。
// 范围：
//   - 闹钟、倒计时、提醒、提醒卡到期 → AlarmManager 本地排期通知；
//   - 电脑端外部提醒 notices（AI Agent 监控、存档监控）和已经到点的提醒卡 → 立即弹通知。

/// 本地通知最多排多少条，防止极端数据把 AlarmManager 塞爆。
const int kMaxScheduledNotifications = 48;

/// 电脑端提醒超过这个时间才同步到手机时不再补弹，只记为已读，避免重连刷屏。
const Duration kImmediateAlertWindow = Duration(minutes: 10);

/// 桌面端 PetNotice kind 对应的 emoji / 标题（与桌面端 NOTICE_EMOJI / NOTICE_TITLE 对齐）。
const Map<String, String> kNoticeEmoji = {
  'task-done': '✅',
  'task-failed': '❌',
  'progress': '📌',
  'wait-reply': '🙋',
  'need-auth': '🔐',
  'focus': '⏱️',
  'mc-monitor': '⛏️',
};

const Map<String, String> kNoticeLabels = {
  'task-done': '任务完成',
  'task-failed': '任务失败',
  'progress': '阶段进度',
  'wait-reply': '等你回复',
  'need-auth': '等你授权',
  'focus': '专注完成',
  'mc-monitor': '存档监控',
};

String noticeTitle(String kind) => '${kNoticeEmoji[kind] ?? '🔔'} ${kNoticeLabels[kind] ?? '电脑提醒'}';

/// 把一条电脑端 notice 拼成通知正文：任务标题 · 进度% 内容。
String noticeBody(Map<String, dynamic> notice) {
  final taskTitle = (notice['taskTitle'] as String? ?? '').trim();
  final text = (notice['text'] as String? ?? '').trim();
  final percentRaw = notice['percent'];
  final percent = percentRaw is num ? '${percentRaw.round().clamp(0, 100)}% ' : '';
  final content = '$percent$text'.trim();
  if (taskTitle.isEmpty) return content;
  return content.isEmpty ? taskTitle : '$taskTitle · $content';
}

int _stableId(String prefix, int index) {
  // 1000/2000/3000/4000 分段 + 序号，重排时同一类同序号 id 稳定覆盖。
  switch (prefix) {
    case 'reminder':
      return 1000 + (index % 400);
    case 'alarm':
      return 2000 + (index % 400);
    case 'countdown':
      return 3000;
    case 'card':
      return 4000 + (index % 400);
    default:
      return 5000 + (index % 400);
  }
}

/// 即时提醒的稳定通知 id（6000 段，避开排期通知），FNV-1a 哈希保证同一条消息多次出现 id 一致。
int stableAlertId(String key) {
  var hash = 0x811c9dc5;
  for (final code in key.codeUnits) {
    hash ^= code;
    hash = (hash * 0x01000193) & 0x7fffffff;
  }
  return 6000 + (hash % 100000);
}

String _two(int v) => v.toString().padLeft(2, '0');

String _fmtClock(DateTime dt) => '${_two(dt.hour)}:${_two(dt.minute)}';

/// 闹钟下一次响铃时间：支持 daily / weekdays / weekly / once / yearly；农历闹钟不排（手机端没有农历表）。
DateTime? nextAlarmTime(Map<String, dynamic> alarm, DateTime now) {
  if (alarm['enabled'] != true) return null;
  if (alarm['calendar'] == 'lunar' || alarm['lunar'] != null) return null;
  final time = (alarm['time'] as String? ?? '').split(':');
  if (time.length != 2) return null;
  final hh = int.tryParse(time[0]);
  final mm = int.tryParse(time[1]);
  if (hh == null || mm == null || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  final repeat = alarm['repeat'] as String? ?? 'daily';
  DateTime dayAt(int offset, {int? year, int? month, int? day}) {
    final base = DateTime(now.year, now.month, now.day).add(Duration(days: offset));
    return DateTime(year ?? base.year, month ?? base.month, day ?? base.day, hh, mm);
  }

  final date = DateTime.tryParse(alarm['date'] as String? ?? '');
  switch (repeat) {
    case 'once':
      if (date == null) return null;
      final at = DateTime(date.year, date.month, date.day, hh, mm);
      return at.isAfter(now) ? at : null;
    case 'weekdays':
      for (var i = 0; i < 8; i += 1) {
        final at = dayAt(i);
        if (at.weekday <= DateTime.friday && at.isAfter(now)) return at;
      }
      return null;
    case 'weekly':
      final days = (alarm['weekdays'] as List?)?.whereType<num>().map((e) => e.toInt()).toList();
      if (days != null && days.isNotEmpty) {
        for (var i = 0; i < 8; i += 1) {
          final at = dayAt(i);
          // 桌面端 weekdays 是 JS 的 0=周日…6=周六，Dart 的 weekday 是 1=周一…7=周日。
          if (days.contains(at.weekday % 7) && at.isAfter(now)) return at;
        }
        return null;
      }
      if (date == null) return null;
      for (var i = 0; i < 8; i += 1) {
        final at = dayAt(i);
        if (at.weekday == date.weekday && at.isAfter(now)) return at;
      }
      return null;
    case 'yearly':
      if (date == null) return null;
      var at = DateTime(now.year, date.month, date.day, hh, mm);
      if (!at.isAfter(now)) at = DateTime(now.year + 1, date.month, date.day, hh, mm);
      return at;
    default: // daily
      final today = dayAt(0);
      return today.isAfter(now) ? today : dayAt(1);
  }
}

String? _cardDueRaw(Map<String, dynamic> card) {
  final status = card['status'] as String? ?? 'pending';
  if (status != 'pending' && status != 'snoozed') return null;
  final dueRaw = status == 'snoozed' && card['snoozeUntil'] is String
      ? card['snoozeUntil'] as String
      : (card['dueAt'] as String? ?? '');
  return dueRaw.isEmpty ? null : dueRaw;
}

/// 一张提醒卡的去重键：同一张卡 snooze 后到期时间改变，会算作新一次提醒。
String? cardAlertKey(Map<String, dynamic> card) {
  final id = (card['id'] as String? ?? '').trim();
  if (id.isEmpty) return null;
  final raw = _cardDueRaw(card);
  final due = raw == null ? null : DateTime.tryParse(raw);
  if (due == null) return null;
  return 'card:$id:${due.toUtc().toIso8601String()}';
}

/// 生成待排本地通知列表：[{id, title, body, at, key?}]，at 为本地时区的毫秒时间戳。
List<Map<String, dynamic>> buildNotificationSchedule(Map<String, dynamic>? snapshot, DateTime now) {
  if (snapshot == null) return const [];
  final items = <Map<String, dynamic>>[];

  void add(String prefix, int index, String title, String body, DateTime at, {String? key}) {
    if (!at.isAfter(now) || items.length >= kMaxScheduledNotifications) return;
    items.add({
      'id': _stableId(prefix, index),
      'title': title,
      'body': body,
      'at': at.millisecondsSinceEpoch,
      'key': ?key,
    });
  }

  final cards = ((snapshot['cards'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
  final cardIds = <String>{};
  for (final card in cards) {
    final id = (card['id'] as String? ?? '').trim();
    if (id.isNotEmpty) cardIds.add(id);
  }

  // 1) 提醒（已有对应提醒卡的交给下面统一排，避免同一条提醒弹两次）
  final reminders = (snapshot['reminders'] as List?) ?? const [];
  var reminderIndex = 0;
  for (final raw in reminders) {
    if (raw is! Map) continue;
    final reminder = raw.cast<String, dynamic>();
    final id = (reminder['id'] as String? ?? '').trim();
    if (id.isNotEmpty && cardIds.contains(id)) {
      reminderIndex++;
      continue;
    }
    final due = DateTime.tryParse(reminder['dueAt'] as String? ?? '')?.toLocal();
    if (due == null) continue;
    final text = (reminder['text'] as String? ?? '').trim();
    add('reminder', reminderIndex++, '⏰ 提醒', text.isEmpty ? '到点了' : text, due);
  }

  // 2) 闹钟
  final alarmsWrap = (snapshot['alarms'] as Map?)?.cast<String, dynamic>();
  final alarms = (alarmsWrap?['alarms'] as List?) ?? const [];
  var alarmIndex = 0;
  for (final raw in alarms) {
    if (raw is! Map) continue;
    final alarm = raw.cast<String, dynamic>();
    final at = nextAlarmTime(alarm, now);
    if (at == null) continue;
    final label = (alarm['label'] as String? ?? '闹钟').trim();
    add('alarm', alarmIndex++, '⏰ 闹钟：$label', '${_fmtClock(at)} · 电脑上的闹钟响了', at);
  }

  // 3) 倒计时
  final countdown = (alarmsWrap?['countdown'] as Map?)?.cast<String, dynamic>();
  if (countdown != null && countdown['status'] == 'running') {
    final endsAt = DateTime.tryParse(countdown['endsAt'] as String? ?? '')?.toLocal();
    if (endsAt != null) add('countdown', 0, '⏳ 倒计时结束', '电脑上的倒计时到时间了', endsAt);
  }

  // 4) 提醒卡（待处理 / 稍后提醒）
  var cardIndex = 0;
  for (final card in cards) {
    final status = card['status'] as String? ?? 'pending';
    if (status != 'pending' && status != 'snoozed') continue;
    final dueRaw = _cardDueRaw(card);
    final due = DateTime.tryParse(dueRaw ?? '')?.toLocal();
    if (due == null || !due.isAfter(now)) continue;
    final kind = card['kind'] as String? ?? '';
    final titleRaw = (card['title'] as String? ?? '提醒').trim();
    final title = kind == 'custom' ? '⏰ 提醒' : (titleRaw.isEmpty ? '提醒卡' : titleRaw);
    final body = (card['body'] as String? ?? '').trim();
    add('card', cardIndex++, title, body, due, key: cardAlertKey(card));
  }

  items.sort((a, b) => (a['at'] as int).compareTo(b['at'] as int));
  return items;
}

/// 需要在手机上立即弹出的通知（电脑端外部提醒 + 已经到点的提醒卡）。
class ImmediateAlert {
  const ImmediateAlert({
    required this.key,
    required this.id,
    required this.title,
    required this.body,
    required this.at,
  });

  /// 去重键，对应 SharedPreferences 中已提醒列表。
  final String key;
  /// 安卓通知 id（6000 段）。
  final int id;
  final String title;
  final String body;
  final DateTime at;

  Map<String, dynamic> toMap() => {
    'key': key,
    'id': id,
    'title': title,
    'body': body,
  };
}

/// 找出还没提醒过、且发生在 recentWindow 内的电脑端提醒，按时间从旧到新排序。
List<ImmediateAlert> buildImmediateAlerts(
  Map<String, dynamic>? snapshot,
  DateTime now, {
  required Set<String> seenKeys,
  Duration recentWindow = kImmediateAlertWindow,
}) {
  if (snapshot == null) return const [];
  final alerts = <ImmediateAlert>[];

  void consider(String? key, String title, String body, DateTime? at) {
    if (key == null || at == null || seenKeys.contains(key)) return;
    final age = now.difference(at);
    if (age > recentWindow) return;
    alerts.add(ImmediateAlert(
      key: key,
      id: stableAlertId(key),
      title: title.isEmpty ? '史蒂夫的小屋' : title,
      body: body,
      at: at,
    ));
  }

  final notices = (snapshot['notices'] as List?) ?? const [];
  for (final raw in notices) {
    if (raw is! Map) continue;
    final notice = raw.cast<String, dynamic>();
    final id = (notice['id'] as String? ?? '').trim();
    if (id.isEmpty) continue;
    final createdAt = DateTime.tryParse(notice['createdAt'] as String? ?? '')?.toLocal();
    final kind = notice['kind'] as String? ?? '';
    consider('notice:$id', noticeTitle(kind), noticeBody(notice), createdAt);
  }

  final cards = (snapshot['cards'] as List?) ?? const [];
  for (final raw in cards) {
    if (raw is! Map) continue;
    final card = raw.cast<String, dynamic>();
    final dueRaw = _cardDueRaw(card);
    final due = dueRaw == null ? null : DateTime.tryParse(dueRaw)?.toLocal();
    if (due == null || due.isAfter(now)) continue; // 未来到期的卡片走系统排期通知
    final title = (card['title'] as String? ?? '提醒').trim();
    final body = (card['body'] as String? ?? '').trim();
    consider(cardAlertKey(card), title.isEmpty ? '提醒卡' : title, body, due);
  }

  alerts.sort((a, b) => a.at.compareTo(b.at));
  return alerts;
}

/// 已经过期、不需要补弹的提醒键：重连后静默记为已处理，防止下次再次判断。
Set<String> collectExpiredAlertKeys(
  Map<String, dynamic>? snapshot,
  DateTime now, {
  Duration recentWindow = kImmediateAlertWindow,
}) {
  final keys = <String>{};
  if (snapshot == null) return keys;

  void consider(String? key, DateTime? at) {
    if (key == null || at == null) return;
    if (now.difference(at) > recentWindow) keys.add(key);
  }

  final notices = (snapshot['notices'] as List?) ?? const [];
  for (final raw in notices) {
    if (raw is! Map) continue;
    final notice = raw.cast<String, dynamic>();
    final id = (notice['id'] as String? ?? '').trim();
    if (id.isEmpty) continue;
    final createdAt = DateTime.tryParse(notice['createdAt'] as String? ?? '')?.toLocal();
    consider('notice:$id', createdAt);
  }

  final cards = (snapshot['cards'] as List?) ?? const [];
  for (final raw in cards) {
    if (raw is! Map) continue;
    final card = raw.cast<String, dynamic>();
    final dueRaw = _cardDueRaw(card);
    final due = dueRaw == null ? null : DateTime.tryParse(dueRaw)?.toLocal();
    if (due == null || due.isAfter(now)) continue;
    consider(cardAlertKey(card), due);
  }

  return keys;
}