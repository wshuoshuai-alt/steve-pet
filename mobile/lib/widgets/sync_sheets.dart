// 连接诊断 & 排队管理两个底部弹窗（点顶部状态条 / 点排队计数打开）。
import 'package:flutter/material.dart';

import '../pages/pair_page.dart';
import '../sync/command_text.dart';
import '../sync/connection_log.dart';
import '../sync/sync_client.dart';
import '../theme.dart';

String _two(int v) => v.toString().padLeft(2, '0');

String _fmtTime(DateTime? dt) {
  if (dt == null) return '暂无';
  return '${dt.month}月${dt.day}日 ${_two(dt.hour)}:${_two(dt.minute)}:${_two(dt.second)}';
}

/// 连接诊断弹窗：状态、当前 IP/端口、最近错误、最后同步时间，一键重连。
Future<void> showConnectionDiagnostics(BuildContext context, SyncClient client) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheetContext) => _DiagnosticsSheet(client: client),
  );
}

class _DiagnosticsSheet extends StatelessWidget {
  const _DiagnosticsSheet({required this.client});

  final SyncClient client;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: ListenableBuilder(
        listenable: client,
        builder: (context, _) {
          final pal = context.pal;
          final connected = client.status == SyncStatus.connected;
          final statusColor = connected ? pal.green : (client.status == SyncStatus.connecting ? pal.wood : pal.danger);
          final pairing = client.pairing;
          final snapshot = client.snapshot;
          final serverName = snapshot?['serverName'] as String? ?? pairing?.name ?? '电脑';
          final serverVersion = snapshot?['serverVersion'] as String? ?? '未知';
          final pending = client.pendingCount;
          final now = DateTime.now();
          final onlineFor = connected && client.connectedAt != null ? now.difference(client.connectedAt!) : null;
          final offlineFor = connected ? null : client.offlineDuration;
          final lastDisconnect = client.lastDisconnectedAt;
          final events = client.connEvents.reversed.take(15).toList();

          Widget row(String label, String value, {Color? valueColor, bool mono = false}) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: 88, child: Text(label, style: TextStyle(fontSize: 12.5, color: pal.inkSoft))),
                  Expanded(
                    child: SelectableText(
                      value,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: valueColor ?? pal.ink,
                        fontFamily: mono ? 'monospace' : null,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }

          return SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(connected ? Icons.wifi : Icons.wifi_off, size: 20, color: statusColor),
                    const SizedBox(width: 8),
                    Text('连接诊断', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: pal.ink)),
                    const SizedBox(width: 8),
                    Text(client.statusLabel, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: statusColor)),
                  ],
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: pal.inset,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: pal.cardBorder),
                  ),
                  child: Column(
                    children: [
                      row('电脑', '$serverName（v$serverVersion）'),
                      row('配对地址', pairing == null || pairing.hosts.isEmpty ? '未配对' : pairing.hosts.join(' / '), mono: true),
                      row('端口', '${pairing?.port ?? '-'}', mono: true),
                      row('当前尝试', client.currentHost ?? '-', mono: true),
                      row(
                        '本次连接',
                        connected
                            ? (onlineFor == null ? '刚刚连上' : '已在线 ${formatDurationZh(onlineFor)}（${formatClock(client.connectedAt!)} 连上）')
                            : '未连接',
                      ),
                      row(
                        '本次离线',
                        !connected && client.offlineSince != null
                            ? '${formatDateTime(client.offlineSince!)} 起（已离线 ${formatDurationZh(offlineFor ?? Duration.zero)}）'
                            : '无',
                        valueColor: !connected && client.offlineSince != null ? pal.danger : null,
                      ),
                      row(
                        '上次断开',
                        lastDisconnect == null
                            ? '暂无记录'
                            : '${formatDateTime(lastDisconnect)} · ${connReasonLabel(client.lastDisconnectReason)}',
                        valueColor: lastDisconnect == null ? null : pal.danger,
                      ),
                      if (client.lastDisconnectDetail != null && client.lastDisconnectDetail!.isNotEmpty)
                        row('断开说明', client.lastDisconnectDetail!),
                      if (!connected && client.nextRetryAt != null && client.nextRetrySeconds > 0)
                        row(
                          '自动重连',
                          client.status == SyncStatus.connecting
                              ? '正在重试…'
                              : '约 ${client.nextRetrySeconds} 秒后重试（连续失败最长间隔 30 秒）',
                          valueColor: pal.wood,
                        ),
                      row(
                        '电脑端重启',
                        client.serverRestarted
                            ? '检测到重启过${client.serverRestartedAt == null ? '' : '（${formatDateTime(client.serverRestartedAt!)} 发现）'}，已自动恢复连接'
                            : '本次没有检测到重启',
                        valueColor: client.serverRestarted ? pal.wood : null,
                      ),
                      row(
                        '最近错误',
                        client.lastError ?? (connected ? '无' : '暂无记录'),
                        valueColor: client.lastError != null ? pal.danger : null,
                      ),
                      if (client.pairingInvalid)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: pal.danger.withValues(alpha: 0.08),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: pal.danger.withValues(alpha: 0.35)),
                            ),
                            child: Text(
                              '电脑端已解绑或配对码已失效，自动重连已停止。请重新扫码配对；排队操作和本地缓存不会被清空。',
                              style: TextStyle(fontSize: 12, height: 1.45, color: pal.danger),
                            ),
                          ),
                        ),
                      row('最后同步', _fmtTime(client.lastSyncedAt)),
                      row('快照版本', client.rev > 0 ? 'rev ${client.rev}' : '还没收到快照'),
                      row('排队操作', pending == 0 ? '无' : '$pending 条（连上电脑后自动补发）', valueColor: pending > 0 ? pal.wood : null),
                      row('本机设备名', client.deviceName),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Text('断联时间线', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: pal.ink)),
                    const SizedBox(width: 6),
                    Text(
                      '最近 ${client.connEvents.length} 条（最多保留 $kMaxConnEvents 条）',
                      style: TextStyle(fontSize: 11, color: pal.inkSoft),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(
                    color: pal.inset,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: pal.cardBorder),
                  ),
                  child: events.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text('还没有连接记录', style: TextStyle(fontSize: 12.5, color: pal.inkSoft)),
                        )
                      : Column(
                          children: [
                            for (final event in events)
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 6),
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Padding(
                                      padding: const EdgeInsets.only(top: 5),
                                      child: Container(
                                        width: 7,
                                        height: 7,
                                        decoration: BoxDecoration(
                                          shape: BoxShape.circle,
                                          color: event.kind == 'connected'
                                              ? pal.green
                                              : (event.kind == 'disconnected' ? pal.danger : pal.wood),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            connEventTitle(event),
                                            style: TextStyle(
                                              fontSize: 12.5,
                                              fontWeight: FontWeight.w700,
                                              color: event.kind == 'disconnected' ? pal.danger : pal.ink,
                                              height: 1.35,
                                            ),
                                          ),
                                          if (connEventSubtitle(event).isNotEmpty)
                                            Padding(
                                              padding: const EdgeInsets.only(top: 1),
                                              child: Text(
                                                connEventSubtitle(event),
                                                style: TextStyle(fontSize: 11, color: pal.inkSoft, height: 1.35),
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Text(formatDateTime(event.at, now: now), style: TextStyle(fontSize: 10.5, color: pal.inkSoft)),
                                  ],
                                ),
                              ),
                          ],
                        ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: client.pairingInvalid
                          ? FilledButton.icon(
                              onPressed: () {
                                final navigator = Navigator.of(context);
                                navigator.pop();
                                navigator.push(
                                  MaterialPageRoute<void>(
                                    builder: (_) => PairPage(client: client),
                                  ),
                                );
                              },
                              icon: const Icon(Icons.qr_code_scanner, size: 18),
                              label: const Text('重新扫码配对'),
                            )
                          : FilledButton.icon(
                              onPressed: client.pairing == null ? null : () => client.reconnectNow(),
                              icon: const Icon(Icons.refresh, size: 18),
                              label: const Text('立即重连'),
                            ),
                    ),
                    const SizedBox(width: 8),
                    if (pending > 0)
                      OutlinedButton(
                        onPressed: () {
                          Navigator.of(context).pop();
                          showQueueSheet(context, client);
                        },
                        child: const Text('查看排队'),
                      ),
                    const SizedBox(width: 8),
                    TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('关闭')),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  '连不上时依次检查：电脑端 StevePet 是否在运行、手机和电脑是否同一个 Wi-Fi、电脑端「手机同步」是否开启、Windows 防火墙是否放行。',
                  style: TextStyle(fontSize: 11.5, color: pal.inkSoft, height: 1.45),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// 排队管理弹窗：列出所有离线排队/等待回应的操作，可撤销单条或全部清空。
