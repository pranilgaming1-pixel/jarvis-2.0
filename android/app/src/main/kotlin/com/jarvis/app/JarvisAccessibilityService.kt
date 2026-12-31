package com.jarvis.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

class JarvisAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null

        @Volatile
        var activePackage: String = ""
    }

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

    override fun onInterrupt() {}

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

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
        limit: Int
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
        limit: Int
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
                    "package" to (node.packageName?.toString() ?: "")
                )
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
            val editable = findNode(root) { n -> n.isEditable && n.isFocused }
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

    fun setTextOnEditable(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val editable = findNode(root) { n -> n.isEditable && n.isFocused }
            ?: findNode(root) { n -> n.isEditable }
            ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun realScreenSize(): Pair<Float, Float> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            max(1, bounds.width()).toFloat() to max(1, bounds.height()).toFloat()
        } else {
            @Suppress("DEPRECATION")
            val display = wm.defaultDisplay
            val realMetrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            display.getRealMetrics(realMetrics)
            max(1, realMetrics.widthPixels).toFloat() to max(1, realMetrics.heightPixels).toFloat()
        }
    }

    fun tapNormalized(xNorm: Double, yNorm: Double): Boolean {
        val (w, h) = realScreenSize()
        val px = (xNorm.coerceIn(0.0, 1.0).toFloat() * w).coerceIn(1f, w - 1f)
        val py = (yNorm.coerceIn(0.0, 1.0).toFloat() * h).coerceIn(1f, h - 1f)
        val path = Path().apply {
            moveTo(px, py)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 50))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun scroll(direction: String): Boolean {
        val (w, h) = realScreenSize()
        val path = Path()
        when (direction.lowercase().trim()) {
            "up" -> {
                path.moveTo(w * 0.5f, h * 0.30f)
                path.lineTo(w * 0.5f, h * 0.75f)
            }
            "left" -> {
                path.moveTo(w * 0.80f, h * 0.5f)
                path.lineTo(w * 0.20f, h * 0.5f)
            }
            "right" -> {
                path.moveTo(w * 0.20f, h * 0.5f)
                path.lineTo(w * 0.80f, h * 0.5f)
            }
            else -> {
                path.moveTo(w * 0.5f, h * 0.72f)
                path.lineTo(w * 0.5f, h * 0.25f)
            }
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 320))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findNode(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = findNode(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }
}