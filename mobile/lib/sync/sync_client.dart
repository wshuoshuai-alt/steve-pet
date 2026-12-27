// 手机端同步客户端：局域网 WebSocket 直连电脑端，断线自动重连，离线操作排队补发。
// v1.5.0 起记录每一次连接/断开的时间与原因（connEvents），回前台 3 秒探活、失败立刻重连。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../services/native_bridge.dart';
import 'command_text.dart';
import 'connection_log.dart';

enum SyncStatus { unpaired, connecting, connected, offline, pairingInvalid }

class _ClassifiedError {
  const _ClassifiedError(this.code, this.detail);
  final String code;
  final String detail;
}

/// 电脑端 UDP 重新发现端口与请求口令（与桌面端 src/main/sync/discovery.ts 一致）。
const int kDiscoveryPort = 39528;
const String kDiscoveryRequest = 'stevepet-discover-v1';

class PairingInfo {
  PairingInfo({required this.name, required this.hosts, required this.port, required this.token});

  final String name;
  final List<String> hosts;
  final int port;
  final String token;

  Map<String, dynamic> toJson() => {'v': 1, 'name': name, 'hosts': hosts, 'port': port, 'token': token};

  String toJsonString() => jsonEncode(toJson());

  /// 支持两种输入：二维码/复制出来的整段 JSON，或手填 IP + 端口 + 配对码。
  static PairingInfo? parse(String raw) {
    try {
      final decoded = jsonDecode(raw.trim());
      if (decoded is! Map) return null;
      final hostsRaw = decoded['hosts'];
      final hosts = <String>[];
      if (hostsRaw is List) {
        for (final item in hostsRaw) {
          if (item is String && item.trim().isNotEmpty) hosts.add(item.trim());
        }
      }
      final port = decoded['port'];
      final token = decoded['token'];
      if (hosts.isEmpty || port is! int || token is! String || token.length < 8) return null;
      return PairingInfo(
        name: decoded['name'] is String ? decoded['name'] as String : '电脑',
        hosts: hosts,
        port: port,
        token: token,
      );
    } catch (_) {
      return null;
    }
  }

  static PairingInfo manual({required String host, required int port, required String token, String name = '电脑'}) {
    return PairingInfo(name: name.isEmpty ? '电脑' : name, hosts: [host.trim()], port: port, token: token.trim());
  }
}

class PendingCommand {
  PendingCommand(this.id, this.cmd, {DateTime? createdAt}) : createdAt = createdAt ?? DateTime.now();
  final String id;
  final Map<String, dynamic> cmd;
  final DateTime createdAt;

  Map<String, dynamic> toJson() => {'id': id, 'cmd': cmd, 'createdAt': createdAt.millisecondsSinceEpoch};
  static PendingCommand? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final cmd = raw['cmd'];
    if (id is! String || cmd is! Map) return null;
    final ts = raw['createdAt'];
    return PendingCommand(
      id,
      Map<String, dynamic>.from(cmd),
      createdAt: ts is num ? DateTime.fromMillisecondsSinceEpoch(ts.toInt()) : null,
    );
  }
}

class SyncClient extends ChangeNotifier {
  SyncClient();

  static const _kPairing = 'sync.pairing';
  static const _kDeviceId = 'sync.deviceId';
  static const _kStableId = 'sync.stableId';
  static const _kDeviceSecret = 'sync.deviceSecret';
  static const _kPairPending = 'sync.pairPending';
  static const _kPairingInvalid = 'sync.pairingInvalid';
  static const _kQueue = 'sync.queue';
  static const _kCache = 'sync.cache';
  static const _kConnEvents = 'sync.connEvents';
  static const _kLastBootId = 'sync.lastBootId';

  /// 单次连接尝试上限：不可达的旧 IP / 虚拟网卡地址 5 秒内放弃并换下一个 host。
  static const Duration _connectTimeout = Duration(seconds: 5);
  /// 心跳间隔与静默上限：电脑端每 20 秒会补推一次快照、收到 ping 立刻回 pong；
  /// 超过静默上限没收到任何消息，就认为这条连接已经死了（半开连接），主动断开重连。
  static const Duration _pingInterval = Duration(seconds: 12);
  static const Duration _silenceTimeout = Duration(seconds: 45);
  /// 回到前台后探活等待：3 秒内没有任何回包就判定连接已失效，立刻重连。
  static const Duration _resumeProbeTimeout = Duration(seconds: 3);
  /// 指令超时重发：发出后 5 秒没等到 cmdResult 就重发同一条（同 id，电脑端幂等去重），最多发 3 次。
  static const Duration _cmdTimeout = Duration(seconds: 5);
  static const int _maxCmdAttempts = 3;

  late SharedPreferences _prefs;
  PairingInfo? pairing;
  SyncStatus status = SyncStatus.unpaired;
  Map<String, dynamic>? snapshot;
  int rev = 0;
  String? lastError;
  DateTime? lastSyncedAt;
  String deviceId = '';
  String stableId = '';
  String deviceSecret = '';
  String deviceName = '';
  bool pairPending = false;
  bool pairingInvalid = false;

  // ── 断联追溯 ──────────────────────────────────────────────
  /// 连接历史（按时间升序，最多 30 条）。
  final List<ConnEvent> connEvents = [];
  /// 本次在线连接的开始时间；离线时为 null。
  DateTime? connectedAt;
  /// 本次离线开始的时间（≈ 真正断开的时间）；连上后清空。
  DateTime? offlineSince;
  /// 最近一次断开的（估算）时间、原因码与说明。
  DateTime? lastDisconnectedAt;
  String? lastDisconnectReason;
  String? lastDisconnectDetail;
  int? lastCloseCode;
  /// 最近一次连接成功的补充说明（如“离线 3 分钟后恢复”）。
  String? lastConnectedDetail;
  /// 检测到电脑端重启（serverBootId 变化）后置 true。
  bool serverRestarted = false;
  DateTime? serverRestartedAt;
  /// 下次自动重连的时间与间隔（诊断弹窗展示）。
  DateTime? nextRetryAt;
  int nextRetrySeconds = 0;
  /// 回前台发现断联时的提示文案与序号（界面监听序号变化弹提示）。
  int resumeNoticeSeq = 0;
  String? resumeNoticeText;

