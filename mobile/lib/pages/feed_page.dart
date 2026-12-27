import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// 背包里现有的一组可喂物品（同种食物跨格合并数量，记录第一个所在格）。
class _BagFood {
  _BagFood({required this.item, required this.slot, required this.count});

  final ItemInfo item;
  final int slot;
  int count;
}

class FeedPage extends StatefulWidget {
  const FeedPage({super.key, required this.client});

  final SyncClient client;

  @override
  State<FeedPage> createState() => _FeedPageState();
}

class _FeedPageState extends State<FeedPage> {
  bool _showPotions = false;

  /// 只从电脑端快照的背包（main 36 格）里取真实存在的食物 / 药水，不再列出全量图鉴。
  ({List<_BagFood> foods, List<_BagFood> potions}) _bagItems() {
    final catalog = Catalog.instance;
    final inventory = (widget.client.snapshot?['inventory'] as Map?)?.cast<String, dynamic>();
    final mainRaw = inventory?['main'];
    final byId = <String, _BagFood>{};
    if (mainRaw is List) {
      for (var index = 0; index < mainRaw.length; index++) {
        final stack = mainRaw[index];
        if (stack is! Map) continue;
        final id = stack['id'];
        final count = (stack['count'] as num?)?.toInt() ?? 0;
        if (id is! String || count <= 0) continue;
        final def = catalog.item(id);
        if (def == null || (!def.isFood && !def.isPotion)) continue;
        final existing = byId[id];
        if (existing != null) {
          existing.count += count;
        } else {
          byId[id] = _BagFood(item: def, slot: index, count: count);
        }
      }
    }
    final foods = byId.values.where((entry) => entry.item.isFood).toList()
      ..sort((a, b) => (b.item.foodHunger ?? 0).compareTo(a.item.foodHunger ?? 0));
    final potions = byId.values.where((entry) => entry.item.isPotion).toList()
      ..sort((a, b) => a.item.name.compareTo(b.item.name));
    return (foods: foods, potions: potions);
  }

  void _openCreative() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.pal.paper,
      builder: (_) => _FeedCreativeSheet(client: widget.client, startWithPotions: _showPotions),
    );
  }

  @override
  Widget build(BuildContext context) {
    final survival = (widget.client.snapshot?['survival'] as Map?)?.cast<String, dynamic>();
    final hunger = (survival?['hunger'] as num?)?.toDouble() ?? 0;
    final saturation = (survival?['saturation'] as num?)?.toDouble() ?? 0;
    final health = (survival?['health'] as num?)?.toDouble() ?? 0;
    final maxHealth = (survival?['maxHealth'] as num?)?.toDouble() ?? 20;
    final bag = _bagItems();
    final entries = _showPotions ? bag.potions : bag.foods;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
          child: InfoCard(
            child: Column(
              children: [
                _MiniBar(icon: '🍗', label: '饥饿', value: hunger, max: 20, color: context.pal.hunger),
                const SizedBox(height: 8),
                _MiniBar(icon: '❤️', label: '生命', value: health, max: maxHealth, color: context.pal.heart),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Text('✨ 饱和度', style: TextStyle(fontSize: 12, color: context.pal.inkSoft, fontWeight: FontWeight.w600)),
                    const Spacer(),
                    Text(saturation.toStringAsFixed(1), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.pal.ink)),
                  ],
                ),
                const SizedBox(height: 4),
                Text('只显示电脑端背包里现有的食物和药水；点一下立刻喂给史蒂夫，并从背包里扣 1 个。', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 4),
          child: Row(
            children: [
              ChoiceChip(
                label: Text('食物 ${bag.foods.length}'),
                selected: !_showPotions,
                onSelected: (_) => setState(() => _showPotions = false),
              ),
              const SizedBox(width: 8),
              ChoiceChip(
                label: Text('药水 ${bag.potions.length}'),
                selected: _showPotions,
                onSelected: (_) => setState(() => _showPotions = true),
              ),
              const Spacer(),
              FilledButton.tonalIcon(
                onPressed: _openCreative,
                icon: const Icon(Icons.add_box_outlined, size: 18),
                label: const Text('从创造背包拿'),
              ),
            ],
          ),
        ),
        Expanded(
          child: entries.isEmpty
              ? EmptyHint(
                  _showPotions
                      ? '电脑端背包里没有药水。\n点右上角「从创造背包拿」可以快捷拿药水。'
                      : '电脑端背包里没有食物。\n点右上角「从创造背包拿」可以快捷拿食物。',
                  icon: _showPotions ? Icons.local_drink_outlined : Icons.no_food_outlined,
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(14),
                  itemCount: entries.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final entry = entries[index];
                    final item = entry.item;
                    final slotLabel = entry.slot < 9 ? '快捷栏第 ${entry.slot + 1} 格' : '背包第 ${entry.slot + 1} 格';
                    final String subtitle;
                    if (item.isFood) {
                      final hungerValue = (item.foodHunger ?? 0).toStringAsFixed(0);
                      final satValue = (item.foodSaturation ?? 0).toStringAsFixed(1);
                      subtitle = '回复 $hungerValue 点饥饿 · 饱和度 $satValue · $slotLabel';
                    } else {
                      subtitle = '药水 · 点击让史蒂夫喝下 · $slotLabel';
                    }
                    return _FoodTile(
                      item: item,
                      count: entry.count,
                      subtitle: subtitle,
                      drink: item.isPotion,
                      onTap: () {
                        widget.client.sendCommand({
                          'op': item.isPotion ? 'drink' : 'feed',
                          'itemId': item.id,
                          'slot': {'area': 'main', 'index': entry.slot},
                        });
                      },
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _FoodTile extends StatelessWidget {
  const _FoodTile({required this.item, required this.count, required this.subtitle, required this.drink, required this.onTap});

  final ItemInfo item;
  final int count;
  final String subtitle;
  final bool drink;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: context.pal.paper,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(color: context.pal.inset, borderRadius: BorderRadius.circular(9)),
                alignment: Alignment.center,
                child: PixelIcon(item.id, size: 32),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${item.name} ×$count', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: context.pal.ink)),
                    const SizedBox(height: 2),
                    Text(subtitle, style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                  ],
                ),
              ),
              Icon(drink ? Icons.local_drink_outlined : Icons.restaurant, size: 20, color: context.pal.green),
            ],
          ),
        ),
      ),
    );
  }
}

