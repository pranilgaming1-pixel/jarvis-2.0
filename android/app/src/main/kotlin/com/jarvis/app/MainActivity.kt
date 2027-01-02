package com.jarvis.app

import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.provider.AlarmClock
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min

class MainActivity : FlutterActivity() {
    companion object {
        private const val SYSTEM_CHANNEL = "com.jarvis.app/system"
        private const val SKYDIVE_CHANNEL = "com.jarvis.app/skydive"
        private const val NOTIF_CHANNEL = "com.jarvis.app/notifications"
        private const val SKYDIVE_PROJECTION_REQ = 4201
    }

    private var systemChannel: MethodChannel? = null
    private var skydiveChannel: MethodChannel? = null
    private var pendingSkydiveResult: MethodChannel.Result? = null
    private var pendingSkydiveColor: String = "obsidian"
    private var pendingSkydiveCaption: String = "Watching screen..."
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        SocialBridgePlugin.register(flutterEngine.dartExecutor.binaryMessenger, applicationContext)

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, NOTIF_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    JarvisNotificationListener.eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    JarvisNotificationListener.eventSink = null
                }
            })

        systemChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SYSTEM_CHANNEL)
        JarvisBackgroundService.onStateChangedListener = { running ->
            runOnUiThread {
                systemChannel?.invokeMethod("onBackgroundStateChanged", running)
            }
        }
        FloatingOrbOverlayService.onOrbStateChangedListener = { running ->
            runOnUiThread {
                systemChannel?.invokeMethod("onFloatingOrbStateChanged", running)
            }
        }

        val instantExecutor = object : InstantCommandRouter.DeviceExecutor {
            override fun setTorch(enabled: Boolean): Boolean = this@MainActivity.setTorch(enabled)
            override fun adjustVolume(delta: Int, mute: Boolean, stream: String): Int =
                this@MainActivity.adjustVolume(delta, mute, stream)
            override fun setAlarm(hour: Int, minute: Int, label: String): Boolean =
                this@MainActivity.setAlarm(hour, minute, label)
            override fun openAnyApp(query: String): String = this@MainActivity.openAnyApp(query)
            override fun openAnySetting(query: String): String = this@MainActivity.openAnySetting(query)
        }

        systemChannel?.setMethodCallHandler { call, result ->
                when (call.method) {
                    "executeInstantCommand" -> {
                        val command = call.argument<String>("command") ?: ""
                        ioScope.launch {
                            val routed = InstantCommandRouter.tryExecute(
                                this@MainActivity,
                                command,
                                instantExecutor,
                            )
                            withContext(Dispatchers.Main) {
                                result.success(
                                    mapOf(
                                        "handled" to routed.handled,
                                        "action" to routed.action,
                                        "message" to routed.message,
                                    ),
                                )
                            }
                        }
                    }
                    "pulseHaptic" -> {
                        InstantCommandRouter.triggerHapticAck(this, 35L)
                        result.success(true)
                    }
                    "startBackgroundListening" -> {
                        result.success(startBackgroundListeningService())
                    }
                    "stopBackgroundListening" -> {
                        result.success(stopBackgroundListeningService())
                    }
                    "isBackgroundListeningActive" -> {
                        result.success(JarvisBackgroundService.isRunning)
                    }
                    "startFloatingOrb" -> {
                        result.success(startFloatingOrbOverlay())
                    }
                    "stopFloatingOrb" -> {
                        result.success(stopFloatingOrbOverlay())
                    }
                    "isFloatingOrbActive" -> {
                        result.success(FloatingOrbOverlayService.isRunning)
                    }
                    "openNotificationSettings" -> {
                        result.success(openNotificationSettings())
                    }
                    "openAppSettings" -> {
                        result.success(openAppDetailsSettings())
                    }
                    "setTorch" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        result.success(setTorch(enabled))
                    }
                    "adjustVolume" -> {
                        val delta = call.argument<Int>("delta") ?: 0
                        val mute = call.argument<Boolean>("mute") ?: false
                        val stream = call.argument<String>("stream") ?: "music"
                        result.success(adjustVolume(delta, mute, stream))
                    }
                    "setStreamVolume" -> {
                        val stream = call.argument<String>("stream") ?: "music"
                        val percent = call.argument<Int>("percent") ?: 50
                        result.success(setStreamVolumePercent(stream, percent))
                    }
                    "setRingerMode" -> {
                        val mode = call.argument<String>("mode") ?: "normal"
                        result.success(setRingerMode(mode))
                    }
                    "setBrightness" -> {
                        val percent = call.argument<Int>("percent") ?: 50
                        result.success(setBrightnessPercent(percent))
                    }
                    "setAutoBrightness" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: true
                        result.success(setAutoBrightness(enabled))
                    }
                    "getBrightness" -> result.success(getBrightnessPercent())
                    "setAutoRotate" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: true
                        result.success(setAutoRotate(enabled))
                    }
                    "setScreenTimeout" -> {
                        val seconds = call.argument<Int>("seconds") ?: 60
                        result.success(setScreenTimeoutSeconds(seconds))
                    }
                    "getBatteryLevel" -> result.success(getBatteryLevel())
                    "getBatteryStatus" -> result.success(getBatteryStatus())
                    "setAlarm" -> {
                        val hour = call.argument<Int>("hour") ?: 0
                        val minute = call.argument<Int>("minute") ?: 0
                        val label = call.argument<String>("label") ?: "JARVIS Alarm"
                        result.success(setAlarm(hour, minute, label))
                    }
                    "setTimer" -> {
                        val seconds = call.argument<Int>("seconds") ?: 60
                        val label = call.argument<String>("label") ?: "JARVIS Timer"
                        result.success(setTimer(seconds, label))
                    }
                    "dialNumber" -> {
                        val number = call.argument<String>("number") ?: ""
                        result.success(dialNumber(number))
                    }
                    "openUrl" -> {
                        val url = call.argument<String>("url") ?: ""
                        result.success(openUrl(url))
                    }
                    "globalAction" -> {
                        val action = call.argument<String>("action") ?: ""
                        result.success(JarvisAccessibilityService.instance?.performNamedGlobalAction(action) ?: false)
                    }
                    "performGlobal" -> {
                        val action = call.argument<String>("action") ?: ""
                        result.success(JarvisAccessibilityService.instance?.performGlobalAlias(action) ?: false)
                    }
                    "getScreenSnapshot" -> {
                        result.success(JarvisAccessibilityService.instance?.getScreenSnapshotJson(60) ?: "[]")
                    }
                    "tapText" -> {
                        val query = call.argument<String>("query") ?: ""
                        result.success(JarvisAccessibilityService.instance?.clickByText(query) ?: false)
                    }
                    "tapPoint" -> {
                        val x = call.argument<Double>("x") ?: -1.0
                        val y = call.argument<Double>("y") ?: -1.0
                        val svc = JarvisAccessibilityService.instance
                        if (svc == null || x !in 0.0..1.0 || y !in 0.0..1.0) {
                            result.success(false)
                        } else {
                            val replied = java.util.concurrent.atomic.AtomicBoolean(false)
                            val timeoutHandler = android.os.Handler(android.os.Looper.getMainLooper())
                            val timeoutRunnable = Runnable {
                                if (replied.compareAndSet(false, true)) {
                                    result.success(false)
                                }
                            }
                            timeoutHandler.postDelayed(timeoutRunnable, 2200L)
                            svc.tapPointWithCursor(x, y) { ok ->
                                timeoutHandler.removeCallbacks(timeoutRunnable)
                                runOnUiThread {
                                    if (replied.compareAndSet(false, true)) {
                                        result.success(ok)
                                    }
                                }
                            }
                        }
                    }
                    "doubleTap" -> {
                        val x = call.argument<Double>("x") ?: -1.0
                        val y = call.argument<Double>("y") ?: -1.0
                        val svc = JarvisAccessibilityService.instance
                        if (svc == null || x !in 0.0..1.0 || y !in 0.0..1.0) {
                            result.success(false)
                        } else {
                            val replied = java.util.concurrent.atomic.AtomicBoolean(false)
                            val timeoutHandler = android.os.Handler(android.os.Looper.getMainLooper())
                            val timeoutRunnable = Runnable {
                                if (replied.compareAndSet(false, true)) {
                                    result.success(false)
                                }
                            }
                            timeoutHandler.postDelayed(timeoutRunnable, 2600L)
                            svc.doubleTapNormalized(x, y) { ok ->
                                timeoutHandler.removeCallbacks(timeoutRunnable)
                                runOnUiThread {
                                    if (replied.compareAndSet(false, true)) {
                                        result.success(ok)
                                    }
                                }
                            }
                        }
                    }
                    "longPress" -> {
                        val x = call.argument<Double>("x") ?: -1.0
                        val y = call.argument<Double>("y") ?: -1.0
                        val durationMs = (call.argument<Int>("durationMs") ?: 600).toLong()
                        val svc = JarvisAccessibilityService.instance
                        if (svc == null || x !in 0.0..1.0 || y !in 0.0..1.0) {
                            result.success(false)
                        } else {
                            val clampedMs = durationMs.coerceIn(300L, 5000L)
                            val replied = java.util.concurrent.atomic.AtomicBoolean(false)
                            val timeoutHandler = android.os.Handler(android.os.Looper.getMainLooper())
                            val timeoutRunnable = Runnable {
                                if (replied.compareAndSet(false, true)) {
                                    result.success(false)
                                }
                            }
                            timeoutHandler.postDelayed(timeoutRunnable, clampedMs + 2200L)
                            svc.longPressNormalized(x, y, clampedMs) { ok ->
                                timeoutHandler.removeCallbacks(timeoutRunnable)
                                runOnUiThread {
                                    if (replied.compareAndSet(false, true)) {
                                        result.success(ok)
                                    }
                                }
                            }
                        }
                    }
                    "dragOrSwipe" -> {
                        val x1 = call.argument<Double>("x1") ?: -1.0
                        val y1 = call.argument<Double>("y1") ?: -1.0
                        val x2 = call.argument<Double>("x2") ?: -1.0
                        val y2 = call.argument<Double>("y2") ?: -1.0
                        val durationMs = (call.argument<Int>("durationMs") ?: 350).toLong()
                        val svc = JarvisAccessibilityService.instance
                        if (svc == null || x1 !in 0.0..1.0 || y1 !in 0.0..1.0 || x2 !in 0.0..1.0 || y2 !in 0.0..1.0) {
                            result.success(false)
                        } else {
                            val clampedMs = durationMs.coerceIn(100L, 3000L)
                            val replied = java.util.concurrent.atomic.AtomicBoolean(false)
                            val timeoutHandler = android.os.Handler(android.os.Looper.getMainLooper())
                            val timeoutRunnable = Runnable {
                                if (replied.compareAndSet(false, true)) {
                                    result.success(false)
                                }
                            }
                            timeoutHandler.postDelayed(timeoutRunnable, clampedMs + 2200L)
                            svc.dragOrSwipeNormalized(x1, y1, x2, y2, clampedMs) { ok ->
                                timeoutHandler.removeCallbacks(timeoutRunnable)
                                runOnUiThread {
                                    if (replied.compareAndSet(false, true)) {
                                        result.success(ok)
                                    }
                                }
                            }
                        }
                    }
                    "moveCursor" -> {
                        val x = call.argument<Double>("x") ?: 0.5
                        val y = call.argument<Double>("y") ?: 0.5
                        val svc = JarvisAccessibilityService.instance
                        if (svc == null) {
                            result.success(false)
                        } else {
                            svc.moveCursor(x, y)
                            result.success(true)
                        }
                    }
                    "hideCursor", "cancelGestures" -> {
                        JarvisAccessibilityService.instance?.cancelPendingGesturesAndHideCursor()
                        result.success(true)
                    }
                    "typeText" -> {
                        val text = call.argument<String>("text") ?: ""
                        val pressEnter = call.argument<Boolean>("pressEnter") ?: false
                        result.success(JarvisAccessibilityService.instance?.setTextOnEditable(text, pressEnter) ?: false)
                    }
                    "scroll" -> {
                        val direction = call.argument<String>("direction") ?: "down"
                        result.success(JarvisAccessibilityService.instance?.scroll(direction) ?: false)
                    }
                    "openSystemSetting" -> {
                        val settingKey = call.argument<String>("settingKey") ?: ""
                        result.success(openAnySetting(settingKey).startsWith("OPENED:"))
                    }
                    "openAnySetting" -> {
                        val query = call.argument<String>("query") ?: ""
                        result.success(openAnySetting(query))
                    }
                    "openApp" -> {
                        val query = call.argument<String>("query") ?: ""
                        ioScope.launch {
                            val opened = openAnyApp(query).startsWith("OPENED:")
                            withContext(Dispatchers.Main) { result.success(opened) }
                        }
                    }
                    "openAnyApp" -> {
                        val query = call.argument<String>("query") ?: ""
                        ioScope.launch {
                            val res = openAnyApp(query)
                            withContext(Dispatchers.Main) { result.success(res) }
                        }
                    }
                    "listInstalledApps" -> {
                        ioScope.launch {
                            val apps = listInstalledApps()
                            withContext(Dispatchers.Main) { result.success(apps) }
                        }
                    }
                    "isAccessibilityEnabled" -> {
                        result.success(isAccessibilityEnabled())
                    }
                    "openAccessibilitySettings" -> {
                        result.success(openAccessibilitySettings())
                    }
                    "submitInput" -> {
                        result.success(JarvisAccessibilityService.instance?.submitEditable() ?: false)
                    }
                    "getSpecialPermissionStatus" -> {
                        result.success(getSpecialPermissionStatus())
                    }
                    "openWriteSettings" -> {
                        result.success(openWriteSettings())
                    }
                    "openOverlaySettings" -> {
                        result.success(openOverlaySettings())
                    }
                    "requestIgnoreBatteryOptimizations" -> {
                        result.success(requestIgnoreBatteryOptimizations())
                    }
                    else -> result.notImplemented()
                }
            }

        skydiveChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SKYDIVE_CHANNEL)
        skydiveChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "startSkydive" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    if (pendingSkydiveResult != null) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    pendingSkydiveColor = call.argument<String>("colorKey") ?: "obsidian"
                    pendingSkydiveCaption = call.argument<String>("caption") ?: "Watching screen..."
                    pendingSkydiveResult = result
                    val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                    @Suppress("DEPRECATION")
                    startActivityForResult(mgr.createScreenCaptureIntent(), SKYDIVE_PROJECTION_REQ)
                }
                "stopSkydive" -> {
                    stopSkydiveNative()
                    result.success(true)
                }
                "drawHighlight" -> {
                    val x = (call.argument<Double>("x") ?: 0.5).toFloat()
                    val y = (call.argument<Double>("y") ?: 0.5).toFloat()
                    val radius = (call.argument<Double>("radius") ?: 0.08).toFloat()
                    val label = call.argument<String>("label") ?: ""
                    result.success(SkydiveOverlayService.drawHighlight(x, y, radius, label))
                }
                "clearHighlights" -> {
                    SkydiveOverlayService.clearHighlights()
                    result.success(true)
                }
                "updateCaption" -> {
                    val caption = call.argument<String>("caption") ?: ""
                    SkydiveOverlayService.updateCaption(caption)
                    result.success(true)
                }
                "setOverlayColor" -> {
                    val colorKey = call.argument<String>("colorKey") ?: "obsidian"
                    result.success(SkydiveOverlayService.setThemeColor(colorKey))
                }
                "cycleOverlayColor" -> {
                    result.success(SkydiveOverlayService.cycleThemeColor())
                }
                "isSkydiveActive" -> {
                    result.success(SkydiveScreenService.isRunning)
                }
                else -> result.notImplemented()
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == SKYDIVE_PROJECTION_REQ) {
            val pending = pendingSkydiveResult
            pendingSkydiveResult = null
            if (resultCode != Activity.RESULT_OK || data == null) {
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onProjectionDenied", null)
                }
                pending?.success(false)
                return
            }

            SkydiveScreenService.frameListener = { base64Jpeg ->
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onScreenFrame", base64Jpeg)
                }
            }
            SkydiveScreenService.stopListener = {
                runOnUiThread {
                    stopSkydiveNative()
                    skydiveChannel?.invokeMethod("onSkydiveStopPressed", null)
                }
            }
            SkydiveOverlayService.onStopButtonListener = {
                runOnUiThread {
                    stopSkydiveNative()
                    skydiveChannel?.invokeMethod("onSkydiveStopPressed", null)
                }
            }
            SkydiveOverlayService.onColorChangedListener = { nextKey ->
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onSkydiveColorCycled", nextKey)
                }
            }

            val overlayIntent = Intent(this, SkydiveOverlayService::class.java).apply {
                putExtra("colorKey", pendingSkydiveColor)
                putExtra("caption", pendingSkydiveCaption)
            }
            startService(overlayIntent)

            val screenIntent = Intent(this, SkydiveScreenService::class.java).apply {
                putExtra(SkydiveScreenService.EXTRA_RESULT_CODE, resultCode)
                putExtra(SkydiveScreenService.EXTRA_RESULT_DATA, data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(screenIntent)
            } else {
                startService(screenIntent)
            }
            pending?.success(true)
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun stopSkydiveNative() {
        SkydiveScreenService.frameListener = null
        SkydiveScreenService.stopListener = null
        SkydiveOverlayService.onStopButtonListener = null
        SkydiveOverlayService.onColorChangedListener = null
        JarvisAccessibilityService.instance?.cancelPendingGesturesAndHideCursor()
        stopService(Intent(this, SkydiveScreenService::class.java))
        stopService(Intent(this, SkydiveOverlayService::class.java))
    }

    private fun startBackgroundListeningService(): Boolean {
        return try {
            val intent = Intent(this, JarvisBackgroundService::class.java).apply {
                action = JarvisBackgroundService.ACTION_START
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent)
            } else {
                startService(intent)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun stopBackgroundListeningService(): Boolean {
        return try {
            JarvisBackgroundService.setAutoStartPreference(this, false)
            val intent = Intent(this, JarvisBackgroundService::class.java).apply {
                action = JarvisBackgroundService.ACTION_STOP
            }
            startService(intent)
            true
        } catch (_: Exception) {
            stopService(Intent(this, JarvisBackgroundService::class.java))
        }
    }

    private fun startFloatingOrbOverlay(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            openOverlaySettings()
            return false
        }
        return try {
            startService(Intent(this, FloatingOrbOverlayService::class.java))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun stopFloatingOrbOverlay(): Boolean {
        return try {
            stopService(Intent(this, FloatingOrbOverlayService::class.java))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openNotificationSettings(): Boolean {
        return try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAppDetailsSettings()
        }
    }

    private fun openAppDetailsSettings(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun onDestroy() {
        JarvisBackgroundService.onStateChangedListener = null
        FloatingOrbOverlayService.onOrbStateChangedListener = null
        ioScope.cancel()
        stopSkydiveNative()
        super.onDestroy()
    }

    private fun getSpecialPermissionStatus(): Map<String, Boolean> {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val writeSettings = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.System.canWrite(this)
        } else {
            true
        }
        val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(this)
        } else {
            true
        }
        val ignoringBattery = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(packageName)
        } else {
            true
        }
        return mapOf(
            "accessibility" to isAccessibilityEnabled(),
            "writeSettings" to writeSettings,
            "overlay" to overlay,
            "batteryOptimization" to ignoringBattery,
        )
    }

    private fun openWriteSettings(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                Uri.parse("package:$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun openOverlaySettings(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun requestIgnoreBatteryOptimizations(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun isAccessibilityEnabled(): Boolean {
        if (JarvisAccessibilityService.instance != null) return true
        return try {
            val enabled = Settings.Secure.getString(
                contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
            ) ?: return false
            val serviceId = "$packageName/${JarvisAccessibilityService::class.java.name}"
            enabled.split(':').any { entry ->
                entry.equals(serviceId, ignoreCase = true) ||
                    entry.startsWith("$packageName/", ignoreCase = true)
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun openAccessibilitySettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun openAnySetting(query: String): String {
        val q = query.lowercase().trim()
        val internetPanelAction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_INTERNET_CONNECTIVITY
        } else {
            Settings.ACTION_WIFI_SETTINGS
        }

        val volumePanelAction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_VOLUME
        } else {
            Settings.ACTION_SOUND_SETTINGS
        }
        val wifiPanelAction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_WIFI
        } else {
            Settings.ACTION_WIFI_SETTINGS
        }
        val nfcPanelAction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_NFC
        } else {
            Settings.ACTION_NFC_SETTINGS
        }

        val (canonical, candidates) = when {
            q.contains("internet panel") || q == "internet" ->
                "internet_panel" to listOf(internetPanelAction, Settings.ACTION_WIFI_SETTINGS)
            q.contains("wifi panel") || q.contains("wi-fi panel") ->
                "wifi_panel" to listOf(wifiPanelAction, Settings.ACTION_WIFI_SETTINGS)
            q.contains("volume panel") || q.contains("sound panel") ->
                "volume_panel" to listOf(volumePanelAction, Settings.ACTION_SOUND_SETTINGS)
            q.contains("wi-fi") || q.contains("wifi") || q.contains("wireless") ->
                "wifi" to listOf(Settings.ACTION_WIFI_SETTINGS, internetPanelAction)
            q.contains("bluetooth") ->
                "bluetooth" to listOf(Settings.ACTION_BLUETOOTH_SETTINGS)
            q.contains("hotspot") || q.contains("tether") ->
                "hotspot" to listOf("android.settings.TETHER_SETTINGS", Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("mobile data") || q.contains("cellular") || q.contains("data") || q.contains("network") ->
                "mobile_data" to listOf(Settings.ACTION_DATA_ROAMING_SETTINGS, Settings.ACTION_NETWORK_OPERATOR_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("airplane") || q.contains("flight") ->
                "airplane_mode" to listOf(Settings.ACTION_AIRPLANE_MODE_SETTINGS)
            q.contains("vpn") ->
                "vpn" to listOf(Settings.ACTION_VPN_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("nfc panel") ->
                "nfc_panel" to listOf(nfcPanelAction, Settings.ACTION_NFC_SETTINGS)
            q.contains("nfc") || q.contains("tap to pay") ->
                "nfc" to listOf(Settings.ACTION_NFC_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("cast") || q.contains("screen mirror") || q.contains("mirroring") ->
                "cast" to listOf(Settings.ACTION_CAST_SETTINGS, Settings.ACTION_DISPLAY_SETTINGS)
            q.contains("night light") || q.contains("eye comfort") || q.contains("blue light") ->
                "night_display" to listOf(Settings.ACTION_NIGHT_DISPLAY_SETTINGS, Settings.ACTION_DISPLAY_SETTINGS)
            q.contains("dark mode") || q.contains("dark theme") || q.contains("display") || q.contains("brightness") || q.contains("auto rotate") || q.contains("rotation") || q.contains("screen timeout") ->
                "display" to listOf(Settings.ACTION_DISPLAY_SETTINGS)
            q.contains("do not disturb") || q.contains("dnd") || q.contains("vibration") || q.contains("vibrate") ->
                "dnd" to listOf(Settings.ACTION_ZEN_MODE_PRIORITY_SETTINGS, Settings.ACTION_SOUND_SETTINGS)
            q.contains("sound") || q.contains("volume") || q.contains("ring") ->
                "sound" to listOf(Settings.ACTION_SOUND_SETTINGS)
            q.contains("battery saver") || q.contains("power saver") ->
                "battery_saver" to listOf(Settings.ACTION_BATTERY_SAVER_SETTINGS, Intent.ACTION_POWER_USAGE_SUMMARY)
            q.contains("battery") || q.contains("power") ->
                "battery" to listOf(Intent.ACTION_POWER_USAGE_SUMMARY, Settings.ACTION_BATTERY_SAVER_SETTINGS)
            q.contains("storage") || q.contains("memory") ->
                "storage" to listOf(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
            q.contains("permission") || q.contains("privacy") ->
                "privacy" to listOf(Settings.ACTION_PRIVACY_SETTINGS)
            q.contains("accessibility") ->
                "accessibility" to listOf(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            q.contains("caption") || q.contains("subtitle") ->
                "captions" to listOf(Settings.ACTION_CAPTIONING_SETTINGS, Settings.ACTION_ACCESSIBILITY_SETTINGS)
            q.contains("location") || q.contains("gps") ->
                "location" to listOf(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            q.contains("security") || q.contains("biometric") || q.contains("fingerprint") || q.contains("face lock") ->
                "security" to listOf(Settings.ACTION_SECURITY_SETTINGS)
            q.contains("date") || q.contains("time zone") || q.contains("timezone") || q == "time settings" ->
                "date_time" to listOf(Settings.ACTION_DATE_SETTINGS)
            q.contains("language") || q.contains("locale") ->
                "language" to listOf(Settings.ACTION_LOCALE_SETTINGS)
            q.contains("keyboard") || q.contains("input") ->
                "input" to listOf(Settings.ACTION_INPUT_METHOD_SETTINGS)
            q.contains("default app") ->
                "default_apps" to listOf(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS, Settings.ACTION_APPLICATION_SETTINGS)
            q.contains("account") || q.contains("sync") ->
                "accounts" to listOf(Settings.ACTION_SYNC_SETTINGS)
            q.contains("wallpaper") ->
                "wallpaper" to listOf(Intent.ACTION_SET_WALLPAPER, Settings.ACTION_DISPLAY_SETTINGS)
            q.contains("developer") || q.contains("usb debug") ->
                "developer_options" to listOf(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
            q.contains("notification") ->
                "notifications" to listOf(Settings.ACTION_ALL_APPS_NOTIFICATION_SETTINGS, Settings.ACTION_SETTINGS)
            q.contains("about") || q.contains("device info") ->
                "about_phone" to listOf(Settings.ACTION_DEVICE_INFO_SETTINGS)
            q.contains("app") ->
                "apps" to listOf(Settings.ACTION_APPLICATION_SETTINGS)
            q.contains("alarm") || q.contains("timer") ->
                "alarm" to listOf(AlarmClock.ACTION_SHOW_ALARMS, Settings.ACTION_SETTINGS)
            else ->
                "settings" to listOf(Settings.ACTION_SETTINGS)
        }

        val pm = packageManager
        val orderedActions = candidates + Settings.ACTION_SETTINGS
        for (action in orderedActions) {
            try {
                val intent = Intent(action).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent)
                    return "OPENED:$canonical|$action"
                }
            } catch (_: Exception) {
                continue
            }
        }
        return "ERROR:No settings activity resolved for $query"
    }

    private fun setTorch(enabled: Boolean): Boolean {
        return try {
            val cm = getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = cm.cameraIdList.firstOrNull { id ->
                cm.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return false
            cm.setTorchMode(cameraId, enabled)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun resolveAudioStream(stream: String): Int {
        return when (stream.lowercase().trim()) {
            "ring", "ringer", "ringtone" -> AudioManager.STREAM_RING
            "alarm" -> AudioManager.STREAM_ALARM
            "notification", "notif", "notifications" -> AudioManager.STREAM_NOTIFICATION
            "call", "voice", "voice_call" -> AudioManager.STREAM_VOICE_CALL
            else -> AudioManager.STREAM_MUSIC
        }
    }

    private fun adjustVolume(delta: Int, mute: Boolean = false, stream: String = "music"): Int {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val streamType = resolveAudioStream(stream)
        if (mute) {
            am.setStreamVolume(streamType, 0, AudioManager.FLAG_SHOW_UI)
            return am.getStreamVolume(streamType)
        }
        val direction = when {
            delta > 0 -> AudioManager.ADJUST_RAISE
            delta < 0 -> AudioManager.ADJUST_LOWER
            else -> AudioManager.ADJUST_SAME
        }
        am.adjustStreamVolume(streamType, direction, AudioManager.FLAG_SHOW_UI)
        return am.getStreamVolume(streamType)
    }

    private fun setStreamVolumePercent(stream: String, percent: Int): Map<String, Any> {
        return try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val streamType = resolveAudioStream(stream)
            val clamped = percent.coerceIn(0, 100)
            val maxVol = am.getStreamMaxVolume(streamType)
            val target = ((maxVol * clamped) / 100.0).toInt().coerceIn(0, maxVol)
            am.setStreamVolume(streamType, target, AudioManager.FLAG_SHOW_UI)
            mapOf("ok" to true, "stream" to stream, "level" to target, "max" to maxVol, "percent" to clamped)
        } catch (err: Exception) {
            mapOf("ok" to false, "error" to (err.message ?: "Failed to set volume"))
        }
    }

    private fun setRingerMode(mode: String): String {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val normalized = mode.lowercase().trim()
        val targetMode = when {
            normalized.contains("silent") || normalized.contains("mute") -> AudioManager.RINGER_MODE_SILENT
            normalized.contains("vibrate") -> AudioManager.RINGER_MODE_VIBRATE
            else -> AudioManager.RINGER_MODE_NORMAL
        }
        if (targetMode == AudioManager.RINGER_MODE_SILENT &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            !nm.isNotificationPolicyAccessGranted
        ) {
            try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
            } catch (_: Exception) {
                // ignore
            }
            return "NEEDS_DND_PERMISSION"
        }
        return try {
            am.ringerMode = targetMode
            "OK:$normalized"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to change ringer mode"}"
        }
    }

    private fun canWriteSystemSettings(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.System.canWrite(this)
    }

    private fun setBrightnessPercent(percent: Int): String {
        if (!canWriteSystemSettings()) {
            openWriteSettings()
            return "NEEDS_WRITE_SETTINGS"
        }
        return try {
            val clamped = percent.coerceIn(0, 100)
            val value = ((clamped / 100.0) * 255.0).toInt().coerceIn(1, 255)
            Settings.System.putInt(
                contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL,
            )
            Settings.System.putInt(
                contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
                value,
            )
            "OK:$clamped"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to set brightness"}"
        }
    }

    private fun setAutoBrightness(enabled: Boolean): String {
        if (!canWriteSystemSettings()) {
            openWriteSettings()
            return "NEEDS_WRITE_SETTINGS"
        }
        return try {
            val mode = if (enabled) {
                Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
            } else {
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            }
            Settings.System.putInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, mode)
            "OK:$enabled"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to update auto-brightness"}"
        }
    }

    private fun getBrightnessPercent(): Int {
        return try {
            val value = Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS)
            ((value / 255.0) * 100.0).toInt().coerceIn(0, 100)
        } catch (_: Exception) {
            -1
        }
    }

    private fun setAutoRotate(enabled: Boolean): String {
        if (!canWriteSystemSettings()) {
            openWriteSettings()
            return "NEEDS_WRITE_SETTINGS"
        }
        return try {
            Settings.System.putInt(
                contentResolver,
                Settings.System.ACCELEROMETER_ROTATION,
                if (enabled) 1 else 0,
            )
            "OK:$enabled"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to update auto-rotate"}"
        }
    }

    private fun setScreenTimeoutSeconds(seconds: Int): String {
        if (!canWriteSystemSettings()) {
            openWriteSettings()
            return "NEEDS_WRITE_SETTINGS"
        }
        return try {
            val clampedSec = seconds.coerceIn(15, 1800)
            Settings.System.putInt(
                contentResolver,
                Settings.System.SCREEN_OFF_TIMEOUT,
                clampedSec * 1000,
            )
            "OK:$clampedSec"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to update screen timeout"}"
        }
    }

    private fun setTimer(seconds: Int, label: String): Boolean {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                putExtra(AlarmClock.EXTRA_LENGTH, seconds.coerceAtLeast(1))
                putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(packageManager) != null) {
                startActivity(intent)
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun dialNumber(number: String): Boolean {
        val clean = number.replace(Regex("[^0-9+*#]"), "")
        if (clean.isEmpty()) return false
        return try {
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openUrl(url: String): Boolean {
        val clean = url.trim()
        if (clean.isEmpty()) return false
        val normalized = if (clean.startsWith("http://") || clean.startsWith("https://")) {
            clean
        } else {
            "https://$clean"
        }
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(normalized)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun getBatteryLevel(): Int {
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        return bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    }

    private fun getBatteryStatus(): Map<String, Any> {
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && bm.isCharging)
        return mapOf(
            "level" to level,
            "isCharging" to isCharging,
        )
    }

    private fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
                putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(packageManager) != null) {
                startActivity(intent)
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun listInstalledApps(): List<Map<String, String>> {
        val pm = packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val activities = pm.queryIntentActivities(launcherIntent, 0)
        val seenPackages = mutableSetOf<String>()
        val result = mutableListOf<Map<String, String>>()
        for (info in activities) {
            val pkg = info.activityInfo.packageName ?: continue
            if (!seenPackages.add(pkg)) continue
            val label = info.loadLabel(pm).toString().trim()
            if (label.isEmpty()) continue
            result.add(mapOf("label" to label, "package" to pkg))
        }
        return result.sortedBy { it["label"]?.lowercase().orEmpty() }
    }

    private fun openAnyApp(query: String): String {
        val cleaned = query.lowercase()
            .replace(Regex("^(the|my)\\s+"), "")
            .replace(Regex("\\s+app$"), "")
            .replace(Regex("['’]"), "")
            .trim()
        if (cleaned.isEmpty()) return "NOT_FOUND:$query"
        val compactQuery = cleaned.replace(Regex("[^a-z0-9]"), "")
        val queryTokens = cleaned.split(Regex("\\s+")).filter { it.isNotEmpty() }

        val pm = packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(launcherIntent, 0)

        data class Candidate(
            val label: String,
            val pkg: String,
            val labelLower: String,
            val labelCompact: String,
            val pkgLower: String,
            val initials: String,
        )
        val candidates = apps.mapNotNull { info ->
            val pkg = info.activityInfo.packageName ?: return@mapNotNull null
            val label = info.loadLabel(pm).toString().trim()
            if (label.isEmpty()) return@mapNotNull null
            val labelLower = label.lowercase().replace(Regex("['’]"), "")
            Candidate(
                label = label,
                pkg = pkg,
                labelLower = labelLower,
                labelCompact = labelLower.replace(Regex("[^a-z0-9]"), ""),
                pkgLower = pkg.lowercase(),
                initials = extractInitials(label),
            )
        }

        // 1. Exact match (case-insensitive & compact normalized)
        val exactMatch = candidates.firstOrNull {
            it.labelLower == cleaned || it.labelCompact == compactQuery || it.pkgLower == cleaned
        }

        // 2. Exact CamelCase / word-boundary initials match (e.g., "yt" -> "YouTube", "wa" -> "WhatsApp", "gm" -> "Google Maps")
        val initialsMatch = exactMatch ?: if (compactQuery.length in 2..5) {
            candidates
                .filter { it.initials == compactQuery }
                .minByOrNull { it.labelCompact.length }
        } else {
            null
        }

        // 3. Starts-with / contains match (label or package name)
        val partialMatch = initialsMatch ?: candidates.firstOrNull {
            it.labelLower.startsWith(cleaned) || it.labelCompact.startsWith(compactQuery)
        } ?: candidates.firstOrNull {
            it.labelLower.contains(cleaned) ||
                it.labelCompact.contains(compactQuery) ||
                it.pkgLower.contains(compactQuery)
        }

        // 4. Ordered-abbreviation subsequence match (e.g., "ig" -> "Instagram", "fb" -> "Facebook", "tg" -> "Telegram")
        val abbreviationMatch = partialMatch ?: candidates.map { c ->
            c to orderedAbbreviationScore(compactQuery, c.label, c.labelCompact)
        }
            .filter { it.second >= 0.42 }
            .sortedWith(compareByDescending<Pair<Candidate, Double>> { it.second }.thenBy { it.first.labelCompact.length })
            .firstOrNull()
            ?.first

        // 5. Fuzzy token + edit-similarity match (handles voice typos like "what's app" -> "WhatsApp")
        val matched = abbreviationMatch ?: candidates.map { c ->
            val labelTokens = c.labelLower.split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
            val tokenOverlap = if (queryTokens.isEmpty()) 0.0 else {
                queryTokens.count { qt -> labelTokens.any { lt -> lt.startsWith(qt) || qt.startsWith(lt) } }.toDouble() / queryTokens.size
            }
            val sim = normalizedSimilarity(compactQuery, c.labelCompact)
            val score = max(sim, tokenOverlap * 0.92)
            c to score
        }.filter { it.second >= 0.58 }.maxByOrNull { it.second }?.first

        if (matched == null) {
            val viaA11y = JarvisAccessibilityService.instance?.openAppViaDrawer(cleaned) ?: false
            return if (viaA11y) {
                "OPENED:$query|accessibility_drawer"
            } else {
                "NOT_FOUND:$query"
            }
        }

        return try {
            val launchIntent = pm.getLaunchIntentForPackage(matched.pkg)
                ?: return "ERROR:No launch intent for ${matched.pkg}"
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(launchIntent)
            "OPENED:${matched.label}|${matched.pkg}"
        } catch (err: Exception) {
            "ERROR:${err.message ?: "Failed to launch ${matched.label}"}"
        }
    }

    private fun extractInitials(label: String): String {
        val normalized = label
            .replace(Regex("['’]"), "")
            .replace(Regex("(?<=[a-z0-9])(?=[A-Z])"), " ")
        val tokens = normalized.split(Regex("[^a-zA-Z0-9]+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return ""
        return tokens.joinToString("") { it.first().lowercaseChar().toString() }
    }

    private fun orderedAbbreviationScore(query: String, label: String, labelCompact: String): Double {
        if (query.length !in 2..4 || labelCompact.isEmpty()) return 0.0
        if (labelCompact[0] != query[0]) return 0.0

        val normalized = label
            .replace(Regex("['’]"), "")
            .replace(Regex("(?<=[a-z0-9])(?=[A-Z])"), " ")
        val wordStarts = mutableSetOf<Int>()
        var compactIdx = 0
        var prevIsBoundary = true
        for (ch in normalized) {
            if (ch.isLetterOrDigit()) {
                if (prevIsBoundary) {
                    wordStarts.add(compactIdx)
                }
                compactIdx++
                prevIsBoundary = false
            } else {
                prevIsBoundary = true
            }
        }

        var qi = 0
        var lastIdx = -1
        var wordStartHits = 0
        for (ci in labelCompact.indices) {
            if (labelCompact[ci] == query[qi]) {
                if (wordStarts.contains(ci)) {
                    wordStartHits++
                }
                lastIdx = ci
                qi++
                if (qi == query.length) break
            }
        }
        if (qi < query.length) return 0.0
        if (query.length >= 3 && wordStartHits < 2) return 0.0

        val compactness = query.length.toDouble() / (lastIdx + 1).toDouble()
        val boundaryBonus = wordStartHits.toDouble() / query.length.toDouble()
        return (0.55 * boundaryBonus + 0.45 * compactness).coerceIn(0.0, 1.0)
    }

    private fun normalizedSimilarity(a: String, b: String): Double {
        if (a.isEmpty() || b.isEmpty()) return 0.0
        if (a == b) return 1.0
        val dist = levenshtein(a, b)
        val maxLen = max(a.length, b.length)
        return (1.0 - dist.toDouble() / maxLen.toDouble()).coerceIn(0.0, 1.0)
    }

    private fun levenshtein(a: String, b: String): Int {
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = min(min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost)
            }
            System.arraycopy(curr, 0, prev, 0, prev.size)
        }
        return prev[b.length]
    }
}