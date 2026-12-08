package com.auracast.tvagent.service

import android.content.Context
import android.media.AudioManager

/**
 * Automatically silences TV audio while a YouTube ad is playing (including unskippable ads
 * and the mandatory 5-second countdown) and safely restores exact audio when the video resumes.
 */
class AdAudioGuard(
    private val context: Context,
    private val onMuteStateChanged: (muted: Boolean, message: String) -> Unit
) {

    private val audioManager: AudioManager? =
        context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    @Volatile
    var enabled: Boolean = true

    @Volatile
    private var mutedByGuard: Boolean = false

    @Volatile
    private var lastAdDetectedMs: Long = 0L

    @Volatile
    private var savedVolume: Int = -1

    fun onAdSignalDetected() {
        if (!enabled) return
        val now = System.currentTimeMillis()
        lastAdDetectedMs = now

        if (mutedByGuard) return
        val am = audioManager ?: return

        try {
            val alreadyMuted = am.isStreamMute(AudioManager.STREAM_MUSIC)
            val currentVol = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            if (alreadyMuted || currentVol == 0) {
                // Respect user's manual mute so we don't unexpectedly unmute later
                return
            }

            savedVolume = currentVol
            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0)
            mutedByGuard = true
            onMuteStateChanged(true, "Suara iklan YouTube dibisukan otomatis")
        } catch (_: Exception) {
            // Ignore AudioManager errors on OEM TVs
        }
    }

    fun onNoAdSignal(forceImmediate: Boolean = false) {
        if (!mutedByGuard) return
        val now = System.currentTimeMillis()
        if (!forceImmediate && (now - lastAdDetectedMs) < UNMUTE_GRACE_MS) {
            return
        }
        restoreAudio("Iklan selesai, suara TV dikembalikan otomatis")
    }

    fun onLeftYouTubeOrDisabled() {
        if (!mutedByGuard) return
        restoreAudio("Suara TV dikembalikan")
    }

    private fun restoreAudio(reason: String) {
        val am = audioManager
        mutedByGuard = false
        val targetVol = savedVolume
        savedVolume = -1

        if (am != null) {
            try {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0)
                if (targetVol > 0 && am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) {
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, targetVol, 0)
                }
            } catch (_: Exception) {
                // Ignore AudioManager errors
            }
        }
        onMuteStateChanged(false, reason)
    }

    companion object {
        private const val UNMUTE_GRACE_MS = 2200L
    }
}
