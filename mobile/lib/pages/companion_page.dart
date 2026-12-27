import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../services/alerts.dart';
import '../services/keep_alive.dart';
import '../services/native_bridge.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

String _two(int value) => value.toString().padLeft(2, '0');
String _fmtClock(DateTime dt) => '${dt.month}月${dt.day}日 ${_two(dt.hour)}:${_two(dt.minute)}';
String _fmtDate(DateTime dt) => '${dt.year}-${_two(dt.month)}-${_two(dt.day)}';
String _fmtDuration(int ms) {
  final totalSeconds = (ms / 1000).ceil().clamp(0, 86400 * 7);
  final h = totalSeconds ~/ 3600;
  final m = (totalSeconds % 3600) ~/ 60;
  final s = totalSeconds % 60;
  return h > 0 ? '$h:${_two(m)}:${_two(s)}' : '${_two(m)}:${_two(s)}';
}

const _repeatLabels = {
  'once': '仅一次',
  'daily': '每天',
  'weekdays': '工作日',
  'weekly': '每周',
  'yearly': '每年',
};

const _unitLabels = {
  'year': '年',
  'quarter': '季',
  'month': '月',
  'week': '周',
  'day': '天',
};

class CompanionPage extends StatefulWidget {
  const CompanionPage({
    super.key,
    required this.client,
    required this.notificationGranted,
    required this.prefs,
  });

  final SyncClient client;
  final ValueNotifier<bool?> notificationGranted;
  final SharedPreferences prefs;

  @override
  State<CompanionPage> createState() => _CompanionPageState();
}

class _CompanionPageState extends State<CompanionPage> with WidgetsBindingObserver {
  Timer? _ticker;
  late bool _keepAlive;
  bool? _batteryUnrestricted;
  bool _keepAliveBusy = false;

