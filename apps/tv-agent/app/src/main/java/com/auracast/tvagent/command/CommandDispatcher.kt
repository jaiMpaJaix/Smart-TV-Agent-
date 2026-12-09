package com.auracast.tvagent.command

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.view.KeyEvent
import com.auracast.tvagent.BuildConfig
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.data.TvCommandMessage
import com.auracast.tvagent.data.TvEventMessage
import com.auracast.tvagent.remote.AtvRemoteV2Client
import com.auracast.tvagent.service.AuraCastAccessibilityService
import com.auracast.tvagent.service.ScreenTimeManager
import com.auracast.tvagent.ui.TvOverlayMessageManager
import com.auracast.tvagent.update.AppUpdateManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class CommandDispatcher(
    private val context: Context,
    private val prefs: SecurePrefs,
    private val screenTimeManager: ScreenTimeManager,
    private val atvRemote: AtvRemoteV2Client,
    private val onConfigChanged: () -> Unit,
    private val onAsyncEvent: (TvEventMessage) -> Unit = {}
) {

    private val updateScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val audioManager: AudioManager =
        context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private val activityLauncher = BackgroundActivityLauncher(context.applicationContext)

    fun canDrawOverlays(): Boolean = activityLauncher.canDrawOverlays()

    suspend fun dispatch(command: TvCommandMessage): TvEventMessage {
        return when (command.action) {
            "VOLUME" -> handleVolume(command)
            "MEDIA_KEY" -> handleMediaKey(command)
            "LAUNCH_URL" -> handleLaunchUrl(command)
            "LAUNCH_APP" -> handleLaunchApp(command)
            "SEARCH_YOUTUBE" -> handleSearchYouTube(command)
            "SKIP_AD" -> handleManualSkipAd(command)
            "GLOBAL" -> handleGlobal(command)
            "DPAD" -> handleDpad(command)
            "TAP_SCREEN" -> handleTapScreen(command)
            "TEXT_INPUT" -> handleTextInput(command)
            "SHOW_MESSAGE" -> handleShowMessage(command)
            "SET_SCREEN_TIME" -> handleSetScreenTime(command)
            "CANCEL_SCREEN_TIME" -> handleCancelScreenTime(command)
            "SLEEP_NOW" -> handleSleepNow(command)
            "ATV_PAIR_START" -> handleAtvPairStart(command)
            "ATV_PAIR_CONFIRM" -> handleAtvPairConfirm(command)
            "DIAGNOSE" -> handleDiagnose(command)
            "TRIGGER_UPDATE" -> handleTriggerUpdate(command)
            "CONFIG" -> handleConfig(command)
            else -> TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Aksi tidak dikenali: ${command.action}"
            )
        }
    }

    private fun handleVolume(command: TvCommandMessage): TvEventMessage {
        val key = command.payload.key.orEmpty()
        val direction = when (key) {
            "VOL_UP" -> AudioManager.ADJUST_RAISE
            "VOL_DOWN" -> AudioManager.ADJUST_LOWER
            "MUTE" -> AudioManager.ADJUST_TOGGLE_MUTE
            else -> return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Perintah volume tidak valid: $key"
            )
        }

        audioManager.adjustStreamVolume(
            AudioManager.STREAM_MUSIC,
            direction,
            AudioManager.FLAG_SHOW_UI
        )

        return TvEventMessage(
            type = "CMD_ACK",
            cmdId = command.id,
            message = "Volume $key dijalankan"
        )
    }

    private suspend fun handleMediaKey(command: TvCommandMessage): TvEventMessage {
        val key = command.payload.key.orEmpty()
        val keyCode = when (key) {
            "PLAY_PAUSE" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            "PLAY" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "PAUSE" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "NEXT" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "PREVIOUS" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "REWIND" -> KeyEvent.KEYCODE_MEDIA_REWIND
            "FAST_FORWARD" -> KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
            "STOP" -> KeyEvent.KEYCODE_MEDIA_STOP
            else -> return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Tombol media tidak valid: $key"
            )
        }

        // Prefer real hardware key injection via Android TV Remote v2 when paired
        val remoteKeyCode = when (key) {
            "PLAY_PAUSE", "PLAY", "PAUSE" -> AtvRemoteV2Client.KEYCODE_MEDIA_PLAY_PAUSE
            "NEXT" -> AtvRemoteV2Client.KEYCODE_MEDIA_NEXT
            "PREVIOUS" -> AtvRemoteV2Client.KEYCODE_MEDIA_PREVIOUS
            "REWIND" -> AtvRemoteV2Client.KEYCODE_MEDIA_REWIND
            "FAST_FORWARD" -> AtvRemoteV2Client.KEYCODE_MEDIA_FAST_FORWARD
            "STOP" -> AtvRemoteV2Client.KEYCODE_MEDIA_STOP
            else -> null
        }
        if (prefs.tvRemotePaired && remoteKeyCode != null && atvRemote.sendKey(remoteKeyCode)) {
            return TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Kontrol media $key dikirim (Remote Hardware TV)"
            )
        }

        return try {
            val eventTime = SystemClock.uptimeMillis()
            val downEvent = KeyEvent(eventTime, eventTime, KeyEvent.ACTION_DOWN, keyCode, 0)
            val upEvent = KeyEvent(eventTime, eventTime + 25L, KeyEvent.ACTION_UP, keyCode, 0)
            audioManager.dispatchMediaKeyEvent(downEvent)
            audioManager.dispatchMediaKeyEvent(upEvent)
            TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Kontrol media $key dikirim ke pemutar aktif TV"
            )
        } catch (e: Exception) {
            TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Gagal mengirim tombol media $key: ${e.message}"
            )
        }
    }

    private suspend fun handleLaunchUrl(command: TvCommandMessage): TvEventMessage {
        val rawUrl = command.payload.url?.trim().orEmpty()
        val normalized = YouTubeUrlNormalizer.normalize(rawUrl)
            ?: return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Format tautan tidak valid."
            )

        if (normalized.isYouTube) {
            for (pkg in YOUTUBE_TARGET_PACKAGES) {
                if (!isPackageInstalled(pkg)) continue
                val ytIntent = Intent(Intent.ACTION_VIEW, normalized.uri).apply {
                    setPackage(pkg)
                }
                val outcome = activityLauncher.launch(
                    intent = ytIntent,
                    notificationTitle = "Memutar YouTube di TV",
                    notificationBody = normalized.canonicalUrl
                )
                if (outcome.launched) {
                    val suffix = if (!outcome.overlayGranted) {
                        " (Tip: aktifkan izin Tampilkan di Atas Aplikasi Lain di TV agar instan)"
                    } else {
                        ""
                    }
                    return TvEventMessage(
                        type = "CMD_ACK",
                        cmdId = command.id,
                        message = "Memutar tautan YouTube di TV ($pkg)$suffix"
                    )
                }
            }
        }

        val genericIntent = Intent(Intent.ACTION_VIEW, normalized.uri)
        val outcome = activityLauncher.launch(
            intent = genericIntent,
            notificationTitle = "Membuka Tautan di TV",
            notificationBody = normalized.canonicalUrl
        )

        return if (outcome.launched) {
            val suffix = if (!outcome.overlayGranted) {
                " (Tip: aktifkan izin Tampilkan di Atas Aplikasi Lain di TV agar instan)"
            } else {
                ""
            }
            TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Tautan dibuka di TV$suffix"
            )
        } else {
            TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = outcome.error ?: "Tidak ada aplikasi di TV untuk membuka URL tersebut."
            )
        }
    }

    private suspend fun handleSearchYouTube(command: TvCommandMessage): TvEventMessage {
        val query = command.payload.text?.trim().orEmpty()
        if (query.isBlank()) {
            return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Kata kunci pencarian kosong."
            )
        }

        // 1. If the user currently has a native search input focused on TV, inject & submit immediately
        val service = AuraCastAccessibilityService.instance
        if (service != null) {
            val (injected, detail) = service.injectText(query)
            if (injected) {
                return TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = detail
                )
            }
        }

        // 2. Try Google TV's official system GLOBAL_SEARCH intent (works reliably across Google TV)
        val globalSearchIntent = Intent("android.search.action.GLOBAL_SEARCH").apply {
            putExtra("query", query)
            putExtra(SearchManager.QUERY, query)
        }
        val globalOutcome = activityLauncher.launch(
            intent = globalSearchIntent,
            notificationTitle = "Pencarian Google TV",
            notificationBody = query
        )
        if (globalOutcome.launched) {
            return TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Membuka pencarian Google TV untuk \"$query\""
            )
        }

        // 3. Try YouTube / SmartTube search URI fallback
        val searchUri = Uri.parse(
            "https://www.youtube.com/results?search_query=${Uri.encode(query)}"
        )
        for (pkg in YOUTUBE_TARGET_PACKAGES) {
            if (!isPackageInstalled(pkg)) continue

            val searchIntent = Intent(Intent.ACTION_SEARCH).apply {
                setPackage(pkg)
                putExtra(SearchManager.QUERY, query)
            }
            val searchOutcome = activityLauncher.launch(
                intent = searchIntent,
                notificationTitle = "Cari di YouTube TV",
                notificationBody = query
            )
            if (searchOutcome.launched) {
                return TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = "Mencari \"$query\" di $pkg"
                )
            }

            val viewIntent = Intent(Intent.ACTION_VIEW, searchUri).apply {
                setPackage(pkg)
            }
            val viewOutcome = activityLauncher.launch(
                intent = viewIntent,
                notificationTitle = "Cari di YouTube TV",
                notificationBody = query
            )
            if (viewOutcome.launched) {
                return TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = "Membuka hasil \"$query\" di $pkg"
                )
            }
        }

        return TvEventMessage(
            type = "ERROR",
            cmdId = command.id,
            message = "TV tidak merespons intent pencarian langsung. Gunakan daftar hasil pencarian YouTube di HP lalu tap video untuk memutar instan."
        )
    }

    private suspend fun handleManualSkipAd(command: TvCommandMessage): TvEventMessage {
        val service = AuraCastAccessibilityService.instance
        if (service != null) {
            val (ok, detail) = service.triggerManualSkipAd()
            if (ok) {
                return TvEventMessage(
                    type = "AD_SKIPPED",
                    cmdId = command.id,
                    message = detail
                )
            }
        }

        // Direct hardware OK press fallback via Android TV Remote v2 (works on YouTube TV Android 10-14)
        if (prefs.tvRemotePaired && atvRemote.sendKey(AtvRemoteV2Client.KEYCODE_DPAD_CENTER)) {
            return TvEventMessage(
                type = "AD_SKIPPED",
                cmdId = command.id,
                message = "Perintah OK hardware dikirim untuk melewati iklan YouTube TV"
            )
        }

        if (service == null) {
            return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Aktifkan Remote Hardware TV atau Izin Aksesibilitas AuraCast untuk melewati iklan."
            )
        }

        return TvEventMessage(
            type = "ERROR",
            cmdId = command.id,
            message = "Tombol Lewati iklan belum terdeteksi. Aktifkan Remote Hardware TV agar tombol OK/Skip bekerja di semua aplikasi."
        )
    }

    private suspend fun handleLaunchApp(command: TvCommandMessage): TvEventMessage {
        val pkg = command.payload.packageName?.trim().orEmpty()
        if (pkg.isBlank()) {
            return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Package name aplikasi kosong."
            )
        }

        val launchIntent = context.packageManager.getLeanbackLaunchIntentForPackage(pkg)
            ?: context.packageManager.getLaunchIntentForPackage(pkg)
            ?: return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Aplikasi $pkg tidak terpasang di TV."
            )

        val outcome = activityLauncher.launch(
            intent = launchIntent,
            notificationTitle = "Membuka Aplikasi TV",
            notificationBody = pkg
        )

        return if (outcome.launched) {
            TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Aplikasi $pkg dibuka di TV"
            )
        } else {
            TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = outcome.error ?: "Gagal membuka $pkg di TV."
            )
        }
    }

    private suspend fun handleGlobal(command: TvCommandMessage): TvEventMessage {
        val key = command.payload.key.orEmpty()
        val remoteKeyCode = when (key) {
            "BACK" -> AtvRemoteV2Client.KEYCODE_BACK
            "HOME" -> AtvRemoteV2Client.KEYCODE_HOME
            "RECENTS" -> AtvRemoteV2Client.KEYCODE_APP_SWITCH
            else -> null
        }

        if (prefs.tvRemotePaired && remoteKeyCode != null && atvRemote.sendKey(remoteKeyCode)) {
            return TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Aksi global $key dieksekusi (Remote Hardware TV)"
            )
        }

        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Aktifkan Remote Hardware TV atau Izin Aksesibilitas AuraCast di Google TV."
            )

        val ok = service.performGlobalKey(key)
        return if (ok) {
            TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "Aksi global $key dieksekusi"
            )
        } else {
            TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Aksi global $key gagal dijalankan."
            )
        }
    }

    private suspend fun handleDpad(command: TvCommandMessage): TvEventMessage {
        val key = command.payload.key.orEmpty()
        val remoteKeyCode = when (key) {
            "UP" -> AtvRemoteV2Client.KEYCODE_DPAD_UP
            "DOWN" -> AtvRemoteV2Client.KEYCODE_DPAD_DOWN
            "LEFT" -> AtvRemoteV2Client.KEYCODE_DPAD_LEFT
            "RIGHT" -> AtvRemoteV2Client.KEYCODE_DPAD_RIGHT
            "OK" -> AtvRemoteV2Client.KEYCODE_DPAD_CENTER
            else -> null
        }

        // Tier 1 (Works inside YouTube TV, profile picker, Netflix, Vidio, games on Android 10-14!):
        // Inject real hardware KeyEvent via paired local Android TV Remote Service v2.
        if (prefs.tvRemotePaired && remoteKeyCode != null) {
            if (atvRemote.sendKey(remoteKeyCode)) {
                return TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = "Tombol $key dieksekusi (Remote Hardware TV)"
                )
            }
        }

        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Aktifkan Remote Hardware TV (1 klik di HP) atau Layanan Aksesibilitas AuraCast di TV."
            )

        val (ok, detail) = service.performDpadKey(key)
        val enrichedDetail = if (!ok && !prefs.tvRemotePaired && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            "$detail Aktifkan fitur 'Remote Dalam Aplikasi (Pairing Kode TV)' di panel atas HP agar tombol arah & OK bekerja 100% di YouTube & Netflix."
        } else {
            detail
        }
        return TvEventMessage(
            type = if (ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = enrichedDetail
        )
    }

    private suspend fun handleAtvPairStart(command: TvCommandMessage): TvEventMessage {
        val result = atvRemote.startPairing("AuraCast Remote")
        return TvEventMessage(
            type = if (result.ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = result.message
        )
    }

    private suspend fun handleAtvPairConfirm(command: TvCommandMessage): TvEventMessage {
        val pin = command.payload.text.orEmpty()
        val result = atvRemote.confirmPairing(pin)
        if (result.ok) {
            prefs.tvRemotePaired = true
            onConfigChanged()
        }
        return TvEventMessage(
            type = if (result.ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = result.message
        )
    }

    private suspend fun handleTextInput(command: TvCommandMessage): TvEventMessage {
        val text = command.payload.text?.trim().orEmpty()
        if (text.isBlank()) {
            return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Teks pencarian kosong."
            )
        }

        val service = AuraCastAccessibilityService.instance
        if (service != null) {
            val (ok, detail) = service.injectText(text)
            if (ok) {
                return TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = detail
                )
            }
        }

        return handleSearchYouTube(command)
    }

    private suspend fun handleDiagnose(command: TvCommandMessage): TvEventMessage {
        val service = AuraCastAccessibilityService.instance
        val overlayStatus = if (canDrawOverlays()) "Aktif" else "Belum Aktif"
        val accStatus = if (service != null) "Aktif" else "Belum Aktif"
        val hardwareStatus = when {
            atvRemote.isConnected() -> "Aktif (Tersambung)"
            prefs.tvRemotePaired -> "Terpasang (Menyambungkan)"
            else -> "Belum Pairing"
        }
        val dpadMode = when {
            prefs.tvRemotePaired -> "Remote Hardware v2 (Semua Aplikasi)"
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> "DPAD Sistem (Android 13+)"
            else -> "Focus/Gestur (Android ${Build.VERSION.RELEASE} API ${Build.VERSION.SDK_INT})"
        }
        val screenInfo = service?.inspectCurrentScreen() ?: "Aksesibilitas nonaktif"

        return TvEventMessage(
            type = "CMD_ACK",
            cmdId = command.id,
            message = "v${BuildConfig.VERSION_NAME} | Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) | Remote Hardware: $hardwareStatus | Aksesibilitas: $accStatus | Overlay: $overlayStatus | Mode: $dpadMode | $screenInfo"
        )
    }

    private suspend fun handleTriggerUpdate(command: TvCommandMessage): TvEventMessage {
        val currentState = AppUpdateManager.state.value
        if (currentState.downloading) {
            return TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "TV sedang mengunduh pembaruan (${currentState.downloadProgress}%)."
            )
        }

        val manifest = AppUpdateManager.checkForUpdate(prefs.webBaseUrl, manual = true)
        val afterCheck = AppUpdateManager.state.value
        if (!afterCheck.hasUpdate || afterCheck.availableVersion.isNullOrBlank()) {
            val ver = manifest?.latestVersion?.takeIf { it.isNotBlank() } ?: BuildConfig.VERSION_NAME
            return TvEventMessage(
                type = "CMD_ACK",
                cmdId = command.id,
                message = "AuraCast di TV sudah versi terbaru (v$ver)."
            )
        }

        val targetVer = afterCheck.availableVersion
        updateScope.launch {
            val (ok, detail) = AppUpdateManager.downloadAndInstall(
                context = context.applicationContext,
                webBaseUrl = prefs.webBaseUrl,
                fromBackground = true
            )
            onAsyncEvent(
                TvEventMessage(
                    type = if (ok) "CMD_ACK" else "ERROR",
                    message = detail
                )
            )
        }

        return TvEventMessage(
            type = "CMD_ACK",
            cmdId = command.id,
            message = "Mulai mengunduh AuraCast v$targetVer di TV. Dialog Instal akan muncul otomatis saat selesai."
        )
    }

    private suspend fun handleTapScreen(command: TvCommandMessage): TvEventMessage {
        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Aktifkan layanan Aksesibilitas AuraCast di TV untuk fitur tap layar langsung."
            )

        val x = command.payload.xRatio ?: return TvEventMessage(
            type = "ERROR",
            cmdId = command.id,
            message = "Koordinat tap x kosong."
        )
        val y = command.payload.yRatio ?: return TvEventMessage(
            type = "ERROR",
            cmdId = command.id,
            message = "Koordinat tap y kosong."
        )

        val (ok, detail) = service.tapNormalizedCoordinates(x, y)
        return TvEventMessage(
            type = if (ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = detail
        )
    }

    private suspend fun handleShowMessage(command: TvCommandMessage): TvEventMessage {
        val text = command.payload.text?.trim().orEmpty()
        if (text.isBlank()) {
            return TvEventMessage(
                type = "ERROR",
                cmdId = command.id,
                message = "Teks pesan tidak boleh kosong."
            )
        }

        val res = TvOverlayMessageManager.showMessage(
            context = context.applicationContext,
            message = text,
            senderName = command.payload.senderName,
            durationSeconds = command.payload.durationSeconds ?: 12,
            playSound = command.payload.playSound ?: true
        )
        return TvEventMessage(
            type = if (res.displayed) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = res.detail
        )
    }

    private fun handleSetScreenTime(command: TvCommandMessage): TvEventMessage {
        val (ok, detail) = screenTimeManager.schedule(
            sleepTimeLabel = command.payload.sleepTime,
            triggerAtMs = command.payload.triggerAtMs
        )
        return TvEventMessage(
            type = if (ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = detail
        )
    }

    private fun handleCancelScreenTime(command: TvCommandMessage): TvEventMessage {
        val detail = screenTimeManager.cancel()
        return TvEventMessage(
            type = "CMD_ACK",
            cmdId = command.id,
            message = detail
        )
    }

    private suspend fun handleSleepNow(command: TvCommandMessage): TvEventMessage {
        val (ok, detail) = screenTimeManager.sleepNow("Perintah HP")
        return TvEventMessage(
            type = if (ok) "SCREEN_TIME_TRIGGERED" else "ERROR",
            cmdId = command.id,
            message = detail
        )
    }

    private fun handleConfig(command: TvCommandMessage): TvEventMessage {
        command.payload.autoSkipEnabled?.let { enabled ->
            prefs.autoSkipEnabled = enabled
            AuraCastAccessibilityService.setAutoSkipEnabled(enabled)
        }

        command.payload.autoMuteAdsEnabled?.let { enabled ->
            prefs.autoMuteAdsEnabled = enabled
            AuraCastAccessibilityService.setAutoMuteAdsEnabled(enabled)
        }

        command.payload.preferredResolution?.let { res ->
            if (res == "480p" || res == "720p") {
                prefs.preferredResolution = res
            }
        }

        onConfigChanged()

        return TvEventMessage(
            type = "CMD_ACK",
            cmdId = command.id,
            message = "Konfigurasi TV Agent diperbarui"
        )
    }

    private fun isPackageInstalled(packageName: String): Boolean {
        return try {
            context.packageManager.getPackageInfo(packageName, 0)
            true
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private val YOUTUBE_TARGET_PACKAGES = listOf(
            "com.google.android.youtube.tv",
            "com.teamsmart.videomanager.tv",
            "com.liskovsoft.smarttubetv",
            "com.liskovsoft.smarttubetv.beta",
            "com.google.android.youtube"
        )
    }
}
