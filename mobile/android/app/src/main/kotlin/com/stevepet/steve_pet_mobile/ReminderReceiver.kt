package com.stevepet.steve_pet_mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** AlarmManager 到点回调：弹一条本地通知（闹钟 / 倒计时 / 提醒 / 提醒卡）。 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_FIRE) return
        val id = intent.getIntExtra(EXTRA_ID, 0)
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "史蒂夫的小屋"
        val body = intent.getStringExtra(EXTRA_BODY) ?: ""
        NotificationScheduler.show(context, id, title, body)
    }

    companion object {
        const val ACTION_FIRE = "com.stevepet.steve_pet_mobile.REMINDER_FIRE"
        const val EXTRA_ID = "id"
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
    }
}