  final StreamController<DisconnectAlert> _alerts = StreamController.broadcast();
  /// 断联提醒流：主界面监听后弹本地通知。
  Stream<DisconnectAlert> get alerts => _alerts.stream;

  final List<PendingCommand> queue = [];
  final Set<String> _inFlight = {};
  final Map<String, Timer> _cmdTimers = {};
  final Map<String, int> _cmdAttempts = {};
  final StreamController<String> _messages = StreamController.broadcast();
  Stream<String> get messages => _messages.stream;

  WebSocketChannel? _channel;
  StreamSubscription? _sub;
  Timer? _reconnectTimer;
  Timer? _pingTimer;
  Timer? _resumeProbeTimer;
  StreamSubscription<Map<String, dynamic>>? _networkSub;
  bool _networkBaselineSet = false;
  bool _networkWasLost = false;
  int _lastNetworkId = 0;
  int _hostIndex = 0;
  int _retry = 0;
  bool _disposed = false;
  bool _connecting = false;
  bool _discovering = false;
  DateTime _lastMessageAt = DateTime.now();
  int _messageSeq = 0;

  // 后台/锁屏标记：用来把后台期间断掉的连接归因为「手机后台/锁屏期间断开」。
  bool _inBackground = false;
  DateTime? _appBackgroundAt;
  DateTime? _lastBackgroundAt;
  DateTime _resumeGraceUntil = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime? _resumeNoticeForBackground;
  String _lastBootId = '';

  int get pendingCount => queue.length;
  bool get hasPairing => pairing != null;
  /// 队列快照（只读）：排队管理弹窗展示用。
  List<PendingCommand> get pendingCommands => List.unmodifiable(queue);
  /// 当前正在尝试的电脑地址（诊断弹窗展示用）。
  String? get currentHost {
    final info = pairing;
    if (info == null || info.hosts.isEmpty) return null;
    return info.hosts[_hostIndex % info.hosts.length];
  }

  /// 当前离线已持续多久（在线时返回 null）。
  Duration? get offlineDuration {
    final since = offlineSince;
    if (since == null) return null;
    return DateTime.now().difference(since);
  }

  /// 本次在线连接已持续多久（离线时返回 null）。
  Duration? get connectedDuration {
    final at = connectedAt;
    if (at == null || status != SyncStatus.connected) return null;
    return DateTime.now().difference(at);
  }

  String get statusLabel {
    switch (status) {
      case SyncStatus.unpaired:
        return '未配对';
      case SyncStatus.connecting:
        return '正在连接电脑…';
      case SyncStatus.connected:
        return '已连接电脑';
      case SyncStatus.offline:
        final d = offlineDuration;
        if (d == null) return '离线 · 显示上次缓存';
        return '已离线 ${formatDurationZh(d)} · 显示上次缓存';
      case SyncStatus.pairingInvalid:
        return '配对已失效，请重新扫码';
    }
  }

  Future<void> init() async {
    _prefs = await SharedPreferences.getInstance();
    deviceId = _prefs.getString(_kDeviceId) ?? '';
    stableId = _prefs.getString(_kStableId) ?? '';
    deviceSecret = _prefs.getString(_kDeviceSecret) ?? '';
    pairPending = _prefs.getBool(_kPairPending) ?? false;
    pairingInvalid = _prefs.getBool(_kPairingInvalid) ?? false;

    // 已有 deviceId（包括旧版随机 UUID）必须保持不变；只有首次安装/清数据后才用
    // ANDROID_ID 作为稳定设备标识，失败再退回随机 UUID。
    if (deviceId.isEmpty) {
      final nativeStable = await NativeBridge.instance.getStableDeviceId();
      if (nativeStable != null && nativeStable.trim().isNotEmpty) {
        deviceId = nativeStable.trim();
        stableId = deviceId;
      } else {
        deviceId = const Uuid().v4();
      }
      await _prefs.setString(_kDeviceId, deviceId);
      if (stableId.isNotEmpty) await _prefs.setString(_kStableId, stableId);
    } else if (stableId.isEmpty) {
      final nativeStable = await NativeBridge.instance.getStableDeviceId();
      if (nativeStable != null && nativeStable.trim().isNotEmpty) {
        stableId = nativeStable.trim();
        await _prefs.setString(_kStableId, stableId);
      }
    }
    deviceName = '安卓手机-${deviceId.substring(0, 4).toUpperCase()}';
    final rawPairing = _prefs.getString(_kPairing);
    if (rawPairing != null && rawPairing.isNotEmpty) {
      pairing = PairingInfo.parse(rawPairing);
    }
    final cached = _prefs.getString(_kCache);
    if (cached != null && cached.isNotEmpty) {
      try {
        final decoded = jsonDecode(cached);
        if (decoded is Map) {
          snapshot = Map<String, dynamic>.from(decoded);
          rev = (snapshot!['rev'] as num?)?.toInt() ?? 0;
          _lastBootId = (snapshot!['serverBootId'] as String? ?? '').trim();
        }
      } catch (_) {}
    }
    final bootId = _prefs.getString(_kLastBootId);
    if (bootId != null && bootId.isNotEmpty) _lastBootId = bootId;
    final rawEvents = _prefs.getStringList(_kConnEvents) ?? const <String>[];
    for (final item in rawEvents) {
      try {
        final parsed = ConnEvent.fromJson(jsonDecode(item));
        if (parsed != null) connEvents.add(parsed);
      } catch (_) {}
    }
    if (connEvents.length > kMaxConnEvents) {
      final trimmed = trimConnEvents(connEvents);
      connEvents
        ..clear()
        ..addAll(trimmed);
    }
    final summary = ConnSummary.fromEvents(connEvents);
    lastDisconnectedAt = summary.lastDisconnectedAt;
    lastDisconnectReason = summary.lastDisconnectReason;
    lastDisconnectDetail = summary.lastDisconnectDetail;
    lastConnectedDetail = summary.lastConnectedDetail;
    // App 被杀时还处于离线：沿用上次记录的断开时间，重连失败不会再多记一条。
    if (summary.lastDisconnectedAt != null &&
        (summary.lastConnectedAt == null || !summary.lastConnectedAt!.isAfter(summary.lastDisconnectedAt!))) {
      offlineSince = summary.lastDisconnectedAt;
    }
    final rawQueue = _prefs.getStringList(_kQueue) ?? [];
    for (final item in rawQueue) {
      try {
        final parsed = PendingCommand.fromJson(jsonDecode(item));
        if (parsed != null) queue.add(parsed);
      } catch (_) {}
    }
    if (pairing != null) {
      if (pairingInvalid) {
        status = SyncStatus.pairingInvalid;
      } else {
        status = SyncStatus.connecting;
        _connect();
      }
    }
    _startNetworkWatch();
    notifyListeners();
  }

