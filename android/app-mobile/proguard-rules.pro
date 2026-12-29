# Lumaire mobile release rules
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keep class pl.entervive.lumaire.core.model.** { *; }
-keep class pl.entervive.lumaire.core.network.** { *; }
-keep class pl.entervive.lumaire.cast.CastOptionsProvider { *; }

# kotlinx.serialization
-keep,includedescriptorclasses class pl.entervive.lumaire.**$$serializer { *; }
-keepclassmembers class pl.entervive.lumaire.** {
    *** Companion;
}
-keepclasseswithmembers class pl.entervive.lumaire.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep @kotlinx.serialization.Serializable class * { *; }
-if @kotlinx.serialization.Serializable class **
-keepclassmembers class <1> {
    static <1>$Companion Companion;
}
-if @kotlinx.serialization.Serializable class **
-keepclassmembers class <1>$Companion {
    kotlinx.serialization.KSerializer serializer(...);
}

# Media3 ExoPlayer
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# OkHttp / Okio / Conscrypt / GMS
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn com.google.android.gms.**
-dontwarn com.google.errorprone.annotations.**
