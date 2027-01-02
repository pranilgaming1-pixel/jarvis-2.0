package com.jarvis.app

import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Shader
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import kotlin.math.abs

/**
 * Lightweight draggable floating JARVIS orb button overlay using WindowManager + SYSTEM_ALERT_WINDOW.
 * Tapping summons JARVIS from any screen or app.
 */
class FloatingOrbOverlayService : Service() {
    companion object {
        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var onOrbStateChangedListener: ((Boolean) -> Unit)? = null
    }

    private var windowManager: WindowManager? = null
    private var orbView: FloatingOrbView? = null
    private var layoutParams: WindowManager.LayoutParams? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            isRunning = false
            onOrbStateChangedListener?.invoke(false)
            stopSelf()
            return
        }

        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm
        val sizePx = (56 * resources.displayMetrics.density).toInt()
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            sizePx,
            sizePx,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (resources.displayMetrics.widthPixels - sizePx - (16 * resources.displayMetrics.density).toInt()).coerceAtLeast(12)
            y = (resources.displayMetrics.heightPixels * 0.42f).toInt()
        }
        layoutParams = params

        val view = FloatingOrbView(this)
        view.setOnTouchListener(OrbTouchListener(params, wm) { summonJarvis() })

        try {
            wm.addView(view, params)
            orbView = view
            isRunning = true
            onOrbStateChangedListener?.invoke(true)
        } catch (_: Exception) {
            isRunning = false
            onOrbStateChangedListener?.invoke(false)
            stopSelf()
        }
    }

    private fun summonJarvis() {
        InstantCommandRouter.triggerHapticAck(this, 25L)
        val launch = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("jarvis_summon", true)
        }
        startActivity(launch)
    }

    override fun onDestroy() {
        val view = orbView
        orbView = null
        if (view != null) {
            try {
                windowManager?.removeView(view)
            } catch (_: Exception) {
                // Already removed
            }
        }
        isRunning = false
        onOrbStateChangedListener?.invoke(false)
        super.onDestroy()
    }

    private class OrbTouchListener(
        private val params: WindowManager.LayoutParams,
        private val wm: WindowManager,
        private val onTap: () -> Unit,
    ) : View.OnTouchListener {
        private var initialX = 0
        private var initialY = 0
        private var downRawX = 0f
        private var downRawY = 0f
        private var moved = false

        override fun onTouch(v: View, event: MotionEvent): Boolean {
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    downRawX = event.rawX
                    downRawY = event.rawY
                    moved = false
                    v.animate().scaleX(0.92f).scaleY(0.92f).setDuration(90).start()
                    return true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - downRawX).toInt()
                    val dy = (event.rawY - downRawY).toInt()
                    if (abs(dx) > 10 || abs(dy) > 10) {
                        moved = true
                    }
                    params.x = initialX + dx
                    params.y = initialY + dy
                    try {
                        wm.updateViewLayout(v, params)
                    } catch (_: Exception) {
                        // Ignore layout error
                    }
                    return true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(120).start()
                    if (!moved && event.actionMasked == MotionEvent.ACTION_UP) {
                        v.performClick()
                        onTap()
                    }
                    return true
                }
            }
            return false
        }
    }

    private class FloatingOrbView(context: Context) : View(context) {
        private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 3f * resources.displayMetrics.density
            color = Color.parseColor("#884FC3F7")
        }
        private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.WHITE
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val cx = width / 2f
            val cy = height / 2f
            val radius = (minOf(width, height) / 2f) - (4f * resources.displayMetrics.density)

            glowPaint.shader = RadialGradient(
                cx,
                cy,
                radius,
                intArrayOf(
                    Color.parseColor("#FF7B61FF"),
                    Color.parseColor("#EE4285F4"),
                    Color.parseColor("#33131314"),
                ),
                floatArrayOf(0f, 0.72f, 1f),
                Shader.TileMode.CLAMP,
            )
            canvas.drawCircle(cx, cy, radius, glowPaint)
            canvas.drawCircle(cx, cy, radius * 0.86f, ringPaint)
            canvas.drawCircle(cx, cy, radius * 0.24f, corePaint)
        }
    }
}
