package com.auracast.tvagent.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.auracast.tvagent.BuildConfig
import com.auracast.tvagent.MainActivity
import com.auracast.tvagent.R
import com.auracast.tvagent.command.CommandDispatcher
import com.auracast.tvagent.data.AuraCastApiClient
import com.auracast.tvagent.data.AuraCastJson
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.data.SignalMessage
import com.auracast.tvagent.data.StreamQuality
import com.auracast.tvagent.data.TvCommandMessage
import com.auracast.tvagent.data.TvEventMessage
import com.auracast.tvagent.data.UnauthorizedDeviceException
import com.auracast.tvagent.remote.AtvRemoteV2Client
import com.auracast.tvagent.update.AppUpdateManager
import com.auracast.tvagent.webrtc.WebRTCManager
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.realtime.Realtime
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcast
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.realtime.realtime
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

data class TvServiceUiState(
    val running: Boolean = false,
    val realtimeConnected: Boolean = false,
    val screenPermissionGranted: Boolean = false,
    val overlayPermissionGranted: Boolean = false,
    val streaming: Boolean = false,
    val deviceName: String = "Google TV",
    val autoSkipEnabled: Boolean = true,
    val autoMuteAdsEnabled: Boolean = true,
    val tvRemotePaired: Boolean = false,
    val tvRemoteConnected: Boolean = false,
    val sleepTimeLabel: String? = null,
    val sleepTriggerAtMs: Long = 0L,
    val lastEventMessage: String? = null,
    val unpairedRemotely: Boolean = false
)

