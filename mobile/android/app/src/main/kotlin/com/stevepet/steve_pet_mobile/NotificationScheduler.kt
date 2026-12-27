package com.stevepet.steve_pet_mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build

/**
 * 手机本地通知排期：闹钟 / 倒计时 / 提醒 / 提醒卡到期。
 * Flutter 端每次收到新快照都会整体替换一份排期表（最多 48 条），这里用 AlarmManager 精确到点触发。
 */
object NotificationScheduler {
    const val CHANNEL_ID = "stevepet_reminders"
    private const val PREFS = "stevepet_native"
    private const val KEY_IDS = "scheduled_notification_ids"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(CHANNEL_ID, "陪伴提醒", NotificationManager.IMPORTANCE_HIGH)
                channel.description = "闹钟、倒计时、提醒与提醒卡到点通知"
                manager.createNotificationChannel(channel)
            }
        }
    }

    fun prefs(context: Context): SharedPreferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Suppress("UNCHECKED_CAST")
    fun schedule(context: Context, items: List<Map<*, *>>) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val prefs = prefs(context)
        val oldIds = prefs.getStringSet(KEY_IDS, emptySet()) ?: emptySet()
        for (id in oldIds) {
            try {
                alarmManager.cancel(pendingIntent(context, id.toInt(), null))
            } catch (_: Exception) {
            }
        }
        val newIds = mutableSetOf<String>()
        for (raw in items) {
            val id = (raw["id"] as? Number)?.toInt() ?: continue
            val at = (raw["at"] as? Number)?.toLong() ?: continue
            val title = raw["title"] as? String ?: "史蒂夫的小屋"
            val body = raw["body"] as? String ?: ""
            if (at <= System.currentTimeMillis()) continue
            val intent = Intent(context, ReminderReceiver::class.java).apply {
                action = ReminderReceiver.ACTION_FIRE
                putExtra(ReminderReceiver.EXTRA_ID, id)
                putExtra(ReminderReceiver.EXTRA_TITLE, title)
                putExtra(ReminderReceiver.EXTRA_BODY, body)
            }
            val pi = PendingIntent.getBroadcast(
                context,
                id,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            try {
                if (Build.VERSION.SDK_INT >= 31 && !alarmManager.canScheduleExactAlarms()) {
                    // 没给「精确闹钟」权限时退回省电模式下也能响的普通提醒（可能晚几分钟）。
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                } else {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                }
                newIds.add(id.toString())
            } catch (_: SecurityException) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                newIds.add(id.toString())
            } catch (_: Exception) {
            }
        }
        prefs.edit().putStringSet(KEY_IDS, newIds).apply()
    }

    private fun pendingIntent(context: Context, id: Int, intent: Intent?): PendingIntent {
        val target = intent ?: Intent(context, ReminderReceiver::class.java).apply {
            action = ReminderReceiver.ACTION_FIRE
            putExtra(ReminderReceiver.EXTRA_ID, id)
        }
        return PendingIntent.getBroadcast(
            context,
            id,
            target,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun cancel(context: Context, id: Int) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            manager.cancel(id)
        } catch (_: SecurityException) {
            // 没有通知权限时无需处理。
        }
    }

    fun show(context: Context, id: Int, title: String, body: String) {
        ensureChannel(context)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val launch = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            id,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(context, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        val notification = builder
            .setSmallIcon(R.drawable.ic_stat_steve)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()
        try {
            manager.notify(id, notification)
        } catch (_: SecurityException) {
            // 用户没给通知权限：静默跳过。
        }
    }
}