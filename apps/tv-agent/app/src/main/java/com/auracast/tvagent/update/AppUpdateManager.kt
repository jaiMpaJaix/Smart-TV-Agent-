package com.auracast.tvagent.update

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.FileProvider
import com.auracast.tvagent.BuildConfig
import com.auracast.tvagent.R
import com.auracast.tvagent.command.BackgroundActivityLauncher
import com.auracast.tvagent.data.AuraCastJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

@Serializable
data class AppVersionManifestDto(
    val latestVersion: String = "",
    val tag: String = "",
    val publishedAt: String? = null,
    val notes: String = "",
    val tvApkUrl: String = "",
    val mobileApkUrl: String = ""
)

data class AppUpdateUiState(
    val checking: Boolean = false,
    val checkedOnce: Boolean = false,
    val hasUpdate: Boolean = false,
    val availableVersion: String? = null,
    val releaseNotes: String? = null,
    val apkUrl: String? = null,
    val downloading: Boolean = false,
    val downloadProgress: Int = 0,
    val readyApkPath: String? = null,
    val needsInstallPermission: Boolean = false,
    val statusMessage: String? = null,
    val errorMessage: String? = null
)

object AppUpdateManager {

    private const val UPDATE_CHANNEL_ID = "auracast_ota_update_channel"
    private const val UPDATE_NOTIFICATION_ID = 3042
    private const val MIN_VALID_APK_BYTES = 500_000L

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val _state = MutableStateFlow(AppUpdateUiState())
    val state: StateFlow<AppUpdateUiState> = _state.asStateFlow()

    fun isNewerVersion(latest: String, current: String): Boolean {
        val a = parseSemver(latest) ?: return false
        val b = parseSemver(current) ?: return false
        if (a[0] != b[0]) return a[0] > b[0]
        if (a[1] != b[1]) return a[1] > b[1]
        return a[2] > b[2]
    }

    private fun parseSemver(raw: String): IntArray? {
        val cleaned = raw.trim().removePrefix("v").removePrefix("V").substringBefore("-")
        val parts = cleaned.split(".")
        if (parts.isEmpty()) return null
        val major = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val minor = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val patch = parts.getOrNull(2)?.toIntOrNull() ?: 0
        return intArrayOf(major, minor, patch)
    }

