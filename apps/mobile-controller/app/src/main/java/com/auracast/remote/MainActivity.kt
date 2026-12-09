package com.auracast.remote

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var loadingOverlay: LinearLayout
    private lateinit var offlineOverlay: LinearLayout
    private lateinit var offlineDetailText: TextView

    private lateinit var updateBanner: LinearLayout
    private lateinit var updateTitleText: TextView
    private lateinit var updateDetailText: TextView
    private lateinit var updateProgressBar: ProgressBar
    private lateinit var updateActionButton: Button
    private lateinit var updateDismissButton: Button
    private lateinit var appUpdater: MobileAppUpdater
    private var availableUpdate: MobileUpdateInfo? = null

    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var lastRequestedUrl: String = ""

    private val baseWebUrl: String
        get() = BuildConfig.AURACAST_WEB_URL.trim().removeSuffix("/")

    private val appHost: String
        get() = Uri.parse(baseWebUrl).host.orEmpty()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        configureObsidianSystemBars()

        webView = findViewById(R.id.remoteWebView)
        fullscreenContainer = findViewById(R.id.fullscreenContainer)
        loadingOverlay = findViewById(R.id.loadingOverlay)
        offlineOverlay = findViewById(R.id.offlineOverlay)
        offlineDetailText = findViewById(R.id.offlineDetailText)

        updateBanner = findViewById(R.id.updateBanner)
        updateTitleText = findViewById(R.id.updateTitleText)
        updateDetailText = findViewById(R.id.updateDetailText)
        updateProgressBar = findViewById(R.id.updateProgressBar)
        updateActionButton = findViewById(R.id.updateActionButton)
        updateDismissButton = findViewById(R.id.updateDismissButton)
        appUpdater = MobileAppUpdater(applicationContext)

        setupInAppUpdateBanner()

        findViewById<Button>(R.id.retryButton).setOnClickListener {
            offlineOverlay.visibility = View.GONE
            loadingOverlay.visibility = View.VISIBLE
            if (lastRequestedUrl.isNotBlank()) {
                webView.loadUrl(lastRequestedUrl)
            } else {
                loadInitialTarget(intent)
            }
        }

        configureWebView()
        registerBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            loadingOverlay.visibility = View.GONE
        } else {
            loadInitialTarget(intent)
        }

        checkForRemoteAppUpdate()
    }

    override fun onResume() {
        super.onResume()
        appUpdater.resumePendingInstallIfPermitted(
            onLaunchingInstaller = {
                runOnUiThread {
                    updateDetailText.text = "Membuka dialog Update Android..."
                }
            },
            onError = { msg ->
                runOnUiThread {
                    updateActionButton.isEnabled = true
                    updateActionButton.text = "Coba Lagi"
                    updateDetailText.text = msg
                }
            }
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val routed = resolveTargetUrl(intent)
        if (routed != null) {
            offlineOverlay.visibility = View.GONE
            lastRequestedUrl = routed
            webView.loadUrl(routed)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        appUpdater.shutdown()
        exitFullscreenVideo()
        webView.destroy()
        super.onDestroy()
    }

    private fun setupInAppUpdateBanner() {
        updateDismissButton.setOnClickListener {
            updateBanner.visibility = View.GONE
        }

        updateActionButton.setOnClickListener {
            val info = availableUpdate ?: return@setOnClickListener
            updateActionButton.isEnabled = false
            updateActionButton.text = "Mengunduh..."
            updateProgressBar.visibility = View.VISIBLE
            updateProgressBar.progress = 0
            updateDetailText.text = "Mengunduh AuraCast Remote v${info.latestVersion}..."

            appUpdater.startDownloadAndInstall(
                info = info,
                onProgress = { pct ->
                    runOnUiThread {
                        updateProgressBar.progress = pct
                        updateActionButton.text = "Mengunduh $pct%"
                    }
                },
                onNeedsPermission = {
                    runOnUiThread {
                        updateProgressBar.visibility = View.GONE
                        updateActionButton.isEnabled = true
                        updateActionButton.text = "Pasang Sekarang"
                        updateDetailText.text =
                            "Aktifkan izin Pasang aplikasi tidak dikenal untuk AuraCast satu kali, lalu kembali ke aplikasi."
                    }
                },
                onLaunchingInstaller = {
                    runOnUiThread {
                        updateProgressBar.visibility = View.GONE
                        updateActionButton.isEnabled = true
                        updateActionButton.text = "Pasang Sekarang"
                        updateDetailText.text =
                            "Unduhan selesai. Pilih Update/Instal pada dialog Android."
                    }
                },
                onError = { msg ->
                    runOnUiThread {
                        updateProgressBar.visibility = View.GONE
                        updateActionButton.isEnabled = true
                        updateActionButton.text = "Coba Lagi"
                        updateDetailText.text = msg
                    }
                }
            )
        }
    }

    private fun checkForRemoteAppUpdate() {
        if (baseWebUrl.isBlank()) return
        appUpdater.checkForUpdate(baseWebUrl) { info ->
            runOnUiThread {
                availableUpdate = info
                updateTitleText.text = "Update Aplikasi Remote v${info.latestVersion} Tersedia"
                updateDetailText.text =
                    "Versi terpasang: v${BuildConfig.VERSION_NAME}. ${info.notes}"
                updateActionButton.isEnabled = true
                updateActionButton.text = "Update Sekarang"
                updateProgressBar.visibility = View.GONE
                updateBanner.visibility = View.VISIBLE
            }
        }
    }

    private fun configureObsidianSystemBars() {
        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = false
        insetsController.isAppearanceLightNavigationBars = false
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(Color.parseColor("#07070A"))

        // Clear stale WebView cache automatically after upgrading APK version
        val appPrefs = getSharedPreferences("auracast_remote_meta", MODE_PRIVATE)
        val lastVersionCode = appPrefs.getInt("last_version_code", 0)
        if (lastVersionCode != BuildConfig.VERSION_CODE) {
            webView.clearCache(true)
            appPrefs.edit().putInt("last_version_code", BuildConfig.VERSION_CODE).apply()
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val host = uri.host.orEmpty()

                // Keep AuraCast app routes and Supabase auth redirects inside WebView
                if (host == appHost || host.endsWith(".supabase.co")) {
                    return false
                }

                // Open Google OAuth or external websites in Android Custom Tabs (avoids WebView OAuth blocks)
                openInCustomTab(uri)
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                loadingOverlay.visibility = View.GONE
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    loadingOverlay.visibility = View.GONE
                    offlineDetailText.text = getString(R.string.offline_message)
                    offlineOverlay.visibility = View.VISIBLE
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun getDefaultVideoPoster(): Bitmap {
                // Prevent Android WebView from painting its giant grey Play icon over live WebRTC <video>
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                // Grant protected media playback permissions requested by WebRTC player
                request ?: return
                runOnUiThread {
                    val allowed = request.resources.filter {
                        it == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID
                    }.toTypedArray()
                    if (allowed.isNotEmpty()) {
                        request.grant(allowed)
                    } else {
                        request.deny()
                    }
                }
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) return
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }

                customFullscreenView = view
                customViewCallback = callback
                fullscreenContainer.addView(view)
                fullscreenContainer.visibility = View.VISIBLE
                webView.visibility = View.GONE

                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            }

            override fun onHideCustomView() {
                exitFullscreenVideo()
            }
        }
    }

    private fun exitFullscreenVideo() {
        val view = customFullscreenView ?: return
        fullscreenContainer.removeView(view)
        fullscreenContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE

        customFullscreenView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null

        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.show(WindowInsetsCompat.Type.systemBars())
    }

    private fun registerBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (customFullscreenView != null) {
                        exitFullscreenVideo()
                    } else if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )
    }

    private fun loadInitialTarget(launchIntent: Intent?) {
        if (!baseWebUrl.startsWith("http://") && !baseWebUrl.startsWith("https://")) {
            loadingOverlay.visibility = View.GONE
            offlineDetailText.text =
                "AURACAST_WEB_URL belum dikonfigurasi saat kompilasi APK."
            offlineOverlay.visibility = View.VISIBLE
            return
        }

        val target = resolveTargetUrl(launchIntent) ?: "$baseWebUrl/dashboard"
        lastRequestedUrl = target
        webView.loadUrl(target)
    }

    private fun resolveTargetUrl(incomingIntent: Intent?): String? {
        if (incomingIntent == null || baseWebUrl.isBlank()) return null

        // Handle Android Share Sheet (e.g., Share from YouTube app -> AuraCast Remote)
        if (incomingIntent.action == Intent.ACTION_SEND &&
            incomingIntent.type?.startsWith("text/") == true
        ) {
            val sharedText = incomingIntent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
            val match = URL_REGEX.find(sharedText)?.value?.trimEnd('.', ',', ';', ')', ']')
            if (!match.isNullOrBlank()) {
                return "$baseWebUrl/dashboard?share_url=${Uri.encode(match)}"
            }
        }

        // Handle custom auracast:// deep link (e.g., auracast://pair?code=A7K-92M)
        if (incomingIntent.action == Intent.ACTION_VIEW) {
            val data = incomingIntent.data
            if (data != null && data.scheme == "auracast") {
                val code = data.getQueryParameter("code")
                if (!code.isNullOrBlank()) {
                    return "$baseWebUrl/dashboard?pair=${Uri.encode(code)}"
                }
                return "$baseWebUrl/dashboard"
            }
        }

        return null
    }

    private fun openInCustomTab(uri: Uri) {
        try {
            val customTabs = CustomTabsIntent.Builder()
                .setShowTitle(true)
                .build()
            customTabs.launchUrl(this, uri)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
            } catch (_: Exception) {
                // Ignore if no browser handler is installed
            }
        }
    }

    companion object {
        private val URL_REGEX = Regex("https?://[^\\s]+", RegexOption.IGNORE_CASE)
    }
}
