package com.jarvis.app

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
            isClickable = true
            setOnClickListener {
                clearAllHighlights()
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
}