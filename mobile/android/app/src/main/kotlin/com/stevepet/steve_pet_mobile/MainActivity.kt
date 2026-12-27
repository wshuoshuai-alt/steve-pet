package com.stevepet.steve_pet_mobile

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var notificationPermissionResult: MethodChannel.Result? = null
    private var networkSink: EventChannel.EventSink? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "stevepet/native").setMethodCallHandler { call, result ->
            when (call.method) {
                "requestNotificationPermission" -> {
                    if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermission()) {
                        if (notificationPermissionResult != null) {
                            result.success(false)
                        } else {
                            notificationPermissionResult = result
                            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
                        }
                    } else {
                        result.success(notificationsEnabled())
                    }
                }
                "getNotificationPermissionStatus" -> result.success(notificationsEnabled())
                "getStableDeviceId" -> {
                    val androidId = Settings.Secure.getString(
                        contentResolver,
                        Settings.Secure.ANDROID_ID
                    )
                    result.success(androidId?.takeIf { it.isNotBlank() })
                }
                "openNotificationSettings" -> {
                    openNotificationSettings()
                    result.success(null)
                }
                "showNotification" -> {
                    val id = call.argument<Int>("id") ?: 0
                    val title = call.argument<String>("title") ?: "史蒂夫的小屋"
                    val body = call.argument<String>("body") ?: ""
                    NotificationScheduler.show(applicationContext, id, title, body)
                    result.success(null)
                }
                "cancelNotification" -> {
                    val id = call.argument<Int>("id") ?: 0
                    NotificationScheduler.cancel(applicationContext, id)
                    result.success(null)
                }
                "openUrl" -> {
                    val url = call.argument<String>("url")?.trim() ?: ""
                    result.success(openExternalUrl(url))
                }
                "scheduleNotifications" -> {
                    val rawItems = call.argument<List<*>>("items") ?: emptyList<Any>()
                    val items = rawItems.mapNotNull { it as? Map<*, *> }
                    NotificationScheduler.schedule(applicationContext, items)
                    result.success(null)
                }
                "updateWidget" -> {
                    val name = call.argument<String>("name") ?: "史蒂夫"
                    val stateLabel = call.argument<String>("stateLabel") ?: "待机"
                    val hunger = call.argument<Int>("hunger") ?: 0
                    val maxHunger = call.argument<Int>("maxHunger") ?: 20
                    val frame = call.argument<ByteArray>("frame")
                    SteveWidgetProvider.updateAll(applicationContext, name, stateLabel, hunger, maxHunger, frame)
                    result.success(null)
                }
                "setKeepAlive" -> {
                    val enabled = call.argument<Boolean>("enabled") ?: false
                    val ok = try {
                        if (enabled) {
                            KeepAliveService.start(applicationContext)
                        } else {
                            KeepAliveService.stop(applicationContext)
                        }
                        true
                    } catch (_: Exception) {
                        false
                    }
                    result.success(ok)
                }
                "isIgnoringBatteryOptimizations" -> result.success(isIgnoringBatteryOptimizations())
                "openBatterySettings" -> {
                    openBatterySettings()
                    result.success(null)
                }
                "openAppSettings" -> {
                    openAppSettings()
                    result.success(null)
                }
                "moveTaskToBack" -> result.success(moveTaskToBack(true))
                else -> result.notImplemented()
            }
        }
        // 网络变化事件流：WiFi 切回/换网时通知 Flutter 立即重连。
        EventChannel(flutterEngine.dartExecutor.binaryMessenger, "stevepet/network").setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                networkSink = events
                startNetworkWatch()
            }

            override fun onCancel(arguments: Any?) {
                networkSink = null
                stopNetworkWatch()
            }
        })
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 1001) {
            val granted = notificationsEnabled()
            notificationPermissionResult?.success(granted)
            notificationPermissionResult = null
        }
    }

    override fun onDestroy() {
        stopNetworkWatch()
        // 划掉任务/退出 App 时 Flutter 引擎销毁，保活服务已无意义，一并停掉避免留下空通知。
        if (!isChangingConfigurations) KeepAliveService.stop(applicationContext)
        super.onDestroy()
    }

    private fun hasNotificationPermission(): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /// 用系统浏览器打开 http/https 链接（手机端「快捷网页」入口）。
    private fun openExternalUrl(raw: String): Boolean {
        if (raw.isEmpty()) return false
        return try {
            val uri = Uri.parse(raw)
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return false
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /// 运行时权限 + 系统通知总开关都要允许，才算真的能弹通知。
    private fun notificationsEnabled(): Boolean {
        if (!hasNotificationPermission()) return false
        if (Build.VERSION.SDK_INT < 24) return true
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        return manager.areNotificationsEnabled()
    }

    private fun openNotificationSettings() {
        val intent = if (Build.VERSION.SDK_INT >= 26) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                putExtra("android.provider.extra.APP_PACKAGE", packageName)
            }
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        }
        startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        if (Build.VERSION.SDK_INT < 23) return true
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        return power.isIgnoringBatteryOptimizations(packageName)
    }

    /// 打开系统电池设置（电池优化列表）；不支持时退回到本应用详情页。
    private fun openBatterySettings() {
        val candidates = listOf(
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:$packageName")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                return
            } catch (_: Exception) {
            }
        }
    }

    private fun openAppSettings() {
        try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:$packageName")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
        } catch (_: Exception) {
        }
    }

    private fun startNetworkWatch() {
        if (networkCallback != null || Build.VERSION.SDK_INT < 24) return
        val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val caps = manager.getNetworkCapabilities(network)
                sendNetworkEvent(mapOf(
                    "event" to "available",
                    "wifi" to isLanTransport(caps),
                    "networkId" to network.hashCode()
                ))
            }

            override fun onLost(network: Network) {
                sendNetworkEvent(mapOf(
                    "event" to "lost",
                    "networkId" to network.hashCode()
                ))
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                sendNetworkEvent(mapOf(
                    "event" to "capabilities",
                    "wifi" to isLanTransport(caps),
                    "networkId" to network.hashCode()
                ))
            }

            override fun onUnavailable() {
                sendNetworkEvent(mapOf("event" to "lost", "networkId" to 0))
            }
        }
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                manager.registerDefaultNetworkCallback(callback, mainHandler)
            } else {
                manager.registerDefaultNetworkCallback(callback)
            }
            networkCallback = callback
        } catch (_: Exception) {
        }
    }

    private fun stopNetworkWatch() {
        val callback = networkCallback ?: return
        networkCallback = null
        try {
            val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            manager.unregisterNetworkCallback(callback)
        } catch (_: Exception) {
        }
    }

    private fun isLanTransport(caps: NetworkCapabilities?): Boolean {
        if (caps == null) return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    private fun sendNetworkEvent(event: Map<String, Any>) {
        mainHandler.post {
            try {
                networkSink?.success(event)
            } catch (_: Exception) {
            }
        }
    }
}