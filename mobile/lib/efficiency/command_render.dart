// 效率模块的共享纯逻辑（Dart 版，与桌面端 src/shared/efficiency.ts 的字段规则对齐）：
// MC 指令的 $(字段) 渲染、显示条件、校验，以及快捷入口条目的解析与表单校验。
import 'dart:convert';

const List<String> kEffCategoryLabels = [
  'launch', 'file', 'folder', 'web', 'mc-command', 'mc-dir',
];

const Map<String, String> kEffCategoryLabel = {
  'launch': '快捷启动',
  'file': '文件',
  'folder': '文件夹',
  'web': '快捷网址',
  'mc-command': '快捷复制',
  'mc-dir': 'MC 目录',
};

/// 手机端允许新增/编辑/删除的快捷入口分类（与桌面端 SYNC_PHONE_EDITABLE_EFFICIENCY_CATEGORIES 一致）。
const List<String> kPhoneEditableCategories = ['file', 'folder', 'web'];

String effCategoryLabel(String category) => kEffCategoryLabel[category] ?? category;

final RegExp _fieldToken = RegExp(r'\$\(([^()\s]{1,24})\)');
final RegExp _fieldNamePattern = RegExp(r'^[\w\u4e00-\u9fff.-]{1,24}$');
final RegExp _numberLiteral = RegExp(r'^-?(?:\d+(?:\.\d+)?|\.\d+)$');
final RegExp _controlChars = RegExp(r'[\u0000-\u0008\u000b\u000c\u000e-\u001f]');

bool isValidCommandFieldName(String name) => _fieldNamePattern.hasMatch(name);

bool isCommandNumberLiteral(String value) => _numberLiteral.hasMatch(value.trim());

/// 字段名 -> 字段定义。
Map<String, CommandField> commandFieldMap(List<CommandField> fields) {
  return {for (final field in fields) field.name: field};
}

/// 字段值的各种写法（数字按数值比较，其余按文本比较）。
class CommandCondition {
  const CommandCondition({required this.field, required this.value});
  final String field;
  final String value;

  factory CommandCondition.fromJson(Map<String, dynamic> json) => CommandCondition(
        field: json['field'] as String? ?? '',
        value: json['value'] as String? ?? '',
      );

  Map<String, dynamic> toJson() => {'field': field, 'value': value};
}

class CommandOptionPart {
  const CommandOptionPart({required this.value, required this.note});
  final String value;
  final String note;
}

const List<String> _noteSeparators = [' // ', '//', ' # ', '#'];

/// 把 `值 // 备注` 拆成两段；没有分隔符时备注为空。
CommandOptionPart splitCommandOption(String raw) {
  final text = raw.trim();
  for (final separator in _noteSeparators) {
    final at = text.indexOf(separator);
    if (at < 0) continue;
    return CommandOptionPart(
      value: text.substring(0, at).trim(),
      note: text.substring(at + separator.length).trim(),
    );
  }
  return CommandOptionPart(value: text, note: '');
}

/// 下拉选项里的纯值（按选项顺序）。
List<String> commandOptionValues(List<String>? options) {
  return (options ?? []).map((option) => splitCommandOption(option).value).where((value) => value.isNotEmpty).toList();
}

/// 一个可编辑字段：数字 / 下拉 / 开关 / 文本。
class CommandField {
  CommandField({
    required this.name,
    required this.kind,
    required this.value,
    this.note = '',
    this.step = 1,
    this.min,
    this.max,
    this.options = const [],
    this.onText,
    this.offText,
    this.onNote = '',
    this.offNote = '',
    this.conditions = const [],
    this.conditionMode = 'all',
  });

  final String name;
  final String kind; // number | list | toggle | text
  final String value;
  final String note;
  final num step;
  final num? min;
  final num? max;
  final List<String> options;
  final String? onText;
  final String? offText;
  final String onNote;
  final String offNote;
  final List<CommandCondition> conditions;
  final String conditionMode; // all | any

  String get toggleOn => (onText?.trim().isNotEmpty ?? false) ? onText!.trim() : 'true';
  String get toggleOff => (offText?.trim().isNotEmpty ?? false) ? offText!.trim() : 'false';

  /// 控制字段的候选值（下拉选项或开关两个词），带备注供选择界面展示。
  List<CommandOptionPart> get conditionChoices {
    if (kind == 'list') {
      return options.map(splitCommandOption).where((part) => part.value.isNotEmpty).toList();
    }
    if (kind == 'toggle') {
      return [
        CommandOptionPart(value: toggleOff, note: offNote.trim()),
        CommandOptionPart(value: toggleOn, note: onNote.trim()),
      ];
    }
    return const [];
  }

