package com.auracast.tvagent.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.auracast.tvagent.BuildConfig

class SecurePrefs(context: Context) {

    private val prefs: SharedPreferences = createPrefs(context.applicationContext)

    private fun createPrefs(appContext: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(appContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()

            EncryptedSharedPreferences.create(
                appContext,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (_: Exception) {
            // Fallback for Android TV hardware without standard keystore support
            appContext.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
        }
    }

    var deviceId: String?
        get() = prefs.getString(KEY_DEVICE_ID, null)?.takeIf { it.isNotBlank() }
        set(value) = prefs.edit().putString(KEY_DEVICE_ID, value).apply()

    var deviceSecretToken: String?
        get() = prefs.getString(KEY_DEVICE_SECRET, null)?.takeIf { it.isNotBlank() }
        set(value) = prefs.edit().putString(KEY_DEVICE_SECRET, value).apply()

    var deviceName: String
        get() = prefs.getString(KEY_DEVICE_NAME, "Google TV") ?: "Google TV"
        set(value) = prefs.edit().putString(KEY_DEVICE_NAME, value).apply()

    var autoSkipEnabled: Boolean
        get() = prefs.getBoolean(KEY_AUTO_SKIP, true)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_SKIP, value).apply()

    var autoMuteAdsEnabled: Boolean
        get() = prefs.getBoolean(KEY_AUTO_MUTE_ADS, true)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_MUTE_ADS, value).apply()

    var tvRemotePaired: Boolean
        get() = prefs.getBoolean(KEY_TV_REMOTE_PAIRED, false)
        set(value) = prefs.edit().putBoolean(KEY_TV_REMOTE_PAIRED, value).apply()

    var sleepTriggerAtMs: Long
        get() = prefs.getLong(KEY_SLEEP_TRIGGER_AT_MS, 0L)
        set(value) = prefs.edit().putLong(KEY_SLEEP_TRIGGER_AT_MS, value).apply()

    var sleepTimeLabel: String?
        get() = prefs.getString(KEY_SLEEP_TIME_LABEL, null)?.takeIf { it.isNotBlank() }
        set(value) {
            if (value.isNullOrBlank()) {
                prefs.edit().remove(KEY_SLEEP_TIME_LABEL).apply()
            } else {
                prefs.edit().putString(KEY_SLEEP_TIME_LABEL, value).apply()
            }
        }

    fun clearScreenTime() {
        prefs.edit()
            .remove(KEY_SLEEP_TRIGGER_AT_MS)
            .remove(KEY_SLEEP_TIME_LABEL)
            .apply()
    }

    var preferredResolution: String
        get() = prefs.getString(KEY_RESOLUTION, "480p") ?: "480p"
        set(value) = prefs.edit().putString(KEY_RESOLUTION, value).apply()

    val webBaseUrl: String
        get() = prefs.getString(KEY_WEB_URL_OVERRIDE, null)
            ?.trim()
            ?.removeSuffix("/")
            ?.takeIf { it.startsWith("http") }
            ?: BuildConfig.AURACAST_WEB_URL.trim().removeSuffix("/")

    val supabaseUrl: String
        get() = BuildConfig.AURACAST_SUPABASE_URL.trim().removeSuffix("/")

    val supabaseAnonKey: String
        get() = BuildConfig.AURACAST_SUPABASE_ANON_KEY.trim()

    fun isPaired(): Boolean = !deviceId.isNullOrBlank() && !deviceSecretToken.isNullOrBlank()

    fun savePairing(
        deviceId: String,
        deviceSecretToken: String,
        deviceName: String,
        autoSkipEnabled: Boolean,
        preferredResolution: String
    ) {
        prefs.edit()
            .putString(KEY_DEVICE_ID, deviceId)
            .putString(KEY_DEVICE_SECRET, deviceSecretToken)
            .putString(KEY_DEVICE_NAME, deviceName)
            .putBoolean(KEY_AUTO_SKIP, autoSkipEnabled)
            .putString(KEY_RESOLUTION, preferredResolution)
            .apply()
    }

    fun clearPairing() {
        prefs.edit()
            .remove(KEY_DEVICE_ID)
            .remove(KEY_DEVICE_SECRET)
            .remove(KEY_DEVICE_NAME)
            .apply()
    }

    companion object {
        private const val PREFS_NAME = "auracast_secure_prefs"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_SECRET = "device_secret_token"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_AUTO_SKIP = "auto_skip_enabled"
        private const val KEY_AUTO_MUTE_ADS = "auto_mute_ads_enabled"
        private const val KEY_TV_REMOTE_PAIRED = "tv_remote_v2_paired"
        private const val KEY_SLEEP_TRIGGER_AT_MS = "sleep_trigger_at_ms"
        private const val KEY_SLEEP_TIME_LABEL = "sleep_time_label"
        private const val KEY_RESOLUTION = "preferred_resolution"
        private const val KEY_WEB_URL_OVERRIDE = "web_url_override"
    }
}
