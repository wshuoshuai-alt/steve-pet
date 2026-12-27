import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'data/catalog.dart';
import 'pages/pair_page.dart';
import 'pages/shell.dart';
import 'services/alerts.dart';
import 'services/keep_alive.dart';
import 'services/native_bridge.dart';
import 'services/pet_mirror.dart';
import 'sync/connection_log.dart';
import 'sync/sync_client.dart';
import 'theme.dart';

/// 断联本地通知的固定 id（7000 段，避开提醒类 1000–6000+）。
const int kDisconnectNotificationId = 7001;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Catalog.load();
  final client = SyncClient();
  await client.init();
  final prefs = await SharedPreferences.getInstance();
  final seenAlerts = (prefs.getStringList('sync.seenAlerts') ?? const <String>[]).toSet();
  runApp(StevePetApp(client: client, prefs: prefs, initialSeenAlerts: seenAlerts));
}

class StevePetApp extends StatefulWidget {
  const StevePetApp({
    super.key,
    required this.client,
    required this.prefs,
    required this.initialSeenAlerts,
  });

  final SyncClient client;
  final SharedPreferences prefs;
  final Set<String> initialSeenAlerts;

  @override
  State<StevePetApp> createState() => _StevePetAppState();
}

class _StevePetAppState extends State<StevePetApp> with WidgetsBindingObserver {
  final _messengerKey = GlobalKey<ScaffoldMessengerState>();
  final _notificationGranted = ValueNotifier<bool?>(null);
  final Set<String> _seenAlertKeys = {};
  StreamSubscription<String>? _messageSub;
  StreamSubscription<DisconnectAlert>? _alertSub;
  Timer? _effectsTimer;
  bool _precacheStarted = false;
  bool _effectsRunning = false;
  bool _effectsAgain = false;
  bool _wasConnected = false;
  bool _disconnectNotified = false;
  int _lastResumeSeq = 0;
  bool _keepAliveSynced = false;
  bool _keepAliveRunning = false;
  String _lastWidgetSignature = '';
  String _lastWidgetFrameAsset = '';

