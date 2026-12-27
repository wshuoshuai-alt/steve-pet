// 史蒂夫小屋 · 存档监控面板：查看状态、开关总监控、改重复提醒间隔、增删改规则、单监控器静音。
// 规则改动通过同步命令 mc-monitor-* 发给电脑端，电脑端再经 47800 端口写回游戏模组（v1.1.0+）。
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../sync/connection_log.dart' show formatDateTime, formatClock;
import '../sync/sync_client.dart';
import '../theme.dart';
import 'common.dart';

const List<int> _kRepeatChoices = [0, 5, 10, 15, 30, 60];

class _Rule {
  _Rule({
    required this.type,
    required this.id,
    required this.label,
    required this.op,
    required this.threshold,
    required this.unit,
    required this.value,
    required this.applicable,
    required this.triggered,
  });

  final String type;
  final String id;
  final String label;
  final String op; // above | below
  final int threshold;
  final String unit;
  final num value;
  final bool applicable;
  final bool triggered;
}

class _Candidate {
  _Candidate({required this.type, required this.id, required this.label, required this.value, required this.unit});
  final String type;
  final String id;
  final String label;
  final num value;
  final String unit;

  factory _Candidate.fromJson(Map<String, dynamic> json) => _Candidate(
        type: json['type'] as String? ?? 'item',
        id: json['id'] as String? ?? '',
        label: json['label'] as String? ?? (json['id'] as String? ?? ''),
        value: (json['value'] as num?) ?? 0,
        unit: json['unit'] as String? ?? '',
      );
}

class _Monitor {
  _Monitor({
    required this.id,
    required this.mode,
    required this.source,
    required this.containerType,
    required this.label,
    required this.dimension,
    this.x,
    this.y,
    this.z,
    required this.available,
    required this.conflict,
    required this.conflictReason,
    required this.rules,
    required this.candidates,
  });

  final String id;
  final String mode;
  final String source;
  final String containerType;
  final String label;
  final String dimension;
  final num? x;
  final num? y;
  final num? z;
  final bool available;
  final bool conflict;
  final String conflictReason;
  final List<_Rule> rules;
  final List<_Candidate> candidates;

  factory _Monitor.fromJson(Map<String, dynamic> json) {
    final rules = <_Rule>[];
    final rawRules = json['rules'];
    if (rawRules is List) {
      for (final raw in rawRules) {
        if (raw is! Map) continue;
        final rule = Map<String, dynamic>.from(raw);
        rules.add(_Rule(
          type: rule['type'] as String? ?? 'item',
          id: rule['id'] as String? ?? '',
          label: rule['label'] as String? ?? (rule['id'] as String? ?? ''),
          op: rule['op'] == 'above' ? 'above' : 'below',
          threshold: (rule['threshold'] as num?)?.round() ?? 0,
          unit: rule['unit'] as String? ?? '',
          value: (rule['value'] as num?) ?? 0,
          applicable: rule['applicable'] != false,
          triggered: rule['triggered'] == true,
        ));
      }
    }
    final candidates = <_Candidate>[];
    final rawCandidates = json['candidates'];
    if (rawCandidates is List) {
      for (final raw in rawCandidates) {
        if (raw is! Map) continue;
        final candidate = _Candidate.fromJson(Map<String, dynamic>.from(raw));
        if (candidate.id.isNotEmpty) candidates.add(candidate);
      }
    }
    return _Monitor(
      id: json['id'] as String? ?? '',
      mode: json['mode'] as String? ?? '',
      source: json['source'] as String? ?? '',
      containerType: json['containerType'] as String? ?? '',
      label: json['label'] as String? ?? '存档监控',
      dimension: json['dimension'] as String? ?? '',
      x: json['x'] as num?,
      y: json['y'] as num?,
      z: json['z'] as num?,
      available: json['available'] != false,
      conflict: json['conflict'] == true,
      conflictReason: json['conflictReason'] as String? ?? '',
      rules: rules,
      candidates: candidates,
    );
  }
}

bool _isValidRuleOp(String op) => op == 'above' || op == 'below';

String _modeLabel(String mode) {
  switch (mode) {
    case 'container':
    case 'in-container':
      return '容器内生效';
    case 'binding':
    case 'bound':
    case 'bind':
      return '右键绑定生效';
    default:
      return mode.isEmpty ? '监控器' : mode;
  }
}

String _opLabel(String op) => op == 'above' ? '多于' : '低于';

String _numText(num value) {
  if (value == value.roundToDouble()) return value.round().toString();
  return value.toStringAsFixed(1);
}

