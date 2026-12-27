package com.stevepet.steve_pet_mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.widget.RemoteViews
import java.io.File

/**
 * 安卓桌面小组件（只读）：显示史蒂夫当前动作帧 + 名字 + 饥饿 + 状态，点一下打开 App。
 * 数据由 Flutter 端同步快照后通过方法通道推过来，落盘到 SharedPreferences / filesDir，App 不在前台也能显示。
 */
class SteveWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val prefs = NotificationScheduler.prefs(context)
        val name = prefs.getString(KEY_NAME, "史蒂夫") ?: "史蒂夫"
        val stateLabel = prefs.getString(KEY_STATE, "待机") ?: "待机"
        val hunger = prefs.getInt(KEY_HUNGER, 20)
        val maxHunger = prefs.getInt(KEY_MAX_HUNGER, 20)
        val views = buildViews(context, name, stateLabel, hunger, maxHunger)
        for (id in appWidgetIds) {
            appWidgetManager.updateAppWidget(id, views)
        }
    }

    companion object {
        private const val KEY_NAME = "widget_name"
        private const val KEY_STATE = "widget_state"
        private const val KEY_HUNGER = "widget_hunger"
        private const val KEY_MAX_HUNGER = "widget_max_hunger"
        private const val FRAME_FILE = "widget_frame.png"

        fun updateAll(context: Context, name: String, stateLabel: String, hunger: Int, maxHunger: Int, frame: ByteArray?) {
            val prefs = NotificationScheduler.prefs(context)
            prefs.edit()
                .putString(KEY_NAME, name)
                .putString(KEY_STATE, stateLabel)
                .putInt(KEY_HUNGER, hunger)
                .putInt(KEY_MAX_HUNGER, maxHunger)
                .apply()
            if (frame != null && frame.isNotEmpty()) {
                try {
                    File(context.filesDir, FRAME_FILE).writeBytes(frame)
                } catch (_: Exception) {
                }
            }
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, SteveWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val views = buildViews(context, name, stateLabel, hunger, maxHunger)
            for (id in ids) {
                manager.updateAppWidget(id, views)
            }
        }

        private fun buildViews(context: Context, name: String, stateLabel: String, hunger: Int, maxHunger: Int): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.steve_widget)
            views.setTextViewText(R.id.widget_name, name)
            views.setTextViewText(R.id.widget_state, "状态：$stateLabel")
            views.setTextViewText(R.id.widget_hunger, "饥饿 $hunger/$maxHunger")
            val file = File(context.filesDir, FRAME_FILE)
            val bitmap: Bitmap? = if (file.exists()) {
                BitmapFactory.decodeFile(file.absolutePath)
            } else {
                BitmapFactory.decodeResource(context.resources, R.drawable.widget_steve_default)
            }
            if (bitmap != null) views.setImageViewBitmap(R.id.widget_image, bitmap)
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pi = PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pi)
            return views
        }
    }
}