  factory CommandField.fromJson(Map<String, dynamic> json) {
    final conditions = <CommandCondition>[];
    final rawConditions = json['conditions'];
    if (rawConditions is List) {
      for (final raw in rawConditions) {
        if (raw is Map) conditions.add(CommandCondition.fromJson(Map<String, dynamic>.from(raw)));
      }
    }
    final options = <String>[];
    final rawOptions = json['options'];
    if (rawOptions is List) {
      for (final raw in rawOptions) {
        if (raw is String) options.add(raw);
      }
    }
    return CommandField(
      name: json['name'] as String? ?? '',
      kind: json['kind'] as String? ?? 'text',
      value: json['value'] as String? ?? '',
      note: json['note'] as String? ?? '',
      step: (json['step'] as num?) ?? 1,
      min: json['min'] as num?,
      max: json['max'] as num?,
      options: options,
      onText: json['onText'] as String?,
      offText: json['offText'] as String?,
      onNote: json['onNote'] as String? ?? '',
      offNote: json['offNote'] as String? ?? '',
      conditions: conditions,
      conditionMode: json['conditionMode'] == 'any' ? 'any' : 'all',
    );
  }

  CommandField copyWith({String? value}) => CommandField(
        name: name,
        kind: kind,
        value: value ?? this.value,
        note: note,
        step: step,
        min: min,
        max: max,
        options: options,
        onText: onText,
        offText: offText,
        onNote: onNote,
        offNote: offNote,
        conditions: conditions,
        conditionMode: conditionMode,
      );
}

/// 按出现顺序取出指令里用到的字段名（去重）。
List<String> parseCommandFieldNames(String target) {
  final names = <String>[];
  for (final match in _fieldToken.allMatches(target)) {
    final name = match.group(1);
    if (name != null && name.isNotEmpty && !names.contains(name)) names.add(name);
  }
  return names;
}

/// 把 $(字段) 换成给定值；没给值的字段保留占位原样；hiddenFields 里的占位直接删掉并清理多余空格。
String renderCommandText(String target, Map<String, String>? values, {Set<String>? hiddenFields}) {
  final hidden = hiddenFields ?? const <String>{};
  if (values == null && hidden.isEmpty) return target;
  final buffer = StringBuffer();
  var cursor = 0;
  var out = '';
  for (final match in _fieldToken.allMatches(target)) {
    final index = match.start;
    final name = match.group(1) ?? '';
    final whole = match.group(0) ?? '';
    out += target.substring(cursor, index);
    final end = index + whole.length;
    if (hidden.contains(name)) {
      final next = end < target.length ? target[end] : null;
      if (out.endsWith(' ') && (next == ' ' || next == null)) {
        out = out.substring(0, out.length - 1);
      } else if (out.isEmpty && next == ' ') {
        cursor = end + 1;
        continue;
      }
      cursor = end;
      continue;
    }
    if (values != null && values.containsKey(name)) {
      out += values[name] ?? '';
    } else {
      out += whole;
    }
    cursor = end;
  }
  out += target.substring(cursor);
  buffer.write(out);
  return buffer.toString();
}

bool commandConditionMatches(CommandCondition rule, CommandField source, String actualValue) {
  final expected = rule.value.trim();
  final actual = actualValue.trim();
  if (source.kind == 'number') {
    if (isCommandNumberLiteral(expected) && isCommandNumberLiteral(actual)) {
      return double.parse(actual) == double.parse(expected);
    }
    return actual == expected;
  }
  return actual == expected;
}

/// 算出每个字段当前是否显示（条件不满足的字段不展示、不参与复制）。
Map<String, bool> commandFieldVisibility(List<CommandField> fields, Map<String, String>? values) {
  final byName = commandFieldMap(fields);
  String valueOf(String name) {
    if (values != null && values.containsKey(name)) return values[name] ?? '';
    return byName[name]?.value ?? '';
  }

  final memo = <String, bool>{};
  final visiting = <String>{};
  bool resolve(String name) {
    final cached = memo[name];
    if (cached != null) return cached;
    final field = byName[name];
    if (field == null) return false;
    if (visiting.contains(name)) return false;
    visiting.add(name);
    var visible = true;
    final rules = field.conditions
        .where((rule) => rule.field.isNotEmpty && rule.field != name)
        .toList();
    if (rules.isNotEmpty) {
      bool evaluate(CommandCondition rule) {
        final source = byName[rule.field];
        if (source == null) return false;
        if (!resolve(rule.field)) return false;
        return commandConditionMatches(rule, source, valueOf(rule.field));
      }

      visible = field.conditionMode == 'any' ? rules.any(evaluate) : rules.every(evaluate);
    }
    visiting.remove(name);
    memo[name] = visible;
    return visible;
  }

  return {for (final field in fields) field.name: resolve(field.name)};
}

