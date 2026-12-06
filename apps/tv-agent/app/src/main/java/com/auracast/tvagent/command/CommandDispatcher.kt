package com.auracast.tvagent.command

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.data.TvCommandMessage
import com.auracast.tvagent.data.TvEventMessage
import com.auracast.tvagent.service.AuraCastAccessibilityService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class CommandDispatcher(
    private val context: Context,
    private val prefs: SecurePrefs,
    private val onConfigChanged: () -> Unit
) {

    private val audioManager: AudioManager =
        context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    suspend fun dispatch(command: TvCommandMessage): TvEventMessage {
        return when (command.action) {
            "VOLUME" -> handleVolume(command)
            "LAUNCH_URL" -> handleLaunchUrl(command)
            "LAUNCH_APP" -> handleLaunchApp(command)
            "SEARCH_YOUTUBE" -> handleSearchYouTube(command)
            "SKIP_AD" -> handleManualSkipAd(command)
            "GLOBAL" -> handleGlobal(command)
            "DPAD" -> handleDpad(command)
            "TEXT_INPUT" -> handleTextInput(command)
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

    private suspend fun handleLaunchUrl(command: TvCommandMessage): TvEventMessage =
        withContext(Dispatchers.Main) {
            val rawUrl = command.payload.url?.trim().orEmpty()
            if (rawUrl.isBlank()) {
                return@withContext TvEventMessage(
                    type = "ERROR",
                    cmdId = command.id,
                    message = "URL kosong."
                )
            }

            val uri = Uri.parse(rawUrl)
            val isYouTube = rawUrl.contains("youtube.com", ignoreCase = true) ||
                rawUrl.contains("youtu.be", ignoreCase = true)

            if (isYouTube) {
                for (pkg in YOUTUBE_TARGET_PACKAGES) {
                    if (isPackageInstalled(pkg)) {
                        val ytIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                            setPackage(pkg)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        try {
                            context.startActivity(ytIntent)
                            return@withContext TvEventMessage(
                                type = "CMD_ACK",
                                cmdId = command.id,
                                message = "Memutar tautan YouTube di TV"
                            )
                        } catch (_: Exception) {
                            // Try next available player
                        }
                    }
                }
            }

            val genericIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            try {
                context.startActivity(genericIntent)
                TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = "Tautan dibuka di TV"
                )
            } catch (e: Exception) {
                TvEventMessage(
                    type = "ERROR",
                    cmdId = command.id,
                    message = "Tidak ada aplikasi di TV untuk membuka URL: ${e.message}"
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
        return launchYouTubeSearch(command.id, query)
    }

    private suspend fun launchYouTubeSearch(
        cmdId: String,
        query: String
    ): TvEventMessage = withContext(Dispatchers.Main) {
        val searchUri = Uri.parse(
            "https://www.youtube.com/results?search_query=${Uri.encode(query)}"
        )

        // 1. Try YouTube TV / SmartTube via ACTION_VIEW search URL (works from any TV screen)
        for (pkg in YOUTUBE_TARGET_PACKAGES) {
            if (!isPackageInstalled(pkg)) continue

            val viewIntent = Intent(Intent.ACTION_VIEW, searchUri).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(viewIntent)
                return@withContext TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = cmdId,
                    message = "Mencari \"$query\" di YouTube TV"
                )
            } catch (_: Exception) {
                // Fallback to ACTION_SEARCH on same package
            }

            val searchIntent = Intent(Intent.ACTION_SEARCH).apply {
                setPackage(pkg)
                putExtra(SearchManager.QUERY, query)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(searchIntent)
                return@withContext TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = cmdId,
                    message = "Mencari \"$query\" di YouTube TV"
                )
            } catch (_: Exception) {
                // Try next installed YouTube package
            }
        }

        // 2. Generic VIEW fallback
        val fallbackIntent = Intent(Intent.ACTION_VIEW, searchUri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(fallbackIntent)
            TvEventMessage(
                type = "CMD_ACK",
                cmdId = cmdId,
                message = "Membuka pencarian \"$query\" di TV"
            )
        } catch (e: Exception) {
            TvEventMessage(
                type = "ERROR",
                cmdId = cmdId,
                message = "Gagal membuka pencarian YouTube di TV: ${e.message}"
            )
        }
    }

    private suspend fun handleManualSkipAd(command: TvCommandMessage): TvEventMessage {
        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Izin Aksesibilitas AuraCast belum diaktifkan di Google TV."
            )

        val (ok, detail) = service.triggerManualSkipAd()
        return TvEventMessage(
            type = if (ok) "AD_SKIPPED" else "ERROR",
            cmdId = command.id,
            message = detail
        )
    }

    private suspend fun handleLaunchApp(command: TvCommandMessage): TvEventMessage =
        withContext(Dispatchers.Main) {
            val pkg = command.payload.packageName?.trim().orEmpty()
            if (pkg.isBlank()) {
                return@withContext TvEventMessage(
                    type = "ERROR",
                    cmdId = command.id,
                    message = "Package name aplikasi kosong."
                )
            }

            val launchIntent = context.packageManager.getLeanbackLaunchIntentForPackage(pkg)
                ?: context.packageManager.getLaunchIntentForPackage(pkg)

            if (launchIntent == null) {
                return@withContext TvEventMessage(
                    type = "ERROR",
                    cmdId = command.id,
                    message = "Aplikasi $pkg tidak terpasang di TV."
                )
            }

            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(launchIntent)
                TvEventMessage(
                    type = "CMD_ACK",
                    cmdId = command.id,
                    message = "Aplikasi $pkg dibuka di TV"
                )
            } catch (e: Exception) {
                TvEventMessage(
                    type = "ERROR",
                    cmdId = command.id,
                    message = "Gagal membuka $pkg: ${e.message}"
                )
            }
        }

    private suspend fun handleGlobal(command: TvCommandMessage): TvEventMessage {
        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Izin Aksesibilitas AuraCast belum diaktifkan di Google TV."
            )

        val key = command.payload.key.orEmpty()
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
        val service = AuraCastAccessibilityService.instance
            ?: return TvEventMessage(
                type = "PERMISSION_REQUIRED",
                cmdId = command.id,
                message = "Aktifkan layanan Aksesibilitas AuraCast di TV untuk navigasi D-Pad."
            )

        val key = command.payload.key.orEmpty()
        val (ok, detail) = service.performDpadKey(key)
        return TvEventMessage(
            type = if (ok) "CMD_ACK" else "ERROR",
            cmdId = command.id,
            message = detail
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

        // First try injecting directly into any active Android EditText on TV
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

        // Smart fallback: YouTube TV (Cobalt) and TV Home don't expose native EditText.
        // Automatically open YouTube TV search results so user's search always works!
        return launchYouTubeSearch(command.id, text)
    }

    private fun handleConfig(command: TvCommandMessage): TvEventMessage {
        command.payload.autoSkipEnabled?.let { enabled ->
            prefs.autoSkipEnabled = enabled
            AuraCastAccessibilityService.setAutoSkipEnabled(enabled)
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
