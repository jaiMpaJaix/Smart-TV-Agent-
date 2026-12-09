package com.auracast.tvagent

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.auracast.tvagent.data.AuraCastApiClient
import com.auracast.tvagent.data.PairingCreateResponse
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.service.AuraCastAccessibilityService
import com.auracast.tvagent.service.RemoteControlService
import com.auracast.tvagent.service.TvServiceUiState
import com.auracast.tvagent.update.AppUpdateManager
import com.auracast.tvagent.update.AppUpdateUiState
import com.auracast.tvagent.util.QrCodeGenerator
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.time.Instant

private val BgObsidian = Color(0xFF07070A)
private val SurfaceMatte = Color(0xFF111218)
private val SurfaceElevated = Color(0xFF191B24)
private val BorderSubtle = Color(0xFF242836)
private val BorderControl = Color(0xFF636B80)
private val TextPrimary = Color(0xFFF4F6FA)
private val TextSecondary = Color(0xFFA8B0C2)
private val TextMuted = Color(0xFF8E97AB)
private val AccentCyan = Color(0xFF38BDF8)
private val AccentCyanInk = Color(0xFF04131C)
private val StatusEmerald = Color(0xFF34D399)
private val StatusAmber = Color(0xFFFBBF24)
private val StatusRose = Color(0xFFFB7185)

class MainActivity : ComponentActivity() {