/// 从创造背包快捷拿食物 / 药水：只筛这两类，点一下发 inv-give 放进电脑端背包。
class _FeedCreativeSheet extends StatefulWidget {
  const _FeedCreativeSheet({required this.client, required this.startWithPotions});

  final SyncClient client;
  final bool startWithPotions;

  @override
  State<_FeedCreativeSheet> createState() => _FeedCreativeSheetState();
}

class _FeedCreativeSheetState extends State<_FeedCreativeSheet> {
  late bool _potions;
  String _query = '';
  int _count = 1;

  @override
  void initState() {
    super.initState();
    _potions = widget.startWithPotions;
  }

  @override
  Widget build(BuildContext context) {
    final catalog = Catalog.instance;
    final items = catalog.orderedItems.where((item) {
      final wanted = _potions ? item.isPotion : item.isFood;
      if (!wanted) return false;
      if (_query.isEmpty) return true;
      return item.name.contains(_query) || item.id.contains(_query.toLowerCase());
    }).toList();

    return SafeArea(
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.72,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 6, 4),
              child: Row(
                children: [
                  Expanded(child: Text('从创造背包拿', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: context.pal.ink))),
                  IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.of(context).pop()),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Row(
                children: [
                  ChoiceChip(
                    label: const Text('食物'),
                    selected: !_potions,
                    onSelected: (_) => setState(() => _potions = false),
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: const Text('药水'),
                    selected: _potions,
                    onSelected: (_) => setState(() => _potions = true),
                  ),
                  const Spacer(),
                  Text('数量 ', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                  for (final count in [1, 16, 64])
                    Padding(
                      padding: const EdgeInsets.only(left: 4),
                      child: ChoiceChip(
                        label: Text('$count'),
                        selected: _count == count,
                        onSelected: (_) => setState(() => _count = count),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 8, 14, 0),
              child: TextField(
                onChanged: (value) => setState(() => _query = value.trim()),
                decoration: InputDecoration(prefixIcon: const Icon(Icons.search, size: 18), hintText: _potions ? '搜索药水' : '搜索食物'),
              ),
            ),
            const SizedBox(height: 6),
            Expanded(
              child: items.isEmpty
                  ? const EmptyHint('没有找到物品')
                  : GridView.builder(
                      padding: const EdgeInsets.all(12),
                      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 5, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: 0.86),
                      itemCount: items.length,
                      itemBuilder: (context, index) {
                        final item = items[index];
                        return InkWell(
                          borderRadius: BorderRadius.circular(10),
                          onTap: () {
                            widget.client.sendCommand({'op': 'inv-give', 'itemId': item.id, 'count': _count});
                            ScaffoldMessenger.of(context)
                              ..hideCurrentSnackBar()
                              ..showSnackBar(SnackBar(content: Text('已发送：拿出 ${item.name} ×$_count')));
                          },
                          child: Container(
                            padding: const EdgeInsets.all(4),
                            decoration: BoxDecoration(color: context.pal.inset, borderRadius: BorderRadius.circular(10), border: Border.all(color: context.pal.borderSoft)),
                            child: Column(
                              children: [
                                Expanded(child: PixelIcon(item.id, size: 40)),
                                const SizedBox(height: 2),
                                Text(item.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10, color: context.pal.ink)),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
              child: Text('拿出后会立刻出现在电脑端背包里，这里也会同步显示。', style: TextStyle(fontSize: 11.5, color: context.pal.inkSoft)),
            ),
          ],
        ),
      ),
    );
  }
}

class _MiniBar extends StatelessWidget {
  const _MiniBar({required this.icon, required this.label, required this.value, required this.max, required this.color});

  final String icon;
  final String label;
  final double value;
  final double max;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final ratio = max <= 0 ? 0.0 : (value / max).clamp(0.0, 1.0);
    return Row(
      children: [
        SizedBox(width: 58, child: Text('$icon $label', style: TextStyle(fontSize: 12, color: context.pal.inkSoft, fontWeight: FontWeight.w600))),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(value: ratio, minHeight: 10, backgroundColor: color.withValues(alpha: 0.16), valueColor: AlwaysStoppedAnimation(color)),
          ),
        ),
        const SizedBox(width: 8),
        SizedBox(width: 52, child: Text('${value.round()} / ${max.round()}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.pal.ink))),
      ],
    );
  }
}