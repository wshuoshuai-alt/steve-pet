import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

class ClipboardPage extends StatelessWidget {
  const ClipboardPage({super.key, required this.client});

  final SyncClient client;

  Future<void> _add(BuildContext context) async {
    final controller = TextEditingController();
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('保存一段文字到剪贴板'),
        content: TextField(
          controller: controller,
          maxLines: 5,
          maxLength: 2000,
          decoration: const InputDecoration(hintText: '粘贴或输入要同步到电脑的文字'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('保存')),
        ],
      ),
    );
    if (result == true && controller.text.trim().isNotEmpty) {
      client.sendCommand({'op': 'clip-add', 'text': controller.text});
    }
  }

  String _fmtTime(String? iso) {
    final dt = DateTime.tryParse(iso ?? '')?.toLocal();
    if (dt == null) return '';
    return '${dt.month}月${dt.day}日 ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final list = ((client.snapshot?['clipboard'] as List?) ?? const [])
        .whereType<Map>()
        .map((item) => item.cast<String, dynamic>())
        .toList();
    list.sort((a, b) {
      final pinA = a['pinned'] == true ? 1 : 0;
      final pinB = b['pinned'] == true ? 1 : 0;
      if (pinA != pinB) return pinB - pinA;
      return (b['updatedAt'] as String? ?? '').compareTo(a['updatedAt'] as String? ?? '');
    });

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
                  label: const Text('保存一段文字'),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton(
                onPressed: () {
                  if (list.any((item) => item['pinned'] != true)) {
                    client.sendCommand({'op': 'clip-clear'});
                  }
                },
                child: const Text('清空未固定'),
              ),
            ],
          ),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text('Android 10+ 系统限制第三方 App 自动读取剪贴板：电脑复制的内容会自动出现在这里，手机上要同步给电脑请手动保存或粘贴进来。',
                style: TextStyle(fontSize: 11.5, color: context.pal.inkSoft, height: 1.45)),
          ),
        ),
        Expanded(
          child: list.isEmpty
              ? const EmptyHint('剪贴板还是空的。\n电脑上复制或固定的内容会实时同步到这里。', icon: Icons.content_paste_outlined)
              : ListView.separated(
                  padding: const EdgeInsets.all(14),
                  itemCount: list.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final entry = list[index];
                    final text = entry['text'] as String? ?? '';
                    final pinned = entry['pinned'] == true;
                    final kind = entry['kind'] == 'snippet' ? '固定片段' : '剪贴板';
                    return InfoCard(
                      padding: const EdgeInsets.fromLTRB(12, 10, 6, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              ChipBadge(kind, color: pinned ? context.pal.wood : context.pal.greenDark),
                              const SizedBox(width: 6),
                              Expanded(child: Text(_fmtTime(entry['updatedAt'] as String?), style: TextStyle(fontSize: 11, color: context.pal.inkSoft))),
                              IconButton(
                                tooltip: pinned ? '取消固定' : '固定',
                                icon: Icon(pinned ? Icons.push_pin : Icons.push_pin_outlined, size: 19, color: pinned ? context.pal.wood : context.pal.inkSoft),
                                onPressed: () => client.sendCommand({'op': 'clip-pin', 'id': entry['id']}),
                              ),
                            ],
                          ),
                          InkWell(
                            onTap: () => showDialog<void>(
                              context: context,
                              builder: (dialogContext) => AlertDialog(
                                title: const Text('内容'),
                                content: SingleChildScrollView(child: SelectableText(text)),
                                actions: [TextButton(onPressed: () => Navigator.of(dialogContext).pop(), child: const Text('关闭'))],
                              ),
                            ),
                            child: Text(text, maxLines: 4, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13.5, color: context.pal.ink, height: 1.45)),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              TextButton.icon(
                                onPressed: () async {
                                  await Clipboard.setData(ClipboardData(text: text));
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context)
                                      ..hideCurrentSnackBar()
                                      ..showSnackBar(const SnackBar(content: Text('已复制到手机剪贴板')));
                                  }
                                },
                                icon: const Icon(Icons.copy, size: 16),
                                label: const Text('复制'),
                              ),
                              const Spacer(),
                              TextButton.icon(
                                style: TextButton.styleFrom(foregroundColor: context.pal.danger),
                                onPressed: () => client.sendCommand({'op': 'clip-remove', 'id': entry['id']}),
                                icon: const Icon(Icons.delete_outline, size: 16),
                                label: const Text('删除'),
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