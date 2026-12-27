// 效率页（原「剪贴板」标签升级）：剪贴板 / 快捷入口 / 快捷复制 三个分段。
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../sync/sync_client.dart';
import '../widgets/eff_commands_tab.dart';
import '../widgets/eff_entries_tab.dart';
import 'clipboard_page.dart';

class EfficiencyPage extends StatefulWidget {
  const EfficiencyPage({super.key, required this.client, required this.prefs});

  final SyncClient client;
  final SharedPreferences prefs;

  @override
  State<EfficiencyPage> createState() => _EfficiencyPageState();
}

class _EfficiencyPageState extends State<EfficiencyPage> {
  int _segment = 0;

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
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 2),
          child: SizedBox(
            width: double.infinity,
            child: SegmentedButton<int>(
              showSelectedIcon: false,
              style: ButtonStyle(
                visualDensity: VisualDensity.compact,
                textStyle: WidgetStateProperty.all(const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
              ),
              segments: const [
                ButtonSegment<int>(value: 0, icon: Icon(Icons.content_paste_outlined, size: 16), label: Text('剪贴板')),
                ButtonSegment<int>(value: 1, icon: Icon(Icons.apps_outlined, size: 16), label: Text('快捷入口')),
                ButtonSegment<int>(value: 2, icon: Icon(Icons.copy_all_outlined, size: 16), label: Text('快捷复制')),
              ],
              selected: {_segment},
              onSelectionChanged: (selection) => setState(() => _segment = selection.first),
            ),
          ),
        ),
        Expanded(
          child: IndexedStack(
            index: _segment,
            children: [
              ClipboardPage(client: widget.client),
              EffEntriesTab(client: widget.client),
              EffCommandsTab(client: widget.client, prefs: widget.prefs),
            ],
          ),
        ),
      ],
    );
  }
}