import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

class _SlotRef {
  _SlotRef(this.area, this.index);
  final String area;
  final int index;

  Map<String, dynamic> toJson() => {'area': area, 'index': index};

  bool sameAs(_SlotRef other) => area == other.area && index == other.index;

  String get key => '$area:$index';
}

class InventoryPage extends StatefulWidget {
  const InventoryPage({super.key, required this.client});

  final SyncClient client;

  @override
  State<InventoryPage> createState() => _InventoryPageState();
}

class _InventoryPageState extends State<InventoryPage> {
  _SlotRef? _selected;

  Map<String, dynamic>? _stackAt(Map<String, dynamic>? inventory, _SlotRef ref) {
    if (inventory == null) return null;
    if (ref.area == 'main') {
      final main = inventory['main'];
      if (main is List && ref.index < main.length && main[ref.index] is Map) {
        return (main[ref.index] as Map).cast<String, dynamic>();
      }
      return null;
    }
    if (ref.area == 'armor') {
      final armor = inventory['armor'];
      if (armor is List && ref.index < armor.length && armor[ref.index] is Map) {
        return (armor[ref.index] as Map).cast<String, dynamic>();
      }
      return null;
    }
    final offhand = inventory['offhand'];
    return offhand is Map ? offhand.cast<String, dynamic>() : null;
  }

  void _tapSlot(_SlotRef ref) {
    final current = _selected;
    if (current == null) {
      setState(() => _selected = ref);
      return;
    }
    if (current.sameAs(ref)) {
      setState(() => _selected = null);
      return;
    }
    widget.client.sendCommand({'op': 'inv-move', 'from': current.toJson(), 'to': ref.toJson()});
    setState(() => _selected = null);
  }

