package com.auracast.tvagent.command

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationCompat
import com.auracast.tvagent.R
import com.auracast.tvagent.service.AuraCastAccessibilityService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicInteger

data class BackgroundLaunchOutcome(
    val launched: Boolean,
    val overlayGranted: Boolean,
    val usedFullScreenFallback: Boolean = false,
    val error: String? = null
)

/**
 * Reliable Activity launcher for Android TV 10-14.
 * Android 10+ silently blocks startActivity() from background services unless the app holds
 * SYSTEM_ALERT_WINDOW (Display over other apps) or uses a high-priority Full-Screen Intent.
 */
class BackgroundActivityLauncher(private val appContext: Context) {

    private val requestCodeCounter = AtomicInteger(4000)

    fun canDrawOverlays(): Boolean {
        return try {
            Settings.canDrawOverlays(appContext)
        } catch (_: Exception) {
            false
        }
    }

    suspend fun launch(
        intent: Intent,
        notificationTitle: String,
        notificationBody: String
    ): BackgroundLaunchOutcome = withContext(Dispatchers.Main) {
        val preparedIntent = Intent(intent).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        }

        // Verify at least one Activity on this TV can resolve this intent
        val resolved = try {
            preparedIntent.resolveActivity(appContext.packageManager)
        } catch (_: Exception) {
            null
        }
        if (resolved == null) {
            return@withContext BackgroundLaunchOutcome(
                launched = false,
                overlayGranted = canDrawOverlays(),
                error = "Tidak ada aplikasi di Google TV yang dapat membuka intent ini."
            )
        }

        val overlayGranted = canDrawOverlays()
        val launchContext: Context = AuraCastAccessibilityService.instance ?: appContext

        var directSucceeded = false
        var directError: String? = null
        try {
            launchContext.startActivity(preparedIntent)
            directSucceeded = true
        } catch (e: Exception) {
            directError = e.message
        }

        if (overlayGranted && directSucceeded) {
            return@withContext BackgroundLaunchOutcome(
                launched = true,
                overlayGranted = true,
                usedFullScreenFallback = false
            )
        }

        // When SYSTEM_ALERT_WINDOW is not yet granted, Android 10-14 may silently swallow
        // background startActivity(). Trigger an Android-approved Full-Screen Intent fallback.
        val fallbackTriggered = fireFullScreenIntentFallback(
            intent = preparedIntent,
            title = notificationTitle,
            body = notificationBody
        )

        if (directSucceeded || fallbackTriggered) {
            BackgroundLaunchOutcome(
                launched = true,
                overlayGranted = overlayGranted,
                usedFullScreenFallback = fallbackTriggered
            )
        } else {
            BackgroundLaunchOutcome(
                launched = false,
                overlayGranted = overlayGranted,
                error = directError ?: "Gagal membuka aktivitas dari latar belakang."
            )
        }
    }

    private fun fireFullScreenIntentFallback(
        intent: Intent,
        title: String,
        body: String
    ): Boolean {
        return try {
            val manager = appContext.getSystemService(NotificationManager::class.java)
                ?: return false

            val channel = NotificationChannel(
                LAUNCHER_CHANNEL_ID,
                "AuraCast Peluncur TV",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Membuka tautan YouTube, pencarian, dan aplikasi TV dari jarak jauh."
                setSound(null, null)
                enableVibration(false)
            }
            manager.createNotificationChannel(channel)

            val reqCode = requestCodeCounter.incrementAndGet()
            val pendingIntent = PendingIntent.getActivity(
                appContext,
                reqCode,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )

            val notification = NotificationCompat.Builder(appContext, LAUNCHER_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher_tv)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setAutoCancel(true)
                .setTimeoutAfter(3500L)
                .setFullScreenIntent(pendingIntent, true)
                .setContentIntent(pendingIntent)
                .build()

            manager.notify(LAUNCHER_NOTIFICATION_ID, notification)
            true
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private const val LAUNCHER_CHANNEL_ID = "auracast_launcher_high"
        private const val LAUNCHER_NOTIFICATION_ID = 2042
    }
}
