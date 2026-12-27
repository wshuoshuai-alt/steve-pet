// 断联可追溯：连接事件模型、原因文案和时间格式化（纯逻辑，方便单测）。
import 'dart:math' as math;

/// 一条连接历史事件：kind = connected / disconnected / note。
class ConnEvent {
  const ConnEvent({
    required this.at,
    required this.kind,
    this.reason,
    this.detail,
    this.durationMs,
    this.closeCode,
  });

  final DateTime at;
  final String kind;
  final String? reason;
  final String? detail;
  /// 断开前这次连接持续了多久（毫秒）；仅 disconnected 事件有。
  final int? durationMs;
  final int? closeCode;

  Map<String, dynamic> toJson() => {
        'at': at.millisecondsSinceEpoch,
        'kind': kind,
        if (reason != null) 'reason': reason,
        if (detail != null) 'detail': detail,
        if (durationMs != null) 'durationMs': durationMs,
        if (closeCode != null) 'closeCode': closeCode,
      };

  static ConnEvent? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final at = raw['at'];
    final kind = raw['kind'];
    if (at is! num || kind is! String) return null;
    return ConnEvent(
      at: DateTime.fromMillisecondsSinceEpoch(at.toInt()),
      kind: kind,
      reason: raw['reason'] is String ? raw['reason'] as String : null,
      detail: raw['detail'] is String ? raw['detail'] as String : null,
      durationMs: raw['durationMs'] is num ? (raw['durationMs'] as num).toInt() : null,
      closeCode: raw['closeCode'] is num ? (raw['closeCode'] as num).toInt() : null,
    );
  }
}

/// 断联瞬间推给前台的提醒（用来弹本地通知）。
class DisconnectAlert {
  const DisconnectAlert({
    required this.at,
    required this.code,
    required this.reasonLabel,
    required this.detail,
    required this.wasConnected,
    required this.inBackground,
  });

  final DateTime at;
  final String code;
  final String reasonLabel;
  final String detail;
  final bool wasConnected;
  final bool inBackground;
}

/// 把手机端断联原因码翻成人话。
String connReasonLabel(String? reason) {
  switch (reason) {
    case 'connected':
      return '已连接';
    case 'network-unreachable':
      return '手机网络不可达（可能不在同一 Wi-Fi 或已断网）';
    case 'connect-refused':
      return '电脑拒绝连接（StevePet 没开或手机同步已关闭）';
    case 'connect-timeout':
      return '连接超时（电脑休眠、防火墙拦截或不在同一网络）';
    case 'connect-failed':
      return '连不上电脑（电脑可能关机或换了网络）';
    case 'auth-failed':
      return '配对凭据失效（配对码已轮换或设备密钥无效）';
    case 'device-removed':
      return '这台手机已被电脑端解绑，需要重新扫码';
    case 'server-restart':
      return '电脑端退出了 StevePet 或重启了';
    case 'heartbeat-timeout':
      return '心跳超时（连接无响应）';
    case 'app-background':
      return '手机锁屏 / 切后台期间断开';
    case 'connection-lost':
      return '连接异常中断（网络切换或电脑掉线）';
    case 'manual':
      return '手动重连';
    case 'closed':
      return '电脑端关闭了连接';
    default:
      return (reason == null || reason.isEmpty) ? '未知原因' : reason;
  }
}

/// 时长口语化：刚刚 / 35 秒 / 3 分钟 / 1 小时 5 分钟 / 2 天。
String formatDurationZh(Duration d) {
  if (d.isNegative) return '刚刚';
  final seconds = d.inSeconds;
  if (seconds < 5) return '刚刚';
  if (seconds < 60) return '$seconds 秒';
  final minutes = d.inMinutes;
  if (minutes < 60) return '$minutes 分钟';
  final hours = d.inHours;
  if (hours < 24) {
    final rest = minutes % 60;
    return rest == 0 ? '$hours 小时' : '$hours 小时 $rest 分钟';
  }
  final days = d.inDays;
  final restHours = hours % 24;
  return restHours == 0 ? '$days 天' : '$days 天 $restHours 小时';
}