List<Map<String, dynamic>> _rulesPayload(List<_Rule> rules) {
  return [
    for (final rule in rules)
      {
        'type': rule.type,
        'id': rule.id,
        'op': _isValidRuleOp(rule.op) ? rule.op : 'below',
        'threshold': rule.threshold,
        'unit': rule.unit,
      }
  ];
}

class MonitorPanel extends StatefulWidget {
  const MonitorPanel({super.key, required this.client});

  final SyncClient client;

  @override
  State<MonitorPanel> createState() => _MonitorPanelState();
}

class _MonitorPanelState extends State<MonitorPanel> {
  String? _busyKey;
  Timer? _busyTimer;

  @override
  void dispose() {
    _busyTimer?.cancel();
    super.dispose();
  }

  void _send(Map<String, dynamic> cmd, String busyKey) {
    if (_busyKey == busyKey) return;
    widget.client.sendCommand(cmd);
    setState(() => _busyKey = busyKey);
    _busyTimer?.cancel();
    _busyTimer = Timer(const Duration(milliseconds: 1800), () {
      if (mounted) setState(() => _busyKey = null);
    });
  }

  Future<void> _editRule(_Monitor monitor, _Rule rule) async {
    final result = await showModalBottomSheet<_RuleEditResult>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _RuleEditorSheet(
        title: '修改规则',
        itemLabel: rule.label,
        unit: rule.unit,
        currentValue: rule.value,
        op: rule.op,
        threshold: rule.threshold,
      ),
    );
    if (result == null || !mounted) return;
    final updated = <_Rule>[
      for (final entry in monitor.rules)
        if (identical(entry, rule))
          _Rule(
            type: entry.type,
            id: entry.id,
            label: entry.label,
            op: result.op,
            threshold: result.threshold,
            unit: entry.unit,
            value: entry.value,
            applicable: entry.applicable,
            triggered: entry.triggered,
          )
        else
          entry,
    ];
    _send({'op': 'mc-monitor-rules', 'id': monitor.id, 'rules': _rulesPayload(updated)}, 'rules:${monitor.id}');
  }

  Future<void> _addRule(_Monitor monitor) async {
    final existing = {for (final rule in monitor.rules) '${rule.type}|${rule.id}'};
    final available = monitor.candidates.where((c) => !existing.contains('${c.type}|${c.id}')).toList();
    if (available.isEmpty) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              monitor.candidates.isEmpty
                  ? '还没收到可添加的物品清单：需要游戏里的模组 v1.1.0 且监控器所在区块已加载。规则可以先用已有的物品修改。'
                  : '这个监控器里的物品都已经加过规则了。可以点已有规则直接改阈值。',
            ),
            duration: const Duration(milliseconds: 2600),
          ),
        );
      return;
    }
    final candidate = await showModalBottomSheet<_Candidate>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _CandidatePickerSheet(candidates: available),
    );
    if (candidate == null || !mounted) return;
    final result = await showModalBottomSheet<_RuleEditResult>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _RuleEditorSheet(
        title: '添加规则',
        itemLabel: candidate.label,
        unit: candidate.unit,
        currentValue: candidate.value,
        op: 'below',
        threshold: null,
      ),
    );
    if (result == null || !mounted) return;
    final updated = <_Rule>[
      ...monitor.rules,
      _Rule(
        type: candidate.type,
        id: candidate.id,
        label: candidate.label,
        op: result.op,
        threshold: result.threshold,
        unit: candidate.unit,
        value: candidate.value,
        applicable: true,
        triggered: false,
      ),
    ];
    _send({'op': 'mc-monitor-rules', 'id': monitor.id, 'rules': _rulesPayload(updated)}, 'rules:${monitor.id}');
  }

  Future<void> _deleteRule(_Monitor monitor, _Rule rule) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('删除规则'),
        content: Text('删除「${rule.label}」的监控规则（${_opLabel(rule.op)} ${rule.threshold}${rule.unit}）？\n会直接写回游戏里的监控器。'),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: context.pal.danger),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final updated = monitor.rules.where((entry) => !identical(entry, rule)).toList();
    _send({'op': 'mc-monitor-rules', 'id': monitor.id, 'rules': _rulesPayload(updated)}, 'rules:${monitor.id}');
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final client = widget.client;
    final raw = client.snapshot?['mcMonitor'];
    if (raw is! Map) {
      return InfoCard(
        child: Text(
          '电脑端版本较旧，还没有同步存档监控数据。把电脑端升级到 v2.1.21 后，这里就能查看和修改规则。',
          style: TextStyle(fontSize: 12.5, color: pal.inkSoft, height: 1.5),
        ),
      );
    }
    final data = Map<String, dynamic>.from(raw);
    final enabled = data['enabled'] == true;
    final listening = data['listening'] == true;
    final connected = data['connected'] == true;
    final world = data['world'] as String? ?? '';
    final player = data['player'] as String? ?? '';
    final error = data['error'] as String? ?? '';
    final lastSnapshotAt = DateTime.tryParse(data['lastSnapshotAt'] as String? ?? '')?.toLocal();
    final repeatMinutes = (data['repeatMinutes'] as num?)?.toInt() ?? 0;
    final mutedIds = ((data['mutedIds'] as List?) ?? const []).whereType<String>().toSet();
    final monitors = ((data['monitors'] as List?) ?? const [])
        .whereType<Map>()
        .map((entry) => _Monitor.fromJson(Map<String, dynamic>.from(entry)))
        .where((entry) => entry.id.isNotEmpty)
        .toList();

    final statusColor = !enabled ? pal.inkSoft : (connected ? pal.greenDark : pal.wood);
    final statusText = !enabled
        ? '存档监控已关闭'
        : connected
            ? '模组在线 · 正在实时监控'
            : (listening ? '已开启，等待游戏里的模组连接' : '已开启，但还没开始监听');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InfoCard(
          padding: const EdgeInsets.fromLTRB(14, 10, 8, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(connected ? Icons.sensors : Icons.sensors_off, size: 22, color: statusColor),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(statusText, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: statusColor)),
                  ),
                  Switch(
                    value: enabled,
                    onChanged: _busyKey == 'enabled'
                        ? null
                        : (value) => _send({'op': 'mc-monitor-config', 'enabled': value}, 'enabled'),
                  ),
                ],
              ),
              if (enabled && (world.isNotEmpty || player.isNotEmpty))
                Padding(
                  padding: const EdgeInsets.only(top: 2, right: 6),
                  child: Text(
                    '${world.isEmpty ? '' : '存档：$world'}${world.isNotEmpty && player.isNotEmpty ? ' · ' : ''}${player.isEmpty ? '' : '玩家：$player'}'
                    '${lastSnapshotAt == null ? '' : ' · 最近上报 ${formatClock(lastSnapshotAt)}'}',
                    style: TextStyle(fontSize: 12, color: pal.inkSoft, height: 1.4),
                  ),
                ),
              if (error.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4, right: 6),
                  child: Text('提示：$error', style: TextStyle(fontSize: 12, color: pal.danger, height: 1.4)),
                ),
              const SizedBox(height: 8),
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('未恢复的提醒重复推送', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: pal.ink)),
                          Text('规则一直没恢复时，每隔一段时间再提醒一次', style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.35)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    DropdownButton<int>(
                      value: _kRepeatChoices.contains(repeatMinutes) ? repeatMinutes : 0,
                      underline: const SizedBox.shrink(),
                      borderRadius: BorderRadius.circular(10),
                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: pal.ink),
                      items: [
                        for (final minutes in _kRepeatChoices)
                          DropdownMenuItem<int>(
                            value: minutes,
                            child: Text(minutes == 0 ? '只提醒一次' : '每 $minutes 分钟'),
                          ),
                      ],
                      onChanged: _busyKey == 'repeat'
                          ? null
                          : (value) {
                              if (value == null || value == repeatMinutes) return;
                              _send({'op': 'mc-monitor-config', 'repeatMinutes': value}, 'repeat');
                            },
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (enabled) ...[
          const SizedBox(height: 8),
          if (monitors.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 4, 2),
              child: Text(
                '还没有监控器：在游戏里用「史蒂夫监控器」右键容器，添加要监控的物品后，这里就能直接改规则。',
                style: TextStyle(fontSize: 12, color: pal.inkSoft, height: 1.5),
              ),
            ),
          for (final monitor in monitors) _buildMonitorCard(context, monitor, mutedIds.contains(monitor.id)),
          const SizedBox(height: 4),
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
            child: Text(
              '这里的改动会经电脑端直接写回游戏里的监控器（模组 v1.1.0 起支持）；模组不在线或还是旧版时会提示失败原因，等游戏里模组连上后再改。',
              style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.45),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildMonitorCard(BuildContext context, _Monitor monitor, bool muted) {
    final pal = context.pal;
    final busy = _busyKey == 'rules:${monitor.id}';
    final mutedBusy = _busyKey == 'mute:${monitor.id}';
    final coords = (monitor.x != null && monitor.y != null && monitor.z != null)
        ? ' (${_numText(monitor.x!)}, ${_numText(monitor.y!)}, ${_numText(monitor.z!)})'
        : '';
    final meta = [
      _modeLabel(monitor.mode),
      if (monitor.containerType.trim().isNotEmpty) monitor.containerType.trim(),
      if (monitor.dimension.trim().isNotEmpty) '${monitor.dimension.trim()}$coords' else if (coords.isNotEmpty) coords.trim(),
    ].join(' · ');

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InfoCard(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(monitor.label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: pal.ink)),
                      if (meta.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(meta, style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.35)),
                        ),
                    ],
                  ),
                ),
                TextButton.icon(
                  onPressed: mutedBusy
                      ? null
                      : () => _send({'op': 'mc-monitor-mute', 'id': monitor.id, 'muted': !muted}, 'mute:${monitor.id}'),
                  icon: Icon(muted ? Icons.notifications_off : Icons.notifications_active_outlined, size: 17),
                  label: Text(muted ? '已静音' : '静音'),
                  style: TextButton.styleFrom(
                    foregroundColor: muted ? pal.danger : pal.inkSoft,
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                  ),
                ),
              ],
            ),
            if (monitor.conflict || !monitor.available || muted) ...[
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (monitor.conflict) ChipBadge('冲突：${monitor.conflictReason.isEmpty ? '同一容器已有另一种生效方式的监控器' : monitor.conflictReason}', color: pal.danger),
                  if (!monitor.available) ChipBadge('暂不可用（容器没加载或不在线）', color: pal.wood),
                  if (muted) ChipBadge('静音中：不弹提醒，规则仍在下发', color: pal.inkSoft),
                ],
              ),
            ],
            const SizedBox(height: 8),
            if (monitor.rules.isEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('还没有监控规则，点下面「添加规则」选容器里的物品。', style: TextStyle(fontSize: 12, color: pal.inkSoft)),
              ),
            for (final rule in monitor.rules) _buildRuleRow(context, monitor, rule, busy),
            const SizedBox(height: 4),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: busy ? null : () => _addRule(monitor),
                icon: const Icon(Icons.add, size: 17),
                label: const Text('添加规则'),
                style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRuleRow(BuildContext context, _Monitor monitor, _Rule rule, bool busy) {
    final pal = context.pal;
    final stateLabel = !rule.applicable
        ? '不适用'
        : (rule.triggered ? '已触发' : '正常');
    final stateColor = !rule.applicable
        ? pal.inkSoft
        : (rule.triggered ? pal.danger : pal.greenDark);
    return Container(
      margin: const EdgeInsets.only(bottom: 6, right: 4),
      padding: const EdgeInsets.fromLTRB(10, 8, 4, 6),
      decoration: BoxDecoration(
        color: pal.inset,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: rule.triggered ? pal.danger.withValues(alpha: 0.45) : pal.borderSoft),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(rule.label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: pal.ink)),
              ),
              ChipBadge(stateLabel, color: stateColor),
            ],
          ),
          const SizedBox(height: 2),
          Row(
            children: [
              Expanded(
                child: Text(
                  '当前 ${_numText(rule.value)}${rule.unit} · 规则：${_opLabel(rule.op)} ${rule.threshold}${rule.unit}',
                  style: TextStyle(fontSize: 12, color: pal.inkSoft, height: 1.35),
                ),
              ),
              IconButton(
                tooltip: '修改规则',
                visualDensity: VisualDensity.compact,
                icon: Icon(Icons.edit_outlined, size: 18, color: busy ? pal.inkSoft.withValues(alpha: 0.4) : pal.greenDark),
                onPressed: busy ? null : () => _editRule(monitor, rule),
              ),
              IconButton(
                tooltip: '删除规则',
                visualDensity: VisualDensity.compact,
                icon: Icon(Icons.delete_outline, size: 18, color: busy ? pal.inkSoft.withValues(alpha: 0.4) : pal.danger),
                onPressed: busy ? null : () => _deleteRule(monitor, rule),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _RuleEditResult {
  const _RuleEditResult({required this.op, required this.threshold});
  final String op;
  final int threshold;
}

class _RuleEditorSheet extends StatefulWidget {
  const _RuleEditorSheet({
    required this.title,
    required this.itemLabel,
    required this.unit,
    required this.currentValue,
    required this.op,
    required this.threshold,
  });

  final String title;
  final String itemLabel;
  final String unit;
  final num currentValue;
  final String op;
  final int? threshold;

  @override
  State<_RuleEditorSheet> createState() => _RuleEditorSheetState();
}

class _RuleEditorSheetState extends State<_RuleEditorSheet> {
  late String _op = widget.op == 'above' ? 'above' : 'below';
  late final TextEditingController _threshold = TextEditingController(text: widget.threshold?.toString() ?? '');
  String? _error;

  @override
  void dispose() {
    _threshold.dispose();
    super.dispose();
  }

  void _submit() {
    final raw = _threshold.text.trim();
    final value = int.tryParse(raw);
    if (raw.isEmpty) {
      setState(() => _error = '请填写阈值（整数）');
      return;
    }
    if (value == null) {
      setState(() => _error = '阈值必须是整数');
      return;
    }
    if (value.abs() > 1000000000000) {
      setState(() => _error = '阈值太大了');
      return;
    }
    Navigator.of(context).pop(_RuleEditResult(op: _op, threshold: value));
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final unit = widget.unit;
    return Padding(
      padding: EdgeInsets.fromLTRB(18, 0, 18, 18 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: pal.ink)),
          const SizedBox(height: 4),
          Text(
            '${widget.itemLabel} · 当前 ${_numText(widget.currentValue)}$unit',
            style: TextStyle(fontSize: 12.5, color: pal.inkSoft),
          ),
          const SizedBox(height: 14),
          Text('触发条件', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: pal.ink)),
          const SizedBox(height: 6),
          SegmentedButton<String>(
            segments: [
              ButtonSegment(value: 'below', label: Text('低于'), icon: Icon(Icons.arrow_downward, size: 16)),
              ButtonSegment(value: 'above', label: Text('多于'), icon: Icon(Icons.arrow_upward, size: 16)),
            ],
            selected: {_op},
            showSelectedIcon: false,
            onSelectionChanged: (selection) => setState(() {
              _op = selection.first;
              _error = null;
            }),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _threshold,
            autofocus: widget.threshold == null,
            keyboardType: const TextInputType.numberWithOptions(signed: true),
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^-?\d*'))],
            decoration: InputDecoration(
              labelText: '阈值',
              hintText: '输入整数，例如 16',
              suffixText: unit.isEmpty ? null : unit,
              errorText: _error,
            ),
            onChanged: (_) {
              if (_error != null) setState(() => _error = null);
            },
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: 8),
          Text(
            '低于：数量小于阈值时提醒；多于：数量大于阈值时提醒。填 0 表示「低于 0」几乎不触发，可按需要改。',
            style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.4),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: FilledButton(onPressed: _submit, child: const Text('保存并写回游戏')),
              ),
              const SizedBox(width: 8),
              TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('取消')),
            ],
          ),
        ],
      ),
    );
  }
}

