package com.jarvis.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.animation.ValueAnimator
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.animation.DecelerateInterpolator
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

class JarvisAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null

        @Volatile
        var activePackage: String = ""
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val gestureGeneration = AtomicInteger(0)
    private var cursorView: VirtualCursorView? = null
    private var cursorAttached = false
    private var cursorAnimator: ValueAnimator? = null
    private var lastCursorX: Float = -1f
    private var lastCursorY: Float = -1f

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            activePackage = pkg
        }
    }

    override fun onInterrupt() {
        cancelPendingGesturesAndHideCursor()
    }

    override fun onDestroy() {
        cancelPendingGesturesAndHideCursor()
        detachCursorOverlay()
        if (instance === this) instance = null
        super.onDestroy()
    }

    // -------------------------------------------------------------------------
    // Virtual Cursor Overlay (TYPE_ACCESSIBILITY_OVERLAY, touch-pass-through)
    // -------------------------------------------------------------------------

    private fun ensureCursorOverlay(): VirtualCursorView? {
        if (cursorAttached && cursorView != null) {
            return cursorView
        }
        return try {
            val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
            val view = VirtualCursorView(this)
            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.TOP or Gravity.START
            }
            wm.addView(view, params)
            cursorView = view
            cursorAttached = true
            view
        } catch (_: Exception) {
            null
        }
    }

    private fun detachCursorOverlay() {
        val view = cursorView ?: return
        cursorView = null
        cursorAttached = false
        try {
            val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
            wm.removeView(view)
        } catch (_: Exception) {
            // Already removed
        }
    }

    fun moveCursor(
        xNorm: Double,
        yNorm: Double,
        durationMs: Long = 260L,
        onArrived: (() -> Unit)? = null,
    ) {
        val gen = gestureGeneration.get()
        mainHandler.post {
            if (gen != gestureGeneration.get()) return@post
            val (w, h) = realScreenSize()
            val targetX = (xNorm.coerceIn(0.0, 1.0).toFloat() * w).coerceIn(1f, w - 1f)
            val targetY = (yNorm.coerceIn(0.0, 1.0).toFloat() * h).coerceIn(1f, h - 1f)

            val view = ensureCursorOverlay()
            if (view == null) {
                onArrived?.invoke()
                return@post
            }

            if (lastCursorX < 0f || lastCursorY < 0f) {
                lastCursorX = w * 0.5f
                lastCursorY = h * 0.5f
            }

            val startX = lastCursorX
            val startY = lastCursorY
            view.visibility = View.VISIBLE
            view.setCursorPosition(startX, startY, visible = true)

            cursorAnimator?.cancel()
            val anim = ValueAnimator.ofFloat(0f, 1f).apply {
                duration = durationMs.coerceIn(60L, 1200L)
                interpolator = DecelerateInterpolator()
                addUpdateListener { va ->
                    if (gen != gestureGeneration.get()) {
                        va.cancel()
                        return@addUpdateListener
                    }
                    val t = va.animatedFraction
                    val cx = startX + (targetX - startX) * t
                    val cy = startY + (targetY - startY) * t
                    lastCursorX = cx
                    lastCursorY = cy
                    view.setCursorPosition(cx, cy, visible = true)
                }
            }
            cursorAnimator = anim
            anim.start()

            if (onArrived != null) {
                mainHandler.postDelayed({
                    if (gen == gestureGeneration.get()) {
                        lastCursorX = targetX
                        lastCursorY = targetY
                        view.setCursorPosition(targetX, targetY, visible = true)
                        onArrived()
                    }
                }, anim.duration)
            }
        }
    }

    private fun triggerCursorRipple(px: Float, py: Float) {
        val gen = gestureGeneration.get()
        mainHandler.post {
            if (gen != gestureGeneration.get()) return@post
            val view = ensureCursorOverlay() ?: return@post
            view.setCursorPosition(px, py, visible = true)
            view.flashRipple(px, py)
        }
    }

    fun hideCursor() {
        mainHandler.post {
            cursorAnimator?.cancel()
            cursorAnimator = null
            cursorView?.clearAndHide()
        }
    }

    fun cancelPendingGesturesAndHideCursor() {
        gestureGeneration.incrementAndGet()
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.post {
            cursorAnimator?.cancel()
            cursorAnimator = null
            cursorView?.clearAndHide()
            detachCursorOverlay()
        }
    }

    // -------------------------------------------------------------------------
    // Global Actions & Screen Snapshot
    // -------------------------------------------------------------------------

    fun performGlobalAlias(action: String): Boolean {
        val normalized = when (action.lowercase().trim()) {
            "back" -> "BACK"
            "home" -> "HOME"
            "recents" -> "RECENTS"
            "notifications" -> "NOTIFICATIONS"
            "quick_settings" -> "QUICK_SETTINGS"
            "screenshot", "take_screenshot" -> "TAKE_SCREENSHOT"
            "lock", "lock_screen" -> "LOCK_SCREEN"
            else -> action.uppercase().trim()
        }
        return performNamedGlobalAction(normalized)
    }

    fun performNamedGlobalAction(name: String): Boolean {
        val code = when (name.uppercase()) {
            "HOME" -> GLOBAL_ACTION_HOME
            "BACK" -> GLOBAL_ACTION_BACK
            "RECENTS" -> GLOBAL_ACTION_RECENTS
            "NOTIFICATIONS" -> GLOBAL_ACTION_NOTIFICATIONS
            "QUICK_SETTINGS" -> GLOBAL_ACTION_QUICK_SETTINGS
            "TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT else return false
            "LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN else return false
            else -> return false
        }
        return performGlobalAction(code)
    }

    fun getScreenSnapshotJson(limit: Int = 60): String {
        val root = rootInActiveWindow ?: return "[]"
        val array = JSONArray()
        collectSnapshotNodes(root, array, limit)
        return array.toString()
    }

    private fun collectSnapshotNodes(
        node: AccessibilityNodeInfo?,
        out: JSONArray,
        limit: Int,
    ) {
        if (node == null || out.length() >= limit || !node.isVisibleToUser) return
        val text = node.text?.toString()?.trim().orEmpty()
        val desc = node.contentDescription?.toString()?.trim().orEmpty()
        val viewId = node.viewIdResourceName?.substringAfterLast("/")?.trim().orEmpty()
        val pkg = node.packageName?.toString().orEmpty()
        val isMeaningful = text.isNotEmpty() ||
            desc.isNotEmpty() ||
            node.isClickable ||
            node.isEditable ||
            node.isScrollable

        if (isMeaningful) {
            val obj = JSONObject()
                .put("text", text)
                .put("desc", desc)
                .put("id", viewId)
                .put("clickable", node.isClickable)
                .put("checkable", node.isCheckable)
                .put("checked", node.isChecked)
                .put("editable", node.isEditable)
                .put("scrollable", node.isScrollable)
                .put("pkg", pkg)
            out.put(obj)
        }
        for (i in 0 until node.childCount) {
            if (out.length() >= limit) break
            collectSnapshotNodes(node.getChild(i), out, limit)
        }
    }

    fun dumpNodes(limit: Int = 80): List<Map<String, Any>> {
        val root = rootInActiveWindow ?: return emptyList()
        val out = mutableListOf<Map<String, Any>>()
        collectNodes(root, out, limit)
        return out
    }

    private fun collectNodes(
        node: AccessibilityNodeInfo?,
        out: MutableList<Map<String, Any>>,
        limit: Int,
    ) {
        if (node == null || out.size >= limit) return
        val label = node.text?.toString() ?: node.contentDescription?.toString() ?: ""
        if (label.isNotBlank() || node.isClickable || node.isEditable) {
            out.add(
                mapOf(
                    "text" to label,
                    "className" to (node.className?.toString() ?: ""),
                    "clickable" to node.isClickable,
                    "editable" to node.isEditable,
                    "package" to (node.packageName?.toString() ?: ""),
                ),
            )
        }
        for (i in 0 until node.childCount) {
            collectNodes(node.getChild(i), out, limit)
        }
    }

    fun clickByText(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = query.lowercase().trim()
        if (target.isEmpty()) return false
        val matched = findNode(root) { n ->
            if (!n.isVisibleToUser) return@findNode false
            val text = (n.text?.toString() ?: "").lowercase()
            val desc = (n.contentDescription?.toString() ?: "").lowercase()
            val viewId = (n.viewIdResourceName?.substringAfterLast("/") ?: "").lowercase()
            text.contains(target) || desc.contains(target) || viewId.contains(target)
        } ?: return false

        var current: AccessibilityNodeInfo? = matched
        var depth = 0
        while (current != null && depth <= 4) {
            if (current.isClickable) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            current = current.parent
            depth++
        }
        return matched.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    fun submitEditable(): Boolean {
        val root = rootInActiveWindow ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val editable = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
                ?: findNode(root) { n -> n.isEditable && n.isFocused }
                ?: findNode(root) { n -> n.isEditable }
            if (editable != null && editable.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                return true
            }
        }
        val candidates = listOf("search", "go", "done", "send", "submit")
        for (label in candidates) {
            if (clickByText(label)) return true
        }
        return false
    }

    fun openAppViaDrawer(query: String): Boolean {
        val cleaned = query.lowercase().trim()
        if (cleaned.isEmpty()) return false
        performGlobalAction(GLOBAL_ACTION_HOME)
        Thread.sleep(450)
        if (clickByText(cleaned)) return true
        scroll("down")
        Thread.sleep(350)
        return clickByText(cleaned)
    }

    // -------------------------------------------------------------------------
    // Typing Engine (ACTION_SET_TEXT + Clipboard Paste fallback + optional Enter)
    // -------------------------------------------------------------------------

    fun setTextOnEditable(text: String, pressEnter: Boolean = false): Boolean {
        val root = rootInActiveWindow ?: return false
        val editable = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable }
            ?: findNode(root) { n -> n.isEditable && n.isFocused }
            ?: findNode(root) { n -> n.isEditable }
            ?: return false

        // Ensure the field has input focus before typing
        if (!editable.isFocused) {
            editable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        }

        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        var ok = editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)

        // Fallback to clipboard paste if ACTION_SET_TEXT fails (e.g., WebViews / custom inputs)
        if (!ok) {
            ok = try {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("jarvis_input", text))
                editable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                editable.performAction(AccessibilityNodeInfo.ACTION_PASTE)
            } catch (_: Exception) {
                false
            }
        }

        if (ok && pressEnter) {
            mainHandler.postDelayed({ submitEditable() }, 120L)
        }
        return ok
    }

    // -------------------------------------------------------------------------
    // Coordinate Conversion (DisplayMetrics / WindowMetrics) & Gesture Engine
    // -------------------------------------------------------------------------

    private fun realScreenSize(): Pair<Float, Float> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bounds = wm.currentWindowMetrics.bounds
                val w = max(1, bounds.width()).toFloat()
                val h = max(1, bounds.height()).toFloat()
                w to h
            } else {
                @Suppress("DEPRECATION")
                val display = wm.defaultDisplay
                val realMetrics = DisplayMetrics()
                @Suppress("DEPRECATION")
                display.getRealMetrics(realMetrics)
                max(1, realMetrics.widthPixels).toFloat() to max(1, realMetrics.heightPixels).toFloat()
            }
        } catch (_: Exception) {
            val dm: DisplayMetrics = resources.displayMetrics
            max(1, dm.widthPixels).toFloat() to max(1, dm.heightPixels).toFloat()
        }
    }

    private fun normToPx(xNorm: Double, yNorm: Double): Pair<Float, Float> {
        val (w, h) = realScreenSize()
        val px = (xNorm.coerceIn(0.0, 1.0).toFloat() * w).coerceIn(1f, w - 1f)
        val py = (yNorm.coerceIn(0.0, 1.0).toFloat() * h).coerceIn(1f, h - 1f)
        return px to py
    }

    private fun dispatchSingleTap(
        px: Float,
        py: Float,
        durationMs: Long,
        gen: Int,
        onDone: (Boolean) -> Unit,
    ) {
        if (gen != gestureGeneration.get()) {
            onDone(false)
            return
        }
        triggerCursorRipple(px, py)
        val path = Path().apply { moveTo(px, py) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs.coerceIn(20L, 5000L)))
            .build()
        val dispatched = dispatchGesture(
            gesture,
            object : GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    onDone(gen == gestureGeneration.get())
                }

                override fun onCancelled(gestureDescription: GestureDescription?) {
                    onDone(false)
                }
            },
            mainHandler,
        )
        if (!dispatched) onDone(false)
    }

    /** Backwards-compatible synchronous tap helper. */
    fun tapNormalized(xNorm: Double, yNorm: Double): Boolean {
        val (px, py) = normToPx(xNorm, yNorm)
        moveCursor(xNorm, yNorm, durationMs = 180L)
        triggerCursorRipple(px, py)
        val path = Path().apply { moveTo(px, py) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 50))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    /** Moves cursor smoothly to (xNorm, yNorm), flashes ripple, and dispatches a 50ms tap. */
    fun tapPointWithCursor(
        xNorm: Double,
        yNorm: Double,
        onComplete: (Boolean) -> Unit,
    ) {
        val gen = gestureGeneration.get()
        val (px, py) = normToPx(xNorm, yNorm)
        moveCursor(xNorm, yNorm, durationMs = 240L) {
            dispatchSingleTap(px, py, durationMs = 50L, gen = gen, onDone = onComplete)
        }
    }

    /** Moves cursor smoothly to (xNorm, yNorm) and dispatches two 50ms taps 100ms apart. */
    fun doubleTapNormalized(
        xNorm: Double,
        yNorm: Double,
        onComplete: (Boolean) -> Unit,
    ) {
        val gen = gestureGeneration.get()
        val (px, py) = normToPx(xNorm, yNorm)
        moveCursor(xNorm, yNorm, durationMs = 240L) {
            dispatchSingleTap(px, py, durationMs = 50L, gen = gen) { firstOk ->
                if (!firstOk || gen != gestureGeneration.get()) {
                    onComplete(false)
                    return@dispatchSingleTap
                }
                mainHandler.postDelayed({
                    dispatchSingleTap(px, py, durationMs = 50L, gen = gen, onDone = onComplete)
                }, 100L)
            }
        }
    }

    /** Moves cursor smoothly to (xNorm, yNorm), flashes ripple, and dispatches a long press (default 600ms). */
    fun longPressNormalized(
        xNorm: Double,
        yNorm: Double,
        durationMs: Long = 600L,
        onComplete: (Boolean) -> Unit,
    ) {
        val gen = gestureGeneration.get()
        val (px, py) = normToPx(xNorm, yNorm)
        val clampedDuration = durationMs.coerceIn(300L, 5000L)
        moveCursor(xNorm, yNorm, durationMs = 240L) {
            dispatchSingleTap(px, py, durationMs = clampedDuration, gen = gen, onDone = onComplete)
        }
    }

    /** Moves cursor to start, then drags/swipes along a smooth Path to end while animating the cursor. */
    fun dragOrSwipeNormalized(
        x1Norm: Double,
        y1Norm: Double,
        x2Norm: Double,
        y2Norm: Double,
        durationMs: Long = 350L,
        onComplete: (Boolean) -> Unit,
    ) {
        val gen = gestureGeneration.get()
        val (startX, startY) = normToPx(x1Norm, y1Norm)
        val (endX, endY) = normToPx(x2Norm, y2Norm)
        val clampedDuration = durationMs.coerceIn(100L, 3000L)

        moveCursor(x1Norm, y1Norm, durationMs = 180L) {
            if (gen != gestureGeneration.get()) {
                onComplete(false)
                return@moveCursor
            }
            moveCursor(x2Norm, y2Norm, durationMs = clampedDuration)
            val path = Path().apply {
                moveTo(startX, startY)
                lineTo(endX, endY)
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, clampedDuration))
                .build()
            val dispatched = dispatchGesture(
                gesture,
                object : GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription?) {
                        onComplete(gen == gestureGeneration.get())
                    }

                    override fun onCancelled(gestureDescription: GestureDescription?) {
                        onComplete(false)
                    }
                },
                mainHandler,
            )
            if (!dispatched) onComplete(false)
        }
    }

    fun scroll(direction: String): Boolean {
        val (w, h) = realScreenSize()
        val startX: Float
        val startY: Float
        val endX: Float
        val endY: Float
        when (direction.lowercase().trim()) {
            "up" -> {
                startX = w * 0.5f
                startY = h * 0.30f
                endX = w * 0.5f
                endY = h * 0.75f
            }
            "left" -> {
                startX = w * 0.80f
                startY = h * 0.5f
                endX = w * 0.20f
                endY = h * 0.5f
            }
            "right" -> {
                startX = w * 0.20f
                startY = h * 0.5f
                endX = w * 0.80f
                endY = h * 0.5f
            }
            else -> {
                startX = w * 0.5f
                startY = h * 0.72f
                endX = w * 0.5f
                endY = h * 0.25f
            }
        }
        val path = Path().apply {
            moveTo(startX, startY)
            lineTo(endX, endY)
        }
        moveCursor((startX / w).toDouble(), (startY / h).toDouble(), durationMs = 120L) {
            moveCursor((endX / w).toDouble(), (endY / h).toDouble(), durationMs = 320L)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 320))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findNode(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean,
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = findNode(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }

    // -------------------------------------------------------------------------
    // Smooth Touch-Pass-Through Cursor View
    // -------------------------------------------------------------------------

    private class VirtualCursorView(context: Context) : View(context) {
        private var cursorX = 0f
        private var cursorY = 0f
        private var cursorVisible = false
        private var rippleX = 0f
        private var rippleY = 0f
        private var rippleProgress = 1f
        private var rippleAnimator: ValueAnimator? = null

        private val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#334FC3F7")
        }
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 5f
            color = Color.parseColor("#FF4FC3F7")
        }
        private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.WHITE
            setShadowLayer(10f, 0f, 0f, Color.parseColor("#AA000000"))
        }
        private val ripplePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 6f
            color = Color.parseColor("#FF4FC3F7")
        }

        init {
            setLayerType(LAYER_TYPE_SOFTWARE, null)
        }

        fun setCursorPosition(x: Float, y: Float, visible: Boolean) {
            cursorX = x
            cursorY = y
            cursorVisible = visible
            invalidate()
        }

        fun flashRipple(x: Float, y: Float) {
            rippleX = x
            rippleY = y
            rippleAnimator?.cancel()
            rippleAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
                duration = 380L
                interpolator = DecelerateInterpolator()
                addUpdateListener { va ->
                    rippleProgress = va.animatedFraction
                    invalidate()
                }
                start()
            }
        }

        fun clearAndHide() {
            rippleAnimator?.cancel()
            rippleAnimator = null
            rippleProgress = 1f
            cursorVisible = false
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            if (rippleProgress < 1f) {
                val radius = 22f + rippleProgress * 64f
                val alpha = ((1f - rippleProgress) * 255f).toInt().coerceIn(0, 255)
                ripplePaint.alpha = alpha
                canvas.drawCircle(rippleX, rippleY, radius, ripplePaint)
            }
            if (!cursorVisible) return
            canvas.drawCircle(cursorX, cursorY, 26f, haloPaint)
            canvas.drawCircle(cursorX, cursorY, 16f, ringPaint)
            canvas.drawCircle(cursorX, cursorY, 6f, corePaint)
        }
    }
}