  /// 监听系统网络变化（WiFi 恢复 / 切换）：不等 30 秒退避，立即探活或重连。
  void _startNetworkWatch() {
    try {
      _networkSub?.cancel();
      _networkSub = NativeBridge.instance.networkChanges.listen(_onNetworkEvent, onError: (_) {});
    } catch (_) {}
  }

  void _onNetworkEvent(Map<String, dynamic> event) {
    if (_disposed) return;
    final kind = event['event'] as String? ?? '';
    if (kind == 'lost') {
      final lostId = (event['networkId'] as num?)?.toInt() ?? 0;
      // 新网络已先到达时，旧网络迟到的 onLost 不能算作“当前网络断开”。
      if (lostId == 0 || _lastNetworkId == 0 || lostId == _lastNetworkId) {
        _networkWasLost = true;
      }
      return;
    }
    if (kind != 'available' && kind != 'capabilities') return;
    final wifi = event['wifi'] == true;
    final networkId = (event['networkId'] as num?)?.toInt() ?? 0;
    final first = !_networkBaselineSet;
    final changed = _networkBaselineSet &&
        networkId != 0 &&
        _lastNetworkId != 0 &&
        networkId != _lastNetworkId;
    final restored = _networkWasLost || changed;
    _networkBaselineSet = true;
    if (networkId != 0) _lastNetworkId = networkId;
    _networkWasLost = false;
    // 首次回调只建立基线；移动数据下访问不到电脑局域网，不做无意义重试。
    if (first || pairing == null || pairingInvalid || !wifi || !restored) return;
    if (status == SyncStatus.connected) {
      _probeAfterNetworkChange();
      return;
    }
    // 离线/连接中：取消失败退避和旧连接尝试，立刻重连。
    reconnectNow();
  }

  /// WiFi 切换/恢复后探活：旧连接可能已随网络切换失效，2 秒无回包就立刻断开重连。
  void _probeAfterNetworkChange() {
    final channel = _channel;
    if (channel == null) return;
    final now = DateTime.now();
    _lastMessageAt = now;
    final seq = _messageSeq;
    _resumeProbeTimer?.cancel();
    try {
      channel.sink.add(jsonEncode({'type': 'ping', 't': now.millisecondsSinceEpoch}));
    } catch (_) {
      _dropConnection(
        'Wi-Fi 切换后旧连接已失效，正在重连',
        code: 'connection-lost',
        detail: 'Wi-Fi 切换 / 网络变化后旧连接失效',
        fromNetworkChange: true,
      );
      return;
    }
    _resumeProbeTimer = Timer(const Duration(seconds: 2), () {
      if (_disposed || _channel != channel || status != SyncStatus.connected) return;
      if (_messageSeq != seq) return;
      _dropConnection(
        'Wi-Fi 切换后旧连接已失效，正在重连',
        code: 'connection-lost',
        detail: 'Wi-Fi 切换 / 网络变化后旧连接 2 秒无响应',
        fromNetworkChange: true,
      );
    });
  }

  @visibleForTesting
  void debugHandleNetworkEvent(Map<String, dynamic> event) => _onNetworkEvent(event);

  Future<void> pair(PairingInfo info) async {
    pairing = info;
    _hostIndex = 0;
    _retry = 0;
    lastError = null;
    _lastBootId = '';
    serverRestarted = false;
    pairingInvalid = false;
    pairPending = true;
    await _prefs.setString(_kPairing, info.toJsonString());
    await _prefs.setBool(_kPairPending, true);
    await _prefs.remove(_kPairingInvalid);
    status = SyncStatus.connecting;
    notifyListeners();
    await _teardown();
    _connect();
  }

