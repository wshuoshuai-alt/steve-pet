import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:steve_pet_mobile/sync/sync_client.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('PairingInfo parses QR JSON and rejects garbage', () {
    final info = PairingInfo.parse('{"v":1,"name":"my-pc","hosts":["192.168.1.8","10.0.0.2"],"port":39527,"token":"abcdef0123456789abcdef0123456789"}');
    expect(info, isNotNull);
    expect(info!.hosts.first, '192.168.1.8');
    expect(info.port, 39527);
    expect(PairingInfo.parse('not json'), isNull);
    expect(PairingInfo.parse('{"hosts":[],"port":1,"token":"x"}'), isNull);
    final manual = PairingInfo.manual(host: ' 192.168.1.9 ', port: 39528, token: ' tok ');
    expect(manual.hosts.single, '192.168.1.9');
    expect(manual.token, 'tok');
  });

  test('SyncClient queues offline commands and replays them after connecting', () async {
    SharedPreferences.setMockInitialValues({});
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final serverPort = server.port;
    final received = <Map<String, dynamic>>[];
    final sockets = <WebSocket>[];

    server.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      final socket = await WebSocketTransformer.upgrade(request);
      sockets.add(socket);
      final token = request.uri.queryParameters['token'];
      if (token != 'test-token') {
        await socket.close(4001);
        return;
      }
      socket.add(jsonEncode({
        'type': 'welcome',
        'protocol': 1,
        'rev': 1,
        'snapshot': {
          'protocol': 1,
          'rev': 1,
          'generatedAt': '2026-12-22T00:00:00.000Z',
          'serverName': 'test-pc',
          'serverVersion': '2.0.0',
          'profile': {'displayName': '史蒂夫', 'title': '方块世界居民', 'personality': []},
          'stats': {'affection': 12},
          'pets': [],
          'clipboard': [],
          'reminders': [],
          'cards': [],
          'anniversaries': [],
        },
      }));
      socket.listen((data) {
        final msg = jsonDecode(data as String) as Map<String, dynamic>;
        received.add(msg);
        if (msg['type'] == 'cmd') {
          socket.add(jsonEncode({'type': 'cmdResult', 'id': msg['id'], 'ok': true, 'message': '已生效', 'rev': 2, 'snapshot': null}));
        }
      });
    });

    final client = SyncClient();
    await client.init();
    expect(client.hasPairing, isFalse);

    final messages = <String>[];
    final sub = client.messages.listen(messages.add);

    // 还没配对就发命令：不入队，只提示先配对。
    client.sendCommand({'op': 'interact', 'id': 'feed-apple'});
    expect(client.pendingCount, 0);
    await Future<void>.delayed(const Duration(milliseconds: 10));
    expect(messages, contains('还没配对电脑，先扫码配对'));

    // 配对连接：welcome → 缓存快照。
    received.clear();
    await client.pair(PairingInfo.manual(host: '127.0.0.1', port: serverPort, token: 'test-token', name: 'test-pc'));

    final deadline = DateTime.now().add(const Duration(seconds: 6));
    while (client.status != SyncStatus.connected && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(client.status, SyncStatus.connected);
    expect(client.snapshot?['rev'], 1);

    // 在线发送命令：直接到达并收到反馈。
    client.sendCommand({'op': 'feed', 'itemId': 'apple'});
    final deadline2 = DateTime.now().add(const Duration(seconds: 4));
    while ((received.where((m) => m['type'] == 'cmd').length < 1 || messages.where((m) => m == '已生效').length < 1) && DateTime.now().isBefore(deadline2)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(received.where((m) => m['type'] == 'cmd').length, 1);
    final firstCmd = received.firstWhere((m) => m['type'] == 'cmd');
    expect((firstCmd['cmd'] as Map)['op'], 'feed');
    expect(client.pendingCount, 0);
    expect(messages, contains('已生效'));

    // 电脑端断开（模拟关机）：离线操作先排队，重连后自动补发。
    for (final socket in sockets) {
      await socket.close();
    }
    await server.close(force: true);
    final offlineDeadline = DateTime.now().add(const Duration(seconds: 4));
    while (client.status != SyncStatus.offline && DateTime.now().isBefore(offlineDeadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(client.status, SyncStatus.offline);
    client.sendCommand({'op': 'interact', 'id': 'place-block'});
    expect(client.pendingCount, 1);

    final server2 = await HttpServer.bind(InternetAddress.loopbackIPv4, serverPort);
    final received2 = <Map<String, dynamic>>[];
    server2.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      final socket = await WebSocketTransformer.upgrade(request);
      sockets.add(socket);
      socket.add(jsonEncode({
        'type': 'welcome',
        'protocol': 1,
        'rev': 3,
        'snapshot': {'protocol': 1, 'rev': 3, 'serverName': 'test-pc', 'stats': {'affection': 20}},
      }));
      socket.listen((data) {
        final msg = jsonDecode(data as String) as Map<String, dynamic>;
        received2.add(msg);
        if (msg['type'] == 'cmd') {
          socket.add(jsonEncode({'type': 'cmdResult', 'id': msg['id'], 'ok': true, 'message': '补发成功', 'rev': 4, 'snapshot': null}));
        }
      });
    });

    final replayDeadline = DateTime.now().add(const Duration(seconds: 10));
    while ((client.pendingCount > 0 || received2.where((m) => m['type'] == 'cmd').isEmpty || client.status != SyncStatus.connected) && DateTime.now().isBefore(replayDeadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(client.status, SyncStatus.connected);
    expect(client.pendingCount, 0);
    expect(received2.where((m) => m['type'] == 'cmd').length, 1);
    expect((received2.firstWhere((m) => m['type'] == 'cmd')['cmd'] as Map)['id'], 'place-block');

    await sub.cancel();
    await client.unpair();
    for (final socket in sockets) {
      await socket.close();
    }
    await server2.close(force: true);
    client.dispose();
  });

  test('SyncClient adopts welcome snapshot after computer restart and applies cmdResult snapshot', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final serverPort = server.port;
    final sockets = <WebSocket>[];
    server.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      final socket = await WebSocketTransformer.upgrade(request);
      sockets.add(socket);
      // 电脑重启：rev 从 0 重新计数，welcome 只有 rev=1，比手机缓存里的 rev=50 小。
      socket.add(jsonEncode({
        'type': 'welcome',
        'protocol': 1,
        'rev': 1,
        'snapshot': {'protocol': 1, 'rev': 1, 'serverName': 'restarted-pc', 'stats': {'affection': 5}},
      }));
      socket.listen((data) {
        final msg = jsonDecode(data as String) as Map<String, dynamic>;
        if (msg['type'] == 'cmd') {
          // 自己的操作只通过 cmdResult 带回最新快照（广播不含发送者）。
          socket.add(jsonEncode({
            'type': 'cmdResult',
            'id': msg['id'],
            'ok': true,
            'rev': 2,
            'snapshot': {'protocol': 1, 'rev': 2, 'serverName': 'restarted-pc', 'stats': {'affection': 9}},
          }));
        }
      });
    });

    final pairing = PairingInfo.manual(host: '127.0.0.1', port: serverPort, token: 'test-token', name: 'restarted-pc');
    SharedPreferences.setMockInitialValues({
      'sync.pairing': pairing.toJsonString(),
      'sync.cache': jsonEncode({'protocol': 1, 'rev': 50, 'serverName': 'old-pc', 'stats': {'affection': 1}}),
    });
    final client = SyncClient();
    await client.init();
    final deadline = DateTime.now().add(const Duration(seconds: 6));
    while ((client.status != SyncStatus.connected || client.snapshot?['serverName'] != 'restarted-pc') && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(client.status, SyncStatus.connected);
    expect(client.rev, 1);
    expect(client.snapshot?['serverName'], 'restarted-pc');

    client.sendCommand({'op': 'feed', 'itemId': 'apple'});
    final deadline2 = DateTime.now().add(const Duration(seconds: 4));
    while ((client.rev != 2 || client.pendingCount > 0) && DateTime.now().isBefore(deadline2)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(client.rev, 2);
    expect((client.snapshot?['stats'] as Map?)?['affection'], 9);
    expect(client.pendingCount, 0);

    await client.unpair();
    for (final socket in sockets) {
      await socket.close();
    }
    await server.close(force: true);
    client.dispose();
  });

  test('SyncClient sends fresh-pair marker, saves device secret and clears pairPending on welcome', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final queries = <Map<String, String>>[];
    server.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      final socket = await WebSocketTransformer.upgrade(request);
      final query = request.uri.queryParameters;
      queries.add(Map<String, String>.from(query));
      socket.add(jsonEncode({
        'type': 'welcome',
        'protocol': 1,
        'rev': 1,
        'deviceId': 'ef78d6b2-0676-472e-8b79-72853b42e2c5',
        'deviceSecret': 'a' * 64,
        'snapshot': {
          'protocol': 1,
          'rev': 1,
          'generatedAt': '2026-12-27T00:00:00.000Z',
          'serverName': 'test-pc',
          'serverVersion': '3.1.1',
          'profile': {'displayName': '史蒂夫', 'title': '方块世界居民', 'personality': []},
          'stats': {'affection': 12},
          'pets': [],
          'clipboard': [],
          'reminders': [],
          'cards': [],
          'anniversaries': [],
        },
      }));
      // 保持连接，避免 welcome 后立即关闭触发第二次 secret 重连。
    });

    final pairing = PairingInfo.manual(
      host: '127.0.0.1',
      port: server.port,
      token: 'test-token',
      name: 'test-pc',
    );
    SharedPreferences.setMockInitialValues({
      'sync.pairing': pairing.toJsonString(),
      'sync.deviceId': 'ef78d6b2-0676-472e-8b79-72853b42e2c5',
      'sync.stableId': 'android-stable-1',
      'sync.pairPending': true,
    });

    final client = SyncClient();
    await client.init();
    final deadline = DateTime.now().add(const Duration(seconds: 5));
    while (client.status != SyncStatus.connected && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }

    expect(client.status, SyncStatus.connected);
    expect(queries.first['token'], 'test-token');
    expect(queries.first['fresh'], '1');
    expect(queries.first['stable'], 'android-stable-1');
    expect(queries.first['secret'], isNull);
    expect(client.deviceSecret, 'a' * 64);
    expect(client.pairPending, isFalse);

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('sync.deviceSecret'), 'a' * 64);
    expect(prefs.getBool('sync.pairPending'), isNull);

    await server.close(force: true);
    client.dispose();
  });

  test('SyncClient stops auto-retry after device removed and requires a new scan', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    var connections = 0;
    server.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 404;
        await request.response.close();
        return;
      }
      connections++;
      final socket = await WebSocketTransformer.upgrade(request);
      await socket.close(4001, 'device removed');
    });

    SharedPreferences.setMockInitialValues({});
    final client = SyncClient();
    await client.init();
    await client.pair(PairingInfo.manual(
      host: '127.0.0.1',
      port: server.port,
      token: 'test-token',
      name: 'test-pc',
    ));

    final deadline = DateTime.now().add(const Duration(seconds: 5));
    while (client.status != SyncStatus.pairingInvalid && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
    expect(client.status, SyncStatus.pairingInvalid);
    expect(client.pairingInvalid, isTrue);
    expect(client.lastDisconnectReason, 'device-removed');

    await Future<void>.delayed(const Duration(milliseconds: 1600));
    expect(connections, 1);
    client.reconnectNow();
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(connections, 1);

    await server.close(force: true);
    client.dispose();
  });

  test('SyncClient uses ANDROID_ID as stable device id when no saved device id exists', () async {
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('stevepet/native'),
      (call) async {
        if (call.method == 'getStableDeviceId') return 'android-stable-123';
        return null;
      },
    );

    final client = SyncClient();
    await client.init();
    expect(client.deviceId, 'android-stable-123');
    expect(client.stableId, 'android-stable-123');

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('sync.deviceId'), 'android-stable-123');
    expect(prefs.getString('sync.stableId'), 'android-stable-123');
    client.dispose();
  });
}