class RemoteControlService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var prefs: SecurePrefs
    private lateinit var apiClient: AuraCastApiClient
    private lateinit var atvRemoteClient: AtvRemoteV2Client
    private lateinit var screenTimeManager: ScreenTimeManager
    private lateinit var commandDispatcher: CommandDispatcher
    private lateinit var webRTCManager: WebRTCManager

    private var wifiLock: WifiManager.WifiLock? = null
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    @Volatile
    private var networkEpoch: Long = 0L

    private var supabaseClient: SupabaseClient? = null
    private var realtimeChannel: RealtimeChannel? = null
    private var commandFlowJob: Job? = null
    private var signalFlowJob: Job? = null
    private var accessibilityObserverJob: Job? = null
    private var realtimeJob: Job? = null
    private var heartbeatJob: Job? = null
    private var updateCheckJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        prefs = SecurePrefs(applicationContext)
        apiClient = AuraCastApiClient { prefs.webBaseUrl }
        AuraCastAccessibilityService.setAutoSkipEnabled(prefs.autoSkipEnabled)
        AuraCastAccessibilityService.setAutoMuteAdsEnabled(prefs.autoMuteAdsEnabled)

        acquireLowLatencyWifiLock()
        registerNetworkChangeWatcher()

        atvRemoteClient = AtvRemoteV2Client(
            context = applicationContext,
            scope = serviceScope,
            isPairedProvider = { prefs.tvRemotePaired },
            onPairedStateChanged = { paired, connected ->
                updateUiState {
                    copy(
                        tvRemotePaired = paired,
                        tvRemoteConnected = connected
                    )
                }
                serviceScope.launch { publishPresence() }
            }
        )
        if (prefs.tvRemotePaired) {
            atvRemoteClient.startMaintainingConnection()
        }
        AuraCastAccessibilityService.hardwareKeyInjector = { keyCode ->
            if (prefs.tvRemotePaired) atvRemoteClient.sendKey(keyCode) else false
        }

        screenTimeManager = ScreenTimeManager(
            appContext = applicationContext,
            prefs = prefs,
            scope = serviceScope,
            onScheduleChanged = { schedule ->
                updateUiState {
                    copy(
                        sleepTimeLabel = schedule?.label,
                        sleepTriggerAtMs = schedule?.triggerAtMs ?: 0L
                    )
                }
                updateNotification()
                serviceScope.launch { publishPresence() }
            },
            onSleepTriggered = { message ->
                serviceScope.launch {
                    updateUiState { copy(lastEventMessage = message) }
                    sendEventToWeb(
                        TvEventMessage(
                            type = "SCREEN_TIME_TRIGGERED",
                            message = message
                        )
                    )
                }
            },
            onHardwareSleepKey = {
                if (prefs.tvRemotePaired) {
                    atvRemoteClient.sendKey(AtvRemoteV2Client.KEYCODE_SLEEP)
                } else {
                    false
                }
            }
        )
        screenTimeManager.restoreSavedSchedule()

        commandDispatcher = CommandDispatcher(
            context = applicationContext,
            prefs = prefs,
            screenTimeManager = screenTimeManager,
            atvRemote = atvRemoteClient,
            onConfigChanged = {
                updateUiState {
                    copy(
                        autoSkipEnabled = prefs.autoSkipEnabled,
                        autoMuteAdsEnabled = prefs.autoMuteAdsEnabled,
                        tvRemotePaired = prefs.tvRemotePaired,
                        tvRemoteConnected = atvRemoteClient.isConnected(),
                        overlayPermissionGranted = commandDispatcher.canDrawOverlays()
                    )
                }
                serviceScope.launch { publishPresence() }
            },
            onAsyncEvent = { event ->
                serviceScope.launch {
                    updateUiState { copy(lastEventMessage = event.message) }
                    sendEventToWeb(event)
                }
            }
        )

        webRTCManager = WebRTCManager(
            context = applicationContext,
            scope = serviceScope,
            sendSignal = { signal -> broadcastSignal(signal) },
            onDataChannelCommand = { command ->
                val event = commandDispatcher.dispatch(command)
                updateUiState { copy(lastEventMessage = event.message) }
                event
            },
            onStreamStateChanged = { streaming ->
                updateUiState { copy(streaming = streaming) }
                updateNotification()
            },
            onProjectionRevoked = {
                updateUiState {
                    copy(
                        screenPermissionGranted = false,
                        streaming = false,
                        lastEventMessage = "Izin tangkapan layar berakhir. Berjalan di Mode Perintah Aktif."
                    )
                }
                updateNotification()
                serviceScope.launch { publishPresence() }
            }
        )

        AuraCastAccessibilityService.onAdSkippedCallback = { message ->
            serviceScope.launch {
                val event = TvEventMessage(
                    type = "AD_SKIPPED",
                    message = message
                )
                updateUiState { copy(lastEventMessage = message) }
                sendEventToWeb(event)
            }
        }

        AuraCastAccessibilityService.onAdMuteStateChanged = { muted, message ->
            serviceScope.launch {
                val event = TvEventMessage(
                    type = if (muted) "AD_MUTED" else "AD_UNMUTED",
                    message = message
                )
                updateUiState { copy(lastEventMessage = message) }
                sendEventToWeb(event)
            }
        }

        // Immediately sync Presence whenever Accessibility Service connects or disconnects
        accessibilityObserverJob = AuraCastAccessibilityService.isConnected
            .onEach {
                serviceScope.launch { publishPresence() }
            }
            .launchIn(serviceScope)

        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }

            ACTION_REFRESH_PRESENCE -> {
                updateUiState {
                    copy(overlayPermissionGranted = commandDispatcher.canDrawOverlays())
                }
                serviceScope.launch { publishPresence() }
                return START_STICKY
            }

            ACTION_UPDATE_MEDIA_PROJECTION -> {
                val data = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(EXTRA_MEDIA_PROJECTION_DATA, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(EXTRA_MEDIA_PROJECTION_DATA)
                }
                webRTCManager.setMediaProjectionIntent(data)
                promoteForeground(includeMediaProjection = data != null)
                updateUiState {
                    copy(
                        running = true,
                        screenPermissionGranted = data != null,
                        overlayPermissionGranted = commandDispatcher.canDrawOverlays(),
                        deviceName = prefs.deviceName,
                        autoSkipEnabled = prefs.autoSkipEnabled,
                        autoMuteAdsEnabled = prefs.autoMuteAdsEnabled,
                        tvRemotePaired = prefs.tvRemotePaired,
                        tvRemoteConnected = atvRemoteClient.isConnected(),
                        unpairedRemotely = false
                    )
                }
                ensureConnected()
                serviceScope.launch { publishPresence() }
                return START_STICKY
            }

            else -> {
                if (!prefs.isPaired()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                promoteForeground(includeMediaProjection = webRTCManager.hasScreenPermission())
                updateUiState {
                    copy(
                        running = true,
                        screenPermissionGranted = webRTCManager.hasScreenPermission(),
                        overlayPermissionGranted = commandDispatcher.canDrawOverlays(),
                        deviceName = prefs.deviceName,
                        autoSkipEnabled = prefs.autoSkipEnabled,
                        autoMuteAdsEnabled = prefs.autoMuteAdsEnabled,
                        tvRemotePaired = prefs.tvRemotePaired,
                        tvRemoteConnected = atvRemoteClient.isConnected(),
                        unpairedRemotely = false
                    )
                }
                ensureConnected()
                return START_STICKY
            }
        }
    }

    private fun promoteForeground(includeMediaProjection: Boolean) {
        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val fgsType = if (includeMediaProjection) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                } else {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                }
                startForeground(NOTIFICATION_ID, notification, fgsType)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            } catch (_: Exception) {
                // Ignore if OS denies foreground transition transiently
            }
        }
    }

    private fun ensureConnected() {
        if (realtimeJob?.isActive != true) {
            realtimeJob = serviceScope.launch {
                runRealtimeConnectionLoop()
            }
        }
        if (heartbeatJob?.isActive != true) {
            heartbeatJob = serviceScope.launch {
                runHeartbeatLoop()
            }
        }
        if (updateCheckJob?.isActive != true) {
            updateCheckJob = serviceScope.launch {
                runPeriodicUpdateCheck()
            }
        }
    }

    private suspend fun runPeriodicUpdateCheck() {
        while (serviceScope.isActive && prefs.isPaired()) {
            AppUpdateManager.checkForUpdate(prefs.webBaseUrl, manual = false)
            if (AppUpdateManager.state.value.hasUpdate) {
                updateNotification()
            }
            delay(6 * 60 * 60 * 1000L)
        }
    }

    private suspend fun runRealtimeConnectionLoop() {
        val deviceId = prefs.deviceId ?: return
        val supabaseUrl = prefs.supabaseUrl
        val supabaseAnonKey = prefs.supabaseAnonKey

        if (supabaseUrl.isBlank() || supabaseAnonKey.isBlank()) {
            updateUiState {
                copy(lastEventMessage = "Konfigurasi Supabase belum ada di BuildConfig APK.")
            }
            return
        }

        while (serviceScope.isActive && prefs.isPaired()) {
            try {
                disconnectRealtimeChannel()

                val client = supabaseClient ?: createSupabaseClient(
                    supabaseUrl = supabaseUrl,
                    supabaseKey = supabaseAnonKey
                ) {
                    install(Realtime)
                }.also { supabaseClient = it }

                val channel = client.channel("tv-session:$deviceId")
                realtimeChannel = channel

                commandFlowJob = channel.broadcastFlow<JsonObject>(event = "command")
                    .onEach { raw -> handleIncomingCommandJson(raw) }
                    .launchIn(serviceScope)

                signalFlowJob = channel.broadcastFlow<JsonObject>(event = "signal")
                    .onEach { raw -> handleIncomingSignalJson(raw) }
                    .launchIn(serviceScope)

                channel.subscribe(blockUntilSubscribed = true)
                updateUiState { copy(realtimeConnected = true) }
                updateNotification()
                publishPresence()

                val activeEpoch = networkEpoch
                var consecutiveFailures = 0
                while (serviceScope.isActive && prefs.isPaired()) {
                    // Check every 3s for instant network-change reconnect, publish presence every 15s
                    repeat(5) {
                        delay(3_000L)
                        if (networkEpoch != activeEpoch) {
                            throw IllegalStateException("Jaringan TV berubah, menyambungkan ulang Realtime")
                        }
                    }
                    val channelStateName = runCatching { channel.status.value.name }.getOrDefault("SUBSCRIBED")
                    if (channelStateName != "SUBSCRIBED") {
                        throw IllegalStateException("Channel Realtime terputus ($channelStateName)")
                    }
                    val tracked = publishPresence()
                    if (tracked) {
                        consecutiveFailures = 0
                    } else {
                        consecutiveFailures += 1
                        if (consecutiveFailures >= 2) {
                            throw IllegalStateException("Presence heartbeat gagal berturut-turut")
                        }
                    }
                }
            } catch (_: Exception) {
                updateUiState { copy(realtimeConnected = false) }
                updateNotification()
                disconnectRealtimeChannel()
                delay(4_000L)
            }
        }
    }

    private suspend fun runHeartbeatLoop() {
        val model = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "Google TV" }

        while (serviceScope.isActive && prefs.isPaired()) {
            val deviceId = prefs.deviceId ?: break
            val token = prefs.deviceSecretToken ?: break

            val result = apiClient.sendHeartbeat(
                deviceId = deviceId,
                deviceSecretToken = token,
                isScreenPermissionGranted = webRTCManager.hasScreenPermission(),
                deviceModel = model
            )

            result.onSuccess { resp ->
                prefs.deviceName = resp.name
                prefs.autoSkipEnabled = resp.autoSkipEnabled
                prefs.preferredResolution = resp.preferredResolution
                AuraCastAccessibilityService.setAutoSkipEnabled(resp.autoSkipEnabled)
                updateUiState {
                    copy(
                        deviceName = resp.name,
                        autoSkipEnabled = resp.autoSkipEnabled,
                        overlayPermissionGranted = commandDispatcher.canDrawOverlays()
                    )
                }
            }.onFailure { err ->
                if (err is UnauthorizedDeviceException) {
                    prefs.clearPairing()
                    webRTCManager.stopStream()
                    updateUiState {
                        copy(
                            running = false,
                            realtimeConnected = false,
                            unpairedRemotely = true,
                            lastEventMessage = "Perangkat dihapus dari dashboard web."
                        )
                    }
                    stopSelf()
                    return
                }
            }

            delay(45_000L)
        }
    }

    private fun handleIncomingCommandJson(raw: JsonObject) {
        serviceScope.launch(Dispatchers.Default) {
            try {
                val cmd = AuraCastJson.decodeFromJsonElement(TvCommandMessage.serializer(), raw)
                val event = commandDispatcher.dispatch(cmd)
                updateUiState { copy(lastEventMessage = event.message) }
                sendEventToWeb(event)
            } catch (e: Exception) {
                sendEventToWeb(
                    TvEventMessage(
                        type = "ERROR",
                        message = "Perintah tidak valid: ${e.message}"
                    )
                )
            }
        }
    }

    private fun handleIncomingSignalJson(raw: JsonObject) {
        serviceScope.launch(Dispatchers.IO) {
            val signal = try {
                AuraCastJson.decodeFromJsonElement(SignalMessage.serializer(), raw)
            } catch (_: Exception) {
                return@launch
            }

            if (signal.sender != "web") return@launch

            when (signal.type) {
                "REQUEST_STREAM" -> {
                    if (!webRTCManager.hasScreenPermission()) {
                        sendEventToWeb(
                            TvEventMessage(
                                type = "PERMISSION_REQUIRED",
                                message = "Izin Rekam Layar (MediaProjection) belum diaktifkan di layar TV."
                            )
                        )
                        return@launch
                    }

                    val deviceId = prefs.deviceId ?: return@launch
                    val token = prefs.deviceSecretToken ?: return@launch
                    val quality = signal.payload?.quality ?: defaultStreamQuality()

                    val iceServers = apiClient.fetchIceServers(deviceId, token)
                        .getOrNull()
                        ?.iceServers
                        .orEmpty()

                    val started = webRTCManager.startStream(
                        sessionId = signal.sessionId,
                        quality = quality,
                        iceServerDtos = iceServers
                    )

                    if (!started) {
                        sendEventToWeb(
                            TvEventMessage(
                                type = "ERROR",
                                message = "Gagal memulai stream tangkapan layar di TV. Jika Android 14+, izinkan ulang Rekam Layar di aplikasi TV."
                            )
                        )
                    }
                }

                "START_RELAY_FALLBACK" -> {
                    if (!webRTCManager.hasScreenPermission()) {
                        sendEventToWeb(
                            TvEventMessage(
                                type = "PERMISSION_REQUIRED",
                                message = "Izin Rekam Layar (MediaProjection) belum diaktifkan di layar TV."
                            )
                        )
                        return@launch
                    }
                    val quality = signal.payload?.quality ?: defaultStreamQuality()
                    val activated = webRTCManager.enableRelayFallback(signal.sessionId, quality)
                    if (!activated) {
                        sendEventToWeb(
                            TvEventMessage(
                                type = "ERROR",
                                message = "Gagal mengaktifkan Mode Relay Layar di TV."
                            )
                        )
                    }
                }

                "STOP_STREAM" -> {
                    webRTCManager.stopStream()
                }

                "ANSWER" -> {
                    signal.payload?.sdp?.let { sdp ->
                        webRTCManager.handleAnswer(sdp)
                    }
                }

                "ICE_CANDIDATE" -> {
                    signal.payload?.candidate?.let { candidate ->
                        webRTCManager.handleRemoteIceCandidate(candidate)
                    }
                }
            }
        }
    }

    private fun defaultStreamQuality(): StreamQuality {
        return if (prefs.preferredResolution == "720p") {
            StreamQuality(width = 1280, height = 720, fps = 20)
        } else {
            StreamQuality(width = 848, height = 480, fps = 15)
        }
    }

    private suspend fun publishPresence(): Boolean {
        val channel = realtimeChannel ?: return false
        val activeSleep = screenTimeManager.getActiveSchedule()
        return try {
            channel.track(
                buildJsonObject {
                    put("role", "tv")
                    put("online", true)
                    put("screen_ready", webRTCManager.hasScreenPermission())
                    put("auto_skip", prefs.autoSkipEnabled)
                    put("auto_mute_ads", prefs.autoMuteAdsEnabled)
                    put("accessibility_ready", AuraCastAccessibilityService.instance != null)
                    put("overlay_ready", commandDispatcher.canDrawOverlays())
                    put("tv_remote_paired", prefs.tvRemotePaired)
                    put("tv_remote_connected", atvRemoteClient.isConnected())
                    put("android_sdk", Build.VERSION.SDK_INT)
                    put("android_release", Build.VERSION.RELEASE ?: "")
                    put("app_version", BuildConfig.VERSION_NAME)
                    if (activeSleep != null) {
                        put("sleep_at_ms", activeSleep.triggerAtMs)
                        put("sleep_label", activeSleep.label)
                    }
                }
            )
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun acquireLowLatencyWifiLock() {
        try {
            val wm = applicationContext.getSystemService(WifiManager::class.java) ?: return
            val lock = wm.createWifiLock(
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY,
                "AuraCast:CrossNetworkLock"
            ).apply {
                setReferenceCounted(false)
                acquire()
            }
            wifiLock = lock
        } catch (_: Exception) {
            // Optional optimization; ignore on Ethernet-only TVs
        }
    }

    private fun registerNetworkChangeWatcher() {
        try {
            val cm = applicationContext.getSystemService(ConnectivityManager::class.java) ?: return
            connectivityManager = cm
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    networkEpoch += 1L
                }

                override fun onLost(network: Network) {
                    networkEpoch += 1L
                }
            }
            val request = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(request, callback)
            networkCallback = callback
        } catch (_: Exception) {
            // Ignore network callback registration failures
        }
    }

    private suspend fun broadcastSignal(signal: SignalMessage) {
        val channel = realtimeChannel ?: return
        try {
            val payload = AuraCastJson.encodeToJsonElement(SignalMessage.serializer(), signal).jsonObject
            channel.broadcast(event = "signal", message = payload)
        } catch (_: Exception) {
            // Channel temporarily unavailable
        }
    }

    private suspend fun sendEventToWeb(event: TvEventMessage) {
        if (webRTCManager.isDataChannelOpen() && webRTCManager.sendEventOverDataChannel(event)) {
            return
        }
        val channel = realtimeChannel ?: return
        try {
            val payload = AuraCastJson.encodeToJsonElement(TvEventMessage.serializer(), event).jsonObject
            channel.broadcast(event = "tv_event", message = payload)
        } catch (_: Exception) {
            // Ignore when offline
        }
    }

    private suspend fun disconnectRealtimeChannel() {
        commandFlowJob?.cancel()
        commandFlowJob = null
        signalFlowJob?.cancel()
        signalFlowJob = null

        val ch = realtimeChannel
        realtimeChannel = null
        if (ch != null) {
            try {
                supabaseClient?.realtime?.removeChannel(ch)
            } catch (_: Exception) {
                // Ignore
            }
        }
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "AuraCast Remote Service",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Menjaga koneksi remote jarak jauh dan live mirroring on-demand."
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val state = _uiState.value
        val updateState = AppUpdateManager.state.value
        val contentText = when {
            updateState.hasUpdate && !updateState.availableVersion.isNullOrBlank() ->
                "Update AuraCast v${updateState.availableVersion} tersedia (buka aplikasi atau kirim dari HP)"
            state.streaming -> "Live View aktif (WebRTC streaming)"
            state.realtimeConnected && state.screenPermissionGranted ->
                "Online · Siap remote & live view"
            state.realtimeConnected ->
                "Mode Perintah Aktif (v${BuildConfig.VERSION_NAME})"
            else -> "Menghubungkan ke server AuraCast..."
        }

        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_tv)
            .setContentTitle("AuraCast · ${prefs.deviceName}")
            .setContentText(contentText)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification() {
        try {
            val manager = getSystemService(NotificationManager::class.java) ?: return
            manager.notify(NOTIFICATION_ID, buildNotification())
        } catch (_: Exception) {
            // Ignore notification manager errors
        }
    }

    override fun onDestroy() {
        AuraCastAccessibilityService.onAdSkippedCallback = null
        AuraCastAccessibilityService.onAdMuteStateChanged = null
        AuraCastAccessibilityService.hardwareKeyInjector = null
        atvRemoteClient.stop()
        networkCallback?.let { cb ->
            runCatching { connectivityManager?.unregisterNetworkCallback(cb) }
        }
        networkCallback = null
        wifiLock?.let { lock ->
            if (lock.isHeld) runCatching { lock.release() }
        }
        wifiLock = null
        screenTimeManager.release()
        accessibilityObserverJob?.cancel()
        commandFlowJob?.cancel()
        signalFlowJob?.cancel()
        realtimeJob?.cancel()
        heartbeatJob?.cancel()
        updateCheckJob?.cancel()
        webRTCManager.release()
        serviceScope.cancel()
        updateUiState {
            copy(
                running = false,
                realtimeConnected = false,
                streaming = false
            )
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun updateUiState(transform: TvServiceUiState.() -> TvServiceUiState) {
        _uiState.value = _uiState.value.transform()
    }

    companion object {
        const val ACTION_START_HEADLESS = "com.auracast.tvagent.ACTION_START_HEADLESS"
        const val ACTION_UPDATE_MEDIA_PROJECTION = "com.auracast.tvagent.ACTION_UPDATE_MEDIA_PROJECTION"
        const val ACTION_REFRESH_PRESENCE = "com.auracast.tvagent.ACTION_REFRESH_PRESENCE"
        const val ACTION_STOP = "com.auracast.tvagent.ACTION_STOP"
        const val EXTRA_MEDIA_PROJECTION_DATA = "extra_media_projection_data"

        private const val CHANNEL_ID = "auracast_remote_channel"
        private const val NOTIFICATION_ID = 1042

        private val _uiState = MutableStateFlow(TvServiceUiState())
        val uiState: StateFlow<TvServiceUiState> = _uiState.asStateFlow()
    }
}