  @override
  void initState() {
    super.initState();
    _keepAlive = isKeepAliveEnabled(widget.prefs);
    WidgetsBinding.instance.addObserver(this);
    unawaited(_refreshBatteryStatus());
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _ticker?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_refreshBatteryStatus());
  }

  Future<void> _refreshBatteryStatus() async {
    final ok = await NativeBridge.instance.isIgnoringBatteryOptimizations();
    if (mounted) setState(() => _batteryUnrestricted = ok);
  }

  Future<void> _toggleKeepAlive(bool value) async {
    if (_keepAliveBusy) return;
    setState(() {
      _keepAliveBusy = true;
      _keepAlive = value;
    });
    await setKeepAliveEnabled(widget.prefs, value);
    if (value) {
      // 常驻通知需要通知权限：未授权时顺便申请一次（拒绝也不阻止保活）。
      final granted = widget.notificationGranted.value ??
          await NativeBridge.instance.getNotificationPermissionStatus();
      if (granted != true) {
        final asked = await NativeBridge.instance.requestNotificationPermission();
        widget.notificationGranted.value = asked;
      }
    }
    final ok = await NativeBridge.instance.setKeepAlive(value);
    if (!ok) {
      await setKeepAliveEnabled(widget.prefs, !value);
      if (!mounted) return;
      setState(() {
        _keepAlive = !value;
        _keepAliveBusy = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(value ? '开启后台保活失败，请稍后重试' : '关闭后台保活失败，请稍后重试')),
      );
      return;
    }
    if (!mounted) return;
    setState(() => _keepAliveBusy = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          value
              ? '已开启后台保活：息屏/切后台保持连接，通知栏会显示常驻通知'
              : '已关闭后台保活：释放唤醒锁与 WiFi 锁；如需彻底省电，可在下方关闭无限制耗电',
        ),
        duration: const Duration(seconds: 3),
      ),
    );
    if (value && _batteryUnrestricted == false) {
      unawaited(_showBatteryGuide(turningOff: false));
    }
  }

  Future<void> _openBatterySettings() async {
    await NativeBridge.instance.openBatterySettings();
    await Future<void>.delayed(const Duration(milliseconds: 250));
    await _refreshBatteryStatus();
  }

  Future<void> _showBatteryGuide({required bool turningOff}) async {
    if (!mounted) return;
    final go = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(turningOff ? '关闭无限制耗电' : '设置允许后台耗电'),
        content: Text(
          turningOff
              ? '无限制耗电由系统控制，需要你在系统电池设置里改回：\n\n1. 点「去电池设置」\n2. 找到「史蒂夫的小屋」，把电池策略改为「优化 / 受限 / 智能限制」\n3. 返回 App 后状态会自动刷新'
              : '请在系统电池设置里允许本应用后台耗电：\n\n1. 点「去电池设置」\n2. 找到「史蒂夫的小屋」（列表没有时先切换到「全部应用」）\n3. 选择「无限制 / 允许后台耗电 / 允许后台高耗电 / 不优化」\n\n部分手机还需要在「应用设置」里允许自启动和后台运行。',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('去电池设置')),
        ],
      ),
    );
    if (go == true) await _openBatterySettings();
  }

  Widget _buildKeepAliveCard() {
    final on = _keepAlive;
    final notificationsOn = widget.notificationGranted.value == true;
    final batteryOk = _batteryUnrestricted;
    return InfoCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                on ? Icons.battery_charging_full_rounded : Icons.battery_saver_rounded,
                size: 24,
                color: on ? context.pal.greenDark : context.pal.inkSoft,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '息屏 / 切后台保持连接',
                      style: TextStyle(fontWeight: FontWeight.w800, color: context.pal.ink),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      on
                          ? '已开启：后台常驻保持与电脑的局域网连接，WiFi 切换后自动重连；通知栏会常驻一条低优先级通知，并略微增加耗电。'
                          : '已关闭：不常驻后台、不占用唤醒锁，更省电；但息屏或切后台后系统可能断开连接。',
                      style: TextStyle(fontSize: 12, color: context.pal.inkSoft, height: 1.4),
                    ),
                  ],
                ),
              ),
              Switch(value: on, onChanged: _keepAliveBusy ? null : _toggleKeepAlive),
            ],
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: context.pal.inset,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: context.pal.cardBorder),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      batteryOk == true ? Icons.check_circle_outline : Icons.battery_alert_outlined,
                      size: 18,
                      color: batteryOk == true ? context.pal.greenDark : context.pal.wood,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        batteryOk == null
                            ? '正在检查系统电池设置…'
                            : (batteryOk ? '已允许后台耗电（无限制耗电）' : '尚未允许后台耗电'),
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: context.pal.ink),
                      ),
                    ),
                    if (batteryOk == true)
                      TextButton(
                        onPressed: () => _showBatteryGuide(turningOff: true),
                        child: const Text('关闭无限制耗电'),
                      ),
                  ],
                ),
                if (batteryOk == false) ...[
                  const SizedBox(height: 6),
                  Text(
                    '请到系统电池设置里把本应用设为允许后台耗电；部分手机还需在应用设置里允许自启动/后台运行。',
                    style: TextStyle(fontSize: 11.5, color: context.pal.inkSoft, height: 1.4),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      FilledButton.tonal(
                        onPressed: () => _showBatteryGuide(turningOff: false),
                        child: const Text('去电池设置'),
                      ),
                      OutlinedButton(
                        onPressed: () => NativeBridge.instance.openAppSettings(),
                        child: const Text('应用设置'),
                      ),
                    ],
                  ),
                ],
                if (!notificationsOn) ...[
                  const SizedBox(height: 6),
                  Text(
                    '通知权限未开启：保活仍会运行，但常驻通知不会显示。',
                    style: TextStyle(fontSize: 11.5, color: context.pal.wood, height: 1.4),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  SyncClient get client => widget.client;

  Future<void> _addAlarm() async {
    final labelController = TextEditingController(text: '闹钟');
    TimeOfDay time = TimeOfDay.now();
    String repeat = 'daily';
    DateTime date = DateTime.now();
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('新建闹钟'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: labelController, decoration: const InputDecoration(labelText: '名称')),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(child: OutlinedButton(onPressed: () async {
                      final picked = await showTimePicker(context: dialogContext, initialTime: time);
                      if (picked != null) setDialogState(() => time = picked);
                    }, child: Text('时间 ${_two(time.hour)}:${_two(time.minute)}'))),
                    const SizedBox(width: 8),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        initialValue: repeat,
                        items: _repeatLabels.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value))).toList(),
                        onChanged: (value) { if (value != null) setDialogState(() => repeat = value); },
                      ),
                    ),
                  ],
                ),
                if (repeat == 'once' || repeat == 'yearly') ...[
                  const SizedBox(height: 10),
                  OutlinedButton(onPressed: () async {
                    final picked = await showDatePicker(context: dialogContext, initialDate: date, firstDate: DateTime(2000), lastDate: DateTime(2100));
                    if (picked != null) setDialogState(() => date = picked);
                  }, child: Text('日期：${_fmtDate(date)}')),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('保存')),
          ],
        ),
      ),
    );
    if (result != true) return;
    final input = <String, dynamic>{
      'label': labelController.text.trim().isEmpty ? '闹钟' : labelController.text.trim(),
      'time': '${_two(time.hour)}:${_two(time.minute)}',
      'repeat': repeat,
      'sound': {'preset': 'iphone', 'volume': 0.8},
    };
    if (repeat == 'once' || repeat == 'yearly') input['date'] = _fmtDate(date);
    client.sendCommand({'op': 'alarm-save', 'input': input});
  }

  Future<void> _addAnniversary() async {
    final titleController = TextEditingController();
    DateTime start = DateTime.now();
    int every = 1;
    String unit = 'year';
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('新建纪念日'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: titleController, decoration: const InputDecoration(labelText: '名称')),
                const SizedBox(height: 10),
                OutlinedButton(onPressed: () async {
                  final picked = await showDatePicker(context: dialogContext, initialDate: start, firstDate: DateTime(1950), lastDate: DateTime(2100));
                  if (picked != null) setDialogState(() => start = picked);
                }, child: Text('起始日期：${_fmtDate(start)}')),
                const SizedBox(height: 10),
                Row(
                  children: [
                    const Text('每 '),
                    SizedBox(
                      width: 64,
                      child: TextFormField(
                        initialValue: '1',
                        keyboardType: TextInputType.number,
                        onChanged: (value) => every = int.tryParse(value) ?? 1,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        initialValue: unit,
                        items: _unitLabels.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value))).toList(),
                        onChanged: (value) { if (value != null) setDialogState(() => unit = value); },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('保存')),
          ],
        ),
      ),
    );
    if (result != true || titleController.text.trim().isEmpty) return;
    client.sendCommand({
      'op': 'anniversary-add',
      'input': {
        'title': titleController.text.trim(),
        'startDate': _fmtDate(start),
        'cycleUnit': unit,
        'cycleEvery': every.clamp(1, 99),
      },
    });
  }

  Future<void> _addReminder() async {
    final textController = TextEditingController();
    DateTime due = DateTime.now().add(const Duration(hours: 1));
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('新建提醒'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: textController, maxLength: 60, decoration: const InputDecoration(labelText: '提醒内容')),
              OutlinedButton(onPressed: () async {
                final picked = await showDatePicker(context: dialogContext, initialDate: due, firstDate: DateTime(2024), lastDate: DateTime(2100));
                if (picked != null) setDialogState(() => due = DateTime(picked.year, picked.month, picked.day, due.hour, due.minute));
              }, child: Text('日期：${_fmtDate(due)}')),
              OutlinedButton(onPressed: () async {
                final picked = await showTimePicker(context: dialogContext, initialTime: TimeOfDay.fromDateTime(due));
                if (picked != null) setDialogState(() => due = DateTime(due.year, due.month, due.day, picked.hour, picked.minute));
              }, child: Text('时间：${_two(due.hour)}:${_two(due.minute)}')),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('保存')),
          ],
        ),
      ),
    );
    if (result != true || textController.text.trim().isEmpty) return;
    client.sendCommand({'op': 'reminder-add', 'text': textController.text.trim(), 'dueAt': due.toUtc().toIso8601String()});
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = client.snapshot;
    if (snapshot == null) {
      return const EmptyHint('还没有收到电脑端陪伴数据。', icon: Icons.self_improvement);
    }
    final companion = (snapshot['companion'] as Map?)?.cast<String, dynamic>();
    final focus = (companion?['focus'] as Map?)?.cast<String, dynamic>();
    final achievements = ((companion?['achievements'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
    final companionStats = (companion?['stats'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    final alarms = (snapshot['alarms'] as Map?)?.cast<String, dynamic>();
    final alarmList = ((alarms?['alarms'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
    final countdown = (alarms?['countdown'] as Map?)?.cast<String, dynamic>();
    final anniversaries = ((snapshot['anniversaries'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
    final reminders = ((snapshot['reminders'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
    final cards = ((snapshot['cards'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();
    final notices = ((snapshot['notices'] as List?) ?? const []).whereType<Map>().map((e) => e.cast<String, dynamic>()).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 4, 14, 28),
      children: [
        const SectionTitle('通知提醒'),
        ValueListenableBuilder<bool?>(
          valueListenable: widget.notificationGranted,
          builder: (context, granted, _) => InfoCard(child: _buildNotificationPermission(granted)),
        ),
        const SectionTitle('后台保活'),
        ValueListenableBuilder<bool?>(
          valueListenable: widget.notificationGranted,
          builder: (context, _, _) => _buildKeepAliveCard(),
        ),
        SectionTitle('电脑提醒', trailing: notices.isEmpty ? null : Text('最近 ${notices.length} 条', style: TextStyle(fontSize: 11, color: context.pal.inkSoft))),
        InfoCard(
          child: notices.isEmpty
              ? Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text('还没有收到电脑端提醒', style: TextStyle(color: context.pal.inkSoft, fontSize: 13)))
              : Column(
                  children: [
                    for (final notice in notices.reversed.take(8))
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: Text(kNoticeEmoji[notice['kind']] ?? '🔔', style: const TextStyle(fontSize: 20)),
                        title: Text(kNoticeLabels[notice['kind']] ?? '电脑提醒', style: TextStyle(fontWeight: FontWeight.w700, color: context.pal.ink)),
                        subtitle: Text(
                          [
                            if ((notice['createdAt'] as String? ?? '').isNotEmpty) _fmtClock(DateTime.tryParse(notice['createdAt'] as String? ?? '')?.toLocal() ?? DateTime.now()),
                            noticeBody(notice),
                          ].where((e) => e.isNotEmpty).join(' · '),
                          style: TextStyle(fontSize: 12, color: context.pal.inkSoft),
                        ),
                      ),
                  ],
                ),
        ),
        SectionTitle('专注陪伴', trailing: Text('经验 ${companionStats['xp'] ?? 0} · 成就 ${companionStats['achievementsUnlocked'] ?? 0}/${achievements.length}', style: TextStyle(fontSize: 11, color: context.pal.inkSoft))),
        InfoCard(child: _buildFocus(focus)),
        SectionTitle('倒计时', trailing: TextButton(onPressed: () => _pickCountdown(), child: const Text('开始倒计时'))),
        InfoCard(child: _buildCountdown(countdown)),
        SectionTitle('闹钟', trailing: TextButton.icon(onPressed: _addAlarm, icon: const Icon(Icons.add, size: 16), label: const Text('新建'))),
        InfoCard(
          child: alarmList.isEmpty
              ? Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('还没有闹钟', style: TextStyle(color: context.pal.inkSoft, fontSize: 13)))
              : Column(
                  children: [
                    for (final alarm in alarmList)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        title: Row(
                          children: [
                            Text(alarm['time'] as String? ?? '--:--', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: context.pal.ink)),
                            const SizedBox(width: 8),
                            Expanded(child: Text(alarm['label'] as String? ?? '闹钟', overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: context.pal.inkSoft))),
                            ChipBadge(_repeatLabels[alarm['repeat']] ?? '闹钟', color: context.pal.wood),
                          ],
                        ),
                        subtitle: Text((alarm['date'] as String?) ?? '', style: TextStyle(fontSize: 11, color: context.pal.inkSoft)),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Switch(
                              value: alarm['enabled'] == true,
                              onChanged: (value) => client.sendCommand({'op': 'alarm-toggle', 'id': alarm['id'], 'enabled': value}),
                            ),
                            IconButton(icon: Icon(Icons.delete_outline, size: 20, color: context.pal.inkSoft), onPressed: () => client.sendCommand({'op': 'alarm-remove', 'id': alarm['id']})),
                          ],
                        ),
                      ),
                  ],
                ),
        ),
        SectionTitle('纪念日', trailing: TextButton.icon(onPressed: _addAnniversary, icon: const Icon(Icons.add, size: 16), label: const Text('新建'))),
        InfoCard(
          child: anniversaries.isEmpty
              ? Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('还没有纪念日', style: TextStyle(color: context.pal.inkSoft, fontSize: 13)))
              : Column(
                  children: [
                    for (final item in anniversaries)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: const Text('🎂', style: TextStyle(fontSize: 20)),
                        title: Text(item['title'] as String? ?? '纪念日', style: TextStyle(fontWeight: FontWeight.w700, color: context.pal.ink)),
                        subtitle: Text(
                          '${item['startDate'] ?? ''} · 每 ${item['cycleEvery'] ?? 1} ${_unitLabels[item['cycleUnit']] ?? ''}${item['calendar'] == 'lunar' ? ' · 农历' : ''}',
                          style: TextStyle(fontSize: 12, color: context.pal.inkSoft),
                        ),
                        trailing: IconButton(icon: Icon(Icons.delete_outline, size: 20, color: context.pal.inkSoft), onPressed: () => client.sendCommand({'op': 'anniversary-remove', 'id': item['id']})),
                      ),
                  ],
                ),
        ),
        SectionTitle('提醒与卡片', trailing: TextButton.icon(onPressed: _addReminder, icon: const Icon(Icons.add, size: 16), label: const Text('新建提醒'))),
        if (cards.isNotEmpty)
          InfoCard(
            child: Column(
              children: [
                for (final card in cards)
                  Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: context.pal.greenSoft.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(10)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(card['title'] as String? ?? '提醒', style: TextStyle(fontWeight: FontWeight.w800, color: context.pal.ink)),
                        if ((card['body'] as String? ?? '').isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(card['body'] as String, style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                        ],
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          children: [
                            FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'card-action', 'id': card['id'], 'action': 'complete'}), child: const Text('完成')),
                            OutlinedButton(onPressed: () => client.sendCommand({'op': 'card-action', 'id': card['id'], 'action': 'snooze', 'minutes': 10}), child: const Text('稍后 10 分钟')),
                            OutlinedButton(onPressed: () => client.sendCommand({'op': 'card-action', 'id': card['id'], 'action': 'dismiss'}), child: const Text('忽略')),
                          ],
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        const SizedBox(height: 8),
        InfoCard(
          child: reminders.isEmpty
              ? Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('还没有自定义提醒', style: TextStyle(color: context.pal.inkSoft, fontSize: 13)))
              : Column(
                  children: [
                    for (final reminder in reminders)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: Icon(Icons.alarm, size: 20, color: context.pal.green),
                        title: Text(reminder['text'] as String? ?? '', style: TextStyle(fontWeight: FontWeight.w600, color: context.pal.ink)),
                        subtitle: Text(_fmtClock(DateTime.tryParse(reminder['dueAt'] as String? ?? '')?.toLocal() ?? DateTime.now()), style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                        trailing: IconButton(icon: Icon(Icons.delete_outline, size: 20, color: context.pal.inkSoft), onPressed: () => client.sendCommand({'op': 'reminder-remove', 'id': reminder['id']})),
                      ),
                  ],
                ),
        ),
        const SectionTitle('成就'),
        InfoCard(
          child: Column(
            children: [
              for (final achievement in achievements)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 5),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(achievement['unlockedAt'] != null ? '🏆' : '🔒', style: const TextStyle(fontSize: 18)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(child: Text(achievement['title'] as String? ?? '', style: TextStyle(fontWeight: FontWeight.w700, color: achievement['unlockedAt'] != null ? context.pal.ink : context.pal.inkSoft))),
                                ChipBadge(achievement['rarity'] as String? ?? '普通', color: context.pal.wood),
                              ],
                            ),
                            Text(achievement['desc'] as String? ?? '', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                            if (achievement['progress'] is num)
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(999),
                                  child: LinearProgressIndicator(value: ((achievement['progress'] as num).toDouble() / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: context.pal.green.withValues(alpha: 0.15)),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _requestNotifications() async {
    final granted = await NativeBridge.instance.requestNotificationPermission();
    widget.notificationGranted.value = granted;
    if (!granted && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('通知权限还没开启，可以点「系统设置」手动允许通知')),
      );
    }
  }

  Widget _buildNotificationPermission(bool? granted) {
    final on = granted == true;
    final checking = granted == null;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          on ? Icons.notifications_active : Icons.notifications_off_outlined,
          size: 24,
          color: on ? context.pal.greenDark : context.pal.wood,
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                checking ? '正在检查通知权限' : (on ? '手机通知已开启' : '通知权限未开启'),
                style: TextStyle(fontWeight: FontWeight.w800, color: context.pal.ink),
              ),
              const SizedBox(height: 3),
              Text(
                on
                    ? '电脑端史蒂夫的提醒、提醒卡和 AI Agent / 存档监控消息会同步弹到手机通知栏。'
                    : (checking ? '稍等一下…' : '开启后才能收到电脑端同步来的提醒和消息。'),
                style: TextStyle(fontSize: 12, color: context.pal.inkSoft),
              ),
              if (!checking && !on) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.tonal(onPressed: _requestNotifications, child: const Text('申请通知权限')),
                    OutlinedButton(
                      onPressed: () => NativeBridge.instance.openNotificationSettings(),
                      child: const Text('系统设置'),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildFocus(Map<String, dynamic>? focus) {
    final active = focus?['active'] == true;
    final mode = focus?['mode'] as String? ?? 'focus';
    final endsAt = (focus?['endsAt'] as num?)?.toInt() ?? 0;
    final startedAt = (focus?['startedAt'] as num?)?.toInt() ?? 0;
    final minutes = (focus?['minutes'] as num?)?.toInt() ?? 25;
    final remainingMs = active ? (endsAt - DateTime.now().millisecondsSinceEpoch).clamp(0, 24 * 3600 * 1000) : 0;
    final totalMs = active ? (endsAt - startedAt).clamp(1, 24 * 3600 * 1000) : 1;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (active) ...[
          Row(
            children: [
              ChipBadge(mode == 'break' ? '休息中' : '专注中', color: mode == 'break' ? context.pal.wood : context.pal.green),
              const Spacer(),
              Text(_fmtDuration(remainingMs), style: TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: context.pal.ink)),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(value: (1 - remainingMs / totalMs).clamp(0.0, 1.0), minHeight: 9, backgroundColor: context.pal.green.withValues(alpha: 0.15)),
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(onPressed: () => client.sendCommand({'op': 'focus-cancel'}), child: const Text('结束这一轮')),
          ),
        ] else ...[
          Row(
            children: [
              Text('已完成 ${focus?['completedCount'] ?? 0} 轮 · 连续 ${focus?['streak'] ?? 0} 天', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final preset in [25, 45, 60])
                FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'focus-start', 'minutes': preset}), child: Text('专注 $preset 分钟')),
              OutlinedButton(onPressed: () => client.sendCommand({'op': 'focus-start', 'minutes': 5, 'mode': 'break'}), child: const Text('休息 5 分钟')),
            ],
          ),
          if (minutes > 0 && minutes != 25 && minutes != 45 && minutes != 60)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text('上次选了 $minutes 分钟', style: TextStyle(fontSize: 11, color: context.pal.inkSoft))),
        ],
      ],
    );
  }

  Future<void> _pickCountdown() async {
    int minutes = 15;
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('开始倒计时'),
          content: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final preset in [5, 10, 15, 25, 30, 45, 60])
                ChoiceChip(label: Text('$preset 分钟'), selected: minutes == preset, onSelected: (_) => setDialogState(() => minutes = preset)),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('开始')),
          ],
        ),
      ),
    );
    if (result != true) return;
    client.sendCommand({
      'op': 'countdown-start',
      'durationMs': minutes * 60 * 1000,
      'sound': {'preset': 'iphone', 'volume': 0.8},
    });
  }

  Widget _buildCountdown(Map<String, dynamic>? countdown) {
    final status = countdown?['status'] as String? ?? 'idle';
    final durationMs = (countdown?['durationMs'] as num?)?.toInt() ?? 0;
    final remainingMsRaw = (countdown?['remainingMs'] as num?)?.toInt() ?? 0;
    final endsAt = DateTime.tryParse(countdown?['endsAt'] as String? ?? '');
    int remainingMs = remainingMsRaw;
    if (status == 'running' && endsAt != null) {
      remainingMs = endsAt.difference(DateTime.now()).inMilliseconds.clamp(0, durationMs > 0 ? durationMs : 86400000);
    }
    final labels = {'idle': '未开始', 'running': '进行中', 'paused': '已暂停', 'finished': '已结束'};
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            ChipBadge(labels[status] ?? status, color: status == 'running' ? context.pal.green : context.pal.wood),
            const Spacer(),
            Text(_fmtDuration(remainingMs), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: context.pal.ink)),
          ],
        ),
        if (status != 'idle') ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              if (status == 'running') OutlinedButton(onPressed: () => client.sendCommand({'op': 'countdown-pause'}), child: const Text('暂停')),
              if (status == 'paused') FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'countdown-resume'}), child: const Text('继续')),
              OutlinedButton(onPressed: () => client.sendCommand({'op': 'countdown-reset'}), child: const Text('重置')),
            ],
          ),
        ],
      ],
    );
  }
}