String _two(int v) => v.toString().padLeft(2, '0');

String formatClock(DateTime dt) => '${_two(dt.hour)}:${_two(dt.minute)}:${_two(dt.second)}';

String formatDateTime(DateTime dt, {DateTime? now}) {
  final ref = now ?? DateTime.now();
  final sameDay = ref.year == dt.year && ref.month == dt.month && ref.day == dt.day;
  if (sameDay) return '今天 ${formatClock(dt)}';
  final yesterday = ref.subtract(const Duration(days: 1));
  if (yesterday.year == dt.year && yesterday.month == dt.month && yesterday.day == dt.day) {
    return '昨天 ${formatClock(dt)}';
  }
  return '${dt.month}月${dt.day}日 ${formatClock(dt)}';
}

/// 时间线里一条事件的标题。
String connEventTitle(ConnEvent event) {
  switch (event.kind) {
    case 'connected':
      return '已连接电脑';
    case 'note':
      return '提示';
    case 'disconnected':
    default:
      return '断开：${connReasonLabel(event.reason)}';
  }
}

/// 时间线里一条事件的副标题（补充原因/持续时长）。
String connEventSubtitle(ConnEvent event) {
  final parts = <String>[];
  if (event.kind == 'connected' && event.detail != null && event.detail!.isNotEmpty) {
    parts.add(event.detail!);
  } else if (event.kind == 'disconnected') {
    if (event.detail != null && event.detail!.isNotEmpty) parts.add(event.detail!);
    if (event.durationMs != null && event.durationMs! > 0) {
      parts.add('断开前已连接 ${formatDurationZh(Duration(milliseconds: event.durationMs!))}');
    }
    if (event.closeCode != null) parts.add('关闭码 ${event.closeCode}');
  } else if (event.detail != null && event.detail!.isNotEmpty) {
    parts.add(event.detail!);
  }
  return parts.join(' · ');
}

/// 最多保留的历史条数（与桌面端 50 条对齐，手机端屏幕小保留 30 条）。
const int kMaxConnEvents = 30;

/// 从历史事件推导当前摘要（App 重开后恢复「上次断开原因」等展示）。
class ConnSummary {
  const ConnSummary({
    this.lastConnectedAt,
    this.lastDisconnectedAt,
    this.lastDisconnectReason,
    this.lastDisconnectDetail,
    this.lastConnectedDetail,
  });

  final DateTime? lastConnectedAt;
  final DateTime? lastDisconnectedAt;
  final String? lastDisconnectReason;
  final String? lastDisconnectDetail;
  final String? lastConnectedDetail;

  factory ConnSummary.fromEvents(List<ConnEvent> events) {
    DateTime? connectedAt;
    DateTime? disconnectedAt;
    String? reason;
    String? detail;
    String? connectedDetail;
    for (final event in events) {
      if (event.kind == 'connected') {
        connectedAt = event.at;
        connectedDetail = event.detail;
      } else if (event.kind == 'disconnected') {
        disconnectedAt = event.at;
        reason = event.reason;
        detail = event.detail;
      }
    }
    return ConnSummary(
      lastConnectedAt: connectedAt,
      lastDisconnectedAt: disconnectedAt,
      lastDisconnectReason: reason,
      lastDisconnectDetail: detail,
      lastConnectedDetail: connectedDetail,
    );
  }
}

/// 把事件列表裁剪到上限，返回被保留的部分（不修改入参）。
List<ConnEvent> trimConnEvents(List<ConnEvent> events) {
  if (events.length <= kMaxConnEvents) return List<ConnEvent>.from(events);
  return events.sublist(events.length - kMaxConnEvents);
}

/// 重连退避（秒）：前 4 次快速，之后最长 30 秒一次，避免耗电。
const List<int> kReconnectBackoffSeconds = [1, 2, 3, 5, 10, 20, 30];

int backoffDelaySeconds(int retryIndex) {
  final index = math.min(math.max(retryIndex, 0), kReconnectBackoffSeconds.length - 1);
  return kReconnectBackoffSeconds[index];
}