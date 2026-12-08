package com.auracast.tvagent.ui

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.RingtoneManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import com.auracast.tvagent.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class OverlayMessageResult(
    val displayed: Boolean,
    val usedFloatingOverlay: Boolean,
    val detail: String
)

/**
 * Displays high-contrast floating Obsidian notification banners directly over YouTube TV,
 * Netflix, or any foreground Google TV app without stealing D-Pad focus.
 */
object TvOverlayMessageManager {

    private const val MSG_CHANNEL_ID = "auracast_tv_messages_high"
    private const val MSG_NOTIFICATION_ID = 4042

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeOverlayView: View? = null
    private var activeWindowManager: WindowManager? = null
    private var dismissRunnable: Runnable? = null

    suspend fun showMessage(
        context: Context,
        message: String,
        senderName: String? = null,
        durationSeconds: Int = 12,
        playSound: Boolean = true
    ): OverlayMessageResult = withContext(Dispatchers.Main) {
        val appContext = context.applicationContext
        val cleanMessage = message.trim().take(280)
        if (cleanMessage.isBlank()) {
            return@withContext OverlayMessageResult(
                displayed = false,
                usedFloatingOverlay = false,
                detail = "Isi pesan kosong."
            )
        }

        val cleanSender = senderName?.trim()?.take(40)?.ifBlank { null } ?: "AuraCast Remote"
        val safeDurationSec = durationSeconds.coerceIn(5, 60)

        if (playSound) {
            playGentleChime(appContext)
        }

        val canOverlay = runCatching { Settings.canDrawOverlays(appContext) }.getOrDefault(false)
        if (canOverlay) {
            val shown = showFloatingWindow(
                context = appContext,
                sender = cleanSender,
                message = cleanMessage,
                durationSec = safeDurationSec
            )
            if (shown) {
                return@withContext OverlayMessageResult(
                    displayed = true,
                    usedFloatingOverlay = true,
                    detail = "Pesan dari $cleanSender ditampilkan di layar TV selama $safeDurationSec detik."
                )
            }
        }

        // Graceful fallback when Overlay permission is not active yet
        postHeadsUpNotification(appContext, cleanSender, cleanMessage, safeDurationSec)
        try {
            Toast.makeText(
                appContext,
                "$cleanSender: $cleanMessage",
                Toast.LENGTH_LONG
            ).show()
        } catch (_: Exception) {
            // Ignore Toast failures on OEM TVs
        }

        OverlayMessageResult(
            displayed = true,
            usedFloatingOverlay = false,
            detail = "Pesan dikirim via notifikasi TV (aktifkan izin Overlay di aplikasi TV agar muncul sebagai banner mengambang di atas YouTube/Netflix)."
        )
    }

    fun dismissActive() {
        mainHandler.post {
            dismissRunnable?.let { mainHandler.removeCallbacks(it) }
            dismissRunnable = null
            val view = activeOverlayView
            val wm = activeWindowManager
            activeOverlayView = null
            activeWindowManager = null
            if (view != null && wm != null) {
                try {
                    wm.removeViewImmediate(view)
                } catch (_: Exception) {
                    // Already removed
                }
            }
        }
    }

    private fun showFloatingWindow(
        context: Context,
        sender: String,
        message: String,
        durationSec: Int
    ): Boolean {
        return try {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
                ?: return false

            // Remove any prior message banner cleanly
            dismissRunnable?.let { mainHandler.removeCallbacks(it) }
            activeOverlayView?.let { oldView ->
                runCatching { activeWindowManager?.removeViewImmediate(oldView) }
            }
            activeOverlayView = null

            val density = context.resources.displayMetrics.density
            fun dp(v: Int): Int = (v * density).toInt()

            val container = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(24), dp(18), dp(24), dp(18))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#EE111218"))
                    cornerRadius = dp(18).toFloat()
                    setStroke(dp(2), Color.parseColor("#38BDF8"))
                }
                elevation = dp(12).toFloat()
            }

            val headerRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }

            val badgeText = TextView(context).apply {
                text = "PESAN · $sender"
                setTextColor(Color.parseColor("#38BDF8"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            }

            val spacer = View(context).apply {
                layoutParams = LinearLayout.LayoutParams(dp(16), 1, 1f)
            }

            val timerBadge = TextView(context).apply {
                text = "AuraCast"
                setTextColor(Color.parseColor("#8E97AB"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.MONOSPACE
            }

            headerRow.addView(badgeText)
            headerRow.addView(spacer)
            headerRow.addView(timerBadge)

            val bodyText = TextView(context).apply {
                text = message
                setTextColor(Color.parseColor("#F4F6FA"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                setLineSpacing(dp(4).toFloat(), 1.0f)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    topMargin = dp(8)
                }
            }

            container.addView(headerRow)
            container.addView(bodyText)

            val screenWidth = context.resources.displayMetrics.widthPixels
            val cardWidth = (screenWidth * 0.56f).toInt().coerceIn(dp(340), dp(680))

            val params = WindowManager.LayoutParams(
                cardWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.END
                x = dp(32)
                y = dp(32)
            }

            wm.addView(container, params)
            activeOverlayView = container
            activeWindowManager = wm

            val dismiss = Runnable {
                val viewToRemove = activeOverlayView
                if (viewToRemove === container) {
                    activeOverlayView = null
                    activeWindowManager = null
                    runCatching { wm.removeViewImmediate(container) }
                }
            }
            dismissRunnable = dismiss
            mainHandler.postDelayed(dismiss, durationSec * 1000L)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun playGentleChime(context: Context) {
        try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                ?: return
            val ringtone = RingtoneManager.getRingtone(context, uri)
            ringtone?.play()
        } catch (_: Exception) {
            // Ignore when TV firmware omits default notification ringtone
        }
    }

    private fun postHeadsUpNotification(
        context: Context,
        sender: String,
        message: String,
        durationSec: Int
    ) {
        try {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                MSG_CHANNEL_ID,
                "Pesan Layar TV AuraCast",
                NotificationManager.IMPORTANCE_HIGH
            )
            manager.createNotificationChannel(channel)

            val notif = NotificationCompat.Builder(context, MSG_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher_tv)
                .setContentTitle("Pesan dari $sender")
                .setContentText(message)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setTimeoutAfter(durationSec * 1000L)
                .build()
            manager.notify(MSG_NOTIFICATION_ID, notif)
        } catch (_: Exception) {
            // Ignore notification errors
        }
    }
}
