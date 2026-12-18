# ProGuard / R8 hardening rules for The Constitution & Law Android APK
# Preserves Capacitor bridge plugins and WebView JS interfaces while obfuscating release bytecode.

-keep class org.constitutionlaw.app.** { *; }
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-dontwarn com.getcapacitor.**
