// 效率页 · 快捷复制分段：MC 指令只是其中一部分，按字段调参、实时预览、一键复制到手机剪贴板或电脑剪贴板。
// 字段规则（数字/下拉/开关/文本、显示条件、隐藏字段删占位）与桌面端 src/shared/efficiency.ts 对齐。
import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../efficiency/command_render.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import 'common.dart';

class EffCommandsTab extends StatefulWidget {
  const EffCommandsTab({super.key, required this.client, required this.prefs});

  final SyncClient client;
  final SharedPreferences prefs;

  @override
  State<EffCommandsTab> createState() => _EffCommandsTabState();
}

class _EffCommandsTabState extends State<EffCommandsTab> {
  @override
  void initState() {
    super.initState();
    widget.client.addListener(_onClientChanged);
  }

  void _onClientChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    widget.client.removeListener(_onClientChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final items = EffItem.listFromSnapshot(widget.client.snapshot).where((item) => item.isCommand).toList();
    if (items.isEmpty) {
      return const EmptyHint(
        '还没有快捷复制项。\n在电脑端效率模块的「快捷复制」里添加 MC 指令或常用命令后会自动同步到这里，可直接调字段并一键复制。',
        icon: Icons.copy_all_outlined,
      );
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 26),
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(2, 0, 2, 8),
          child: Text(
            '字段值按桌面端的显示条件实时生效；填过的值会记住，下次打开自动回填。',
            style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.45),
          ),
        ),
        for (final item in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _McCommandCard(
              key: ValueKey('mc-cmd-${item.id}'),
              client: widget.client,
              prefs: widget.prefs,
              item: item,
            ),
          ),
      ],
    );
  }
}

class _McCommandCard extends StatefulWidget {
  const _McCommandCard({super.key, required this.client, required this.prefs, required this.item});

  final SyncClient client;
  final SharedPreferences prefs;
  final EffItem item;

  @override
  State<_McCommandCard> createState() => _McCommandCardState();
}

class _McCommandCardState extends State<_McCommandCard> {
  late Map<String, String> _values;
  final Map<String, TextEditingController> _controllers = {};
  bool _showErrors = false;
  Timer? _saveTimer;

  List<CommandField> get _fields => widget.item.fields;

  @override
  void initState() {
    super.initState();
    final stored = parseStoredValues(widget.prefs.getString(commandValuesKey(widget.item.id)));
    _values = resolveCommandValues(_fields, stored);
    _syncControllers();
  }