class _CandidatePickerSheet extends StatelessWidget {
  const _CandidatePickerSheet({required this.candidates});

  final List<_Candidate> candidates;

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final height = MediaQuery.of(context).size.height * 0.62;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: height),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 4),
              child: Text('选择要监控的目标', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: pal.ink)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 6),
              child: Text('清单由游戏里的监控器实时上报（最多 80 项）。', style: TextStyle(fontSize: 12, color: pal.inkSoft)),
            ),
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(12, 2, 12, 16),
                itemCount: candidates.length,
                separatorBuilder: (_, __) => Divider(height: 1, color: pal.divider),
                itemBuilder: (context, index) {
                  final candidate = candidates[index];
                  return ListTile(
                    dense: true,
                    leading: Icon(
                      candidate.type == 'fluid'
                          ? Icons.water_drop_outlined
                          : (candidate.type == 'energy' ? Icons.bolt_outlined : Icons.inventory_2_outlined),
                      size: 20,
                      color: pal.greenDark,
                    ),
                    title: Text(candidate.label, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: pal.ink)),
                    subtitle: Text(
                      '${candidate.id} · 当前 ${_numText(candidate.value)}${candidate.unit}',
                      style: TextStyle(fontSize: 11.5, color: pal.inkSoft),
                    ),
                    trailing: Icon(Icons.chevron_right, size: 18, color: pal.inkSoft),
                    onTap: () => Navigator.of(context).pop(candidate),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 给监控卡片用的状态徽标（方便外部在需要时复用时间格式）。
String monitorSnapshotTime(DateTime? dt) => dt == null ? '暂无' : formatDateTime(dt);