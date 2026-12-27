import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../services/pet_mirror.dart';
import '../sync/sync_client.dart';
import '../theme.dart';
import 'steve_frames.dart';

/// 实时 3D 史蒂夫：在透明 WebView 里跑桌面端同一套 model3d（渲染手持物、副手、盔甲、办公只留头、全部动作），
/// 数据来自桌面同步快照（pet / equipment / office）。WebView 不可用时自动回落到旧帧动画。
class SteveRenderer extends StatefulWidget {
  const SteveRenderer({super.key, required this.client, this.size = 170});

  final SyncClient client;
  final double size;

  @override
  State<SteveRenderer> createState() => _SteveRendererState();
}

class _SteveRendererState extends State<SteveRenderer> {
  static const String _assetPath = 'assets/renderer/steve_renderer.html';

  WebViewController? _controller;
  bool _pageLoaded = false;
  bool _ready = false;
  bool _failed = false;
  String _lastScript = '';
  Color? _lastBackground;
  bool _pumpScheduled = false;

  @override
  void initState() {
    super.initState();
    widget.client.addListener(_onClientChanged);
  }

  void _createController(Color initialBackground) {
    try {
      final controller = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        // 直接用卡片底色当 WebView 背景：Hybrid Composition 下即使透明通道不生效，也和 InfoCard 浑然一体。
        ..setBackgroundColor(initialBackground)
        ..addJavaScriptChannel('SteveHost', onMessageReceived: _onHostMessage)
        ..setNavigationDelegate(NavigationDelegate(
          onPageFinished: (_) {
            _pageLoaded = true;
            _schedulePump(force: true);
          },
          onWebResourceError: (error) {
            // 只有主文档失败才回落：子资源错误（favicon 之类）不影响页面。
            if (error.isForMainFrame ?? true) _markFailed('load: ${error.description}');
          },
        ));
      _controller = controller;
      _lastBackground = initialBackground;
      unawaited(controller.loadFlutterAsset(_assetPath).catchError((Object error) {
        _markFailed('asset: $error');
      }));
    } catch (_) {
      // 非 Android 宿主（例如桌面调试/单测没有 WebView 实现）直接走帧动画兜底。
      _failed = true;
    }
  }

  void _markFailed(String reason) {
    if (!mounted || _failed) return;
    debugPrint('SteveRenderer fallback: $reason');
    setState(() => _failed = true);
  }

  void _onHostMessage(JavaScriptMessage message) {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final type = decoded['type'];
      if (type == 'ready') {
        if (mounted) setState(() => _ready = true);
        _schedulePump(force: true);
      } else if (type == 'error') {
        _markFailed('js: ${decoded['message'] ?? 'unknown'}');
      }
    } catch (_) {
      // 忽略格式不对的回调消息
    }
  }

  void _onClientChanged() {
    if (!mounted) return;
    // 主页还需要随快照重建（生存值/动作清单/模式开关），这里和父级同时触发即可。
    _schedulePump();
  }

  void _schedulePump({bool force = false}) {
    if (_pumpScheduled) return;
    _pumpScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _pumpScheduled = false;
      if (mounted) _pump(force: force);
    });
  }

  /// 把快照里的状态/装备/办公模式打包发给渲染器；内容没变就不重复调用。
  void _pump({bool force = false}) {
    final controller = _controller;
    if (controller == null || _failed || !_pageLoaded || !_ready) return;
    final pal = context.pal;
    final background = pal.paper;
    final payload = buildStevePayload(widget.client.snapshot, background);
    final script = 'window.SteveLive && window.SteveLive.apply(${jsonEncode(payload)});';
    if (!force && script == _lastScript && background == _lastBackground) return;
    _lastScript = script;
    if (background != _lastBackground) {
      _lastBackground = background;
      unawaited(controller.setBackgroundColor(background).catchError((_) {}));
    }
    unawaited(controller.runJavaScript(script).catchError((Object error) {
      _markFailed('apply: $error');
    }));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller == null && !_failed) _createController(context.pal.paper);
    _schedulePump();
  }

  @override
  void dispose() {
    widget.client.removeListener(_onClientChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = widget.client.snapshot;
    final petLive = (snapshot?['pet'] as Map?)?.cast<String, dynamic>();
    final fallbackState = mirrorPetState(petLive?['stateId'] as String?);
    final controller = _controller;
    if (_failed || controller == null) {
      return SteveAnim(stateId: fallbackState, size: widget.size);
    }
    // 页面/渲染器就绪前先用帧动画占位，就绪后切到实时 3D（此时 WebView 底色已设为卡片纸色）。
    if (!_ready) {
      return SteveAnim(stateId: fallbackState, size: widget.size);
    }
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: WebViewWidget(controller: controller),
    );
  }
}

/// 快照 → 渲染器 payload（纯函数，方便单测）。
Map<String, dynamic> buildStevePayload(Map<String, dynamic>? snapshot, Color background) {
  final pet = (snapshot?['pet'] as Map?)?.cast<String, dynamic>();
  final equipment = (snapshot?['equipment'] as Map?)?.cast<String, dynamic>();
  final office = (snapshot?['office'] as Map?)?.cast<String, dynamic>();

  String? stackId(Object? raw) {
    if (raw is Map) {
      final id = raw['id'];
      if (id is String && id.isNotEmpty) return id;
    }
    return null;
  }

  final armorRaw = equipment?['armor'];
  final armor = <Map<String, dynamic>?>[];
  for (var i = 0; i < 4; i++) {
    final entry = armorRaw is List && i < armorRaw.length ? stackId(armorRaw[i]) : null;
    armor.add(entry == null ? null : {'id': entry});
  }

  final stateId = mirrorPetState(pet?['stateId'] as String?);
  final duration = (pet?['durationMs'] as num?)?.toInt() ?? 0;
  final itemId = pet?['itemId'] as String?;
  return {
    'state': {
      'id': stateId,
      if (duration > 0) 'durationMs': duration,
      if (itemId != null && itemId.isNotEmpty) 'itemId': itemId,
      'updatedAt': (pet?['updatedAt'] as num?)?.toInt() ?? 0,
    },
    'equipment': {
      'mainHand': stackId(equipment?['mainHand']),
      'offhand': stackId(equipment?['offhand']),
      'armor': armor,
    },
    'office': office?['active'] == true || office?['mode'] == 'office',
    'background': '#${background.toARGB32().toRadixString(16).padLeft(8, '0').substring(2)}',
  };
}