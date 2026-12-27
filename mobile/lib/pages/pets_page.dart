import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

class PetsPage extends StatelessWidget {
  const PetsPage({super.key, required this.client});

  final SyncClient client;

  Future<void> _rename(BuildContext context, String id, String current) async {
    final controller = TextEditingController(text: current);
    final name = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('给伙伴改名'),
        content: TextField(controller: controller, maxLength: 16, decoration: const InputDecoration(hintText: '输入新名字')),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(dialogContext).pop(controller.text.trim()), child: const Text('保存')),
        ],
      ),
    );
    if (name != null && name.isNotEmpty) {
      client.sendCommand({'op': 'pet-rename', 'id': id, 'name': name});
    }
  }

  @override
  Widget build(BuildContext context) {
    final pets = ((client.snapshot?['pets'] as List?) ?? const [])
        .whereType<Map>()
        .map((item) => item.cast<String, dynamic>())
        .toList();

    if (pets.isEmpty) {
      return const EmptyHint('电脑上的世界里还没有猫或狼。\n在桌面端用生物蛋生成一只，就会出现在这里。', icon: Icons.pets_outlined);
    }

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 28),
      itemCount: pets.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, index) {
        final entry = pets[index];
        final id = entry['id'] as String? ?? '';
        final pet = (entry['pet'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
        final stored = entry['stored'] == true;
        final species = pet['species'] as String? ?? 'cat';
        final kindLabel = Catalog.instance.speciesLabel(pet);
        final name = (pet['name'] as String?)?.trim();
        final displayName = (name != null && name.isNotEmpty) ? name : (species == 'wolf' ? '小狼' : kindLabel);
        final tame = pet['tame'] == true;
        final sitting = pet['sitting'] == true;
        final following = pet['followEnabled'] == true;
        final affinity = (pet['affinity'] as num?)?.toDouble() ?? 0;
        final health = (pet['health'] as num?)?.toDouble() ?? 0;
        final hunger = (pet['hunger'] as num?)?.toDouble() ?? 0;
        final mood = pet['mood'] as String? ?? '';

        return InfoCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 46,
                    height: 46,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: context.pal.greenSoft.withValues(alpha: 0.7), borderRadius: BorderRadius.circular(12)),
                    child: Text(species == 'wolf' ? '🐺' : '🐱', style: const TextStyle(fontSize: 26)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Flexible(child: Text(displayName, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: context.pal.ink), overflow: TextOverflow.ellipsis)),
                            const SizedBox(width: 6),
                            Text(kindLabel, style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                          ],
                        ),
                        const SizedBox(height: 5),
                        Wrap(
                          spacing: 5,
                          runSpacing: 4,
                          children: [
                            ChipBadge(tame ? '已驯服' : '野生', color: tame ? context.pal.green : context.pal.wood),
                            ChipBadge(stored ? '已收回' : '在世界里', color: stored ? context.pal.inkSoft : context.pal.greenDark),
                            if (sitting) ChipBadge('坐着', color: context.pal.wood),
                            if (!stored && following) ChipBadge('跟随中', color: context.pal.greenDark),
                            if (mood.isNotEmpty) ChipBadge('心情：$mood', color: context.pal.inkSoft),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: _PetBar(label: '生命', value: health, max: 20, color: context.pal.heart)),
                  const SizedBox(width: 10),
                  Expanded(child: _PetBar(label: '饥饿', value: hunger, max: 20, color: context.pal.hunger)),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Text('❤ 亲密度', style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(value: (affinity / 100).clamp(0.0, 1.0), minHeight: 8, backgroundColor: context.pal.green.withValues(alpha: 0.15), valueColor: AlwaysStoppedAnimation(context.pal.green)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text('${affinity.round()}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: context.pal.ink)),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (!stored) ...[
                    FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'pet-interact', 'id': id, 'action': 'pet'}), child: const Text('摸头')),
                    FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'pet-interact', 'id': id, 'action': 'feed', 'itemId': 'apple'}), child: const Text('喂苹果')),
                    OutlinedButton(onPressed: () => client.sendCommand({'op': 'pet-sit', 'id': id, 'sitting': !sitting}), child: Text(sitting ? '站起来' : '坐下')),
                    OutlinedButton(onPressed: () => client.sendCommand({'op': 'pet-follow', 'id': id, 'follow': !following}), child: Text(following ? '自己游荡' : '跟着走')),
                    OutlinedButton(onPressed: () => client.sendCommand({'op': 'pet-store', 'id': id}), child: const Text('收回')),
                  ] else
                    FilledButton.tonal(onPressed: () => client.sendCommand({'op': 'pet-release', 'id': id}), child: const Text('放出来')),
                  OutlinedButton(onPressed: () => _rename(context, id, name ?? ''), child: const Text('改名')),
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

class _PetBar extends StatelessWidget {
  const _PetBar({required this.label, required this.value, required this.max, required this.color});

  final String label;
  final double value;
  final double max;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text(label, style: TextStyle(fontSize: 12, color: context.pal.inkSoft)),
        const SizedBox(width: 6),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(value: max <= 0 ? 0 : (value / max).clamp(0.0, 1.0), minHeight: 8, backgroundColor: color.withValues(alpha: 0.16), valueColor: AlwaysStoppedAnimation(color)),
          ),
        ),
        const SizedBox(width: 6),
        Text(value.round().toString(), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.pal.ink)),
      ],
    );
  }
}