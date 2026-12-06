package com.auracast.tvagent.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.auracast.tvagent.data.SecurePrefs
import com.auracast.tvagent.service.RemoteControlService

class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED &&
            action != "android.intent.action.QUICKBOOT_POWERON" &&
            action != "com.htc.intent.action.QUICKBOOT_POWERON"
        ) {
            return
        }

        val prefs = SecurePrefs(context)
        if (!prefs.isPaired()) return

        // Start RemoteControlService in Headless Mode (PRD Section 7.1)
        val serviceIntent = Intent(context, RemoteControlService::class.java).apply {
            this.action = RemoteControlService.ACTION_START_HEADLESS
        }
        try {
            ContextCompat.startForegroundService(context, serviceIntent)
        } catch (_: Exception) {
            // Avoid boot crash if Android 12+ restricts background FGS start
        }
    }
}
