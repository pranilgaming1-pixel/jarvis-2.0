package com.jarvis.app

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
        private const val MIN_FRAME_INTERVAL_MS = 1000L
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
        val projection = try {
            projectionManager.getMediaProjection(resultCode, data)
        } catch (_: SecurityException) {
            null
        } ?: run {
            stopCaptureInternal(notifyHost = true)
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
}