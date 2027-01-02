package com.jarvis.app

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Instant off-UI-thread command router executed on Dispatchers.IO.
 * Handles common device controls immediately without waiting for an AI API round-trip.
 */
object InstantCommandRouter {
    data class RouteResult(
        val handled: Boolean,
        val action: String,
        val message: String,
    )

    interface DeviceExecutor {
        fun setTorch(enabled: Boolean): Boolean
        fun adjustVolume(delta: Int, mute: Boolean, stream: String): Int
        fun setAlarm(hour: Int, minute: Int, label: String): Boolean
        fun openAnyApp(query: String): String
        fun openAnySetting(query: String): String
    }

    fun triggerHapticAck(context: Context, durationMs: Long = 35L) {
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vm.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            if (!vibrator.hasVibrator()) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(
                    VibrationEffect.createOneShot(durationMs, VibrationEffect.DEFAULT_AMPLITUDE),
                )
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(durationMs)
            }
        } catch (_: Exception) {
            // Device may lack vibrator permission or hardware
        }
    }

    suspend fun tryExecute(
        context: Context,
        rawCommand: String,
        executor: DeviceExecutor,
    ): RouteResult = withContext(Dispatchers.IO) {
        val cmd = rawCommand.lowercase().trim()
        if (cmd.isEmpty()) {
            return@withContext RouteResult(false, "empty", "Empty command.")
        }

        // 1. Instant global Accessibility actions
        val a11y = JarvisAccessibilityService.instance
        when {
            cmd == "go back" || cmd == "back" || cmd == "press back" -> {
                triggerHapticAck(context)
                val ok = a11y?.performGlobalAlias("back") ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "global_back",
                    message = if (ok) "Went back." else "Enable Accessibility Service to use Go Back.",
                )
            }
            cmd == "go home" || cmd == "home" || cmd == "home screen" -> {
                triggerHapticAck(context)
                val ok = a11y?.performGlobalAlias("home") ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "global_home",
                    message = if (ok) "Going home." else "Enable Accessibility Service to use Go Home.",
                )
            }
            cmd.contains("recent apps") || cmd == "open recents" || cmd == "recents" -> {
                triggerHapticAck(context)
                val ok = a11y?.performGlobalAlias("recents") ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "global_recents",
                    message = if (ok) "Opened recents." else "Enable Accessibility Service to open Recents.",
                )
            }
            cmd.contains("take screenshot") || cmd.contains("take a screenshot") || cmd == "screenshot" -> {
                triggerHapticAck(context)
                val ok = a11y?.performGlobalAlias("screenshot") ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "global_screenshot",
                    message = if (ok) "Screenshot captured." else "Enable Accessibility Service to take screenshots.",
                )
            }
            cmd.contains("open notifications") || cmd.contains("notification shade") || cmd.contains("show notifications") -> {
                triggerHapticAck(context)
                val ok = a11y?.performGlobalAlias("notifications") ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "global_notifications",
                    message = if (ok) "Opened notifications." else "Enable Accessibility Service to open notifications.",
                )
            }
            cmd.startsWith("scroll ") -> {
                triggerHapticAck(context)
                val dir = cmd.removePrefix("scroll ").trim()
                val ok = a11y?.scroll(dir) ?: false
                return@withContext RouteResult(
                    handled = true,
                    action = "scroll",
                    message = if (ok) "Scrolled $dir." else "Enable Accessibility Service to scroll.",
                )
            }
        }

        // 2. Flashlight / Torch
        if (cmd.contains("flashlight") || cmd.contains("torch")) {
            val turnOff = cmd.contains("off") || cmd.contains("disable") || cmd.contains("stop")
            triggerHapticAck(context)
            val ok = executor.setTorch(!turnOff)
            return@withContext RouteResult(
                handled = true,
                action = if (turnOff) "torch_off" else "torch_on",
                message = if (ok) {
                    if (turnOff) "Flashlight turned off." else "Flashlight turned on."
                } else {
                    "Flashlight is unavailable on this device."
                },
            )
        }

        // 3. Volume / Mute
        if (cmd.contains("mute")) {
            triggerHapticAck(context)
            executor.adjustVolume(0, true, "music")
            return@withContext RouteResult(true, "volume_mute", "Volume muted.")
        }
        if (cmd.contains("volume up") || cmd.contains("increase volume") || cmd.contains("louder")) {
            triggerHapticAck(context)
            executor.adjustVolume(1, false, "music")
            return@withContext RouteResult(true, "volume_up", "Volume raised.")
        }
        if (cmd.contains("volume down") || cmd.contains("decrease volume") || cmd.contains("lower volume") || cmd.contains("quieter")) {
            triggerHapticAck(context)
            executor.adjustVolume(-1, false, "music")
            return@withContext RouteResult(true, "volume_down", "Volume lowered.")
        }

        // 4. Quick Alarm ("set alarm for 7:30 am" / "set alarm for 8 pm")
        val alarmMatch = Regex("""set (?:an )?alarm (?:for |at )(\d{1,2})(?::(\d{2}))?\s*(am|pm)?""").find(cmd)
        if (alarmMatch != null) {
            var hour = alarmMatch.groupValues[1].toIntOrNull() ?: 7
            val minute = alarmMatch.groupValues[2].toIntOrNull() ?: 0
            val ampm = alarmMatch.groupValues[3]
            if (ampm == "pm" && hour in 1..11) hour += 12
            if (ampm == "am" && hour == 12) hour = 0
            triggerHapticAck(context)
            val ok = executor.setAlarm(hour.coerceIn(0, 23), minute.coerceIn(0, 59), "JARVIS Alarm")
            return@withContext RouteResult(
                handled = true,
                action = "set_alarm",
                message = if (ok) "Alarm set." else "Could not open clock alarm intent.",
            )
        }

        // 5. Open Settings
        if (cmd.endsWith("settings") || cmd.startsWith("open setting")) {
            val target = cmd
                .removePrefix("open ")
                .removePrefix("go to ")
                .removeSuffix("settings")
                .trim()
                .ifEmpty { "settings" }
            triggerHapticAck(context)
            val res = executor.openAnySetting(target)
            return@withContext RouteResult(
                handled = true,
                action = "open_setting",
                message = if (res.startsWith("OPENED:")) "Opened $target settings." else "Could not open $target settings.",
            )
        }

        // 6. Open Apps
        val openMatch = Regex("""^(?:open|launch|start)\s+(.+)$""").find(cmd)
        if (openMatch != null) {
            val target = openMatch.groupValues[1].trim()
            if (target.isNotEmpty() && !target.contains("skydive")) {
                triggerHapticAck(context)
                val res = executor.openAnyApp(target)
                val opened = res.startsWith("OPENED:")
                val label = if (opened) res.removePrefix("OPENED:").substringBefore('|') else target
                return@withContext RouteResult(
                    handled = true,
                    action = "open_app",
                    message = if (opened) "Opening $label." else "Could not find $target installed on this phone.",
                )
            }
        }

        RouteResult(false, "delegate_ai", "")
    }
}