    private lateinit var prefs: SecurePrefs
    private lateinit var apiClient: AuraCastApiClient
    private val overlayGrantedState = MutableStateFlow(false)

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ ->
            // Non-blocking: Headless remote still works regardless
        }

    private val mediaProjectionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                val intent = Intent(this, RemoteControlService::class.java).apply {
                    action = RemoteControlService.ACTION_UPDATE_MEDIA_PROJECTION
                    putExtra(RemoteControlService.EXTRA_MEDIA_PROJECTION_DATA, result.data)
                }
                try {
                    ContextCompat.startForegroundService(this, intent)
                } catch (_: Exception) {
                    Toast.makeText(
                        this,
                        "Gagal memulai layanan tangkapan layar.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = SecurePrefs(applicationContext)
        apiClient = AuraCastApiClient { prefs.webBaseUrl }
        overlayGrantedState.value = checkOverlayPermission()

        requestNotificationPermissionIfNeeded()

        if (prefs.isPaired()) {
            startHeadlessService()
        }

        setContent {
            val serviceState by RemoteControlService.uiState.collectAsState()
            val accessibilityEnabled by AuraCastAccessibilityService.isConnected.collectAsState()
            val overlayEnabled by overlayGrantedState.collectAsState()
            val updateState by AppUpdateManager.state.collectAsState()
            var isPaired by remember { mutableStateOf(prefs.isPaired()) }

            LaunchedEffect(Unit) {
                AppUpdateManager.checkForUpdate(prefs.webBaseUrl, manual = false)
            }

            LaunchedEffect(serviceState.unpairedRemotely) {
                if (serviceState.unpairedRemotely) {
                    isPaired = false
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(BgObsidian)
                    .padding(horizontal = 44.dp, vertical = 28.dp)
            ) {
                if (!isPaired) {
                    PairingScreen(
                        prefs = prefs,
                        apiClient = apiClient,
                        updateState = updateState,
                        onCheckUpdate = {
                            lifecycleScope.launch {
                                AppUpdateManager.checkForUpdate(prefs.webBaseUrl, manual = true)
                            }
                        },
                        onInstallUpdate = {
                            lifecycleScope.launch {
                                AppUpdateManager.downloadAndInstall(
                                    context = applicationContext,
                                    webBaseUrl = prefs.webBaseUrl,
                                    fromBackground = false
                                )
                            }
                        },
                        onPairedSuccess = {
                            isPaired = true
                            startHeadlessService()
                        }
                    )
                } else {
                    PairedStatusScreen(
                        prefs = prefs,
                        serviceState = serviceState,
                        accessibilityEnabled = accessibilityEnabled,
                        overlayEnabled = overlayEnabled,
                        updateState = updateState,
                        onCheckUpdate = {
                            lifecycleScope.launch {
                                AppUpdateManager.checkForUpdate(prefs.webBaseUrl, manual = true)
                            }
                        },
                        onInstallUpdate = {
                            lifecycleScope.launch {
                                AppUpdateManager.downloadAndInstall(
                                    context = applicationContext,
                                    webBaseUrl = prefs.webBaseUrl,
                                    fromBackground = false
                                )
                            }
                        },
                        onOpenAccessibilitySettings = { openAccessibilitySettingsSafely() },
                        onOpenOverlaySettings = { openOverlaySettingsSafely() },
                        onRequestScreenCapture = { requestScreenCaptureSafely() },
                        onUnpair = {
                            prefs.clearPairing()
                            stopService(Intent(this@MainActivity, RemoteControlService::class.java))
                            isPaired = false
                        }
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        overlayGrantedState.value = checkOverlayPermission()
        lifecycleScope.launch {
            AppUpdateManager.resumePendingInstallIfPermitted(this@MainActivity)
        }
        if (prefs.isPaired()) {
            val refreshIntent = Intent(this, RemoteControlService::class.java).apply {
                action = RemoteControlService.ACTION_REFRESH_PRESENCE
            }
            try {
                startService(refreshIntent)
            } catch (_: Exception) {
                startHeadlessService()
            }
        }
    }

    private fun checkOverlayPermission(): Boolean {
        return try {
            Settings.canDrawOverlays(this)
        } catch (_: Exception) {
            false
        }
    }

    private fun openAccessibilitySettingsSafely() {
        val candidates = listOf(
            Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),
            Intent(Settings.ACTION_SETTINGS)
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                return
            } catch (_: Exception) {
                // Try fallback settings screen
            }
        }
        Toast.makeText(
            this,
            "Buka Setelan Google TV > Sistem > Aksesibilitas secara manual.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun openOverlaySettingsSafely() {
        val candidates = listOf(
            Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            ),
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
            Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:$packageName")
            ),
            Intent(Settings.ACTION_SETTINGS)
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                return
            } catch (_: Exception) {
                // Some Google TV firmwares omit ACTION_MANAGE_OVERLAY_PERMISSION
            }
        }
        Toast.makeText(
            this,
            "Buka Setelan > Aplikasi > Akses aplikasi khusus > Tampilkan di atas aplikasi lain > AuraCast.",
            Toast.LENGTH_LONG
        ).show()
    }

    private fun requestScreenCaptureSafely() {
        try {
            val manager = getSystemService(MediaProjectionManager::class.java)
            if (manager == null) {
                Toast.makeText(this, "Layanan Rekam Layar tidak tersedia di TV ini.", Toast.LENGTH_LONG).show()
                return
            }
            mediaProjectionLauncher.launch(manager.createScreenCaptureIntent())
        } catch (_: Exception) {
            Toast.makeText(this, "Gagal membuka dialog izin Rekam Layar.", Toast.LENGTH_LONG).show()
        }
    }

    private fun startHeadlessService() {
        val intent = Intent(this, RemoteControlService::class.java).apply {
            action = RemoteControlService.ACTION_START_HEADLESS
        }
        try {
            ContextCompat.startForegroundService(this, intent)
        } catch (_: Exception) {
            // Avoid crash if system denies FGS transiently
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
}

@Composable
private fun PairingScreen(
    prefs: SecurePrefs,
    apiClient: AuraCastApiClient,
    updateState: AppUpdateUiState,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit,
    onPairedSuccess: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var session by remember { mutableStateOf<PairingCreateResponse?>(null) }
    var qrBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var loading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var remainingSeconds by remember { mutableLongStateOf(300L) }

    val deviceModel = remember {
        "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "Google TV" }
    }

    fun requestNewSession() {
        scope.launch {
            loading = true
            errorMessage = null
            val result = apiClient.createPairingSession(deviceModel)
            result.onSuccess { created ->
                session = created
                val pairUrl = "${prefs.webBaseUrl}/dashboard?pair=${created.pairingCode}"
                qrBitmap = QrCodeGenerator.generate(pairUrl, sizePx = 380)
                remainingSeconds = created.ttlSeconds.toLong()
            }.onFailure { err ->
                errorMessage = err.message ?: "Gagal menghubungi server AuraCast."
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        requestNewSession()
    }

    // Countdown + real status polling against GET /api/pairing/status
    LaunchedEffect(session?.sessionId) {
        val active = session ?: return@LaunchedEffect
        val expiresEpochMs = runCatching { Instant.parse(active.expiresAt).toEpochMilli() }
            .getOrDefault(System.currentTimeMillis() + 300_000L)

        while (true) {
            val secs = ((expiresEpochMs - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L)
            remainingSeconds = secs

            val pollResult = apiClient.pollPairingStatus(active.sessionId, active.pollToken)
            pollResult.onSuccess { status ->
                when (status.status) {
                    "CLAIMED" -> {
                        val id = status.deviceId
                        val secret = status.deviceSecretToken
                        if (!id.isNullOrBlank() && !secret.isNullOrBlank()) {
                            prefs.savePairing(
                                deviceId = id,
                                deviceSecretToken = secret,
                                deviceName = status.deviceName ?: deviceModel,
                                autoSkipEnabled = status.autoSkipEnabled,
                                preferredResolution = status.preferredResolution
                            )
                            onPairedSuccess()
                            return@LaunchedEffect
                        }
                    }

                    "EXPIRED" -> {
                        errorMessage = "Kode pairing kedaluwarsa. Buat kode baru."
                        return@LaunchedEffect
                    }
                }
            }

            if (secs <= 0L) {
                errorMessage = "Kode pairing kedaluwarsa. Buat kode baru."
                break
            }

            delay(2500L)
        }
    }

    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "AuraCast",
                color = TextPrimary,
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "Google TV Agent · v${BuildConfig.VERSION_NAME}",
                color = TextMuted,
                fontSize = 15.sp,
                fontFamily = FontFamily.Monospace
            )
        }

        if (updateState.hasUpdate || updateState.downloading || updateState.errorMessage != null) {
            Spacer(modifier = Modifier.height(12.dp))
            UpdateBannerCard(
                updateState = updateState,
                onInstallUpdate = onInstallUpdate,
                onCheckUpdate = onCheckUpdate
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(vertical = 28.dp),
            horizontalArrangement = Arrangement.spacedBy(36.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Left: Pairing Code & Instructions
            Column(
                modifier = Modifier
                    .weight(1.25f)
                    .clip(RoundedCornerShape(20.dp))
                    .background(SurfaceMatte)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(20.dp))
                    .padding(32.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp)
            ) {
                Text(
                    text = "Hubungkan Google TV ini",
                    color = TextPrimary,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "Buka dashboard AuraCast di HP atau laptop, klik Hubungkan TV Baru, lalu masukkan kode 6 karakter berikut atau pindai QR Code.",
                    color = TextSecondary,
                    fontSize = 17.sp,
                    lineHeight = 25.sp
                )

                if (loading) {
                    Text(
                        text = "Membuat sesi pairing...",
                        color = AccentCyan,
                        fontSize = 22.sp,
                        fontFamily = FontFamily.Monospace
                    )
                } else if (session != null) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(BgObsidian)
                            .border(2.dp, AccentCyan, RoundedCornerShape(14.dp))
                            .padding(horizontal = 28.dp, vertical = 16.dp)
                    ) {
                        Text(
                            text = session!!.pairingCode,
                            color = TextPrimary,
                            fontSize = 48.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            letterSpacing = 6.sp
                        )
                    }

                    val mins = remainingSeconds / 60L
                    val secs = remainingSeconds % 60L
                    Text(
                        text = "Berlaku ${mins}:${secs.toString().padStart(2, '0')} · Menunggu klaim dari dashboard web",
                        color = TextMuted,
                        fontSize = 15.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }

                if (errorMessage != null) {
                    Text(
                        text = errorMessage!!,
                        color = StatusRose,
                        fontSize = 15.sp
                    )
                }

                Spacer(modifier = Modifier.height(4.dp))

                val refreshInteraction = remember { MutableInteractionSource() }
                val refreshFocused by refreshInteraction.collectIsFocusedAsState()

                Button(
                    onClick = { requestNewSession() },
                    interactionSource = refreshInteraction,
                    border = if (refreshFocused) BorderStroke(3.dp, TextPrimary) else null,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AccentCyan,
                        contentColor = AccentCyanInk
                    ),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text(
                        text = "Buat Kode Baru",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                    )
                }
            }

            // Right: Scannable QR Code
            Column(
                modifier = Modifier
                    .weight(0.75f)
                    .clip(RoundedCornerShape(20.dp))
                    .background(SurfaceMatte)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(20.dp))
                    .padding(28.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Text(
                    text = "Pindai dengan HP",
                    color = TextPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold
                )

                val bmp = qrBitmap
                if (bmp != null) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color.White)
                            .padding(12.dp)
                    ) {
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = "QR Code Pairing AuraCast",
                            modifier = Modifier.size(210.dp)
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .size(210.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(SurfaceElevated),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (loading) "Memuat QR..." else "QR tidak tersedia",
                            color = TextMuted,
                            fontSize = 14.sp
                        )
                    }
                }

                Text(
                    text = prefs.webBaseUrl.ifBlank { "URL server belum disetel" },
                    color = TextMuted,
                    fontSize = 13.sp,
                    fontFamily = FontFamily.Monospace
                )
            }
        }
    }
}

