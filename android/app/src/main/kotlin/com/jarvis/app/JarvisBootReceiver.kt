package com.jarvis.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Restarts JarvisBackgroundService after reboot when the user enabled background listening.
 */
class JarvisBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != "android.intent.action.QUICKBOOT_POWERON") {
            return
        }
        if (!JarvisBackgroundService.shouldAutoStart(context)) {
            return
        }
        val serviceIntent = Intent(context, JarvisBackgroundService::class.java).apply {
            this.action = JarvisBackgroundService.ACTION_START
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
        } catch (_: Exception) {
            // Android 12+ may restrict starting microphone FGS directly from boot;
            // user can resume cleanly from the app toggle.
        }
    }
}
