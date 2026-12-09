package com.auracast.tvagent.service

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.SystemClock
import android.view.KeyEvent
import com.auracast.tvagent.command.BackgroundActivityLauncher
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.ui.SleepGuardActivity
import com.auracast.tvagent.ui.TvOverlayMessageManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.Locale

data class ScreenTimeSchedule(
    val triggerAtMs: Long,
    val label: String
)

/**
 * Manages scheduled TV Screen Time (auto-sleep) persisted across service restarts.
 * Displays a 2-minute floating warning banner, stops active media playback, returns to Home,
 * and puts Google TV to sleep via GLOBAL_ACTION_LOCK_SCREEN (with SleepGuardActivity fallback).
 */
class ScreenTimeManager(
    private val appContext: Context,
    private val prefs: SecurePrefs,
    private val scope: CoroutineScope,
    private val onScheduleChanged: (ScreenTimeSchedule?) -> Unit,
    private val onSleepTriggered: (String) -> Unit,
    private val onHardwareSleepKey: (suspend () -> Boolean)? = null
) {

    private var timerJob: Job? = null

    fun restoreSavedSchedule() {
        val triggerAt = prefs.sleepTriggerAtMs
        val label = prefs.sleepTimeLabel
        if (triggerAt > System.currentTimeMillis() + 5_000L && !label.isNullOrBlank()) {
            armTimer(ScreenTimeSchedule(triggerAt, label), persist = false)
        } else if (triggerAt > 0L) {
            prefs.clearScreenTime()
            onScheduleChanged(null)
        }
    }

    fun getActiveSchedule(): ScreenTimeSchedule? {
        val triggerAt = prefs.sleepTriggerAtMs
        val label = prefs.sleepTimeLabel
        return if (triggerAt > System.currentTimeMillis() && !label.isNullOrBlank()) {
            ScreenTimeSchedule(triggerAt, label)
        } else {
            null
        }
    }

    fun schedule(sleepTimeLabel: String?, triggerAtMs: Long?): Pair<Boolean, String> {
        val now = System.currentTimeMillis()
        val resolvedTriggerMs = when {
            triggerAtMs != null && triggerAtMs > now + 10_000L -> triggerAtMs
            !sleepTimeLabel.isNullOrBlank() -> computeNextEpochForClock(sleepTimeLabel)
            else -> null
        } ?: return false to "Format waktu layar tidak valid. Gunakan format HH:mm seperti 21:00."

        val finalLabel = sleepTimeLabel?.trim()?.takeIf { it.isNotBlank() }
            ?: formatClockLabel(resolvedTriggerMs)

        val schedule = ScreenTimeSchedule(resolvedTriggerMs, finalLabel)
        armTimer(schedule, persist = true)

        val minsLeft = ((resolvedTriggerMs - now) / 60_000L).coerceAtLeast(1L)
        return true to "Waktu layar diatur: TV akan masuk mode tidur pukul $finalLabel (sekitar $minsLeft menit lagi)."
    }

    fun cancel(): String {
        timerJob?.cancel()
        timerJob = null
        prefs.clearScreenTime()
        onScheduleChanged(null)
        return "Jadwal tidur TV (Screen Time) dibatalkan."
    }

    suspend fun sleepNow(reasonLabel: String = "Sekarang"): Pair<Boolean, String> {
        timerJob?.cancel()
        timerJob = null
        prefs.clearScreenTime()
        onScheduleChanged(null)

        // 1. Pause/stop any active media playback (YouTube, Netflix, Spotify, etc.)
        try {
            val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (audioManager != null) {
                val now = SystemClock.uptimeMillis()
                audioManager.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PAUSE, 0))
                audioManager.dispatchMediaKeyEvent(KeyEvent(now, now + 20L, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PAUSE, 0))
                audioManager.dispatchMediaKeyEvent(KeyEvent(now + 40L, now + 40L, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_STOP, 0))
                audioManager.dispatchMediaKeyEvent(KeyEvent(now + 40L, now + 60L, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_STOP, 0))
            }
        } catch (_: Exception) {
            // Ignore audio manager errors
        }

        // 2. Return to Home screen first so YouTube stops streaming
        val accService = AuraCastAccessibilityService.instance
        if (accService != null) {
            accService.performGlobalKey("HOME")
            delay(350L)
        }

        // 3. Hardware KEYCODE_SLEEP via paired Android TV Remote v2 (works across Android 10-14)
        if (onHardwareSleepKey != null && onHardwareSleepKey.invoke()) {
            val msg = "TV masuk mode tidur hardware ($reasonLabel)."
            onSleepTriggered(msg)
            return true to msg
        }

        // 4. Official Android 9+ sleep/lock global action via Accessibility
        if (accService != null) {
            val locked = accService.performLockScreen()
            if (locked) {
                val msg = "TV masuk mode tidur ($reasonLabel)."
                onSleepTriggered(msg)
                return true to msg
            }
        }

        // 4. Fallback for TV OEMs without GLOBAL_ACTION_LOCK_SCREEN support
        val sleepIntent = Intent(appContext, SleepGuardActivity::class.java).apply {
            putExtra(SleepGuardActivity.EXTRA_SLEEP_LABEL, reasonLabel)
        }
        val outcome = BackgroundActivityLauncher(appContext).launch(
            intent = sleepIntent,
            notificationTitle = "Mode Tidur AuraCast",
            notificationBody = "Waktu layar selesai ($reasonLabel)."
        )

        val msg = if (outcome.launched) {
            "Mode tidur layar penuh diaktifkan di TV ($reasonLabel)."
        } else {
            "Media dihentikan ($reasonLabel). Aktifkan Aksesibilitas & Overlay agar TV dapat masuk mode tidur otomatis."
        }
        onSleepTriggered(msg)
        return outcome.launched to msg
    }

    fun release() {
        timerJob?.cancel()
        timerJob = null
    }

    private fun armTimer(schedule: ScreenTimeSchedule, persist: Boolean) {
        timerJob?.cancel()
        if (persist) {
            prefs.sleepTriggerAtMs = schedule.triggerAtMs
            prefs.sleepTimeLabel = schedule.label
        }
        onScheduleChanged(schedule)

        timerJob = scope.launch(Dispatchers.Default) {
            var warningShown = false
            while (isActive) {
                val remainingMs = schedule.triggerAtMs - System.currentTimeMillis()
                if (remainingMs <= 0L) {
                    sleepNow(reasonLabel = schedule.label)
                    break
                }

                // Show a friendly 2-minute warning floating banner on TV before sleep
                if (!warningShown && remainingMs <= 120_000L && remainingMs > 25_000L) {
                    warningShown = true
                    TvOverlayMessageManager.showMessage(
                        context = appContext,
                        message = "Waktu layar tersisa 2 menit. TV akan masuk mode tidur otomatis pukul ${schedule.label}.",
                        senderName = "Screen Time",
                        durationSeconds = 12,
                        playSound = true
                    )
                }

                val stepDelay = when {
                    remainingMs > 180_000L -> 15_000L
                    remainingMs > 15_000L -> 5_000L
                    else -> remainingMs.coerceAtLeast(500L)
                }
                delay(stepDelay)
            }
        }
    }

    private fun computeNextEpochForClock(hhmm: String): Long? {
        val parts = hhmm.trim().split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null

        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (cal.timeInMillis <= System.currentTimeMillis() + 10_000L) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }
        return cal.timeInMillis
    }

    private fun formatClockLabel(epochMs: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = epochMs }
        return String.format(
            Locale.US,
            "%02d:%02d",
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE)
        )
    }
}
