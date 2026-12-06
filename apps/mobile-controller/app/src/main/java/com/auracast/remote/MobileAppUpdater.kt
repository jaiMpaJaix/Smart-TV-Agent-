package com.auracast.remote

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

data class MobileUpdateInfo(
    val latestVersion: String,
    val notes: String,
    val mobileApkUrl: String
)

class MobileAppUpdater(private val appContext: Context) {

    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var downloading = false

    @Volatile
    private var pendingApkFile: File? = null

    @Volatile
    private var awaitingInstallPermission = false

    fun checkForUpdate(
        baseWebUrl: String,
        onUpdateAvailable: (MobileUpdateInfo) -> Unit
    ) {
        val base = baseWebUrl.trim().removeSuffix("/")
        if (!base.startsWith("http://") && !base.startsWith("https://")) return

        executor.execute {
            try {
                val conn = openFollowingRedirects("$base/api/app/version")
                try {
                    if (conn.responseCode != HttpURLConnection.HTTP_OK) return@execute
                    val raw = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(raw)
                    val latestVersion = json.optString("latestVersion", "").trim()
                    val notes = json.optString(
                        "notes",
                        "Versi terbaru aplikasi Remote AuraCast siap dipasang."
                    ).trim()
                    val apkUrl = json.optString("mobileApkUrl", "").trim()

                    if (latestVersion.isNotBlank() &&
                        apkUrl.startsWith("https://") &&
                        isNewerVersion(latestVersion, BuildConfig.VERSION_NAME)
                    ) {
                        onUpdateAvailable(
                            MobileUpdateInfo(
                                latestVersion = latestVersion,
                                notes = notes,
                                mobileApkUrl = apkUrl
                            )
                        )
                    }
                } finally {
                    conn.disconnect()
                }
            } catch (_: Exception) {
                // Silent background check; ignore offline errors
            }
        }
    }

    fun startDownloadAndInstall(
        info: MobileUpdateInfo,
        onProgress: (Int) -> Unit,
        onNeedsPermission: () -> Unit,
        onLaunchingInstaller: () -> Unit,
        onError: (String) -> Unit
    ) {
        if (downloading) return

        // If already downloaded while awaiting unknown-sources permission, launch installer immediately
        val cached = pendingApkFile
        if (cached != null && isValidApkFile(cached)) {
            triggerInstall(cached, onNeedsPermission, onLaunchingInstaller, onError)
            return
        }

        downloading = true
        executor.execute {
            val updatesDir = File(appContext.cacheDir, "updates").apply { mkdirs() }
            updatesDir.listFiles()?.forEach { old ->
                if (old.isFile) runCatching { old.delete() }
            }
            val targetFile = File(updatesDir, "auracast-remote-${info.latestVersion}.apk")

            try {
                val conn = openFollowingRedirects(info.mobileApkUrl)
                try {
                    if (conn.responseCode != HttpURLConnection.HTTP_OK) {
                        downloading = false
                        onError("Gagal mengunduh update (HTTP ${conn.responseCode}).")
                        return@execute
                    }

                    val totalBytes = conn.contentLengthLong
                    var downloadedBytes = 0L
                    var lastPct = -1

                    conn.inputStream.use { input ->
                        FileOutputStream(targetFile).use { output ->
                            val buffer = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buffer)
                                if (read == -1) break
                                output.write(buffer, 0, read)
                                downloadedBytes += read
                                if (totalBytes > 0L) {
                                    val pct = ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                    if (pct != lastPct && (pct == 100 || pct - lastPct >= 4)) {
                                        lastPct = pct
                                        onProgress(pct)
                                    }
                                }
                            }
                            output.flush()
                        }
                    }
                } finally {
                    conn.disconnect()
                }

                if (!isValidApkFile(targetFile)) {
                    runCatching { targetFile.delete() }
                    downloading = false
                    onError("File APK hasil unduhan tidak lengkap. Coba ulangi.")
                    return@execute
                }

                pendingApkFile = targetFile
                downloading = false
                triggerInstall(targetFile, onNeedsPermission, onLaunchingInstaller, onError)
            } catch (e: Exception) {
                runCatching { targetFile.delete() }
                downloading = false
                onError("Gagal mengunduh update: ${e.message}")
            }
        }
    }

    fun resumePendingInstallIfPermitted(
        onLaunchingInstaller: () -> Unit,
        onError: (String) -> Unit
    ) {
        if (!awaitingInstallPermission) return
        val file = pendingApkFile ?: return
        if (!isValidApkFile(file)) return

        val canInstall = runCatching { appContext.packageManager.canRequestPackageInstalls() }
            .getOrDefault(false)
        if (!canInstall) return

        awaitingInstallPermission = false
        triggerInstall(file, {}, onLaunchingInstaller, onError)
    }

    fun shutdown() {
        executor.shutdownNow()
    }

    private fun triggerInstall(
        apkFile: File,
        onNeedsPermission: () -> Unit,
        onLaunchingInstaller: () -> Unit,
        onError: (String) -> Unit
    ) {
        val canInstall = runCatching { appContext.packageManager.canRequestPackageInstalls() }
            .getOrDefault(false)

        if (!canInstall) {
            awaitingInstallPermission = true
            onNeedsPermission()
            try {
                val permIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${appContext.packageName}")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                appContext.startActivity(permIntent)
            } catch (e: Exception) {
                onError("Aktifkan izin Pasang aplikasi tidak dikenal untuk AuraCast Remote: ${e.message}")
            }
            return
        }

        try {
            val contentUri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            onLaunchingInstaller()
            appContext.startActivity(installIntent)
        } catch (e: Exception) {
            onError("Gagal membuka installer Android: ${e.message}")
        }
    }

    private fun openFollowingRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        repeat(6) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 90_000
                instanceFollowRedirects = false
                setRequestProperty("User-Agent", "AuraCast-MobileRemote/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code in setOf(301, 302, 303, 307, 308)) {
                val next = conn.getHeaderField("Location")
                conn.disconnect()
                if (next.isNullOrBlank()) throw IllegalStateException("Redirect URL kosong.")
                currentUrl = URL(URL(currentUrl), next).toString()
            } else {
                return conn
            }
        }
        throw IllegalStateException("Terlalu banyak redirect saat mengunduh update.")
    }

    private fun isValidApkFile(file: File): Boolean {
        if (!file.exists() || file.length() < 300_000L) return false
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

    private fun isNewerVersion(latest: String, current: String): Boolean {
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
}