  Future<void> unpair() async {
    await _prefs.remove(_kPairing);
    await _prefs.remove(_kCache);
    await _prefs.remove(_kQueue);
    await _prefs.remove(_kConnEvents);
    await _prefs.remove(_kLastBootId);
    await _prefs.remove(_kDeviceSecret);
    await _prefs.remove(_kPairPending);
    await _prefs.remove(_kPairingInvalid);
    pairing = null;
    deviceSecret = '';
    pairPending = false;
    pairingInvalid = false;
    snapshot = null;
    queue.clear();
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    rev = 0;
    status = SyncStatus.unpaired;
    connEvents.clear();
    connectedAt = null;
    offlineSince = null;
    lastDisconnectedAt = null;
    lastDisconnectReason = null;
    lastDisconnectDetail = null;
    lastCloseCode = null;
    lastConnectedDetail = null;
    serverRestarted = false;
    serverRestartedAt = null;
    nextRetryAt = null;
    nextRetrySeconds = 0;
    _lastBootId = '';
    notifyListeners();
    await _teardown();
  }

  Future<void> _teardown() async {
    _reconnectTimer?.cancel();
    _pingTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _cancelCmdTimers();
    _connecting = false;
    final sub = _sub;
    _sub = null;
    final channel = _channel;
    _channel = null;
    await sub?.cancel();
    try {
      await channel?.sink.close();
    } catch (_) {}
  }

  void _connect() {
    if (_disposed) return;
    final info = pairing;
    if (info == null || _connecting) return;
    _reconnectTimer?.cancel();
    nextRetryAt = null;
    nextRetrySeconds = 0;
    _connecting = true;
    final host = info.hosts[_hostIndex % info.hosts.length];
    final query = <String, String>{
      'device': deviceId,
      'name': deviceName,
    };
    if (pairPending) {
      // 扫码/粘贴配对后的首次连接必须带 fresh 标记；服务端据此允许重新登记。
      query['token'] = info.token;
      query['fresh'] = '1';
    } else if (deviceSecret.isNotEmpty) {
      query['secret'] = deviceSecret;
    } else {
      // 旧版桌面端或尚未迁移出设备密钥时的兼容路径。
      query['token'] = info.token;
    }
    if (stableId.isNotEmpty) query['stable'] = stableId;
    final uri = Uri(
      scheme: 'ws',
      host: host,
      port: info.port,
      path: '/ws',
      queryParameters: query,
    );
    try {
      final channel = WebSocketChannel.connect(uri);
      _channel = channel;
      _sub = channel.stream.listen(
        (data) {
          if (_channel != channel) return;
          _lastMessageAt = DateTime.now();
          _messageSeq += 1;
          try {
            final decoded = jsonDecode(data.toString());
            if (decoded is Map) _handleMessage(Map<String, dynamic>.from(decoded));
          } catch (_) {}
        },
        onError: (Object error) {
          if (_channel == channel) _handleTransportError(error, host);
        },
        onDone: () {
          if (_channel != channel) return;
          int? closeCode;
          String? closeReason;
          try {
            closeCode = channel.closeCode;
            closeReason = channel.closeReason;
          } catch (_) {}
          _handleClosed(closeCode, closeReason);
        },
        cancelOnError: true,
      );
      channel.ready.timeout(_connectTimeout).then((_) {
        if (_disposed || _channel != channel) return;
        _onConnected();
      }).catchError((Object error) {
        if (_channel == channel) {
          final timeout = error is TimeoutException;
          try {
            channel.sink.close();
          } catch (_) {}
          if (timeout) {
            _onDisconnected('连接超时（$host）', code: 'connect-timeout', detail: '连接 $host 超时（5 秒无响应）');
          } else {
            final classified = _classifyTransportError(error);
            _onDisconnected('${classified.detail}（$host）', code: classified.code, detail: classified.detail);
          }
        }
      });
    } catch (error) {
      _onDisconnected('无法连接：$error', code: 'connect-failed', detail: '无法发起连接');
    }
  }

  void _onConnected() {
    final now = DateTime.now();
    final wasOfflineSince = offlineSince;
    final offlineFor = wasOfflineSince == null ? null : now.difference(wasOfflineSince);
    _pingTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _connecting = false;
    _retry = 0;
    _hostIndex = 0;
    lastError = null;
    _lastMessageAt = now;
    connectedAt = now;
    offlineSince = null;
    nextRetryAt = null;
    nextRetrySeconds = 0;
    _lastBackgroundAt = null;
    _resumeGraceUntil = DateTime.fromMillisecondsSinceEpoch(0);
    final detail = offlineFor == null
        ? '已连接电脑'
        : '离线 ${formatDurationZh(offlineFor)} 后恢复连接';
    lastConnectedDetail = detail;
    status = SyncStatus.connected;
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    _startPing();
    _flushQueue();
    _recordEvent(ConnEvent(at: now, kind: 'connected', detail: detail));
    notifyListeners();
  }

  _ClassifiedError _classifyTransportError(Object error) {
    final text = error.toString();
    final lower = text.toLowerCase();
    if (text.contains('401') || text.contains('403') || lower.contains('unauthorized') || lower.contains('forbidden')) {
      return const _ClassifiedError('auth-failed', '配对校验没通过，请在电脑端重新配对');
    }
    if (text.contains('404')) {
      return const _ClassifiedError('connect-refused', '电脑端手机同步没开启，或端口已经变化');
    }
    if (lower.contains('connection refused') || lower.contains('errno = 111')) {
      return const _ClassifiedError('connect-refused', '电脑拒绝连接（StevePet 没开或手机同步已关闭）');
    }
    if (lower.contains('network is unreachable') ||
        lower.contains('no route to host') ||
        lower.contains('host is unreachable') ||
        lower.contains('failed host lookup')) {
      return const _ClassifiedError('network-unreachable', '手机网络不可达（不在同一 Wi-Fi 或已断网）');
    }
    if (lower.contains('timed out') || lower.contains('timeout')) {
      return const _ClassifiedError('connect-timeout', '连接电脑超时（电脑休眠或防火墙拦截）');
    }
    return const _ClassifiedError('connect-failed', '连不上电脑（电脑可能关机或换了网络）');
  }