  void _openCreative() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.pal.paper,
      builder: (_) => _CreativeSheet(client: widget.client),
    );
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = widget.client.snapshot;
    final inventory = (snapshot?['inventory'] as Map?)?.cast<String, dynamic>();
    if (inventory == null) {
      return const EmptyHint('还没有收到电脑端背包数据。', icon: Icons.backpack_outlined);
    }
    final selectedHotbar = (inventory['selected'] as num?)?.toInt() ?? 0;
    final mainList = (inventory['main'] as List?) ?? const [];
    final armorList = (inventory['armor'] as List?) ?? const [];
    final selectedStack = _selected == null ? null : _stackAt(inventory, _selected!);
    final selectedDef = Catalog.instance.item(selectedStack?['id'] as String?);

    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 20),
            children: [
              Row(
                children: [
                  Expanded(child: Text('点一格选中，再点另一格就移动 / 交换', style: TextStyle(fontSize: 12, color: context.pal.inkSoft))),
                  FilledButton.tonalIcon(
                    onPressed: _openCreative,
                    icon: const Icon(Icons.add_box_outlined, size: 18),
                    label: const Text('创造物品'),
                  ),
                ],
              ),
              const SectionTitle('装备栏'),
              InfoCard(
                padding: const EdgeInsets.all(10),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        children: [
                          for (var i = 0; i < 4; i++)
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 3),
                              child: _InvSlot(
                                stack: i < armorList.length && armorList[i] is Map ? (armorList[i] as Map).cast<String, dynamic>() : null,
                                label: const ['头', '胸', '腿', '脚'][i],
                                selected: _selected?.area == 'armor' && _selected?.index == i,
                                onTap: () => _tapSlot(_SlotRef('armor', i)),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('副手', style: TextStyle(fontSize: 11, color: context.pal.inkSoft)),
                          const SizedBox(height: 4),
                          _InvSlot(
                            stack: inventory['offhand'] is Map ? (inventory['offhand'] as Map).cast<String, dynamic>() : null,
                            label: '副手',
                            selected: _selected?.area == 'offhand' && _selected?.index == 0,
                            onTap: () => _tapSlot(_SlotRef('offhand', 0)),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SectionTitle('快捷栏（前 9 格）'),
              InfoCard(
                padding: const EdgeInsets.all(8),
                child: GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 9, mainAxisSpacing: 4, crossAxisSpacing: 4),
                  itemCount: 9,
                  itemBuilder: (context, index) {
                    final stack = index < mainList.length && mainList[index] is Map ? (mainList[index] as Map).cast<String, dynamic>() : null;
                    return _InvSlot(
                      stack: stack,
                      compact: true,
                      highlight: index == selectedHotbar,
                      selected: _selected?.area == 'main' && _selected?.index == index,
                      onTap: () => _tapSlot(_SlotRef('main', index)),
                    );
                  },
                ),
              ),
              const SectionTitle('背包（36 格）'),
              InfoCard(
                padding: const EdgeInsets.all(8),
                child: GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 6, mainAxisSpacing: 5, crossAxisSpacing: 5),
                  itemCount: 36,
                  itemBuilder: (context, index) {
                    final stack = index < mainList.length && mainList[index] is Map ? (mainList[index] as Map).cast<String, dynamic>() : null;
                    return _InvSlot(
                      stack: stack,
                      highlight: index == selectedHotbar,
                      selected: _selected?.area == 'main' && _selected?.index == index,
                      onTap: () => _tapSlot(_SlotRef('main', index)),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
        if (_selected != null)
          Container(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
            decoration: BoxDecoration(
              color: context.pal.paper,
              border: Border(top: BorderSide(color: context.pal.cardBorder)),
            ),
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      PixelIcon(selectedStack?['id'] as String?, size: 28),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          selectedStack == null
                              ? '已选中空格（${_selected!.area == 'main' && _selected!.index < 9 ? '快捷栏' : _selected!.area == 'main' ? '背包' : _selected!.area == 'armor' ? '护甲' : '副手'}）'
                              : '${selectedDef?.name ?? selectedStack['id']} ×${selectedStack['count'] ?? 1}',
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: context.pal.ink),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      TextButton(onPressed: () => setState(() => _selected = null), child: const Text('取消')),
                    ],
                  ),
                  if (selectedStack != null) ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        if (_selected!.area == 'main') ...[
                          OutlinedButton(
                            onPressed: () {
                              widget.client.sendCommand({'op': 'inv-quick-move', 'ref': _selected!.toJson()});
                              setState(() => _selected = null);
                            },
                            child: const Text('快速转移'),
                          ),
                          if (_selected!.index < 9)
                            OutlinedButton(
                              onPressed: () {
                                widget.client.sendCommand({'op': 'inv-select', 'index': _selected!.index});
                                setState(() => _selected = null);
                              },
                              child: const Text('设为手持'),
                            ),
                        ],
                        OutlinedButton(
                          onPressed: () {
                            widget.client.sendCommand({'op': 'inv-drop', 'ref': _selected!.toJson(), 'count': 1});
                            setState(() => _selected = null);
                          },
                          child: const Text('丢出 1 个'),
                        ),
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(foregroundColor: context.pal.danger),
                          onPressed: () {
                            widget.client.sendCommand({'op': 'inv-destroy', 'ref': _selected!.toJson(), 'count': 1});
                            setState(() => _selected = null);
                          },
                          child: const Text('销毁 1 个'),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _InvSlot extends StatelessWidget {
  const _InvSlot({
    required this.stack,
    required this.onTap,
    this.label,
    this.selected = false,
    this.highlight = false,
    this.compact = false,
  });

  final Map<String, dynamic>? stack;
  final VoidCallback onTap;
  final String? label;
  final bool selected;
  final bool highlight;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final itemId = stack?['id'] as String?;
    final count = (stack?['count'] as num?)?.toInt() ?? 0;
    final name = Catalog.instance.itemName(itemId);
    return Material(
      color: selected ? context.pal.greenSoft : context.pal.inset,
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        child: Container(
          height: compact ? 40 : 46,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(8),
            border: Border.all(
              color: selected ? context.pal.green : (highlight ? context.pal.wood.withValues(alpha: 0.75) : context.pal.borderSoft),
              width: selected || highlight ? 2 : 1,
            ),
          ),
          child: Stack(
            children: [
              Center(child: PixelIcon(itemId, size: compact ? 28 : 34)),
              if (count > 0)
                Positioned(
                  right: 3,
                  bottom: 1,
                  child: Text(
                    '$count',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: context.pal.ink, shadows: [Shadow(color: Colors.white, blurRadius: 3)]),
                  ),
                ),
              if (label != null && itemId == null)
                Center(child: Text(label!, style: TextStyle(fontSize: 10, color: context.pal.inkSoft))),
              if (itemId != null)
                Positioned.fill(child: Tooltip(message: name, triggerMode: TooltipTriggerMode.longPress, child: const SizedBox.expand())),
            ],
          ),
        ),
      ),
    );
  }
}

class _CreativeSheet extends StatefulWidget {
  const _CreativeSheet({required this.client});

  final SyncClient client;

  @override
  State<_CreativeSheet> createState() => _CreativeSheetState();
}

class _CreativeSheetState extends State<_CreativeSheet> {
  String _category = 'food';
  String _query = '';
  int _count = 1;

  @override
  Widget build(BuildContext context) {
    final catalog = Catalog.instance;
    final items = catalog.orderedItems.where((item) {
      if (_query.isNotEmpty) {
        return item.name.contains(_query) || item.id.contains(_query.toLowerCase());
      }
      return item.category == _category;
    }).toList();

    return SafeArea(
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.72,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 6),
              child: Row(
                children: [
                  Expanded(child: Text('创造物品', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: context.pal.ink))),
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
                  IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.of(context).pop()),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: TextField(
                onChanged: (value) => setState(() => _query = value.trim()),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search, size: 18), hintText: '搜索全部物品名称 / id'),
              ),
            ),
            const SizedBox(height: 8),
            if (_query.isEmpty)
              SizedBox(
                height: 38,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  itemCount: catalog.categories.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 6),
                  itemBuilder: (context, index) {
                    final category = catalog.categories[index];
                    return ChoiceChip(
                      label: Text(category.name),
                      selected: _category == category.id,
                      onSelected: (_) => setState(() => _category = category.id),
                    );
                  },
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
          ],
        ),
      ),
    );
  }
}