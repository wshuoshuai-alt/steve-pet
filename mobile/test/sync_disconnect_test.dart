import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:steve_pet_mobile/sync/connection_log.dart';
import 'package:steve_pet_mobile/sync/sync_client.dart';

Future<void> _waitFor(bool Function() check, {Duration timeout = const Duration(seconds: 6)}) async {
  final deadline = DateTime.now().add(timeout);
  while (!check() && DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 20));
  }
}

/// 极简同步测试服务器：welcome（带 serverBootId）+ cmdResult + 可选忽略 ping、踢掉连接。
class _TestSyncServer {
  _TestSyncServer._(this.server, this.bootId, this.ignorePing);

  final HttpServer server;
  final String bootId;
  final bool ignorePing;
  final List<WebSocket> sockets = [];

  int get port => server.port;

  static Future<_TestSyncServer> start({
    int port = 0,
    String bootId = 'boot-a',
    bool ignorePing = false,
  }) async {
    final http = await HttpServer.bind(InternetAddress.loopbackIPv4, port);
    final instance = _TestSyncServer._(http, bootId, ignorePing);
    http.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      final socket = await WebSocketTransformer.upgrade(request);
      instance.sockets.add(socket);
      if (request.uri.queryParameters['token'] != 'test-token') {
        await socket.close(4001, 'unauthorized');
        return;
      }
      socket.add(jsonEncode({
        'type': 'welcome',
        'protocol': 1,
        'rev': 1,
        'snapshot': {
          'protocol': 1,
          'rev': 1,
          'serverName': 'test-pc',
          'serverVersion': '2.1.21',
          'serverBootId': bootId,
          'profile': {'displayName': '史蒂夫', 'title': '方块世界居民', 'personality': []},
          'stats': {'affection': 1},
          'pets': [],
          'clipboard': [],
          'reminders': [],
          'cards': [],
          'anniversaries': [],
        },
      }));
      socket.listen((data) {
        try {
          final msg = jsonDecode(data as String) as Map<String, dynamic>;
          if (msg['type'] == 'ping' && !ignorePing) {
            socket.add(jsonEncode({'type': 'pong', 't': msg['t']}));
          } else if (msg['type'] == 'cmd') {
            socket.add(jsonEncode({'type': 'cmdResult', 'id': msg['id'], 'ok': true, 'message': '已生效', 'rev': 2, 'snapshot': null}));
          }
        } catch (_) {}
      });
    });
    return instance;
  }

  Future<void> closeSockets(int code, [String reason = '']) async {
    for (final socket in List<WebSocket>.from(sockets)) {
      try {
        await socket.close(code, reason);
      } catch (_) {}
    }
    sockets.clear();
  }

  Future<void> close() async {
    await closeSockets(1001, 'server stopping');
    await server.close(force: true);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('records disconnect reason once per offline streak, detects computer restart and recovery', () async {
    SharedPreferences.setMockInitialValues({});
    final server1 = await _TestSyncServer.start(bootId: 'boot-a');
    final port = server1.port;
    final client = SyncClient();
    await client.init();
    final alerts = <DisconnectAlert>[];
    final sub = client.alerts.listen(alerts.add);

    await client.pair(PairingInfo.manual(host: '127.0.0.1', port: port, token: 'test-token', name: 'test-pc'));
    await _waitFor(() => client.status == SyncStatus.connected);
    expect(client.connectedAt, isNotNull);
    expect(client.offlineSince, isNull);
    expect(client.connEvents.last.kind, 'connected');

    // 电脑端退出 StevePet：电脑端会以 1001 'server stopping' 关闭所有连接。
    await server1.close();
    await _waitFor(() => client.status == SyncStatus.offline);
    expect(client.lastDisconnectReason, 'server-restart');
    expect(client.connEvents.last.kind, 'disconnected');
    expect(client.connEvents.last.reason, 'server-restart');
    expect(client.connEvents.last.closeCode, 1001);
    expect(client.connEvents.last.durationMs, isNotNull);
    expect(client.offlineSince, isNotNull);
    expect(alerts, hasLength(1));
    expect(alerts.single.wasConnected, isTrue);
    expect(alerts.single.inBackground, isFalse);
    expect(alerts.single.reasonLabel, contains('退出'));
    expect(client.nextRetrySeconds, 1);

    // 等第一次自动重连失败（电脑没开，连接被拒）：同一段离线只记一条断开事件、一条提醒。
    await _waitFor(() => client.status == SyncStatus.offline && client.nextRetrySeconds >= 2,
        timeout: const Duration(seconds: 8));
    expect(client.status, SyncStatus.offline);
    expect(client.connEvents.where((e) => e.kind == 'disconnected').length, 1);
    expect(alerts, hasLength(1));
    expect(client.nextRetrySeconds, greaterThanOrEqualTo(2));

    // 电脑重新打开（新 serverBootId）：自动恢复，记一条「电脑端重启过」提示和一条恢复连接。
    final server2 = await _TestSyncServer.start(port: port, bootId: 'boot-b');
    // status 在 WebSocket 握手成功时就先置 connected，welcome 消息随后才到；
    // 等重启标记落定再断言，避免全量测试并发时卡在两条消息之间。
    await _waitFor(() => client.status == SyncStatus.connected && client.serverRestarted,
        timeout: const Duration(seconds: 12));
    expect(client.status, SyncStatus.connected);
    expect(client.serverRestarted, isTrue);
    expect(client.offlineSince, isNull);
    expect(client.connectedAt, isNotNull);
    expect(client.connEvents.any((e) => e.kind == 'note' && e.reason == 'server-restart'), isTrue);
    final lastConnected = client.connEvents.lastWhere((e) => e.kind == 'connected');
    expect(lastConnected.detail, allOf(contains('恢复'), contains('离线')));
    expect(client.lastConnectedDetail, contains('恢复'));
    expect(ConnSummary.fromEvents(client.connEvents).lastDisconnectReason, 'server-restart');

    await sub.cancel();
    await client.unpair();
    client.dispose();
    await server2.close();
  });

  test('disconnect while in background is attributed to app background and resume reconnects immediately', () async {
    SharedPreferences.setMockInitialValues({});
    final server1 = await _TestSyncServer.start(bootId: 'boot-a');
    final port = server1.port;
    final client = SyncClient();
    await client.init();
    final alerts = <DisconnectAlert>[];
    final sub = client.alerts.listen(alerts.add);

    await client.pair(PairingInfo.manual(host: '127.0.0.1', port: port, token: 'test-token', name: 'test-pc'));
    await _waitFor(() => client.status == SyncStatus.connected);

    final bgAt = DateTime.now();
    client.handleAppBackgrounded();
    await Future<void>.delayed(const Duration(milliseconds: 80));
    await server1.close();
    await _waitFor(() => client.status == SyncStatus.offline);
    expect(client.lastDisconnectReason, 'app-background');
    expect(alerts, hasLength(1));
    expect(alerts.single.inBackground, isTrue);
    // 离线起点按切后台的时间估算（而不是事后才发现的时间）。
    expect(client.offlineSince, isNotNull);
    expect(client.offlineSince!.difference(bgAt).inMilliseconds.abs(), lessThan(600));

    // 等一次失败重连，进入更长的退避（≥2 秒）。
    await _waitFor(() => client.status == SyncStatus.offline && client.nextRetrySeconds >= 2,
        timeout: const Duration(seconds: 8));
    expect(client.status, SyncStatus.offline);
    expect(client.nextRetrySeconds, greaterThanOrEqualTo(2));
    expect(client.resumeNoticeSeq, 0);

    // 回到前台：不等退避，立刻重连；并弹出「刚才断开了」提示。
    final server2 = await _TestSyncServer.start(port: port, bootId: 'boot-a');
    final resumeAt = DateTime.now();
    client.handleAppResumed();
    expect(client.resumeNoticeSeq, 1);
    expect(client.resumeNoticeText, isNotNull);
    expect(client.resumeNoticeText, contains('刚才断开了'));
    expect(client.resumeNoticeText, contains('手机锁屏'));
    expect(client.resumeNoticeText, contains('正在自动重连'));
    await _waitFor(() => client.status == SyncStatus.connected, timeout: const Duration(milliseconds: 1500));
    expect(client.status, SyncStatus.connected);
    expect(DateTime.now().difference(resumeAt).inMilliseconds, lessThan(1500));
    expect(client.offlineSince, isNull);
    // 同一段后台断联只提示一次。
    expect(client.resumeNoticeSeq, 1);

    await sub.cancel();
    await client.unpair();
    client.dispose();
    await server2.close();
  });

  test('resume probe gives up after 3 seconds without pong and reconnects automatically', () async {
    SharedPreferences.setMockInitialValues({});
    final server = await _TestSyncServer.start(bootId: 'boot-a', ignorePing: true);
    final client = SyncClient();
    await client.init();
    final alerts = <DisconnectAlert>[];
    final sub = client.alerts.listen(alerts.add);

    await client.pair(PairingInfo.manual(host: '127.0.0.1', port: server.port, token: 'test-token', name: 'test-pc'));
    await _waitFor(() => client.status == SyncStatus.connected);

    client.handleAppBackgrounded();
    await Future<void>.delayed(const Duration(milliseconds: 5200));
    final resumedAt = DateTime.now();
    client.handleAppResumed();
    // 探活期间（3 秒内）先保持连接，不误判。
    expect(client.status, SyncStatus.connected);
    await Future<void>.delayed(const Duration(milliseconds: 1400));
    expect(client.status, SyncStatus.connected);
    expect(client.lastDisconnectReason, isNot('app-background'));

    // 3 秒无响应 → 归因为后台断联、弹出提示、立刻进入重连；1 秒后自动连回来。
    await _waitFor(() => client.lastDisconnectReason == 'app-background', timeout: const Duration(seconds: 3));
    expect(client.lastDisconnectReason, 'app-background');
    expect(client.lastDisconnectDetail, contains('3 秒无响应'));
    expect(alerts, isNotEmpty);
    expect(alerts.last.inBackground, isTrue);
    expect(client.resumeNoticeSeq, 1);
    expect(client.resumeNoticeText, contains('刚才断开了'));
    await _waitFor(
      () => client.status == SyncStatus.connected && client.connectedAt != null && client.connectedAt!.isAfter(resumedAt),
      timeout: const Duration(seconds: 4),
    );
    expect(client.status, SyncStatus.connected);
    expect(client.offlineSince, isNull);
    expect(client.connEvents.where((e) => e.kind == 'disconnected').last.reason, 'app-background');

    await sub.cancel();
    await client.unpair();
    client.dispose();
    await server.close();
  });

  test('connection log helpers format durations and trim history', () {
    expect(formatDurationZh(const Duration(seconds: 2)), '刚刚');
    expect(formatDurationZh(const Duration(seconds: 35)), '35 秒');
    expect(formatDurationZh(const Duration(minutes: 3)), '3 分钟');
    expect(formatDurationZh(const Duration(minutes: 65)), '1 小时 5 分钟');
    expect(formatDurationZh(const Duration(hours: 49)), '2 天 1 小时');
    expect(connReasonLabel('app-background'), contains('后台'));
    expect(backoffDelaySeconds(0), 1);
    expect(backoffDelaySeconds(3), 5);
    expect(backoffDelaySeconds(4), 10);
    expect(backoffDelaySeconds(20), 30);

    final events = [
      for (var i = 0; i < 40; i += 1)
        ConnEvent(at: DateTime(2026, 12, 24, 10, 0, i), kind: i.isEven ? 'connected' : 'disconnected', reason: i.isEven ? null : 'connection-lost'),
    ];
    final trimmed = trimConnEvents(events);
    expect(trimmed, hasLength(kMaxConnEvents));
    expect(trimmed.first.at.second, 10);
    expect(trimmed.last.at.second, 39);
    final decoded = ConnEvent.fromJson(trimmed.last.toJson());
    expect(decoded?.reason, 'connection-lost');
    expect(ConnSummary.fromEvents(trimmed).lastDisconnectReason, 'connection-lost');
  });

  test('wifi restore cancels reconnect backoff and network switch probes live connection', () async {
    SharedPreferences.setMockInitialValues({});
    final server = await _TestSyncServer.start(bootId: 'boot-a');
    final client = SyncClient();
    await client.init();

    await client.pair(PairingInfo.manual(host: '127.0.0.1', port: server.port, token: 'test-token', name: 'test-pc'));
    await _waitFor(() => client.status == SyncStatus.connected);
    // 首次网络事件只建立基线，不打断已有连接。
    client.debugHandleNetworkEvent({'event': 'available', 'wifi': true, 'networkId': 101});
    expect(client.status, SyncStatus.connected);

    // 模拟 WiFi 断开导致连接掉线（进入 1 秒后的首次重连退避）。
    await server.closeSockets(1000, 'network lost');
    await _waitFor(() => client.status == SyncStatus.offline);
    expect(client.status, SyncStatus.offline);

    // WiFi 切新网络恢复：不等退避计时器，立即重连成功。
    final startedAt = DateTime.now();
    client.debugHandleNetworkEvent({'event': 'lost', 'networkId': 101});
    client.debugHandleNetworkEvent({'event': 'available', 'wifi': true, 'networkId': 202});
    await _waitFor(() => client.status == SyncStatus.connected, timeout: const Duration(milliseconds: 900));
    expect(client.status, SyncStatus.connected);
    expect(DateTime.now().difference(startedAt).inMilliseconds, lessThan(900));

    // 在线时 WiFi 换网：发 ping 探活，服务器回 pong 则保持连接不误断。
    client.debugHandleNetworkEvent({'event': 'lost', 'networkId': 202});
    client.debugHandleNetworkEvent({'event': 'available', 'wifi': true, 'networkId': 303});
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(client.status, SyncStatus.connected);
    await Future<void>.delayed(const Duration(milliseconds: 2100));
    expect(client.status, SyncStatus.connected);

    await client.unpair();
    client.dispose();
    await server.close();
  });
}