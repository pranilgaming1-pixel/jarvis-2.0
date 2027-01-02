package com.jarvis.app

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
import androidx.core.app.NotificationCompat

/**
 * Persistent foreground service keeping JARVIS active in the background or when locked.
 * Uses foregroundServiceType="microphone|specialUse" with clean Start/Stop notification actions.
 */
class JarvisBackgroundService : Service() {
    companion object {
        const val CHANNEL_ID = "jarvis_background_listening"
        const val NOTIFICATION_ID = 4301
        const val ACTION_START = "com.jarvis.app.action.BG_START"
        const val ACTION_STOP = "com.jarvis.app.action.BG_STOP"
        const val PREFS_NAME = "jarvis_prefs"
        const val KEY_AUTOSTART = "jarvis_bg_autostart"

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var onStateChangedListener: ((Boolean) -> Unit)? = null

        fun setAutoStartPreference(context: Context, enabled: Boolean) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_AUTOSTART, enabled)
                .apply()
        }

        fun shouldAutoStart(context: Context): Boolean {
            return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_AUTOSTART, false)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            setAutoStartPreference(this, false)
            stopSelfService()
            return START_NOT_STICKY
        }

        setAutoStartPreference(this, true)
        ensureNotificationChannel()
        val notification = buildNotification()

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            isRunning = true
            onStateChangedListener?.invoke(true)
        } catch (_: SecurityException) {
            // Missing RECORD_AUDIO permission on Android 14+ when starting mic FGS.
            // Fall back cleanly to specialUse-only notification if possible, otherwise stop.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                try {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                    )
                    isRunning = true
                    onStateChangedListener?.invoke(true)
                } catch (_: Exception) {
                    stopSelfService()
                    return START_NOT_STICKY
                }
            } else {
                stopSelfService()
                return START_NOT_STICKY
            }
        }

        return START_STICKY
    }

    private fun stopSelfService() {
        isRunning = false
        onStateChangedListener?.invoke(false)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {
            // Ignore
        }
        stopSelf()
    }

    override fun onDestroy() {
        isRunning = false
        onStateChangedListener?.invoke(false)
        super.onDestroy()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "JARVIS Background Listening",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Keeps JARVIS ready when you leave the app or lock your screen."
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("jarvis_summon", true)
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopIntent = Intent(this, JarvisBackgroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopAction = Notification.Action.Builder(
            null,
            "Stop",
            stopPending,
        ).build()

        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("JARVIS Active")
            .setContentText("Ready in background. Tap to summon or stop.")
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(stopAction)
            .build()
    }
}
