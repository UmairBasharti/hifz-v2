package com.hifzai.tajweedsdk

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

// Keeps the app working while it downloads (ROADMAP F9, owner 2026-11-29: "every download should work in the
// background"). Android lets an app go on working with its screen closed only while a notification says what it is
// doing, so while the speech model, a juz, a qari's recitation or a translation downloads, this service shows
// "HifzAI is downloading" with what and how far, and it stops when the last download ends. The downloads themselves stay
// where they are (the app's JavaScript and Quran Lab's SDK); this only keeps the app alive for them
class DownloadService : Service() {
    // Nothing binds to it: the app starts it, updates its notification, and stops it
    override fun onBind(intent: Intent?): IBinder? = null

    // Started (or started again): shows the notification and becomes a foreground service for data transfer
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildNotification(
            this,
            intent?.getStringExtra(EXTRA_TITLE) ?: "",
            intent?.getStringExtra(EXTRA_TEXT) ?: "",
            intent?.getIntExtra(EXTRA_PERCENT, -1) ?: -1,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        return START_NOT_STICKY
    }

    // Android 15 and later give a data transfer service six hours a day; past that it must stop at once
    override fun onTimeout(startId: Int, fgsType: Int) {
        stopSelf()
    }

    companion object {
        private const val CHANNEL_ID = "hifzai_downloads"
        private const val NOTIFICATION_ID = 4107
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_TEXT = "text"
        private const val EXTRA_PERCENT = "percent"
        private var running = false

        // Shows or updates the notification: the first time it starts the service (the app is on screen then, as a
        // download starts from a tap); after that only the notification changes, which Android allows from the background
        fun show(context: Context, title: String, text: String, percent: Int) {
            ensureChannel(context)
            if (running) {
                val manager = context.getSystemService(NotificationManager::class.java)
                manager?.notify(NOTIFICATION_ID, buildNotification(context, title, text, percent))
                return
            }
            val intent = Intent(context, DownloadService::class.java)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_TEXT, text)
                .putExtra(EXTRA_PERCENT, percent)
            running = runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
            }.isSuccess
        }

        // The last download ended: the service stops and its notification goes
        fun hide(context: Context) {
            running = false
            context.stopService(Intent(context, DownloadService::class.java))
        }

        // The quiet "Downloads" channel: no sound, no buzz, only the progress in the notification shade
        private fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW))
        }

        // The notification: the title, what is downloading, a bar (filling, or moving when the size is not known), and a
        // tap that opens the app
        private fun buildNotification(context: Context, title: String, text: String, percent: Int): Notification {
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            val opening = launch?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL_ID) else Notification.Builder(context)
            builder
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setProgress(100, percent.coerceIn(0, 100), percent !in 0..100)
            if (opening != null) builder.setContentIntent(opening)
            return builder.build()
        }
    }
}