@Composable
private fun PairedStatusScreen(
    prefs: SecurePrefs,
    serviceState: TvServiceUiState,
    accessibilityEnabled: Boolean,
    overlayEnabled: Boolean,
    updateState: AppUpdateUiState,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit,
    onOpenAccessibilitySettings: () -> Unit,
    onOpenOverlaySettings: () -> Unit,
    onRequestScreenCapture: () -> Unit,
    onUnpair: () -> Unit
) {
    val statusColor = when {
        serviceState.realtimeConnected && accessibilityEnabled && overlayEnabled -> StatusEmerald
        serviceState.realtimeConnected -> StatusAmber
        else -> StatusRose
    }

    val statusText = when {
        serviceState.streaming -> "Live View Aktif (WebRTC)"
        serviceState.realtimeConnected && serviceState.screenPermissionGranted ->
            "Online · Remote, Link & Live View Siap"
        serviceState.realtimeConnected ->
            "Online · Mode Perintah Aktif (v${BuildConfig.VERSION_NAME} · Android ${Build.VERSION.RELEASE})"
        else -> "Menyambungkan ke server AuraCast..."
    }

    val scrollState = rememberScrollState()

    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "AuraCast · ${serviceState.deviceName}",
                    color = TextPrimary,
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = statusText,
                    color = statusColor,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                val checkInteraction = remember { MutableInteractionSource() }
                val checkFocused by checkInteraction.collectIsFocusedAsState()

                OutlinedButton(
                    onClick = onCheckUpdate,
                    enabled = !updateState.checking && !updateState.downloading,
                    interactionSource = checkInteraction,
                    border = BorderStroke(
                        if (checkFocused) 3.dp else 1.dp,
                        if (checkFocused) TextPrimary else BorderControl
                    ),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = TextPrimary),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text(
                        text = if (updateState.checking) "Memeriksa..." else "Cek Update",
                        fontSize = 14.sp,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp)
                    )
                }

                val unpairInteraction = remember { MutableInteractionSource() }
                val unpairFocused by unpairInteraction.collectIsFocusedAsState()

                OutlinedButton(
                    onClick = onUnpair,
                    interactionSource = unpairInteraction,
                    border = BorderStroke(if (unpairFocused) 3.dp else 1.dp, if (unpairFocused) TextPrimary else StatusRose),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusRose),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text(
                        text = "Putuskan Pairing",
                        fontSize = 14.sp,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp)
                    )
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(scrollState)
                .padding(vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (updateState.hasUpdate ||
                updateState.downloading ||
                !updateState.errorMessage.isNullOrBlank() ||
                !updateState.statusMessage.isNullOrBlank()
            ) {
                UpdateBannerCard(
                    updateState = updateState,
                    onInstallUpdate = onInstallUpdate,
                    onCheckUpdate = onCheckUpdate
                )
            }

            Text(
                text = "Checklist Izin Wajib di Google TV (v${BuildConfig.VERSION_NAME} · API ${Build.VERSION.SDK_INT})",
                color = TextSecondary,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold
            )

            PermissionChecklistRow(
                title = "1. Layanan Aksesibilitas (Navigasi D-Pad, Back, Home & Auto-Skip Iklan)",
                granted = accessibilityEnabled,
                actionLabel = if (accessibilityEnabled) "Buka Setelan" else "Aktifkan Aksesibilitas",
                onClick = onOpenAccessibilitySettings
            )

            PermissionChecklistRow(
                title = "2. Tampilkan di Atas Aplikasi Lain (Pesan Mengambang TV, Link YouTube & Pencarian instan)",
                granted = overlayEnabled,
                actionLabel = if (overlayEnabled) "Izin Aktif" else "Aktifkan Overlay",
                onClick = onOpenOverlaySettings
            )

            PermissionChecklistRow(
                title = "3. Izin Rekam Layar / MediaProjection (Live Screen Mirroring WebRTC)",
                granted = serviceState.screenPermissionGranted,
                actionLabel = if (serviceState.screenPermissionGranted) "Izin Aktif" else "Izinkan Rekam Layar",
                onClick = onRequestScreenCapture
            )

            PermissionChecklistRow(
                title = "4. Remote Hardware Dalam Aplikasi (Atas/Bawah/Kiri/Kanan/OK di YouTube, Netflix & semua app)",
                granted = serviceState.tvRemotePaired,
                actionLabel = if (serviceState.tvRemoteConnected) {
                    "Aktif (Hardware)"
                } else if (serviceState.tvRemotePaired) {
                    "Terpasang"
                } else {
                    "Aktifkan dari HP"
                },
                onClick = {}
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(SurfaceMatte)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(16.dp))
                    .padding(18.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(
                    modifier = Modifier.weight(1f).padding(end = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = "Auto-Skip: ${if (serviceState.autoSkipEnabled) "Aktif" else "Nonaktif"} · Auto-Mute Iklan: ${if (serviceState.autoMuteAdsEnabled) "Aktif" else "Nonaktif"}${if (!serviceState.sleepTimeLabel.isNullOrBlank()) " · Tidur ${serviceState.sleepTimeLabel}" else ""}",
                        color = TextPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Text(
                        text = serviceState.lastEventMessage
                            ?: "TV siap menerima perintah dari web & aplikasi remote kapan saja.",
                        color = TextMuted,
                        fontSize = 13.sp
                    )
                }

                Text(
                    text = "v${BuildConfig.VERSION_NAME} · ID ${prefs.deviceId?.take(6) ?: "-"}",
                    color = AccentCyan,
                    fontSize = 13.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        Text(
            text = "Tips: Setelah izin 1 dan 2 aktif, tekan Home untuk menonton. AuraCast berjalan ringan di latar belakang.",
            color = TextMuted,
            fontSize = 13.sp
        )
    }
}

@Composable
private fun PermissionChecklistRow(
    title: String,
    granted: Boolean,
    actionLabel: String,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(SurfaceMatte)
            .border(1.dp, if (granted) StatusEmerald else BorderControl, RoundedCornerShape(16.dp))
            .padding(20.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(
            modifier = Modifier.weight(1f).padding(end = 20.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = title,
                color = TextPrimary,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = if (granted) "Status: Aktif" else "Status: Belum Aktif",
                color = if (granted) StatusEmerald else StatusAmber,
                fontSize = 14.sp,
                fontFamily = FontFamily.Monospace
            )
        }

        val buttonInteraction = remember { MutableInteractionSource() }
        val isFocused by buttonInteraction.collectIsFocusedAsState()

        Button(
            onClick = onClick,
            interactionSource = buttonInteraction,
            border = if (isFocused) BorderStroke(3.dp, TextPrimary) else null,
            colors = ButtonDefaults.buttonColors(
                containerColor = if (granted) SurfaceElevated else AccentCyan,
                contentColor = if (granted) TextPrimary else AccentCyanInk
            ),
            shape = RoundedCornerShape(12.dp)
        ) {
            Text(
                text = actionLabel,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
            )
        }
    }
}

@Composable
private fun UpdateBannerCard(
    updateState: AppUpdateUiState,
    onInstallUpdate: () -> Unit,
    onCheckUpdate: () -> Unit
) {
    val isError = !updateState.errorMessage.isNullOrBlank()
    val borderColor = when {
        isError -> StatusRose
        updateState.hasUpdate || updateState.downloading -> AccentCyan
        else -> StatusEmerald
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(SurfaceElevated)
            .border(1.5.dp, borderColor, RoundedCornerShape(16.dp))
            .padding(18.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(
            modifier = Modifier.weight(1f).padding(end = 18.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            val heading = when {
                updateState.downloading ->
                    "Mengunduh Pembaruan AuraCast v${updateState.availableVersion ?: ""} (${updateState.downloadProgress}%)"
                updateState.needsInstallPermission ->
                    "Izin Pemasangan Diperlukan untuk v${updateState.availableVersion ?: ""}"
                updateState.hasUpdate ->
                    "Update Tersedia: AuraCast v${updateState.availableVersion ?: ""}"
                isError -> "Gagal Memeriksa / Mengunduh Update"
                else -> "Status Pembaruan Aplikasi"
            }

            Text(
                text = heading,
                color = TextPrimary,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold
            )

            val detail = updateState.errorMessage
                ?: updateState.statusMessage
                ?: updateState.releaseNotes
                ?: "Versi terbaru siap diunduh dan dipasang langsung dari TV tanpa browser."

            Text(
                text = detail,
                color = if (isError) StatusRose else TextSecondary,
                fontSize = 13.sp,
                lineHeight = 19.sp
            )

            if (updateState.downloading) {
                LinearProgressIndicator(
                    progress = { (updateState.downloadProgress / 100f).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                    color = AccentCyan,
                    trackColor = BorderSubtle
                )
            }
        }

        val btnInteraction = remember { MutableInteractionSource() }
        val btnFocused by btnInteraction.collectIsFocusedAsState()

        if (updateState.hasUpdate || updateState.downloading) {
            Button(
                onClick = onInstallUpdate,
                enabled = !updateState.downloading,
                interactionSource = btnInteraction,
                border = if (btnFocused) BorderStroke(3.dp, TextPrimary) else null,
                colors = ButtonDefaults.buttonColors(
                    containerColor = AccentCyan,
                    contentColor = AccentCyanInk
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                val label = when {
                    updateState.downloading -> "Mengunduh ${updateState.downloadProgress}%"
                    updateState.needsInstallPermission -> "Izinkan & Pasang"
                    !updateState.readyApkPath.isNullOrBlank() -> "Pasang Sekarang"
                    else -> "Unduh & Update"
                }
                Text(
                    text = label,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
        } else {
            OutlinedButton(
                onClick = onCheckUpdate,
                enabled = !updateState.checking,
                interactionSource = btnInteraction,
                border = BorderStroke(if (btnFocused) 3.dp else 1.dp, if (btnFocused) TextPrimary else BorderControl),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = TextPrimary),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = if (updateState.checking) "Memeriksa..." else "Periksa Lagi",
                    fontSize = 14.sp,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }
    }
}
