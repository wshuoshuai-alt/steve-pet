import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../sync/connection_log.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/sync_sheets.dart';
import 'companion_page.dart';
import 'efficiency_page.dart';
import 'feed_page.dart';
import 'home_page.dart';
import 'inventory_page.dart';
import 'pets_page.dart';

class Shell extends StatefulWidget {
  const Shell({super.key, required this.client, required this.notificationGranted, required this.prefs});

  final SyncClient client;
  final ValueNotifier<bool?> notificationGranted;
  final SharedPreferences prefs;

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;
  Timer? _statusTimer;

  static const _titles = ['小屋', '喂食', '背包', '伙伴', '陪伴', '效率'];

  @override
  void initState() {
    super.initState();
    // 离线时每 30 秒刷新一次「离线 X 分钟」文案。
    _statusTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted && widget.client.status != SyncStatus.connected) setState(() {});
    });
  }

  @override
  void dispose() {
    _statusTimer?.cancel();
    super.dispose();
  }

  Future<void> _confirmUnpair() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('重新配对'),
        content: const Text('会清除当前电脑的配对信息和离线排队操作，然后回到扫码配对页。'),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: const Text('重新配对')),
        ],
      ),
    );
    if (ok == true) await widget.client.unpair();
  }

  @override
  Widget build(BuildContext context) {
    final client = widget.client;
    final connected = client.status == SyncStatus.connected;
    final statusColor = connected ? context.pal.greenDark : (client.status == SyncStatus.connecting ? context.pal.wood : context.pal.danger);
    final offlineFor = connected ? null : client.offlineDuration;
    final statusText = connected
        ? '已同步'
        : (client.status == SyncStatus.connecting
            ? '连接中'
            : (client.status == SyncStatus.pairingInvalid
                ? '需重新配对'
                : (offlineFor == null ? '离线' : '离线 ${formatDurationZh(offlineFor)}')));

    return Scaffold(
      appBar: AppBar(
        title: Text(
          '史蒂夫的小屋 · ${_titles[_index]}',
          overflow: TextOverflow.ellipsis,
          maxLines: 1,
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Center(
              // 点右上角同步状态 → 连接诊断（含断联原因与时间线）。
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => showConnectionDiagnostics(context, client),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                  child: Row(
                    children: [
                      Icon(connected ? Icons.wifi : Icons.wifi_off, size: 16, color: statusColor),
                      const SizedBox(width: 3),
                      Text(
                        statusText,
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: statusColor),
                      ),
                      if (client.pendingCount > 0) ...[
                        const SizedBox(width: 4),
                        Icon(Icons.schedule_send, size: 14, color: statusColor),
                        Text('${client.pendingCount}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: statusColor)),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
          PopupMenuButton<String>(
            icon: const Icon(Icons.more_vert),
            onSelected: (value) {
              if (value == 'repair') _confirmUnpair();
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'repair', child: Text('重新配对 / 换电脑')),
            ],
          ),
        ],
      ),
      body: IndexedStack(
        index: _index,
        children: [
          HomePage(client: client),
          FeedPage(client: client),
          InventoryPage(client: client),
          PetsPage(client: client),
          CompanionPage(client: client, notificationGranted: widget.notificationGranted, prefs: widget.prefs),
          EfficiencyPage(client: client, prefs: widget.prefs),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        height: 64,
        onDestinationSelected: (value) => setState(() => _index = value),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.cottage_outlined), selectedIcon: Icon(Icons.cottage), label: '小屋'),
          NavigationDestination(icon: Icon(Icons.restaurant_outlined), selectedIcon: Icon(Icons.restaurant), label: '喂食'),
          NavigationDestination(icon: Icon(Icons.backpack_outlined), selectedIcon: Icon(Icons.backpack), label: '背包'),
          NavigationDestination(icon: Icon(Icons.pets_outlined), selectedIcon: Icon(Icons.pets), label: '伙伴'),
          NavigationDestination(icon: Icon(Icons.self_improvement_outlined), selectedIcon: Icon(Icons.self_improvement), label: '陪伴'),
          NavigationDestination(icon: Icon(Icons.bolt_outlined), selectedIcon: Icon(Icons.bolt), label: '效率'),
        ],
      ),
    );
  }
}