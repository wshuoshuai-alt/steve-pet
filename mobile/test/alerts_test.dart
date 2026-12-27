import 'package:flutter_test/flutter_test.dart';
import 'package:steve_pet_mobile/services/alerts.dart';

void main() {
  test('nextAlarmTime handles daily / weekdays / weekly (JS 0=Sunday) / once / lunar skip', () {
    // 2026-12-23 是周三
    final now = DateTime(2026, 12, 23, 8, 0);

    expect(nextAlarmTime({'enabled': true, 'time': '07:30', 'repeat': 'daily'}, now), DateTime(2026, 12, 24, 7, 30));
    expect(nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'daily'}, now), DateTime(2026, 12, 23, 9, 0));

    // weekdays：周三 8 点，今天 9 点还没到 → 今天 9 点
    expect(nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'weekdays'}, now), DateTime(2026, 12, 23, 9, 0));
    // 周五 9 点之后的下一次是下周一
    expect(
      nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'weekdays'}, DateTime(2026, 12, 25, 10, 0)),
      DateTime(2026, 12, 28, 9, 0),
    );

    // weekly：桌面端 0=周日、6=周六；Dart weekday 7=周日应映射回 0
    expect(
      nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'weekly', 'weekdays': [0]}, now),
      DateTime(2026, 12, 27, 9, 0),
    );
    expect(
      nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'weekly', 'weekdays': [6]}, now),
      DateTime(2026, 12, 26, 9, 0),
    );

    // once：未来才返回
    expect(
      nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'once', 'date': '2026-12-24'}, now),
      DateTime(2026, 12, 24, 9, 0),
    );
    expect(nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'once', 'date': '2026-12-20'}, now), isNull);

    // 农历闹钟手机端不排
    expect(nextAlarmTime({'enabled': true, 'time': '09:00', 'repeat': 'yearly', 'calendar': 'lunar', 'lunar': {}}, now), isNull);
    // 关闭的不排
    expect(nextAlarmTime({'enabled': false, 'time': '09:00', 'repeat': 'daily'}, now), isNull);
  });

  test('buildNotificationSchedule builds reminders / alarms / countdown / cards ids', () {
    final now = DateTime(2026, 12, 23, 8, 0);
    final snapshot = <String, dynamic>{
      'reminders': [
        {'id': 'r1', 'text': '喝水', 'dueAt': DateTime(2026, 12, 23, 9, 0).toIso8601String()},
        {'id': 'r2', 'text': '过期', 'dueAt': DateTime(2026, 12, 23, 7, 0).toIso8601String()},
      ],
      'alarms': {
        'alarms': [
          {'id': 'a1', 'label': '起床', 'time': '07:00', 'repeat': 'daily', 'enabled': true},
        ],
        'countdown': {
          'status': 'running',
          'endsAt': DateTime(2026, 12, 23, 8, 25).toIso8601String(),
        },
      },
      'cards': [
        {
          'id': 'c1',
          'kind': 'focus',
          'title': '专注完成',
          'body': '休息一下',
          'dueAt': DateTime(2026, 12, 23, 8, 30).toIso8601String(),
          'status': 'pending',
        },
        {
          'id': 'c2',
          'kind': 'focus',
          'title': '已稍后',
          'body': '稍后提醒',
          'dueAt': DateTime(2026, 12, 23, 8, 10).toIso8601String(),
          'snoozeUntil': DateTime(2026, 12, 23, 8, 40).toIso8601String(),
          'status': 'snoozed',
        },
        {'id': 'c3', 'title': '已完成', 'dueAt': DateTime(2026, 12, 23, 8, 30).toIso8601String(), 'status': 'done'},
      ],
    };
    final items = buildNotificationSchedule(snapshot, now);
    final ids = items.map((e) => e['id']).toList();
    // 按时间排序：倒计时 08:25 (3000) → 卡片 c1 08:30 (4000) → 稍后卡 c2 08:40 (4001) → 提醒 r1 09:00 (1000) → 闹钟 a1 次日 07:00 (2000)
    expect(ids, [3000, 4000, 4001, 1000, 2000]);
    expect(items.every((e) => (e['at'] as int) > now.millisecondsSinceEpoch), isTrue);
    expect(items.length <= kMaxScheduledNotifications, isTrue);
  });

  test('buildNotificationSchedule avoids duplicate custom reminder and tags card key', () {
    final now = DateTime(2026, 12, 24, 8, 0);
    final due = now.add(const Duration(minutes: 10));
    final snapshot = <String, dynamic>{
      'reminders': [
        {'id': 'r1', 'text': '喝水', 'dueAt': due.toUtc().toIso8601String()},
      ],
      'cards': [
        {
          'id': 'r1',
          'kind': 'custom',
          'title': '提醒',
          'body': '喝水',
          'dueAt': due.toUtc().toIso8601String(),
          'status': 'pending',
        },
      ],
    };
    final items = buildNotificationSchedule(snapshot, now);
    expect(items.length, 1);
    expect(items.single['id'], 4000);
    expect(items.single['title'], '⏰ 提醒');
    expect(items.single['key'], startsWith('card:r1:'));
  });

  test('buildImmediateAlerts notifies new notices and due cards, skips future/old/seen', () {
    final now = DateTime(2026, 12, 24, 10, 0);
    final snapshot = <String, dynamic>{
      'notices': [
        {
          'id': 'n1',
          'kind': 'mc-monitor',
          'taskTitle': '刷怪塔',
          'text': '骨头 64 个（高于 32）',
          'createdAt': now.subtract(const Duration(minutes: 1)).toUtc().toIso8601String(),
        },
        {
          'id': 'n2',
          'kind': 'task-done',
          'text': '太旧的提醒不补弹',
          'createdAt': now.subtract(const Duration(minutes: 30)).toUtc().toIso8601String(),
        },
      ],
      'cards': [
        {
          'id': 'c1',
          'kind': 'focus',
          'title': '专注完成',
          'body': '休息一下',
          'dueAt': now.subtract(const Duration(seconds: 2)).toUtc().toIso8601String(),
          'status': 'pending',
        },
        {
          'id': 'c2',
          'kind': 'focus',
          'title': '未来卡片',
          'body': '走排期通知',
          'dueAt': now.add(const Duration(minutes: 5)).toUtc().toIso8601String(),
          'status': 'pending',
        },
        {
          'id': 'c3',
          'kind': 'focus',
          'title': '太旧的卡片',
          'body': '',
          'dueAt': now.subtract(const Duration(minutes: 20)).toUtc().toIso8601String(),
          'status': 'pending',
        },
      ],
    };

    final alerts = buildImmediateAlerts(snapshot, now, seenKeys: {});
    expect(alerts.map((a) => a.key), ['notice:n1', 'card:c1:${now.subtract(const Duration(seconds: 2)).toUtc().toIso8601String()}']);
    expect(alerts.first.title, '⛏️ 存档监控');
    expect(alerts.first.body, '刷怪塔 · 骨头 64 个（高于 32）');
    expect(alerts.last.title, '专注完成');
    expect(alerts.map((a) => a.id).toSet().length, 2);

    final seen = alerts.map((a) => a.key).toSet();
    expect(buildImmediateAlerts(snapshot, now, seenKeys: seen), isEmpty);

    final expired = collectExpiredAlertKeys(snapshot, now);
    expect(expired, contains('notice:n2'));
    expect(expired.any((key) => key.startsWith('card:c3:')), isTrue);
    expect(expired.any((key) => key.startsWith('card:c2:')), isFalse);
  });

  test('stableAlertId is deterministic and stays in immediate range', () {
    final a = stableAlertId('notice:n1');
    final b = stableAlertId('notice:n1');
    final c = stableAlertId('notice:n2');
    expect(a, b);
    expect(a, isNot(c));
    expect(a, greaterThanOrEqualTo(6000));
    expect(a, lessThan(106000));
  });
}