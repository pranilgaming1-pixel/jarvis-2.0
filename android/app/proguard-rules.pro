# Flutter ProGuard Rules
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.embedding.** { *; }
-keep class io.flutter.plugin.common.** { *; }
-keep class io.flutter.plugin.platform.** { *; }

# Sherpa ONNX JNI / Native Library Rules
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keepclassmembers class com.k2fsa.sherpa.onnx.** {
    native <methods>;
    *;
}

# Keep native methods across all plugins
-keepclassmembers class * {
    native <methods>;
}

# Serialization / JSON models
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
