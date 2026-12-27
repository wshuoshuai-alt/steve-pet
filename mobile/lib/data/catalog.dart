// 静态素材目录：由桌面端 tools/export-mobile-data.ts 导出到 assets/data。
import 'dart:convert';

import 'package:flutter/services.dart';

class ItemInfo {
  ItemInfo({
    required this.id,
    required this.name,
    required this.category,
    required this.kind,
    required this.maxStack,
    required this.icon,
    this.foodHunger,
    this.foodSaturation,
    this.armorSlot,
    this.armorPoints,
    this.armorToughness,
  });

  final String id;
  final String name;
  final String category;
  final String kind;
  final int maxStack;
  final String? icon;
  final double? foodHunger;
  final double? foodSaturation;
  final String? armorSlot;
  final int? armorPoints;
  final double? armorToughness;

  bool get isFood => kind == 'food';
  bool get isPotion => kind == 'potion';

  factory ItemInfo.fromJson(Map<String, dynamic> json) {
    final food = json['food'];
    final armor = json['armor'];
    return ItemInfo(
      id: json['id'] as String,
      name: json['name'] as String? ?? json['id'] as String,
      category: json['category'] as String? ?? 'materials',
      kind: json['kind'] as String? ?? 'misc',
      maxStack: (json['maxStack'] as num?)?.toInt() ?? 64,
      icon: json['icon'] as String?,
      foodHunger: food is Map ? (food['hunger'] as num?)?.toDouble() : null,
      foodSaturation: food is Map ? (food['saturation'] as num?)?.toDouble() : null,
      armorSlot: armor is Map ? armor['slot'] as String? : null,
      armorPoints: armor is Map ? (armor['points'] as num?)?.toInt() : null,
      armorToughness: armor is Map ? (armor['toughness'] as num?)?.toDouble() : null,
    );
  }
}

class CategoryInfo {
  CategoryInfo(this.id, this.name);
  final String id;
  final String name;
}

class InteractionInfo {
  InteractionInfo({
    required this.id,
    required this.emoji,
    required this.label,
    required this.stateId,
    required this.durationMs,
    required this.affectionGain,
    required this.feedback,
  });

  final String id;
  final String emoji;
  final String label;
  final String stateId;
  final int durationMs;
  final int affectionGain;
  final List<String> feedback;

  factory InteractionInfo.fromJson(Map<String, dynamic> json) => InteractionInfo(
        id: json['id'] as String,
        emoji: json['emoji'] as String? ?? '',
        label: json['label'] as String? ?? json['id'] as String,
        stateId: json['stateId'] as String? ?? 'idle',
        durationMs: (json['durationMs'] as num?)?.toInt() ?? 1800,
        affectionGain: (json['affectionGain'] as num?)?.toInt() ?? 0,
        feedback: (json['feedback'] as List?)?.whereType<String>().toList() ?? const [],
      );
}

/// 桌面「动作」菜单里的一个表情动作（来自同步快照 actions 字段，手机端不写死清单）。
class PetActionInfo {
  PetActionInfo({required this.id, required this.label, required this.group, required this.durationMs});

  final String id;
  final String label;
  final String group;
  final int durationMs;

  factory PetActionInfo.fromJson(Map<String, dynamic> json) => PetActionInfo(
        id: json['id'] as String? ?? '',
        label: json['label'] as String? ?? (json['id'] as String? ?? ''),
        group: json['group'] as String? ?? '动作',
        durationMs: (json['durationMs'] as num?)?.toInt() ?? 1500,
      );
}

/// 一个动画状态的播放规格，来自桌面端 3D 模型的 STATES（meta.json 的 motion 字段）。
class MotionInfo {
  const MotionInfo({required this.frameDurationMs, required this.loop});

  final int frameDurationMs;
  final bool loop;
}

class Catalog {
  Catalog({
    required this.items,
    required this.orderedItems,
    required this.categories,
    required this.interactions,
    required this.frames,
    required this.motion,
    required this.catVariants,
    required this.appVersion,
  });

