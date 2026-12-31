# Enable aggressive R8 obfuscation & shrinking for release builds
-repackageclasses 'o'
-allowaccessmodification
-overloadaggressively
-keepattributes Signature,*Annotation*,EnclosingMethod,InnerClasses

# Keep only Gson model classes & enums needed for JSON / VIP config serialization
-keep class com.pao.v2raynet.data.VpnProtocol { *; }
-keepclassmembers class com.pao.v2raynet.data.VpnProtocol { *; }
-keep class com.pao.v2raynet.data.RemoteServerItem { *; }
-keep class com.pao.v2raynet.data.RemoteServerResponse { *; }
-keep class com.pao.v2raynet.data.ServerNode { *; }
-keep class com.pao.v2raynet.data.VipConfigEnvelope { *; }
-keep class com.pao.v2raynet.data.VipImportResult { *; }
-keep class com.pao.v2raynet.data.VipCountdownStatus { *; }
-keep class com.pao.v2raynet.data.CachedServerBundle { *; }

# Keep Libv2ray & hev-socks5-tunnel JNI symbols intact
-keep class libv2ray.** { *; }
-keepclassmembers class libv2ray.** { *; }
-keep class hev.htproxy.** { *; }
-keepclassmembers class hev.htproxy.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**
-dontwarn org.ietf.jgss.**
-dontwarn okhttp3.**
-dontwarn okio.**

# Keep Google Mobile Ads (AdMob) SDK classes intact
-keep class com.google.android.gms.ads.** { *; }
-dontwarn com.google.android.gms.ads.**

# Strip verbose debug logs in release builds
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