/// 按当前字段值渲染整条指令：条件不满足的字段不参与复制，占位从结果里去掉。
String renderCommandWithFields(String target, List<CommandField> fields, Map<String, String>? values) {
  final effective = fields.map((field) {
    if (values != null && values.containsKey(field.name)) {
      return field.copyWith(value: values[field.name] ?? '');
    }
    return field;
  }).toList();
  final visibility = commandFieldVisibility(effective, null);
  final visibleValues = <String, String>{};
  final hidden = <String>{};
  for (final field in effective) {
    if (visibility[field.name] == true) {
      visibleValues[field.name] = field.value;
    } else {
      hidden.add(field.name);
    }
  }
  return renderCommandText(target, visibleValues, hiddenFields: hidden);
}

/// 单个字段能不能直接用：返回问题描述，没问题返回 null。
String? commandFieldIssue(CommandField field) {
  final value = field.value.trim();
  if (field.kind == 'number') {
    if (value.isEmpty) return '还空着';
    if (!isCommandNumberLiteral(value)) return '不是数字';
    final numeric = double.parse(value);
    if (field.min != null && numeric < field.min!) return '不能小于 ${field.min}';
    if (field.max != null && numeric > field.max!) return '不能大于 ${field.max}';
    return null;
  }
  if (field.kind == 'list') {
    if (value.isEmpty) return '还空着';
    return commandOptionValues(field.options).contains(value) ? null : '不在下拉选项里';
  }
  if (field.kind == 'toggle') {
    return (value == field.toggleOn || value == field.toggleOff) ? null : '开关值不对';
  }
  return value.isEmpty ? '还空着' : null;
}

class CommandFieldIssue {
  const CommandFieldIssue({required this.name, required this.problem});
  final String name;
  final String problem;
}

/// 复制前的整体检查：只检查当前满足显示条件的字段，隐藏字段不拦复制。
List<CommandFieldIssue> commandFieldIssues(List<CommandField> fields, Map<String, String>? values) {
  final effective = fields.map((field) {
    if (values != null && values.containsKey(field.name)) {
      return field.copyWith(value: values[field.name] ?? '');
    }
    return field;
  }).toList();
  final visibility = commandFieldVisibility(effective, null);
  final issues = <CommandFieldIssue>[];
  for (final field in effective) {
    if (visibility[field.name] != true) continue;
    final problem = commandFieldIssue(field);
    if (problem != null) issues.add(CommandFieldIssue(name: field.name, problem: problem));
  }
  return issues;
}

/// 效率模块的一条快捷入口（快捷启动 / 文件 / 文件夹 / 快捷网址 / 快捷复制 / MC 目录）。
class EffItem {
  EffItem({
    required this.id,
    required this.name,
    required this.category,
    required this.target,
    this.note = '',
    this.icon,
    this.fields = const [],
    this.useCount = 0,
  });

  final String id;
  final String name;
  final String category;
  final String target;
  final String note;

  /// 自定义图标：1 个表情/短符号，或桌面端压缩好的 data:image/... base64 图片。
  final String? icon;
  final List<CommandField> fields;
  final int useCount;

  bool get isPhoneEditable => kPhoneEditableCategories.contains(category);
  bool get isWeb => category == 'web';
  bool get isCommand => category == 'mc-command';
  bool get hasImageIcon => icon != null && icon!.startsWith('data:image/');

  factory EffItem.fromJson(Map<String, dynamic> json) {
    final fields = <CommandField>[];
    final rawFields = json['fields'];
    if (rawFields is List) {
      for (final raw in rawFields) {
        if (raw is Map) fields.add(CommandField.fromJson(Map<String, dynamic>.from(raw)));
      }
    }
    final rawCategory = json['category'] as String? ?? '';
    final rawIcon = json['icon'];
    return EffItem(
      id: json['id'] as String? ?? '',
      name: (json['name'] as String? ?? '').trim().isEmpty ? (json['target'] as String? ?? '未命名') : (json['name'] as String).trim(),
      // 旧版「本地网页」已并入文件，旧快照也兼容迁移。
      category: rawCategory == 'html' ? 'file' : rawCategory,
      target: json['target'] as String? ?? '',
      note: json['note'] as String? ?? '',
      icon: rawIcon is String && rawIcon.trim().isNotEmpty ? rawIcon.trim() : null,
      fields: fields,
      useCount: (json['useCount'] as num?)?.toInt() ?? 0,
    );
  }

