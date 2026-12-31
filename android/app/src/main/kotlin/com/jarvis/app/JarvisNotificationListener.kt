package com.jarvis.app

import android.app.Notification
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import io.flutter.plugin.common.EventChannel
import java.time.Instant

class JarvisNotificationListener : NotificationListenerService() {
    companion object {
        @Volatile
        var eventSink: EventChannel.EventSink? = null

        private val mainHandler = Handler(Looper.getMainLooper())
        private val appLabels = mapOf(
            "com.whatsapp" to "WhatsApp",
            "com.instagram.android" to "Instagram",
            "com.facebook.katana" to "Facebook",
            "com.facebook.orca" to "Messenger",
            "com.zhiliaoapp.musically" to "TikTok",
            "com.discord" to "Discord",
            "com.twitter.android" to "X"
        )
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notification = sbn?.notification ?: return
        val pkg = sbn.packageName ?: return
        if (pkg == applicationContext.packageName) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (text.isEmpty()) return

        val payload = mapOf(
            "app" to (appLabels[pkg] ?: pkg.substringAfterLast('.')),
            "package" to pkg,
            "sender" to title.ifEmpty { "Notification" },
            "text" to text,
            "timestamp" to Instant.ofEpochMilli(sbn.postTime).toString()
        )

        mainHandler.post {
            eventSink?.success(payload)
        }
    }
}