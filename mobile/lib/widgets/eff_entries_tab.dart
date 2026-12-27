// 效率页 · 快捷入口分段：同步电脑端效率模块里的文件 / 文件夹 / 快捷网址入口，
// 并支持在手机上新增、编辑、删除（写回电脑端）。
import 'dart:convert';

import 'package:flutter/material.dart';

import '../efficiency/command_render.dart';
import '../services/native_bridge.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import 'common.dart';
import 'eff_entry_form.dart';

class EffEntriesTab extends StatelessWidget {
  const EffEntriesTab({super.key, required this.client});

  final SyncClient client;

  Future<void> _open(BuildContext context, EffItem item) async {
    if (item.isWeb) {
      final ok = await NativeBridge.instance.openUrl(item.target);
      if (!ok && context.mounted) {
        _toast(context, '没能在手机浏览器里打开这个网址，检查一下地址是否以 http:// 或 https:// 开头');
      }
      return;
    }
    client.sendCommand({'op': 'eff-item-open', 'id': item.id});
  }

  Future<void> _add(BuildContext context) async {
    final input = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const EffEntryForm(),
    );
    if (input == null) return;
    client.sendCommand({'op': 'eff-item-save', 'input': input});
  }

  Future<void> _edit(BuildContext context, EffItem item) async {
    final input = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => EffEntryForm(initial: item),
    );
    if (input == null) return;
    client.sendCommand({'op': 'eff-item-save', 'id': item.id, 'input': input});
  }

  Future<void> _remove(BuildContext context, EffItem item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('删除快捷入口'),
        content: Text('删除「${item.name}」？\n手机和电脑端都会从效率模块里移除（不会删除电脑上的原文件）。'),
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
    if (ok != true) return;
    client.sendCommand({'op': 'eff-item-remove', 'id': item.id});
  }

  void _toast(BuildContext context, String text) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  IconData _defaultIcon(String category) {
    switch (category) {
      case 'folder':
        return Icons.folder_outlined;
      case 'web':
        return Icons.language;
      case 'file':
      default:
        return Icons.insert_drive_file_outlined;
    }
  }

  /// 优先显示自定义图标：桌面端同步来的本地图片（data URL）或表情/短符号；没有就用分类默认图标。
  Widget _iconFor(BuildContext context, EffItem item) {
    final pal = context.pal;
    final fallback = Icon(_defaultIcon(item.category), size: 22, color: pal.greenDark);
    if (item.hasImageIcon) {
      try {
        final comma = item.icon!.indexOf(',');
        final bytes = base64Decode(comma >= 0 ? item.icon!.substring(comma + 1) : item.icon!);
        return ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: Image.memory(
            bytes,
            width: 26,
            height: 26,
            fit: BoxFit.contain,
            gaplessPlayback: true,
            errorBuilder: (_, __, ___) => fallback,
          ),
        );
      } catch (_) {
        return fallback;
      }
    }
    final symbol = item.icon?.trim() ?? '';
    if (symbol.isNotEmpty) {
      return SizedBox(
        width: 26,
        height: 26,
        child: Center(
          child: Text(symbol, maxLines: 1, overflow: TextOverflow.clip, style: const TextStyle(fontSize: 18, height: 1.1)),
        ),
      );
    }
    return fallback;
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final items = EffItem.listFromSnapshot(client.snapshot).where((item) => item.isPhoneEditable).toList();
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
          child: Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: () => _add(context),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('添加快捷入口'),
                ),
              ),
              const SizedBox(width: 8),
              ChipBadge('${items.length} 条', color: pal.greenDark),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              '和电脑端效率模块是同一套清单：网址用手机浏览器打开，文件和文件夹会发到电脑打开；增删改都会写回电脑，本地 HTML 归在「文件」里。',
              style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.45),
            ),
          ),
        ),
        Expanded(
          child: items.isEmpty
              ? const EmptyHint(
                  '还没有文件、文件夹或快捷网址入口。\n点上面「添加快捷入口」，或在电脑端效率模块里添加后会自动同步过来。',
                  icon: Icons.apps_outlined,
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(14),
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final item = items[index];
                    final isWeb = item.isWeb;
                    return InfoCard(
                      padding: const EdgeInsets.fromLTRB(12, 10, 6, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Padding(
                                padding: const EdgeInsets.only(top: 1),
                                child: _iconFor(context, item),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Flexible(
                                          child: Text(
                                            item.name,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: pal.ink),
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        ChipBadge(effCategoryLabel(item.category), color: isWeb ? pal.wood : pal.greenDark),
                                      ],
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      item.target,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(fontSize: 12, color: pal.inkSoft, height: 1.35, fontFamily: 'monospace'),
                                    ),
                                    if (item.note.isNotEmpty)
                                      Padding(
                                        padding: const EdgeInsets.only(top: 3),
                                        child: Text(item.note, style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.35)),
                                      ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 2,
                            runSpacing: 2,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              TextButton.icon(
                                onPressed: () => _open(context, item),
                                icon: Icon(isWeb ? Icons.open_in_browser : Icons.open_in_new, size: 16),
                                label: Text(isWeb ? '在手机打开' : '发送到电脑打开'),
                              ),
                              TextButton.icon(
                                onPressed: () => _edit(context, item),
                                icon: const Icon(Icons.edit_outlined, size: 16),
                                label: const Text('编辑'),
                              ),
                              TextButton.icon(
                                style: TextButton.styleFrom(foregroundColor: pal.danger),
                                onPressed: () => _remove(context, item),
                                icon: const Icon(Icons.delete_outline, size: 16),
                                label: const Text('删除'),
                              ),
                              if (item.useCount > 0)
                                Padding(
                                  padding: const EdgeInsets.only(left: 6, bottom: 2),
                                  child: Text('用过 ${item.useCount} 次', style: TextStyle(fontSize: 10.5, color: pal.inkSoft)),
                                ),
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}