  @override
  void didUpdateWidget(covariant _McCommandCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.item.id != widget.item.id) {
      _disposeControllers();
      final stored = parseStoredValues(widget.prefs.getString(commandValuesKey(widget.item.id)));
      _values = resolveCommandValues(_fields, stored);
      _showErrors = false;
      _syncControllers();
      return;
    }
    // 桌面端可能新增/删除了字段或改了默认值：保留用户已填的值，只补齐新字段。
    final names = {for (final field in _fields) field.name};
    var changed = false;
    for (final field in _fields) {
      if (!_values.containsKey(field.name)) {
        _values[field.name] = field.value;
        changed = true;
      }
    }
    final stale = _values.keys.where((name) => !names.contains(name)).toList();
    if (stale.isNotEmpty) {
      for (final name in stale) {
        _values.remove(name);
      }
      changed = true;
    }
    for (final field in _fields) {
      _controllers.putIfAbsent(field.name, () => TextEditingController(text: _values[field.name] ?? field.value));
    }
    for (final name in _controllers.keys.where((name) => !names.contains(name)).toList()) {
      _controllers.remove(name)?.dispose();
    }
    if (changed) _persistNow();
  }

  @override
  void dispose() {
    _saveTimer?.cancel();
    _disposeControllers();
    super.dispose();
  }

  void _disposeControllers() {
    for (final controller in _controllers.values) {
      controller.dispose();
    }
    _controllers.clear();
  }

  void _syncControllers() {
    for (final field in _fields) {
      _controllers[field.name] = TextEditingController(text: _values[field.name] ?? field.value);
    }
  }

  void _setValue(String name, String value) {
    setState(() => _values[name] = value);
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 250), _persistNow);
  }

  void _persistNow() {
    final payload = <String, String>{};
    for (final field in _fields) {
      payload[field.name] = _values[field.name] ?? field.value;
    }
    unawaited(widget.prefs.setString(commandValuesKey(widget.item.id), jsonEncode(payload)));
  }

  bool _validate() {
    final issues = commandFieldIssues(_fields, _values);
    if (issues.isEmpty) {
      if (_showErrors) setState(() => _showErrors = false);
      return true;
    }
    setState(() => _showErrors = true);
    final first = issues.first;
    _toast('「${first.name}」${first.problem}');
    return false;
  }

  void _toast(String text) {
    final messenger = ScaffoldMessenger.maybeOf(context);
    if (messenger == null) return;
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text), duration: const Duration(milliseconds: 1800)));
  }

  Future<void> _copyToPhone() async {
    if (!_validate()) return;
    final rendered = renderCommandWithFields(widget.item.target, _fields, _values);
    _saveTimer?.cancel();
    _persistNow();
    await Clipboard.setData(ClipboardData(text: rendered));
    if (!mounted) return;
    _toast('已复制到手机剪贴板');
  }

  void _sendToPc() {
    if (!_validate()) return;
    _saveTimer?.cancel();
    _persistNow();
    final values = commandValuesForCopy(_fields, _values);
    widget.client.sendCommand({
      'op': 'eff-command-copy',
      'id': widget.item.id,
      if (values.isNotEmpty) 'values': values,
    });
  }

  String _fieldLabel(CommandField field) => field.note.trim().isNotEmpty ? '${field.name}（${field.note.trim()}）' : field.name;

  String? _numberHelper(CommandField field) {
    final parts = <String>[];
    if (field.min != null || field.max != null) {
      parts.add('范围 ${field.min ?? '不限'} ~ ${field.max ?? '不限'}');
    }
    if (field.step != 1) parts.add('步长 ${field.step}');
    return parts.isEmpty ? null : parts.join(' · ');
  }

  Widget _buildField(BuildContext context, CommandField field, String? error) {
    final pal = context.pal;
    final value = _values[field.name] ?? field.value;
    final label = _fieldLabel(field);
    switch (field.kind) {
      case 'list':
        final options = commandOptionValues(field.options);
        final selected = options.contains(value) ? value : (options.isEmpty ? '' : options.first);
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: InputDecorator(
            decoration: InputDecoration(labelText: label, errorText: error),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                value: options.contains(selected) ? selected : null,
                isExpanded: true,
                isDense: true,
                borderRadius: BorderRadius.circular(10),
                items: [
                  for (final option in field.options)
                    if (splitCommandOption(option).value.isNotEmpty)
                      DropdownMenuItem<String>(
                        value: splitCommandOption(option).value,
                        child: Text(
                          splitCommandOption(option).note.isEmpty
                              ? splitCommandOption(option).value
                              : '${splitCommandOption(option).value} · ${splitCommandOption(option).note}',
                          style: TextStyle(fontSize: 13.5, color: pal.ink),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                ],
                onChanged: (next) {
                  if (next == null) return;
                  _setValue(field.name, next);
                },
              ),
            ),
          ),
        );
      case 'toggle':
        final on = field.toggleOn;
        final off = field.toggleOff;
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: pal.ink)),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  for (final part in [
                    CommandOptionPart(value: off, note: field.offNote.trim()),
                    CommandOptionPart(value: on, note: field.onNote.trim()),
                  ])
                    ChoiceChip(
                      label: Text(part.note.isEmpty ? part.value : '${part.value} · ${part.note}'),
                      selected: value == part.value,
                      onSelected: (_) => _setValue(field.name, part.value),
                    ),
                ],
              ),
              if (error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(error, style: TextStyle(fontSize: 11.5, color: pal.danger)),
                ),
            ],
          ),
        );
      case 'number':
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: TextField(
            controller: _controllers[field.name],
            keyboardType: const TextInputType.numberWithOptions(signed: true, decimal: true),
            style: TextStyle(fontSize: 14, color: pal.ink),
            decoration: InputDecoration(
              labelText: label,
              helperText: _numberHelper(field),
              errorText: error,
            ),
            onChanged: (text) => _setValue(field.name, text),
          ),
        );
      case 'text':
      default:
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: TextField(
            controller: _controllers[field.name],
            maxLines: 1,
            style: TextStyle(fontSize: 14, color: pal.ink),
            decoration: InputDecoration(labelText: label, errorText: error),
            onChanged: (text) => _setValue(field.name, text),
          ),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final item = widget.item;
    final fields = _fields;
    final visibility = commandFieldVisibility(fields, _values);
    final rendered = renderCommandWithFields(item.target, fields, _values);
    final issues = _showErrors ? commandFieldIssues(fields, _values) : const <CommandFieldIssue>[];
    final issueByName = {for (final issue in issues) issue.name: issue.problem};
    final hiddenNames = [for (final field in fields) if (visibility[field.name] != true) field.name];

    return InfoCard(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(Icons.terminal, size: 20, color: pal.greenDark),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(item.name, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: pal.ink)),
                    if (item.note.trim().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(item.note.trim(), style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.35)),
                      ),
                  ],
                ),
              ),
              ChipBadge('快捷复制', color: pal.greenDark),
            ],
          ),
          const SizedBox(height: 8),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: pal.inset,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: pal.borderSoft),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('将复制的指令', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: pal.inkSoft)),
                const SizedBox(height: 3),
                SelectableText(
                  rendered,
                  style: TextStyle(fontSize: 12.5, color: pal.ink, fontFamily: 'monospace', height: 1.4),
                ),
              ],
            ),
          ),
          if (fields.isNotEmpty) ...[
            const SizedBox(height: 12),
            for (final field in fields)
              if (visibility[field.name] == true) _buildField(context, field, issueByName[field.name]),
            if (hiddenNames.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(
                  '已按显示条件隐藏：${hiddenNames.join('、')}（复制时会自动去掉对应占位）',
                  style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.4),
                ),
              ),
          ],
          const SizedBox(height: 2),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              FilledButton.icon(
                onPressed: _copyToPhone,
                icon: const Icon(Icons.copy, size: 17),
                label: const Text('复制到手机剪贴板'),
              ),
              OutlinedButton.icon(
                onPressed: _sendToPc,
                icon: const Icon(Icons.send_to_mobile, size: 17),
                label: const Text('发送到电脑剪贴板'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}