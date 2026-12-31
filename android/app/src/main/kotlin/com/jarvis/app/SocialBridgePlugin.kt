package com.jarvis.app

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

class SocialBridgePlugin(private val context: Context) : MethodChannel.MethodCallHandler {
    companion object {
        private const val CHANNEL = "com.jarvis.app/social"

        fun register(messenger: BinaryMessenger, context: Context) {
            MethodChannel(messenger, CHANNEL).setMethodCallHandler(SocialBridgePlugin(context))
        }
    }

    private val handler = Handler(Looper.getMainLooper())

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "openPackage" -> {
                val pkg = call.argument<String>("packageName") ?: ""
                val intent = context.packageManager.getLaunchIntentForPackage(pkg)
                if (intent == null) {
                    result.success(false)
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    result.success(true)
                }
            }
            "dumpUiNodes" -> {
                val nodes = JarvisAccessibilityService.instance?.dumpNodes() ?: emptyList()
                result.success(nodes)
            }
            "clickNodeByText" -> {
                val text = call.argument<String>("text") ?: ""
                result.success(JarvisAccessibilityService.instance?.clickByText(text) ?: false)
            }
            "typeText" -> {
                val text = call.argument<String>("text") ?: ""
                result.success(JarvisAccessibilityService.instance?.setTextOnEditable(text) ?: false)
            }
            "scrollScreen" -> {
                val direction = call.argument<String>("direction") ?: "down"
                result.success(JarvisAccessibilityService.instance?.scroll(direction) ?: false)
            }
            "waitForPackage" -> {
                val targetPkg = call.argument<String>("packageName") ?: ""
                val timeoutMs = (call.argument<Int>("timeoutMs") ?: 4000).toLong()
                waitForPackageAsync(targetPkg, timeoutMs, result)
            }
            else -> result.notImplemented()
        }
    }

    private fun waitForPackageAsync(
        targetPkg: String,
        timeoutMs: Long,
        result: MethodChannel.Result
    ) {
        val deadline = System.currentTimeMillis() + timeoutMs
        val poller = object : Runnable {
            override fun run() {
                if (JarvisAccessibilityService.activePackage == targetPkg) {
                    result.success(true)
                } else if (System.currentTimeMillis() >= deadline) {
                    result.success(false)
                } else {
                    handler.postDelayed(this, 180)
                }
            }
        }
        handler.post(poller)
    }
}