  void _handleTransportError(Object error, String host) {
    final classified = _classifyTransportError(error);
    _onDisconnected('${classified.detail}（$host）', code: classified.code, detail: classified.detail);
  }

  void _handleClosed(int? closeCode, String? closeReason) {
    final reasonText = (closeReason ?? '').toLowerCase();
    String code;
    String detail;
    if (closeCode == 4001) {
      if (reasonText.contains('device removed')) {
        code = 'device-removed';
        detail = '电脑端已把这台手机移除，需要重新扫码配对';
      } else if (reasonText.contains('token rotated')) {
        code = 'auth-failed';
        detail = '电脑端重新生成了配对码，需要重新扫码配对';
      } else {
        code = 'auth-failed';
        detail = '配对校验没通过，需要重新扫码配对';
      }
    } else if (closeCode == 1001) {
      if (reasonText.contains('server stopping')) {
        code = 'server-restart';
        detail = '电脑端退出了 StevePet 或关闭了手机同步';
      } else {
        code = 'closed';
        detail = '电脑端关闭了连接';
      }
    } else if (closeCode == 1000) {
      code = 'closed';
      detail = '电脑端关闭了连接';
    } else if (closeCode == null || closeCode == 1006) {
      code = 'connection-lost';
      detail = '连接异常中断（网络切换或电脑端掉线）';
    } else {
      code = 'closed';
      detail = '连接被关闭（关闭码 $closeCode）';
    }
    _onDisconnected(detail, code: code, detail: detail, closeCode: closeCode);
  }

  void _onDisconnected(
    String reason, {
    String? code,
    String? detail,
    int? closeCode,
    bool fromResumeProbe = false,
    bool forceBackground = false,
    bool fromNetworkChange = false,
  }) {
    if (_disposed) return;
    _pingTimer?.cancel();
    if (_channel == null && !_connecting && status == SyncStatus.offline) return;
    _cancelCmdTimers();
    _channel = null;
    _sub?.cancel();
    _sub = null;
    _connecting = false;
    _inFlight.clear();
    _cmdAttempts.clear();
    lastError = reason;
    final fatalAuth = closeCode == 4001 &&
        (code == 'device-removed' || code == 'auth-failed');
    if (fatalAuth) {
      pairingInvalid = true;
      status = SyncStatus.pairingInvalid;
      unawaited(_prefs.setBool(_kPairingInvalid, true));
    } else if (pairing != null) {
      status = SyncStatus.offline;
    }

    final now = DateTime.now();
    final wasOnline = offlineSince == null && (connectedAt != null || status == SyncStatus.offline);
    final bgAt = _lastBackgroundAt;
    final inBgWindow = bgAt != null && (_inBackground || now.isBefore(_resumeGraceUntil));
    final resolvedCode = code ?? 'connection-lost';
    var eventCode = resolvedCode;
    var eventDetail = detail ?? reason;
    var eventAt = now;
    final attributeToBackground = !fromNetworkChange && (forceBackground ||
        (inBgWindow && resolvedCode != 'manual' && resolvedCode != 'auth-failed' && resolvedCode != 'device-removed'));
    if (attributeToBackground) {
      eventCode = 'app-background';
      eventDetail = fromResumeProbe
          ? '锁屏/后台期间连接已失效（回前台探测 3 秒无响应）'
          : '锁屏/后台期间断开（${detail ?? reason}）';
      if (bgAt != null && bgAt.isBefore(now)) eventAt = bgAt;
    }

    if (wasOnline || offlineSince == null) {
      offlineSince ??= eventAt;
      if (eventAt.isBefore(offlineSince!)) offlineSince = eventAt;
      lastDisconnectedAt = eventAt;
      lastDisconnectReason = eventCode;
      lastDisconnectDetail = eventDetail;
      lastCloseCode = closeCode;
      final durationMs = connectedAt == null ? null : now.difference(connectedAt!).inMilliseconds;
      connectedAt = null;
      _recordEvent(ConnEvent(
        at: eventAt,
        kind: 'disconnected',
        reason: eventCode,
        detail: eventDetail,
        durationMs: durationMs,
        closeCode: closeCode,
      ));
      if (!_alerts.isClosed) {
        _alerts.add(DisconnectAlert(
          at: eventAt,
          code: eventCode,
          reasonLabel: connReasonLabel(eventCode),
          detail: eventDetail,
          wasConnected: durationMs != null,
          inBackground: attributeToBackground || _inBackground,
        ));
      }
    } else if (fromResumeProbe) {
      // 离线原因已在更早记录；这里只更新最后一次失败原因，保持时间线不刷屏。
      lastError = reason;
    } else {
      lastDisconnectReason ??= eventCode;
    }
    notifyListeners();
    if (pairingInvalid) {
      _reconnectTimer?.cancel();
      nextRetryAt = null;
      nextRetrySeconds = 0;
      return;
    }
    _scheduleReconnect();
  }

  /// 追加一条连接历史（裁剪到上限并持久化）。
  void _recordEvent(ConnEvent event) {
    connEvents.add(event);
    if (connEvents.length > kMaxConnEvents) {
      final trimmed = trimConnEvents(connEvents);
      connEvents
        ..clear()
        ..addAll(trimmed);
    }
    try {
      _prefs.setStringList(_kConnEvents, connEvents.map((e) => jsonEncode(e.toJson())).toList());
    } catch (_) {}
    notifyListeners();
  }

  /// 取消全部在途指令的超时重发计时器（断线/重连/销毁时）。
  void _cancelCmdTimers() {
    for (final timer in _cmdTimers.values) {
      timer.cancel();
    }
    _cmdTimers.clear();
  }