Future<void> showQueueSheet(BuildContext context, SyncClient client) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheetContext) => _QueueSheet(client: client),
  );
}

class _QueueSheet extends StatelessWidget {
  const _QueueSheet({required this.client});

  final SyncClient client;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: ListenableBuilder(
        listenable: client,
        builder: (context, _) {
          final pal = context.pal;
          final items = client.pendingCommands;
          final connected = client.status == SyncStatus.connected;
          return ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.7),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(18, 0, 12, 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text('排队中的操作（${items.length}）', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: pal.ink)),
                      ),
                      if (items.isNotEmpty)
                        TextButton(
                          onPressed: () => client.clearPending(),
                          child: const Text('全部清空'),
                        ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 18),
                  child: Text(
                    connected
                        ? '已连上电脑；发出去 5 秒没有回应的会重发（同一条不会重复生效）。'
                        : '当前离线：操作先存在手机里，连上电脑后按顺序自动补发；不想要的可以点右边删掉。',
                    style: TextStyle(fontSize: 12, color: pal.inkSoft, height: 1.4),
                  ),
                ),
                const SizedBox(height: 6),
                if (items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 18, 18, 26),
                    child: Text('没有排队中的操作', style: TextStyle(fontSize: 13, color: pal.inkSoft)),
                  )
                else
                  Flexible(
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: const EdgeInsets.fromLTRB(12, 4, 8, 14),
                      itemCount: items.length,
                      separatorBuilder: (_, __) => Divider(height: 1, color: pal.divider),
                      itemBuilder: (context, index) {
                        final item = items[index];
                        return ListTile(
                          dense: true,
                          leading: Icon(Icons.schedule_send, size: 20, color: pal.wood),
                          title: Text(describeCommand(item.cmd), style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: pal.ink)),
                          subtitle: Text(
                            '${_two(item.createdAt.hour)}:${_two(item.createdAt.minute)}:${_two(item.createdAt.second)} 提交 · ${connected ? '已发出，等待电脑回应' : '等待连上电脑'}',
                            style: TextStyle(fontSize: 11.5, color: pal.inkSoft),
                          ),
                          trailing: IconButton(
                            tooltip: '移除这条',
                            icon: Icon(Icons.delete_outline, size: 20, color: pal.danger),
                            onPressed: () => client.removePending(item.id),
                          ),
                        );
                      },
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}