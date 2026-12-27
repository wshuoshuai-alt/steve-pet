import 'package:shared_preferences/shared_preferences.dart';

/// 后台保活开关的持久化键：默认开启（用户可在「陪伴 → 后台保活」关闭以省电）。
const String kKeepAlivePref = 'sync.keepAlive';

bool isKeepAliveEnabled(SharedPreferences prefs) => prefs.getBool(kKeepAlivePref) ?? true;

Future<void> setKeepAliveEnabled(SharedPreferences prefs, bool enabled) async {
  await prefs.setBool(kKeepAlivePref, enabled);
}