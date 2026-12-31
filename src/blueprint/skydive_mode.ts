import type { BlueprintFile } from '../engine/types';

export const SKYDIVE_MODE_FILES: BlueprintFile[] = [
  {
    id: 'p5-skydive-controller',
    path: 'lib/skydive/skydive_controller.dart',
    phase: 5,
    language: 'dart',
    title: 'SkydiveController',
    summary:
      'Flutter MethodChannel("com.jarvis.app/skydive") controller streaming 1-2 FPS memory-only 720px JPEG frames to Gemini Live mediaChunks and driving the floating HUD pill & touch-pass-through annotations.',
    content: `import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../brain/gemini_live_bridge.dart';
import '../brain/self_healer.dart';
import '../phone/phone_brain.dart';

class SkydiveOverlayPalette {
  final String key;
  final String label;

  const SkydiveOverlayPalette({
    required this.key,
    required this.label,
  });
}

class SkydiveController extends ChangeNotifier {
  static const MethodChannel _channel = MethodChannel('com.jarvis.app/skydive');

  static const List<SkydiveOverlayPalette> palettes = <SkydiveOverlayPalette>[
    SkydiveOverlayPalette(key: 'obsidian', label: 'Dark Obsidian'),
    SkydiveOverlayPalette(key: 'midnight', label: 'Midnight Blue'),
    SkydiveOverlayPalette(key: 'amber', label: 'High-Contrast Amber'),
    SkydiveOverlayPalette(key: 'emerald', label: 'Emerald Dark'),
    SkydiveOverlayPalette(key: 'light', label: 'Light Frost'),
  ];

  final PhoneBrain phoneBrain;
  final SelfHealer? selfHealer;
  final Future<bool> Function() ensureLiveSession;
  final Future<void> Function(String base64Jpeg) onForwardScreenFrame;
  final VoidCallback? onInstantStop;
  final Future<void> Function(String message)? onSpeakStatus;

  bool _active = false;
  bool _starting = false;
  String _statusCaption = 'Skydive ready';
  String _overlayColorKey = 'obsidian';
  int _framesStreamed = 0;

  SkydiveController({
    required this.phoneBrain,
    required this.ensureLiveSession,
    required this.onForwardScreenFrame,
    this.selfHealer,
    this.onInstantStop,
    this.onSpeakStatus,
  }) {
    _channel.setMethodCallHandler(_handleNativeCall);
  }

  bool get isActive => _active;
  bool get isStarting => _starting;
  String get statusCaption => _statusCaption;
  String get overlayColorKey => _overlayColorKey;
  int get framesStreamed => _framesStreamed;

  Future<dynamic> _handleNativeCall(MethodCall call) async {
    switch (call.method) {
      case 'onScreenFrame':
        final base64Jpeg = call.arguments as String?;
        if (_active && base64Jpeg != null && base64Jpeg.isNotEmpty) {
          _framesStreamed++;
          await onForwardScreenFrame(base64Jpeg);
        }
        return null;

      case 'onSkydiveStopPressed':
        debugPrint('SKYDIVE_STOP_HUD: floating_stop_pressed');
        await stopSkydive(haltLiveTurn: true);
        onInstantStop?.call();
        return null;

      case 'onSkydiveColorCycled':
        final nextKey = (call.arguments as String? ?? '').trim();
        if (nextKey.isNotEmpty) {
          _overlayColorKey = nextKey;
          notifyListeners();
        }
        return null;

      case 'onProjectionDenied':
        _starting = false;
        _active = false;
        _statusCaption = 'Screen capture permission declined';
        debugPrint('SKYDIVE_ERR: media_projection_denied');
        notifyListeners();
        unawaited(onSpeakStatus?.call('Screen capture permission was cancelled.'));
        return null;

      default:
        return null;
    }
  }

  Future<bool> toggleSkydive() async {
    if (_active) {
      await stopSkydive(haltLiveTurn: true);
      return false;
    }
    return startSkydive();
  }

  /// Starts Gemini Live + Android MediaProjection foreground screen streaming + floating overlay.
  Future<bool> startSkydive() async {
    if (_active || _starting) return _active;
    _starting = true;
    _statusCaption = 'Starting Skydive...';
    notifyListeners();

    try {
      final special = await phoneBrain.getSpecialPermissionStatus();
      if (special['overlay'] != true) {
        _statusCaption = 'Enable Display Over Other Apps for HUD';
        notifyListeners();
        await phoneBrain.openOverlaySettings();
        _starting = false;
        notifyListeners();
        unawaited(
          onSpeakStatus?.call(
            'Please turn on Display over other apps so JARVIS can show the floating Skydive overlay.',
          ),
        );
        return false;
      }

      final liveReady = await ensureLiveSession();
      if (!liveReady) {
        _starting = false;
        _statusCaption = 'Skydive needs Gemini Live online';
        notifyListeners();
        unawaited(
          onSpeakStatus?.call(
            'Skydive requires an active internet connection and Gemini API key.',
          ),
        );
        return false;
      }

      _framesStreamed = 0;
      final started = await _channel.invokeMethod<bool>(
            'startSkydive',
            <String, dynamic>{
              'colorKey': _overlayColorKey,
              'caption': 'Watching screen...',
            },
          ) ??
          false;

      if (!started) {
        _starting = false;
        _active = false;
        _statusCaption = 'Could not start screen capture';
        notifyListeners();
        return false;
      }

      _starting = false;
      _active = true;
      _statusCaption = 'Watching screen...';
      debugPrint('SKYDIVE_STARTED: color=$_overlayColorKey');
      notifyListeners();
      return true;
    } catch (err) {
      _starting = false;
      _active = false;
      _statusCaption = 'Skydive failed to start';
      debugPrint('SKYDIVE_ERR: $err');
      notifyListeners();
      return false;
    }
  }

  /// Immediately clears pending actions, stops MediaProjection, removes overlay, and halts Gemini audio.
  Future<void> stopSkydive({bool haltLiveTurn = true}) async {
    _starting = false;
    final wasActive = _active;
    _active = false;
    _statusCaption = 'Skydive stopped';
    selfHealer?.requestAbort();
    phoneBrain.requestAbortToggle();
    if (haltLiveTurn) {
      onInstantStop?.call();
    }
    try {
      await _channel.invokeMethod<bool>('stopSkydive');
    } catch (err) {
      debugPrint('SKYDIVE_ERR: stop_failed=$err');
    }
    if (wasActive) {
      debugPrint('SKYDIVE_STOPPED: frames=$_framesStreamed');
    }
    notifyListeners();
  }

  Future<bool> drawHighlight({
    required double xNorm,
    required double yNorm,
    double radiusNorm = 0.08,
    String label = '',
  }) async {
    if (!_active) return false;
    final x = xNorm.clamp(0.0, 1.0);
    final y = yNorm.clamp(0.0, 1.0);
    final r = radiusNorm.clamp(0.03, 0.28);
    try {
      final ok = await _channel.invokeMethod<bool>(
            'drawHighlight',
            <String, dynamic>{
              'x': x,
              'y': y,
              'radius': r,
              'label': label.trim(),
            },
          ) ??
          false;
      if (label.trim().isNotEmpty) {
        await updateCaption('Look at: \${label.trim()}');
      }
      debugPrint('SKYDIVE_HIGHLIGHT: x=$x y=$y label="$label" ok=$ok');
      return ok;
    } catch (_) {
      return false;
    }
  }

  Future<void> clearHighlights() async {
    try {
      await _channel.invokeMethod<bool>('clearHighlights');
    } catch (_) {}
  }

  Future<void> updateCaption(String caption) async {
    final clean = caption.trim();
    if (clean.isEmpty) return;
    _statusCaption = clean;
    notifyListeners();
    if (!_active) return;
    try {
      await _channel.invokeMethod<bool>(
        'updateCaption',
        <String, dynamic>{'caption': clean},
      );
    } catch (_) {}
  }

  /// Cycles or sets a readable overlay HUD color theme ("Change overlay color").
  Future<String> cycleOverlayColor([String? requestedColor]) async {
    var nextKey = '';
    if (requestedColor != null && requestedColor.trim().isNotEmpty) {
      final norm = requestedColor.toLowerCase().trim();
      for (final p in palettes) {
        if (norm.contains(p.key) || norm.contains(p.label.toLowerCase())) {
          nextKey = p.key;
          break;
        }
      }
    }
    if (nextKey.isEmpty) {
      final idx = palettes.indexWhere((p) => p.key == _overlayColorKey);
      nextKey = palettes[(idx + 1) % palettes.length].key;
    }

    _overlayColorKey = nextKey;
    notifyListeners();
    try {
      await _channel.invokeMethod<String>(
        'setOverlayColor',
        <String, dynamic>{'colorKey': nextKey},
      );
    } catch (_) {}

    final label = palettes.firstWhere((p) => p.key == nextKey).label;
    debugPrint('SKYDIVE_COLOR: $nextKey');
    return label;
  }

  /// Helper invoked by GeminiLiveBridge when streaming live JPEG frames at 1-2 FPS.
  static void forwardFrameToBridge(GeminiLiveBridge bridge, String base64Jpeg) {
    bridge.sendScreenFrameBase64(base64Jpeg);
  }
}`,
  },
  {
    id: 'p6-skydive-screen-svc',
    path: 'android/app/src/main/kotlin/com/jarvis/app/SkydiveScreenService.kt',
    phase: 6,
    language: 'kotlin',
    title: 'SkydiveScreenService.kt',
    summary:
      'Foreground MediaProjection + VirtualDisplay + ImageReader service capturing 720px JPEG frames (quality 60) in memory at ~1.4 FPS without disk writes.',
    content: `package com.jarvis.app

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.util.Base64
import android.view.WindowManager
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class SkydiveScreenService : Service() {
    companion object {
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
        private const val CHANNEL_ID = "jarvis_skydive_channel"
        private const val NOTIFICATION_ID = 4201
        private const val MIN_FRAME_INTERVAL_MS = 700L
        private const val TARGET_WIDTH_PX = 720
        private const val JPEG_QUALITY = 60

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var frameListener: ((String) -> Unit)? = null

        @Volatile
        var stopListener: (() -> Unit)? = null
    }

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val capturing = AtomicBoolean(false)
    private var lastFrameSentMs = 0L

    private val projectionCallback = object : MediaProjection.Callback() {
        override fun onStop() {
            mainHandler.post {
                stopCaptureInternal(notifyHost = true)
                stopSelf()
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForegroundNotification()

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        startProjectionCapture(resultCode, resultData)
        return START_NOT_STICKY
    }

    private fun startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Skydive Screen Control",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(channel)
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val notification = builder
            .setContentTitle("JARVIS Skydive Live")
            .setContentText("Streaming screen frames to JARVIS in memory")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun resolveScreenDimensions(): Triple<Int, Int, Int> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val dm = resources.displayMetrics
        val rawW: Int
        val rawH: Int
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            rawW = max(1, bounds.width())
            rawH = max(1, bounds.height())
        } else {
            @Suppress("DEPRECATION")
            val display = wm.defaultDisplay
            val realMetrics = android.util.DisplayMetrics()
            @Suppress("DEPRECATION")
            display.getRealMetrics(realMetrics)
            rawW = max(1, realMetrics.widthPixels)
            rawH = max(1, realMetrics.heightPixels)
        }

        val targetW = min(TARGET_WIDTH_PX, rawW).let { if (it % 2 == 0) it else it - 1 }.coerceAtLeast(2)
        val scale = targetW.toFloat() / rawW.toFloat()
        val targetH = (rawH * scale).roundToInt().let { if (it % 2 == 0) it else it - 1 }.coerceAtLeast(2)
        return Triple(targetW, targetH, dm.densityDpi)
    }

    private fun startProjectionCapture(resultCode: Int, data: Intent) {
        stopCaptureInternal(notifyHost = false)

        val projectionManager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = projectionManager.getMediaProjection(resultCode, data) ?: run {
            stopSelf()
            return
        }

        val thread = HandlerThread("jarvis-skydive-capture").apply { start() }
        val handler = Handler(thread.looper)
        captureThread = thread
        captureHandler = handler

        val (targetW, targetH, densityDpi) = resolveScreenDimensions()
        val reader = ImageReader.newInstance(targetW, targetH, PixelFormat.RGBA_8888, 2)

        mediaProjection = projection
        imageReader = reader
        isRunning = true

        projection.registerCallback(projectionCallback, handler)

        reader.setOnImageAvailableListener({ imgReader ->
            val image = imgReader.acquireLatestImage() ?: return@setOnImageAvailableListener
            try {
                val now = System.currentTimeMillis()
                if (!capturing.compareAndSet(false, true)) {
                    return@setOnImageAvailableListener
                }
                if (now - lastFrameSentMs < MIN_FRAME_INTERVAL_MS) {
                    capturing.set(false)
                    return@setOnImageAvailableListener
                }

                val plane = image.planes.firstOrNull()
                if (plane == null) {
                    capturing.set(false)
                    return@setOnImageAvailableListener
                }

                val width = image.width
                val height = image.height
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * width
                val paddedWidth = width + rowPadding / pixelStride

                val rawBitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
                rawBitmap.copyPixelsFromBuffer(plane.buffer)

                val croppedBitmap = if (paddedWidth != width) {
                    Bitmap.createBitmap(rawBitmap, 0, 0, width, height)
                } else {
                    rawBitmap
                }

                val jpegStream = ByteArrayOutputStream()
                croppedBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, jpegStream)
                val base64Jpeg = Base64.encodeToString(jpegStream.toByteArray(), Base64.NO_WRAP)

                if (croppedBitmap !== rawBitmap) {
                    croppedBitmap.recycle()
                }
                rawBitmap.recycle()
                jpegStream.close()

                lastFrameSentMs = now
                capturing.set(false)

                mainHandler.post {
                    if (isRunning) {
                        frameListener?.invoke(base64Jpeg)
                    }
                }
            } catch (_: Exception) {
                capturing.set(false)
            } finally {
                image.close()
            }
        }, handler)

        virtualDisplay = projection.createVirtualDisplay(
            "JarvisSkydiveDisplay",
            targetW,
            targetH,
            densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            handler
        )
    }

    private fun stopCaptureInternal(notifyHost: Boolean) {
        val wasRunning = isRunning
        isRunning = false
        capturing.set(false)

        try {
            virtualDisplay?.release()
        } catch (_: Exception) {}
        virtualDisplay = null

        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
        } catch (_: Exception) {}
        imageReader = null

        try {
            mediaProjection?.unregisterCallback(projectionCallback)
            mediaProjection?.stop()
        } catch (_: Exception) {}
        mediaProjection = null

        try {
            captureThread?.quitSafely()
        } catch (_: Exception) {}
        captureThread = null
        captureHandler = null

        if (notifyHost && wasRunning) {
            stopListener?.invoke()
        }
    }

    override fun onDestroy() {
        stopCaptureInternal(notifyHost = false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        super.onDestroy()
    }
}`,
  },
  {
    id: 'p6-skydive-overlay-svc',
    path: 'android/app/src/main/kotlin/com/jarvis/app/SkydiveOverlayService.kt',
    phase: 6,
    language: 'kotlin',
    title: 'SkydiveOverlayService.kt',
    summary:
      'Floating HUD overlay (SYSTEM_ALERT_WINDOW) with compact draggable status pill + red STOP button + customizable color themes and fullscreen touch-pass-through circle/label annotation layer.',
    content: `package com.jarvis.app

import android.animation.ValueAnimator
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

class SkydiveOverlayService : Service() {
    data class HighlightBox(
        val xNorm: Float,
        val yNorm: Float,
        val radiusNorm: Float,
        val label: String,
    )

    data class HudPalette(
        val key: String,
        val bgColor: Int,
        val borderColor: Int,
        val textColor: Int,
        val badgeColor: Int,
        val ringColor: Int,
    )

    companion object {
        private val mainHandler = Handler(Looper.getMainLooper())

        @Volatile
        var instance: SkydiveOverlayService? = null

        @Volatile
        var onStopButtonListener: (() -> Unit)? = null

        @Volatile
        var onColorChangedListener: ((String) -> Unit)? = null

        private val palettes = listOf(
            HudPalette(
                key = "obsidian",
                bgColor = Color.parseColor("#E616181C"),
                borderColor = Color.parseColor("#668AB4F8"),
                textColor = Color.parseColor("#F1F3F4"),
                badgeColor = Color.parseColor("#8AB4F8"),
                ringColor = Color.parseColor("#4FC3F7"),
            ),
            HudPalette(
                key = "midnight",
                bgColor = Color.parseColor("#EB0D1B3E"),
                borderColor = Color.parseColor("#8064B5F6"),
                textColor = Color.parseColor("#E3F2FD"),
                badgeColor = Color.parseColor("#64B5F6"),
                ringColor = Color.parseColor("#80D8FF"),
            ),
            HudPalette(
                key = "amber",
                bgColor = Color.parseColor("#F01F1800"),
                borderColor = Color.parseColor("#CCFFD54F"),
                textColor = Color.parseColor("#FFF8E1"),
                badgeColor = Color.parseColor("#FFD54F"),
                ringColor = Color.parseColor("#FFE082"),
            ),
            HudPalette(
                key = "emerald",
                bgColor = Color.parseColor("#EB0C261B"),
                borderColor = Color.parseColor("#8081C995"),
                textColor = Color.parseColor("#E6F4EA"),
                badgeColor = Color.parseColor("#81C995"),
                ringColor = Color.parseColor("#69F0AE"),
            ),
            HudPalette(
                key = "light",
                bgColor = Color.parseColor("#F2F5F7FA"),
                borderColor = Color.parseColor("#993C4043"),
                textColor = Color.parseColor("#1F1F1F"),
                badgeColor = Color.parseColor("#1A73E8"),
                ringColor = Color.parseColor("#1A73E8"),
            ),
        )

        fun drawHighlight(xNorm: Float, yNorm: Float, radiusNorm: Float, label: String): Boolean {
            val svc = instance ?: return false
            mainHandler.post {
                svc.addOrSetHighlight(xNorm, yNorm, radiusNorm, label)
            }
            return true
        }

        fun clearHighlights() {
            val svc = instance ?: return
            mainHandler.post {
                svc.clearAllHighlights()
            }
        }

        fun updateCaption(caption: String) {
            val svc = instance ?: return
            mainHandler.post {
                svc.setCaptionText(caption)
            }
        }

        fun setThemeColor(colorKey: String): String {
            val matched = palettes.firstOrNull { it.key.equals(colorKey, ignoreCase = true) } ?: palettes.first()
            val svc = instance
            if (svc != null) {
                mainHandler.post {
                    svc.applyPalette(matched)
                }
            }
            return matched.key
        }

        fun cycleThemeColor(): String {
            val svc = instance ?: return palettes.first().key
            val next = svc.nextPalette()
            mainHandler.post {
                svc.applyPalette(next)
            }
            onColorChangedListener?.invoke(next.key)
            return next.key
        }
    }

    private lateinit var windowManager: WindowManager
    private var annotationView: AnnotationCanvasView? = null
    private var hudContainer: LinearLayout? = null
    private var hudParams: WindowManager.LayoutParams? = null
    private var badgeView: TextView? = null
    private var captionView: TextView? = null
    private var colorChipView: TextView? = null
    private var stopButtonView: TextView? = null
    private var activePalette: HudPalette = palettes.first()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            attachAnnotationLayer()
            attachStatusHudPill()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val colorKey = intent?.getStringExtra("colorKey") ?: "obsidian"
        val caption = intent?.getStringExtra("caption") ?: "Watching screen..."
        activePalette = palettes.firstOrNull { it.key.equals(colorKey, ignoreCase = true) } ?: palettes.first()
        applyPalette(activePalette)
        setCaptionText(caption)
        return START_NOT_STICKY
    }

    private fun overlayWindowType(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
    }

    private fun dp(value: Float): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            resources.displayMetrics
        ).toInt()
    }

    private fun attachAnnotationLayer() {
        val canvasView = AnnotationCanvasView(this)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        annotationView = canvasView
        windowManager.addView(canvasView, params)
    }

    private fun attachStatusHudPill() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12f), dp(8f), dp(10f), dp(8f))
            elevation = dp(8f).toFloat()
        }

        val badge = TextView(this).apply {
            text = "● SKYDIVE LIVE"
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, 0, dp(8f), 0)
        }

        val caption = TextView(this).apply {
            text = "Watching screen..."
            textSize = 12f
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            maxWidth = dp(155f)
            setPadding(0, 0, dp(8f), 0)
        }

        val colorBtn = TextView(this).apply {
            text = "◐"
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(dp(8f), dp(4f), dp(8f), dp(4f))
            setOnClickListener {
                cycleThemeColor()
            }
        }

        val stopBtn = TextView(this).apply {
            text = "STOP"
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.WHITE)
            setPadding(dp(11f), dp(5f), dp(11f), dp(5f))
            background = GradientDrawable().apply {
                cornerRadius = dp(999f).toFloat()
                setColor(Color.parseColor("#EA4335"))
            }
            setOnClickListener {
                onStopButtonListener?.invoke()
            }
        }

        container.addView(badge)
        container.addView(caption)
        container.addView(colorBtn)
        container.addView(stopBtn)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            x = 0
            y = dp(42f)
        }

        var initialX = 0
        var initialY = 0
        var touchStartX = 0f
        var touchStartY = 0f

        container.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchStartX).toInt()
                    val dy = (event.rawY - touchStartY).toInt()
                    if (abs(dx) > 4 || abs(dy) > 4) {
                        params.x = initialX + dx
                        params.y = initialY + dy
                        windowManager.updateViewLayout(container, params)
                    }
                    true
                }
                else -> false
            }
        }

        hudContainer = container
        hudParams = params
        badgeView = badge
        captionView = caption
        colorChipView = colorBtn
        stopButtonView = stopBtn

        windowManager.addView(container, params)
        applyPalette(activePalette)
    }

    private fun nextPalette(): HudPalette {
        val idx = palettes.indexOfFirst { it.key == activePalette.key }
        return palettes[(idx + 1) % palettes.size]
    }

    private fun applyPalette(palette: HudPalette) {
        activePalette = palette
        hudContainer?.background = GradientDrawable().apply {
            cornerRadius = dp(999f).toFloat()
            setColor(palette.bgColor)
            setStroke(dp(1.2f), palette.borderColor)
        }
        badgeView?.setTextColor(palette.badgeColor)
        captionView?.setTextColor(palette.textColor)
        colorChipView?.setTextColor(palette.textColor)
        annotationView?.setRingColor(palette.ringColor)
    }

    private fun setCaptionText(caption: String) {
        captionView?.text = caption.trim().ifEmpty { "Watching screen..." }
    }

    private fun addOrSetHighlight(xNorm: Float, yNorm: Float, radiusNorm: Float, label: String) {
        annotationView?.setHighlight(
            HighlightBox(
                xNorm = xNorm.coerceIn(0f, 1f),
                yNorm = yNorm.coerceIn(0f, 1f),
                radiusNorm = radiusNorm.coerceIn(0.03f, 0.28f),
                label = label
            )
        )
    }

    private fun clearAllHighlights() {
        annotationView?.clear()
    }

    override fun onDestroy() {
        instance = null
        try {
            annotationView?.disposeAnimator()
            annotationView?.let { windowManager.removeView(it) }
        } catch (_: Exception) {}
        annotationView = null

        try {
            hudContainer?.let { windowManager.removeView(it) }
        } catch (_: Exception) {}
        hudContainer = null
        hudParams = null
        super.onDestroy()
    }

    private inner class AnnotationCanvasView(context: Context) : View(context) {
        private val highlights = mutableListOf<HighlightBox>()
        private var pulseProgress = 0f
        private var ringColor = palettes.first().ringColor

        private val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = dp(10f).toFloat()
        }
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = dp(3.5f).toFloat()
        }
        private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
        }
        private val labelBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#E616181C")
        }
        private val labelBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = dp(1.2f).toFloat()
        }
        private val labelTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 13f, resources.displayMetrics)
            typeface = Typeface.DEFAULT_BOLD
        }

        private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1200L
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            addUpdateListener {
                pulseProgress = it.animatedValue as Float
                if (highlights.isNotEmpty()) invalidate()
            }
            start()
        }

        fun setRingColor(color: Int) {
            ringColor = color
            invalidate()
        }

        fun setHighlight(box: HighlightBox) {
            highlights.clear()
            highlights.add(box)
            invalidate()
        }

        fun clear() {
            highlights.clear()
            invalidate()
        }

        fun disposeAnimator() {
            animator.cancel()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            if (highlights.isEmpty()) return

            val w = width.toFloat().coerceAtLeast(1f)
            val h = height.toFloat().coerceAtLeast(1f)
            val minDim = min(w, h)

            haloPaint.color = Color.argb(
                (70 + (pulseProgress * 65)).toInt(),
                Color.red(ringColor),
                Color.green(ringColor),
                Color.blue(ringColor)
            )
            ringPaint.color = ringColor
            labelBorderPaint.color = ringColor
            fillPaint.color = Color.argb(
                32,
                Color.red(ringColor),
                Color.green(ringColor),
                Color.blue(ringColor)
            )

            for (item in highlights) {
                val cx = item.xNorm * w
                val cy = item.yNorm * h
                val baseR = max(dp(24f).toFloat(), item.radiusNorm * minDim)
                val pulseR = baseR * (1f + pulseProgress * 0.14f)

                canvas.drawCircle(cx, cy, baseR, fillPaint)
                canvas.drawCircle(cx, cy, pulseR, haloPaint)
                canvas.drawCircle(cx, cy, baseR, ringPaint)

                if (item.label.isNotBlank()) {
                    val padH = dp(10f).toFloat()
                    val padV = dp(6f).toFloat()
                    val textW = labelTextPaint.measureText(item.label)
                    val fm = labelTextPaint.fontMetrics
                    val textH = fm.descent - fm.ascent
                    val boxW = textW + padH * 2f
                    val boxH = textH + padV * 2f

                    val margin = dp(10f).toFloat()
                    val left = (cx - boxW / 2f).coerceIn(margin, max(margin, w - boxW - margin))
                    var top = cy - baseR - boxH - dp(8f)
                    if (top < dp(60f)) {
                        top = min(h - boxH - margin, cy + baseR + dp(8f))
                    }
                    val rect = RectF(left, top, left + boxW, top + boxH)
                    canvas.drawRoundRect(rect, dp(10f).toFloat(), dp(10f).toFloat(), labelBgPaint)
                    canvas.drawRoundRect(rect, dp(10f).toFloat(), dp(10f).toFloat(), labelBorderPaint)
                    canvas.drawText(item.label, left + padH, top + padV - fm.ascent, labelTextPaint)
                }
            }
        }
    }
}`,
  },
];