  static List<EffItem> listFromSnapshot(Map<String, dynamic>? snapshot) {
    final rawEff = snapshot?['efficiency'];
    if (rawEff is! Map) return const [];
    final rawItems = rawEff['items'];
    if (rawItems is! List) return const [];
    final items = <EffItem>[];
    for (final raw in rawItems) {
      if (raw is! Map) continue;
      final item = EffItem.fromJson(Map<String, dynamic>.from(raw));
      if (item.id.isNotEmpty) items.add(item);
    }
    return items;
  }
}

/// 快捷入口表单校验（与桌面端 assertEfficiencyItemInput 的关键规则对齐）；通过返回 null。
String? validateEffEntryForm({
  required String name,
  required String category,
  required String target,
  required String note,
  String icon = '',
}) {
  final cleanName = name.trim();
  if (cleanName.isEmpty || cleanName.length > 40) return '名称需要 1–40 个字符';
  if (!kPhoneEditableCategories.contains(category)) return '请选择入口类型';
  if (icon.trim().runes.length > 16) return '自定义图标请只填 1 个表情或很短的符号（16 个字符以内）';
  final cleanTarget = target.trim();
  if (cleanTarget.isEmpty) return '目标路径 / 网址不能为空';
  if (cleanTarget.length > 4096) return '目标路径 / 网址不能超过 4096 个字符';
  if (_controlChars.hasMatch(cleanTarget)) return '目标里包含不可见的控制字符';
  if (note.trim().length > 200) return '备注不能超过 200 个字符';
  if (category == 'web') {
    final uri = Uri.tryParse(cleanTarget);
    final scheme = uri?.scheme.toLowerCase();
    if (uri == null || (scheme != 'http' && scheme != 'https') || (uri.host.isEmpty)) {
      return '网址需以 http:// 或 https:// 开头';
    }
  }
  return null;
}

/// 组装 eff-item-save 的 input。
Map<String, dynamic> buildEffEntryInput({
  required String name,
  required String category,
  required String target,
  String note = '',
  String icon = '',
}) {
  final input = <String, dynamic>{
    'name': name.trim(),
    'category': category,
    'target': target.trim(),
  };
  final cleanNote = note.trim();
  if (cleanNote.isNotEmpty) input['note'] = cleanNote;
  final cleanIcon = icon.trim();
  if (cleanIcon.isNotEmpty) input['icon'] = cleanIcon;
  return input;
}

/// 读/写「MC 指令字段上次填的值」（持久化由调用方用 SharedPreferences 完成）。
String commandValuesKey(String itemId) => 'eff.values.$itemId';

/// 上一次填过的字段值覆盖默认值：只保留仍然存在的字段，空值回落到默认值。
Map<String, String> resolveCommandValues(List<CommandField> fields, Map<String, String>? stored) {
  final values = <String, String>{};
  for (final field in fields) {
    final previous = stored?[field.name];
    var value = (previous != null && previous.isNotEmpty) ? previous : field.value;
    if (field.kind == 'list') {
      // 下拉框必须落在某个选项上：默认值不是合法选项（例如沿用桌面端空值）时回落到第一个选项，
      // 避免「界面显示第一个选项、预览却按空值渲染」的不一致。
      final options = commandOptionValues(field.options);
      if (options.isNotEmpty && !options.contains(value)) value = options.first;
    }
    values[field.name] = value;
  }
  return values;
}

/// 只保留可见字段的值，传给桌面端 eff-command-copy（键 ≤24、值 ≤200，最多 32 个）。
Map<String, String> commandValuesForCopy(List<CommandField> fields, Map<String, String> values) {
  final visibility = commandFieldVisibility(fields, values);
  final out = <String, String>{};
  for (final field in fields) {
    if (visibility[field.name] != true) continue;
    final raw = values[field.name] ?? field.value;
    out[field.name] = raw.length > 200 ? raw.substring(0, 200) : raw;
    if (out.length >= 32) break;
  }
  return out;
}

/// 解析持久化的值表（JSON）。
Map<String, String> parseStoredValues(String? raw) {
  if (raw == null || raw.isEmpty) return {};
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return {};
    final out = <String, String>{};
    for (final entry in decoded.entries) {
      if (entry.value is String) out[entry.key.toString()] = entry.value as String;
    }
    return out;
  } catch (_) {
    return {};
  }
}