  /// 立即重连（诊断弹窗的“重新连接”）：不等退避计时器，丢掉疑似失效的旧连接重新握手。
  void reconnectNow() {
    if (_disposed || pairing == null || pairingInvalid) return;
    _reconnectTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _retry = 0;
    _hostIndex = 0;
    lastError = null;
    nextRetryAt = null;
    nextRetrySeconds = 0;
    final oldChannel = _channel;
    final oldSub = _sub;
    _channel = null;
    _sub = null;
    _pingTimer?.cancel();
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    oldSub?.cancel();
    try {
      oldChannel?.sink.close();
    } catch (_) {}
    _connecting = false;
    status = SyncStatus.connecting;
    notifyListeners();
    _connect();
  }

  /// 从排队里移除一条尚未生效的操作（已发出在途的也一并放弃等待）。
  void removePending(String id) {
    final before = queue.length;
    queue.removeWhere((item) => item.id == id);
    _cmdTimers.remove(id)?.cancel();
    _inFlight.remove(id);
    _cmdAttempts.remove(id);
    if (queue.length != before) {
      _persistQueue();
      notifyListeners();
    }
  }

  /// 清空整个排队列表。
  void clearPending() {
    if (queue.isEmpty) return;
    queue.clear();
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    _persistQueue();
    notifyListeners();
  }

  /// 主动丢弃疑似已死的连接（心跳超时/回前台探测失败），立刻清理并进入重连。
  void _dropConnection(
    String reason, {
    String? code,
    String? detail,
    int? closeCode,
    bool fromResumeProbe = false,
    bool forceBackground = false,
    bool fromNetworkChange = false,
  }) {
    if (_disposed) return;
    final channel = _channel;
    final sub = _sub;
    _channel = null;
    _sub = null;
    _pingTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    sub?.cancel();
    try {
      channel?.sink.close();
    } catch (_) {}
    _onDisconnected(reason, code: code, detail: detail, closeCode: closeCode, fromResumeProbe: fromResumeProbe, forceBackground: forceBackground, fromNetworkChange: fromNetworkChange);
  }

  void _scheduleReconnect() {
    if (_disposed || pairing == null || pairingInvalid) return;
    _reconnectTimer?.cancel();
    final delaySeconds = backoffDelaySeconds(_retry);
    _retry += 1;
    nextRetrySeconds = delaySeconds;
    nextRetryAt = DateTime.now().add(Duration(seconds: delaySeconds));
    // 连续失败 2 次以上：先发一次 UDP 广播找电脑（电脑 IP 变了也能找回新地址）。
    if (_retry >= 3 && !_discovering) {
      unawaited(_discoverHosts());
    }
    notifyListeners();
    _reconnectTimer = Timer(Duration(seconds: delaySeconds), () {
      nextRetryAt = null;
      _hostIndex = _hostIndex + 1;
      if (pairing != null && status != SyncStatus.connected) {
        status = SyncStatus.connecting;
        notifyListeners();
        _connect();
      }
    });
  }

  /// 局域网 UDP 广播重新发现电脑：拿到当前端口与候选地址后更新配对信息并立即重连。
  Future<void> _discoverHosts() async {
    if (_disposed || pairing == null || _discovering) return;
    _discovering = true;
    RawDatagramSocket? socket;
    try {
      socket = await RawDatagramSocket.bind(InternetAddress.anyIPv4, 0);
      socket.broadcastEnabled = true;
      final request = utf8.encode(kDiscoveryRequest);
      socket.send(request, InternetAddress('255.255.255.255'), kDiscoveryPort);
      final completer = Completer<Map<String, dynamic>?>();
      final sub = socket.listen((event) {
        if (event != RawSocketEvent.read) return;
        final datagram = socket?.receive();
        if (datagram == null || completer.isCompleted) return;
        try {
          final decoded = jsonDecode(utf8.decode(datagram.data));
          if (decoded is Map && decoded['app'] == 'steve-pet-sync') {
            completer.complete(Map<String, dynamic>.from(decoded));
          }
        } catch (_) {}
      }, onError: (_) {
        if (!completer.isCompleted) completer.complete(null);
      });
      final response = await completer.future.timeout(const Duration(seconds: 2), onTimeout: () => null);
      await sub.cancel();
      if (response == null || _disposed) return;
      final port = response['port'];
      final hostsRaw = response['hosts'];
      final hosts = <String>[];
      if (hostsRaw is List) {
        for (final item in hostsRaw) {
          if (item is String && item.trim().isNotEmpty) hosts.add(item.trim());
        }
      }
      final old = pairing;
      if (old == null || port is! int || hosts.isEmpty) return;
      if (old.port == port && old.hosts.join(',') == hosts.join(',')) return;
      pairing = PairingInfo(name: old.name, hosts: hosts, port: port, token: old.token);
      await _prefs.setString(_kPairing, pairing!.toJsonString());
      _hostIndex = 0;
      _retry = 0;
      lastError = null;
      notifyListeners();
      // 马上用新地址重连，不等退避计时器。
      if (status != SyncStatus.connected && !_connecting) {
        _reconnectTimer?.cancel();
        status = SyncStatus.connecting;
        notifyListeners();
        _connect();
      }
    } catch (_) {
      // UDP 广播不可用（部分路由器/系统限制）时静默忽略，继续按原 hosts 重试。
    } finally {
      try {
        socket?.close();
      } catch (_) {}
      _discovering = false;
    }
  }

  void _startPing() {
    _pingTimer?.cancel();
    _pingTimer = Timer.periodic(_pingInterval, (_) {
      final channel = _channel;
      if (channel == null) return;
      final silentFor = DateTime.now().difference(_lastMessageAt);
      if (silentFor > _silenceTimeout) {
        _dropConnection(
          '连接无响应（超过 45 秒没收到心跳），正在重连',
          code: 'heartbeat-timeout',
          detail: '45 秒没收到电脑端任何消息',
        );
        return;
      }
      try {
        channel.sink.add(jsonEncode({'type': 'ping', 't': DateTime.now().millisecondsSinceEpoch}));
      } catch (_) {}
    });
  }

