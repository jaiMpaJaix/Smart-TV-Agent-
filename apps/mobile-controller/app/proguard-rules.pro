# Keep WebView and Chromium callbacks intact
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