  final Map<String, ItemInfo> items;
  final List<ItemInfo> orderedItems;
  final List<CategoryInfo> categories;
  final List<InteractionInfo> interactions;
  final Map<String, List<String>> frames;
  final Map<String, MotionInfo> motion;
  final Map<String, String> catVariants;
  final String appVersion;

  static Catalog? _instance;
  static Catalog get instance => _instance!;
  /// 已加载时返回目录，未加载（如纯逻辑单测）返回 null。
  static Catalog? get current => _instance;

  static Future<Catalog> load() async {
    if (_instance != null) return _instance!;
    final itemsRaw = jsonDecode(await rootBundle.loadString('assets/data/items.json')) as Map<String, dynamic>;
    final interactionsRaw = jsonDecode(await rootBundle.loadString('assets/data/interactions.json')) as Map<String, dynamic>;
    final metaRaw = jsonDecode(await rootBundle.loadString('assets/data/meta.json')) as Map<String, dynamic>;

    final ordered = <ItemInfo>[];
    final map = <String, ItemInfo>{};
    for (final raw in (itemsRaw['items'] as List? ?? const [])) {
      if (raw is! Map) continue;
      final item = ItemInfo.fromJson(Map<String, dynamic>.from(raw));
      ordered.add(item);
      map[item.id] = item;
    }
    final categories = <CategoryInfo>[];
    for (final raw in (itemsRaw['categories'] as List? ?? const [])) {
      if (raw is! Map) continue;
      categories.add(CategoryInfo(raw['id'] as String? ?? '', raw['name'] as String? ?? ''));
    }
    final interactions = <InteractionInfo>[];
    for (final raw in (interactionsRaw['interactions'] as List? ?? const [])) {
      if (raw is! Map) continue;
      interactions.add(InteractionInfo.fromJson(Map<String, dynamic>.from(raw)));
    }
    final frames = <String, List<String>>{};
    final framesRaw = metaRaw['frames'];
    if (framesRaw is Map) {
      for (final entry in framesRaw.entries) {
        if (entry.value is List) {
          frames[entry.key.toString()] = (entry.value as List).whereType<String>().toList();
        }
      }
    }
    final motion = <String, MotionInfo>{};
    final motionRaw = metaRaw['motion'];
    if (motionRaw is Map) {
      for (final entry in motionRaw.entries) {
        final value = entry.value;
        if (value is Map) {
          motion[entry.key.toString()] = MotionInfo(
            frameDurationMs: (value['frameDurationMs'] as num?)?.toInt() ?? 220,
            loop: value['loop'] as bool? ?? true,
          );
        }
      }
    }
    final catVariants = <String, String>{};
    for (final raw in (metaRaw['catVariants'] as List? ?? const [])) {
      if (raw is Map) catVariants[raw['id'] as String? ?? ''] = raw['label'] as String? ?? '猫';
    }
    _instance = Catalog(
      items: map,
      orderedItems: ordered,
      categories: categories,
      interactions: interactions,
      frames: frames,
      motion: motion,
      catVariants: catVariants,
      appVersion: metaRaw['appVersion'] as String? ?? '',
    );
    return _instance!;
  }

  ItemInfo? item(String? id) => id == null ? null : items[id];
  String itemName(String? id) => id == null ? '空' : (items[id]?.name ?? id);
  String catLabel(String? variant) => catVariants[variant ?? ''] ?? '猫';
  String speciesLabel(Map<String, dynamic>? pet) {
    if (pet == null) return '宠物';
    switch (pet['species'] as String?) {
      case 'wolf':
        return '狼';
      case 'cow':
        return '牛';
      case 'sheep':
        return '羊';
      case 'chicken':
        return '鸡';
      case 'pig':
        return '猪';
      default:
        return catLabel(pet['variant'] as String?);
    }
  }
}