  void _handleMessage(Map<String, dynamic> msg) {
    final type = msg['type'];
    if (type == 'welcome' || type == 'snapshot') {
      final incoming = msg['snapshot'];
      if (incoming is Map) {
        final snapshotData = Map<String, dynamic>.from(incoming);
        if (type == 'welcome') {
          unawaited(_handleWelcome(msg));
          _checkServerBootId(snapshotData);
        }
        // welcome 是电脑端当前权威状态：电脑重启后 rev 会从 0 重新计数，
        // 不能拿重启前的缓存 rev 把它丢掉，必须无条件采纳。
        _applySnapshot(snapshotData, authoritative: type == 'welcome');
      }
    } else if (type == 'cmdResult') {
      final id = msg['id'];
      if (id is String) {
        _cmdTimers.remove(id)?.cancel();
        _inFlight.remove(id);
        _cmdAttempts.remove(id);
        queue.removeWhere((item) => item.id == id);
        _persistQueue();
      }
      final ok = msg['ok'] == true;
      final message = msg['message'];
      if (message is String && message.isNotEmpty) _messages.add(message);
      if (!ok && message == null) _messages.add('操作没有成功');
      final incoming = msg['snapshot'];
      if (incoming is Map) {
        // 桌面端广播时会排除命令发送者，所以自己的操作结果只能从 cmdResult 里的快照刷新。
        _applySnapshot(Map<String, dynamic>.from(incoming));
      }
      notifyListeners();
    } else if (type == 'error') {
      final message = msg['message'];
      if (message is String) _messages.add('电脑端提示：$message');
    }
  }

  Future<void> _handleWelcome(Map<String, dynamic> msg) async {
    final returnedId = msg['deviceId'];
    if (returnedId is String &&
        RegExp(r'^[a-zA-Z0-9_-]{1,64}$').hasMatch(returnedId) &&
        returnedId != deviceId) {
      deviceId = returnedId;
      deviceName = '安卓手机-${deviceId.substring(0, 4).toUpperCase()}';
      await _prefs.setString(_kDeviceId, deviceId);
    }

    final secret = msg['deviceSecret'];
    if (secret is String && RegExp(r'^[a-f0-9]{64}$').hasMatch(secret)) {
      deviceSecret = secret;
      await _prefs.setString(_kDeviceSecret, secret);
    }

    if (pairPending) {
      pairPending = false;
      await _prefs.remove(_kPairPending);
    }
    if (pairingInvalid) {
      pairingInvalid = false;
      await _prefs.remove(_kPairingInvalid);
    }
  }

  /// 电脑端每次启动生成新的 serverBootId：变了说明离线期间电脑重启/退出过。
  void _checkServerBootId(Map<String, dynamic> data) {
    final bootId = (data['serverBootId'] as String? ?? '').trim();
    if (bootId.isEmpty) return;
    final previous = _lastBootId;
    if (previous.isNotEmpty && previous != bootId) {
      serverRestarted = true;
      serverRestartedAt = DateTime.now();
      final name = data['serverName'] as String? ?? pairing?.name ?? '电脑';
      _recordEvent(ConnEvent(
        at: DateTime.now(),
        kind: 'note',
        reason: 'server-restart',
        detail: '检测到电脑端「$name」重启过（电脑开机后重新打开了 StevePet）',
      ));
    }
    if (bootId != _lastBootId) {
      _lastBootId = bootId;
      try {
        _prefs.setString(_kLastBootId, bootId);
      } catch (_) {}
    }
  }

  Future<void> _applySnapshot(Map<String, dynamic> data, {bool authoritative = false}) async {
    final incomingRev = (data['rev'] as num?)?.toInt() ?? 0;
    if (!authoritative && snapshot != null && incomingRev < rev) return;
    rev = incomingRev;
    snapshot = data;
    status = SyncStatus.connected;
    lastSyncedAt = DateTime.now();
    notifyListeners();
    await _prefs.setString(_kCache, jsonEncode(data));
  }

  void _flushQueue() {
    if (_channel == null || status != SyncStatus.connected) return;
    for (final pending in List<PendingCommand>.from(queue)) {
      _sendPending(pending);
    }
  }

  /// 发出一条排队指令并起 5 秒超时计时：超时重发同 id（电脑端按 id 幂等去重），
  /// 发满 3 次仍没有回音就移出队列并提示失败。
  void _sendPending(PendingCommand pending) {
    final channel = _channel;
    if (channel == null || status != SyncStatus.connected) return;
    if (_inFlight.contains(pending.id)) return;
    _inFlight.add(pending.id);
    final attempt = (_cmdAttempts[pending.id] ?? 0) + 1;
    _cmdAttempts[pending.id] = attempt;
    try {
      channel.sink.add(jsonEncode({'type': 'cmd', 'id': pending.id, 'cmd': pending.cmd}));
    } catch (_) {
      _inFlight.remove(pending.id);
      _cmdAttempts.remove(pending.id);
      return;
    }
    _cmdTimers.remove(pending.id)?.cancel();
    _cmdTimers[pending.id] = Timer(_cmdTimeout, () {
      _cmdTimers.remove(pending.id);
      if (_disposed || _channel != channel || status != SyncStatus.connected) return;
      if (!queue.any((item) => item.id == pending.id)) return;
      _inFlight.remove(pending.id);
      if (attempt < _maxCmdAttempts) {
        _sendPending(pending);
        return;
      }
      queue.removeWhere((item) => item.id == pending.id);
      _cmdAttempts.remove(pending.id);
      _persistQueue();
      _messages.add('操作超时未送达：${describeCommand(pending.cmd)}');
      notifyListeners();
    });
  }

