// 原生桥：本地通知（AlarmManager）与安卓桌面小组件（AppWidget）。
// 没有用第三方插件：Android 端 MainActivity 里注册了同名的 MethodChannel 'stevepet/native'。
import 'package:flutter/services.dart';

class NativeBridge {
  NativeBridge._();

  static final NativeBridge instance = NativeBridge._();
  static const MethodChannel _channel = MethodChannel('stevepet/native');
  static const EventChannel _networkChannel = EventChannel('stevepet/network');

  /// 安卓 13+ 申请通知权限：返回最终是否已允许（非安卓/单测环境返回 false）。
  Future<bool> requestNotificationPermission() async {
    try {
      return await _channel.invokeMethod<bool>('requestNotificationPermission') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 查询系统当前是否允许本应用发通知（含用户在系统设置里关闭总开关的情况）。
  Future<bool> getNotificationPermissionStatus() async {
    try {
      return await _channel.invokeMethod<bool>('getNotificationPermissionStatus') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 打开系统里本应用的通知设置页（权限被永久拒绝时让用户手动开启）。
  Future<void> openNotificationSettings() async {
    try {
      await _channel.invokeMethod<void>('openNotificationSettings');
    } catch (_) {}
  }

  /// 返回 Android ANDROID_ID，用于重装/清数据后合并同一物理设备；不支持或失败时返回 null。
  Future<String?> getStableDeviceId() async {
    try {
      final value = await _channel.invokeMethod<String>('getStableDeviceId');
      final trimmed = value?.trim() ?? '';
      return trimmed.isEmpty ? null : trimmed;
    } catch (_) {
      return null;
    }
  }

  /// 立即弹一条本地通知（电脑端同步过来的提醒/提醒卡）。
  Future<void> showNotification({required int id, required String title, required String body}) async {
    try {
      await _channel.invokeMethod<void>('showNotification', {'id': id, 'title': title, 'body': body});
    } catch (_) {}
  }

  /// 撤掉指定 id 的本地通知（例如重新连上电脑后撤掉“断联”通知）。
  Future<void> cancelNotification(int id) async {
    try {
      await _channel.invokeMethod<void>('cancelNotification', {'id': id});
    } catch (_) {}
  }

  /// 用系统浏览器打开 http/https 链接（快捷网页在手机上打开）；返回是否成功。
  Future<bool> openUrl(String url) async {
    try {
      return await _channel.invokeMethod<bool>('openUrl', {'url': url}) ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 用最新的待触发事项整体替换原生闹钟表：items = [{id:int, title, body, at: epochMs}]。
  Future<void> scheduleNotifications(List<Map<String, dynamic>> items) async {
    try {
      await _channel.invokeMethod<void>('scheduleNotifications', {'items': items});
    } catch (_) {}
  }

  /// 开启/关闭后台保活前台服务（息屏、切后台保持连接）；返回原生调用是否成功。
  Future<bool> setKeepAlive(bool enabled) async {
    try {
      return await _channel.invokeMethod<bool>('setKeepAlive', {'enabled': enabled}) ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 系统是否已允许本应用忽略电池优化（无限制耗电）。
  Future<bool> isIgnoringBatteryOptimizations() async {
    try {
      return await _channel.invokeMethod<bool>('isIgnoringBatteryOptimizations') ?? true;
    } catch (_) {
      return true;
    }
  }

  /// 打开系统电池设置页（由用户手动选择是否允许后台耗电/无限制耗电）。
  Future<void> openBatterySettings() async {
    try {
      await _channel.invokeMethod<void>('openBatterySettings');
    } catch (_) {}
  }

  /// 根页面按系统返回键时把任务退到后台（与 Home 键一致，不销毁 Flutter 引擎和连接）。
  Future<void> moveTaskToBack() async {
    try {
      await _channel.invokeMethod<bool>('moveTaskToBack');
    } catch (_) {}
  }

  /// 打开系统里本应用的详情设置页（部分手机需在这里允许自启动/后台运行）。
  Future<void> openAppSettings() async {
    try {
      await _channel.invokeMethod<void>('openAppSettings');
    } catch (_) {}
  }

  /// 系统网络变化事件流：{event: available/lost/capabilities, wifi: bool, networkId: int}。
  Stream<Map<String, dynamic>> get networkChanges {
    return _networkChannel.receiveBroadcastStream().map((event) {
      if (event is Map) return Map<String, dynamic>.from(event);
      return <String, dynamic>{};
    });
  }

  /// 刷新桌面小组件：名字、状态、饥饿值，以及当前动作的首帧 PNG（可选，只在换帧时传）。
  Future<void> updateWidget({
    required String name,
    required String stateLabel,
    required int hunger,
    required int maxHunger,
    Uint8List? frame,
  }) async {
    try {
      await _channel.invokeMethod<void>('updateWidget', {
        'name': name,
        'stateLabel': stateLabel,
        'hunger': hunger,
        'maxHunger': maxHunger,
        'frame': ?frame,
      });
    } catch (_) {}
  }
}