  @override
  void initState() {
    super.initState();
    _seenAlertKeys.addAll(widget.initialSeenAlerts);
    WidgetsBinding.instance.addObserver(this);
    _messageSub = widget.client.messages.listen((text) {
      final messenger = _messengerKey.currentState;
      if (messenger == null) return;
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(text), duration: const Duration(milliseconds: 1800)));
    });
    // 断联提醒：弹本地通知；前台时同时用 SnackBar 说清断开原因。
    _alertSub = widget.client.alerts.listen(_onDisconnectAlert);
    widget.client.addListener(_onClientChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _precachePetFrames();
      // 通知权限不再等配对后才申请：首次打开 App 就弹系统授权框；之后可在陪伴页重新申请/进系统设置。
      unawaited(_ensureNotificationPermission(autoRequest: true));
      _onClientChanged();
      unawaited(_syncKeepAlive());
    });
  }

  /// 根据「后台保活开关 + 是否已配对」同步原生前台服务（息屏/切后台保持连接）。
  Future<void> _syncKeepAlive({bool force = false}) async {
    final shouldRun = widget.client.hasPairing && isKeepAliveEnabled(widget.prefs);
    if (!force && _keepAliveSynced && shouldRun == _keepAliveRunning) return;
    _keepAliveSynced = true;
    _keepAliveRunning = shouldRun;
    await NativeBridge.instance.setKeepAlive(shouldRun);
  }

  /// 启动预加载：68 张宠物动作帧按 384px 解码进 Flutter 图片缓存，切动作/换帧不卡顿。
  void _precachePetFrames() {
    if (_precacheStarted || !mounted) return;
    _precacheStarted = true;
    final paths = Catalog.instance.frames.values.expand((list) => list).toSet();
    for (final path in paths) {
      precacheImage(
        ResizeImage(AssetImage(path), width: kPetFrameDecodeWidth),
        context,
        onError: (_, _) {},
      );
    }
  }

  Future<void> _ensureNotificationPermission({bool autoRequest = false}) async {
    var granted = await NativeBridge.instance.getNotificationPermissionStatus();
    if (!granted && autoRequest && !(widget.prefs.getBool('notif.prompted') ?? false)) {
      await widget.prefs.setBool('notif.prompted', true);
      granted = await NativeBridge.instance.requestNotificationPermission();
    }
    if (mounted) _notificationGranted.value = granted;
  }

  void _onDisconnectAlert(DisconnectAlert alert) {
    _disconnectNotified = true;
    final requiresRepair = widget.client.pairingInvalid;
    final body = requiresRepair
        ? '${alert.reasonLabel}。配对已失效，请重新扫码配对；排队操作不会被清空。'
        : '${alert.reasonLabel}。正在自动重连；点开 App 可查看断联记录。';
    unawaited(NativeBridge.instance.showNotification(
      id: kDisconnectNotificationId,
      title: requiresRepair ? '需要重新配对电脑' : '和电脑断开了',
      body: body,
    ));
    if (!alert.inBackground && mounted) {
      final messenger = _messengerKey.currentState;
      messenger
        ?..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(
          content: Text(requiresRepair
              ? '与电脑断开了：${alert.reasonLabel}，请重新扫码配对'
              : '与电脑断开了：${alert.reasonLabel}，正在自动重连'),
          duration: const Duration(seconds: 4),
        ));
    }
  }

  void _showResumeNotice() {
    final client = widget.client;
    if (client.resumeNoticeSeq == _lastResumeSeq) return;
    _lastResumeSeq = client.resumeNoticeSeq;
    final text = client.resumeNoticeText;
    if (text == null || text.isEmpty) return;
    final messenger = _messengerKey.currentState;
    messenger
      ?..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text), duration: const Duration(seconds: 5)));
  }

  void _onClientChanged() {
    if (!mounted) return;
    _showResumeNotice();
    // 配对成功 / 重新配对 / 解除配对时同步后台保活服务。
    final shouldKeepAlive = widget.client.hasPairing && isKeepAliveEnabled(widget.prefs);
    if (!_keepAliveSynced || shouldKeepAlive != _keepAliveRunning) {
      _keepAliveSynced = true;
      _keepAliveRunning = shouldKeepAlive;
      unawaited(NativeBridge.instance.setKeepAlive(shouldKeepAlive));
    }
    final connected = widget.client.status == SyncStatus.connected;
    if (connected) {
      if (!_wasConnected && _disconnectNotified) {
        _disconnectNotified = false;
        unawaited(NativeBridge.instance.cancelNotification(kDisconnectNotificationId));
      }
      _wasConnected = true;
    } else {
      _wasConnected = false;
    }
    // 快照可能连着来好几条（cmdResult 自带快照 + 广播），合并 250ms 再统一推给原生。
    _effectsTimer?.cancel();
    _effectsTimer = Timer(const Duration(milliseconds: 250), () {
      if (mounted) unawaited(_pushNativeEffects());
    });
  }

  Future<void> _pushNativeEffects() async {
    // 同一时间只跑一轮；期间来了新快照就记一笔，跑完再补一轮，避免重复处理同一批提醒。
    if (_effectsRunning) {
      _effectsAgain = true;
      return;
    }
    _effectsRunning = true;
    try {
      await _doPushNativeEffects();
    } finally {
      _effectsRunning = false;
      if (_effectsAgain) {
        _effectsAgain = false;
        if (mounted) unawaited(_pushNativeEffects());
      }
    }
  }

  /// 把最新快照推给安卓原生：本地通知排期 + 电脑端即时提醒 + 桌面小组件。
  Future<void> _doPushNativeEffects() async {
    final snapshot = widget.client.snapshot;
    if (snapshot == null) return;
    final now = DateTime.now();

    final items = buildNotificationSchedule(snapshot, now);
    await NativeBridge.instance.scheduleNotifications(items);
    // 已交给 AlarmManager 排期的卡片记为已处理：到点后快照里卡片变“已到期”时不再重复弹一条。
    final scheduledKeys = <String>{};
    for (final item in items) {
      final key = item['key'];
      if (key is String && key.isNotEmpty) scheduledKeys.add(key);
    }

    final alerts = buildImmediateAlerts(snapshot, now, seenKeys: _seenAlertKeys);
    final remembered = <String>{...scheduledKeys, ...collectExpiredAlertKeys(snapshot, now)};
    for (final alert in alerts) {
      remembered.add(alert.key);
      await NativeBridge.instance.showNotification(id: alert.id, title: alert.title, body: alert.body);
    }
    await _rememberAlertKeys(remembered);

    final profile = (snapshot['profile'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    final survival = (snapshot['survival'] as Map?)?.cast<String, dynamic>();
    final petLive = (snapshot['pet'] as Map?)?.cast<String, dynamic>();
    final stateId = mirrorPetState(petLive?['stateId'] as String?);
    final name = (profile['displayName'] as String? ?? '史蒂夫').trim();
    final hunger = ((survival?['hunger'] as num?)?.toDouble() ?? 0).round().clamp(0, 20);
    final maxHunger = 20;
    final stateLabel = petStateLabel(stateId);
    final signature = '$name|$stateLabel|$hunger|$maxHunger';
    if (signature == _lastWidgetSignature) return;
    _lastWidgetSignature = signature;

    Uint8List? frameBytes;
    final asset = petFrameAsset(stateId);
    if (asset != _lastWidgetFrameAsset) {
      try {
        final data = await rootBundle.load(asset);
        frameBytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
        _lastWidgetFrameAsset = asset;
      } catch (_) {}
    }
    await NativeBridge.instance.updateWidget(
      name: name.isEmpty ? '史蒂夫' : name,
      stateLabel: stateLabel,
      hunger: hunger,
      maxHunger: maxHunger,
      frame: frameBytes,
    );
  }

  Future<void> _rememberAlertKeys(Iterable<String> keys) async {
    var changed = false;
    for (final key in keys) {
      if (key.isNotEmpty && _seenAlertKeys.add(key)) changed = true;
    }
    if (!changed) return;
    if (_seenAlertKeys.length > 300) {
      final keep = _seenAlertKeys.skip(_seenAlertKeys.length - 300).toList();
      _seenAlertKeys
        ..clear()
        ..addAll(keep);
    }
    await widget.prefs.setStringList('sync.seenAlerts', _seenAlertKeys.toList());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // 锁屏/后台会让局域网连接悄悄断掉：记下后台开始时间，回到前台立刻 3 秒探活并按需重连。
    if (state == AppLifecycleState.resumed) {
      widget.client.handleAppResumed();
      _showResumeNotice();
      unawaited(_ensureNotificationPermission());
      unawaited(_pushNativeEffects());
      // 回到前台时按开关重新确认一次保活服务（若被系统回收则拉起；用户关掉开关则停掉）。
      unawaited(_syncKeepAlive(force: true));
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      widget.client.handleAppBackgrounded();
    }
  }

  @override
  void dispose() {
    _effectsTimer?.cancel();
    _notificationGranted.dispose();
    widget.client.removeListener(_onClientChanged);
    WidgetsBinding.instance.removeObserver(this);
    _messageSub?.cancel();
    _alertSub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '史蒂夫的小屋',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(Brightness.light),
      darkTheme: buildAppTheme(Brightness.dark),
      // 深色模式跟随系统深浅色自动切换。
      themeMode: ThemeMode.system,
      scaffoldMessengerKey: _messengerKey,
      home: PopScope(
        // 根页面按返回键时退到后台，而不是 finish 掉 Activity 导致连接和保活服务被销毁。
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) unawaited(NativeBridge.instance.moveTaskToBack());
        },
        child: ListenableBuilder(
          listenable: widget.client,
          builder: (context, _) {
            final client = widget.client;
            if (!client.hasPairing) return PairPage(client: client);
            return Shell(client: client, notificationGranted: _notificationGranted, prefs: widget.prefs);
          },
        ),
      ),
    );
  }
}