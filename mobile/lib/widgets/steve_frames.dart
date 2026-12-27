import 'dart:async';

import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../services/pet_mirror.dart';

/// 旧的帧动画兜底：WebView 3D 渲染器不可用（初始化失败/老机型）时继续用预渲 PNG 播放。
class SteveAnim extends StatefulWidget {
  const SteveAnim({super.key, required this.stateId, this.size = 150});

  final String stateId;
  final double size;

  @override
  State<SteveAnim> createState() => _SteveAnimState();
}

class _SteveAnimState extends State<SteveAnim> {
  Timer? _timer;
  int _frame = 0;

  List<String> get _frames {
    final catalog = Catalog.instance;
    final frames = catalog.frames[widget.stateId] ?? catalog.frames['idle'] ?? const <String>[];
    return frames;
  }

  @override
  void initState() {
    super.initState();
    _scheduleNext();
  }

  /// 按桌面端每状态的帧时长逐帧推进：loop 状态循环播放，单次动作（happy/notify/peek）播完停在最后一帧。
  void _scheduleNext() {
    _timer?.cancel();
    final frames = _frames;
    if (frames.length <= 1) return;
    final motion = _motionFor(widget.stateId);
    final ms = motion.frameDurationMs < 16 ? 16 : motion.frameDurationMs;
    _timer = Timer(Duration(milliseconds: ms), () {
      if (!mounted) return;
      final current = _frames;
      if (current.length <= 1) return;
      if (motion.loop) {
        setState(() => _frame = (_frame + 1) % current.length);
      } else if (_frame < current.length - 1) {
        setState(() => _frame += 1);
      } else {
        return;
      }
      _scheduleNext();
    });
  }

  MotionInfo _motionFor(String stateId) {
    final catalog = Catalog.instance;
    return catalog.motion[stateId] ?? catalog.motion['idle'] ?? const MotionInfo(frameDurationMs: 220, loop: true);
  }

  @override
  void didUpdateWidget(covariant SteveAnim oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.stateId != widget.stateId) {
      _frame = 0;
      _scheduleNext();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final frames = _frames;
    if (frames.isEmpty) {
      return SizedBox(width: widget.size, height: widget.size, child: const Center(child: Text('🧍', style: TextStyle(fontSize: 80))));
    }
    final asset = frames[_frame % frames.length];
    return Image.asset(
      asset,
      width: widget.size,
      height: widget.size,
      fit: BoxFit.contain,
      filterQuality: FilterQuality.none,
      gaplessPlayback: true,
      // 与启动预加载用同一解码宽度（ResizeImage 缓存键一致），换帧直接命中内存缓存。
      cacheWidth: kPetFrameDecodeWidth,
      errorBuilder: (_, __, ___) => SizedBox(width: widget.size, height: widget.size, child: const Center(child: Text('🧍', style: TextStyle(fontSize: 80)))),
    );
  }
}