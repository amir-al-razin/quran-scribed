# Capacitor plugins
-keep class com.getcapacitor.** { *; }
-keep class io.github.amiralrazin.quranscribe.** { *; }
-keep class io.capawesome.capacitorjs.plugins.** { *; }

# Google ML Kit Digital Ink Recognition
-keep class com.google.mlkit.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn javax.annotation.**