  Future<void> _persistQueue() async {
    await _prefs.setStringList(_kQueue, queue.map((item) => jsonEncode(item.toJson())).toList());
  }

  /// 发送命令：离线也能发，先入队，连上电脑后按顺序补发（同 id 幂等）。
  void sendCommand(Map<String, dynamic> cmd) {
    if (pairing == null) {
      _messages.add('还没配对电脑，先扫码配对');
      return;
    }
    final id = const Uuid().v4();
    queue.add(PendingCommand(id, cmd));
    _persistQueue();
    _flushQueue();
    notifyListeners();
  }

  /// 切到后台 / 锁屏：记下时间，后面断联时用来归因为「后台/锁屏期间断开」。
  void handleAppBackgrounded() {
    if (_disposed || pairing == null) return;
    if (_inBackground) return;
    _inBackground = true;
    _appBackgroundAt = DateTime.now();
    _lastBackgroundAt = _appBackgroundAt;
  }

  /// 手机解锁/回到前台：3 秒探活，失败立刻重连；并生成本次后台断联的提示。
  void handleAppResumed() {
    if (_disposed || pairing == null || pairingInvalid) return;
    final bgAt = _appBackgroundAt ?? _lastBackgroundAt;
    _appBackgroundAt = null;
    _inBackground = false;
    final now = DateTime.now();
    _resumeGraceUntil = now.add(const Duration(seconds: 4));

    if (status == SyncStatus.connected) {
      final channel = _channel;
      if (channel == null) {
        _dropConnection(
          '连接已失效，正在重连',
          code: 'app-background',
          detail: '回前台发现连接对象丢失',
          fromResumeProbe: true,
          forceBackground: bgAt != null,
        );
        _emitResumeNotice(bgAt);
        return;
      }
      final bgFor = bgAt == null ? Duration.zero : now.difference(bgAt);
      // 刚退后台不到 5 秒且 5 秒内还收到过消息：连接明显活着，不用探。
      if (bgFor < const Duration(seconds: 5) && now.difference(_lastMessageAt) < const Duration(seconds: 5)) {
        return;
      }
      _probeAfterResume(channel, bgAt, now);
      return;
    }

    // 不在线：不等退避计时器，立刻丢弃旧连接尝试并马上重连。
    _reconnectTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _retry = 0;
    _hostIndex = 0;
    nextRetryAt = null;
    nextRetrySeconds = 0;
    final oldChannel = _channel;
    final oldSub = _sub;
    _channel = null;
    _sub = null;
    _pingTimer?.cancel();
    _cancelCmdTimers();
    _inFlight.clear();
    _cmdAttempts.clear();
    oldSub?.cancel();
    try {
      oldChannel?.sink.close();
    } catch (_) {}
    _connecting = false;
    if (bgAt != null) {
      if (offlineSince == null) {
        offlineSince = bgAt;
      } else if (offlineSince!.isAfter(bgAt)) {
        offlineSince = bgAt;
      }
      if (lastDisconnectedAt == null || lastDisconnectedAt!.isAfter(bgAt)) {
        lastDisconnectedAt = bgAt;
      }
    }
    _emitResumeNotice(bgAt);
    status = SyncStatus.connecting;
    notifyListeners();
    _connect();
  }

  /// 回前台探活：发 ping，3 秒内没收到任何消息就判定这次连接已死，立即重连。
  void _probeAfterResume(WebSocketChannel channel, DateTime? bgAt, DateTime now) {
    _lastMessageAt = now;
    final seq = _messageSeq;
    _resumeProbeTimer?.cancel();
    try {
      channel.sink.add(jsonEncode({'type': 'ping', 't': now.millisecondsSinceEpoch}));
    } catch (_) {
      _dropConnection(
        '连接已失效，正在重连',
        code: 'app-background',
        detail: '回前台发送探测失败',
        fromResumeProbe: true,
        forceBackground: bgAt != null,
      );
      _emitResumeNotice(bgAt);
      return;
    }
    _resumeProbeTimer = Timer(_resumeProbeTimeout, () {
      if (_disposed || _channel != channel || status != SyncStatus.connected) return;
      if (_messageSeq != seq) return;
      _dropConnection(
        '回前台探测 3 秒无响应，正在重连',
        code: 'app-background',
        detail: '锁屏/后台期间连接已失效（回前台探测 3 秒无响应）',
        fromResumeProbe: true,
        forceBackground: bgAt != null,
      );
      _emitResumeNotice(bgAt);
    });
  }

  void _emitResumeNotice(DateTime? bgAt) {
    if (bgAt == null || offlineSince == null) return;
    if (_resumeNoticeForBackground == bgAt) return;
    _resumeNoticeForBackground = bgAt;
    final offlineFor = DateTime.now().difference(offlineSince!);
    final code = lastDisconnectReason ?? 'connection-lost';
    final tail = status == SyncStatus.connected ? '已重新连上' : '正在自动重连';
    final span = formatDurationZh(offlineFor);
    resumeNoticeText = span == '刚刚'
        ? '刚才断开了：${connReasonLabel(code)}，$tail'
        : '刚才断开了 $span：${connReasonLabel(code)}，$tail';
    resumeNoticeSeq += 1;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _reconnectTimer?.cancel();
    _pingTimer?.cancel();
    _resumeProbeTimer?.cancel();
    _cancelCmdTimers();
    _networkSub?.cancel();
    _sub?.cancel();
    try {
      _channel?.sink.close();
    } catch (_) {}
    _messages.close();
    _alerts.close();
    super.dispose();
  }
}