    suspend fun checkForUpdate(
        webBaseUrl: String,
        manual: Boolean = false
    ): AppVersionManifestDto? = withContext(Dispatchers.IO) {
        val base = webBaseUrl.trim().removeSuffix("/")
        if (!base.startsWith("http://") && !base.startsWith("https://")) {
            if (manual) {
                updateState { copy(errorMessage = "URL server AuraCast belum dikonfigurasi.") }
            }
            return@withContext null
        }

        updateState {
            copy(
                checking = true,
                errorMessage = if (manual) null else errorMessage,
                statusMessage = if (manual) "Memeriksa pembaruan terbaru..." else statusMessage
            )
        }

        try {
            val request = Request.Builder()
                .url("$base/api/app/version")
                .get()
                .build()

            client.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    if (manual) {
                        updateState {
                            copy(
                                checking = false,
                                checkedOnce = true,
                                errorMessage = "Gagal memeriksa update (HTTP ${response.code})."
                            )
                        }
                    } else {
                        updateState { copy(checking = false, checkedOnce = true) }
                    }
                    return@withContext null
                }

                val manifest = AuraCastJson.decodeFromString<AppVersionManifestDto>(raw)
                val hasNew = manifest.latestVersion.isNotBlank() &&
                    manifest.tvApkUrl.startsWith("https://") &&
                    isNewerVersion(manifest.latestVersion, BuildConfig.VERSION_NAME)

                updateState {
                    copy(
                        checking = false,
                        checkedOnce = true,
                        hasUpdate = hasNew,
                        availableVersion = if (hasNew) manifest.latestVersion else null,
                        releaseNotes = if (hasNew) manifest.notes else null,
                        apkUrl = if (hasNew) manifest.tvApkUrl else null,
                        statusMessage = if (manual && !hasNew) {
                            "AuraCast sudah versi terbaru (v${BuildConfig.VERSION_NAME})."
                        } else {
                            null
                        },
                        errorMessage = null
                    )
                }
                manifest
            }
        } catch (e: Exception) {
            updateState {
                copy(
                    checking = false,
                    checkedOnce = true,
                    errorMessage = if (manual) "Tidak dapat memeriksa update: ${e.message}" else null
                )
            }
            null
        }
    }

    suspend fun downloadAndInstall(
        context: Context,
        webBaseUrl: String,
        fromBackground: Boolean = false
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        val appContext = context.applicationContext
        if (_state.value.downloading) {
            return@withContext true to "Update sedang diunduh (${_state.value.downloadProgress}%)."
        }

        // Reuse an already-downloaded valid APK if user just returned from Install Permission settings
        val existingPath = _state.value.readyApkPath
        if (!existingPath.isNullOrBlank()) {
            val existingFile = File(existingPath)
            if (existingFile.exists() && isValidApkFile(existingFile)) {
                return@withContext launchInstallerOrPermission(
                    context = appContext,
                    apkFile = existingFile,
                    targetVersion = _state.value.availableVersion ?: "terbaru",
                    fromBackground = fromBackground
                )
            }
        }

        // Refresh version manifest if we don't have a download URL yet
        if (!_state.value.hasUpdate || _state.value.apkUrl.isNullOrBlank()) {
            checkForUpdate(webBaseUrl, manual = !fromBackground)
        }

        val current = _state.value
        val apkUrl = current.apkUrl
        val targetVersion = current.availableVersion
        if (!current.hasUpdate || apkUrl.isNullOrBlank() || targetVersion.isNullOrBlank()) {
            return@withContext false to "AuraCast di TV sudah versi terbaru (v${BuildConfig.VERSION_NAME})."
        }

        updateState {
            copy(
                downloading = true,
                downloadProgress = 0,
                needsInstallPermission = false,
                errorMessage = null,
                statusMessage = "Mengunduh AuraCast v$targetVersion..."
            )
        }

        if (fromBackground) {
            notifyDownloadProgress(appContext, targetVersion, 0)
        }

        val updatesDir = File(appContext.cacheDir, "updates").apply { mkdirs() }
        // Clean old cached APKs so TV internal storage stays tidy
        updatesDir.listFiles()?.forEach { old ->
            if (old.isFile) runCatching { old.delete() }
        }

        val targetFile = File(updatesDir, "auracast-tv-agent-$targetVersion.apk")

        try {
            val request = Request.Builder().url(apkUrl).get().build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    val msg = "Gagal mengunduh APK update (HTTP ${response.code})."
                    failDownload(appContext, fromBackground, msg)
                    return@withContext false to msg
                }

                val body = response.body
                    ?: run {
                        val msg = "Respons file update kosong."
                        failDownload(appContext, fromBackground, msg)
                        return@withContext false to msg
                    }

                val totalBytes = body.contentLength()
                var downloadedBytes = 0L
                var lastReportedPct = -1

                body.byteStream().use { input ->
                    FileOutputStream(targetFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            if (totalBytes > 0L) {
                                val pct = ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastReportedPct && (pct == 100 || pct - lastReportedPct >= 3)) {
                                    lastReportedPct = pct
                                    updateState {
                                        copy(
                                            downloadProgress = pct,
                                            statusMessage = "Mengunduh AuraCast v$targetVersion ($pct%)..."
                                        )
                                    }
                                    if (fromBackground && pct % 15 == 0) {
                                        notifyDownloadProgress(appContext, targetVersion, pct)
                                    }
                                }
                            }
                        }
                        output.flush()
                    }
                }
            }

            if (!isValidApkFile(targetFile)) {
                runCatching { targetFile.delete() }
                val msg = "File APK hasil unduhan tidak valid atau terpotong. Coba lagi."
                failDownload(appContext, fromBackground, msg)
                return@withContext false to msg
            }

            clearDownloadNotification(appContext)
            updateState {
                copy(
                    downloading = false,
                    downloadProgress = 100,
                    readyApkPath = targetFile.absolutePath,
                    statusMessage = "Unduhan v$targetVersion selesai. Membuka installer..."
                )
            }

            launchInstallerOrPermission(
                context = appContext,
                apkFile = targetFile,
                targetVersion = targetVersion,
                fromBackground = fromBackground
            )
        } catch (e: Exception) {
            runCatching { targetFile.delete() }
            val msg = "Gagal mengunduh update: ${e.message}"
            failDownload(appContext, fromBackground, msg)
            false to msg
        }
    }

    suspend fun resumePendingInstallIfPermitted(context: Context) {
        val current = _state.value
        val path = current.readyApkPath ?: return
        if (!current.needsInstallPermission) return

        val canInstall = runCatching { context.packageManager.canRequestPackageInstalls() }
            .getOrDefault(false)
        if (!canInstall) return

        val file = File(path)
        if (!file.exists() || !isValidApkFile(file)) return

        launchInstallerOrPermission(
            context = context.applicationContext,
            apkFile = file,
            targetVersion = current.availableVersion ?: "terbaru",
            fromBackground = false
        )
    }

    private suspend fun launchInstallerOrPermission(
        context: Context,
        apkFile: File,
        targetVersion: String,
        fromBackground: Boolean
    ): Pair<Boolean, String> = withContext(Dispatchers.Main) {
        val canInstall = runCatching { context.packageManager.canRequestPackageInstalls() }
            .getOrDefault(false)

        if (!canInstall) {
            updateState {
                copy(
                    needsInstallPermission = true,
                    statusMessage = "Aktifkan izin Pasang aplikasi tidak dikenal untuk AuraCast satu kali, lalu kembali."
                )
            }
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (fromBackground) {
                BackgroundActivityLauncher(context).launch(
                    intent = permIntent,
                    notificationTitle = "Izinkan Update AuraCast v$targetVersion",
                    notificationBody = "Aktifkan izin pasang aplikasi untuk AuraCast di layar TV."
                )
            } else {
                try {
                    context.startActivity(permIntent)
                } catch (_: Exception) {
                    try {
                        context.startActivity(
                            Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    } catch (_: Exception) {
                        // Ignore
                    }
                }
            }
            return@withContext true to "Update v$targetVersion siap dipasang. Aktifkan izin Sumber Tidak Dikenal untuk AuraCast di layar TV."
        }

        updateState { copy(needsInstallPermission = false) }

        val contentUri = try {
            FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                apkFile
            )
        } catch (e: Exception) {
            val msg = "Gagal menyiapkan file installer: ${e.message}"
            updateState { copy(errorMessage = msg) }
            return@withContext false to msg
        }

        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(contentUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return@withContext if (fromBackground) {
            val outcome = BackgroundActivityLauncher(context).launch(
                intent = installIntent,
                notificationTitle = "Update AuraCast v$targetVersion Siap",
                notificationBody = "Tekan OK pada dialog Instal di layar Google TV."
            )
            if (outcome.launched) {
                true to "Update AuraCast v$targetVersion selesai diunduh. Pilih Update/Instal pada layar Google TV."
            } else {
                val msg = outcome.error ?: "Gagal membuka dialog installer di layar TV."
                updateState { copy(errorMessage = msg) }
                false to msg
            }
        } else {
            try {
                context.startActivity(installIntent)
                true to "Membuka dialog Update AuraCast v$targetVersion di TV."
            } catch (e: Exception) {
                val msg = "Gagal membuka installer Android: ${e.message}"
                updateState { copy(errorMessage = msg) }
                false to msg
            }
        }
    }

    private fun isValidApkFile(file: File): Boolean {
        if (!file.exists() || file.length() < MIN_VALID_APK_BYTES) return false
        return try {
            file.inputStream().use { input ->
                val header = ByteArray(4)
                val read = input.read(header)
                read == 4 &&
                    header[0] == 0x50.toByte() &&
                    header[1] == 0x4B.toByte() &&
                    header[2] == 0x03.toByte() &&
                    header[3] == 0x04.toByte()
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun failDownload(context: Context, fromBackground: Boolean, message: String) {
        if (fromBackground) clearDownloadNotification(context)
        updateState {
            copy(
                downloading = false,
                downloadProgress = 0,
                errorMessage = message
            )
        }
    }

    private fun notifyDownloadProgress(context: Context, version: String, progress: Int) {
        try {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                UPDATE_CHANNEL_ID,
                "Pembaruan AuraCast",
                NotificationManager.IMPORTANCE_LOW
            )
            manager.createNotificationChannel(channel)

            val notif = NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher_tv)
                .setContentTitle("Mengunduh AuraCast v$version")
                .setContentText("Progres unduhan: $progress%")
                .setProgress(100, progress, progress == 0)
                .setOngoing(true)
                .build()
            manager.notify(UPDATE_NOTIFICATION_ID, notif)
        } catch (_: Exception) {
            // Ignore notification errors
        }
    }

    private fun clearDownloadNotification(context: Context) {
        try {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            manager.cancel(UPDATE_NOTIFICATION_ID)
        } catch (_: Exception) {
            // Ignore
        }
    }

    private fun updateState(transform: AppUpdateUiState.() -> AppUpdateUiState) {
        _state.value = _state.value.transform()
    }
}
