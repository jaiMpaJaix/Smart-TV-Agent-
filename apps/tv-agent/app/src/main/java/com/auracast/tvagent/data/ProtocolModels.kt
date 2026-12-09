package com.auracast.tvagent.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

val AuraCastJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
}

@Serializable
data class PairingCreateRequest(
    @SerialName("device_model") val deviceModel: String
)

@Serializable
data class PairingCreateResponse(
    @SerialName("session_id") val sessionId: String,
    @SerialName("pairing_code") val pairingCode: String,
    @SerialName("device_model") val deviceModel: String = "Google TV",
    @SerialName("poll_token") val pollToken: String,
    @SerialName("expires_at") val expiresAt: String,
    @SerialName("ttl_seconds") val ttlSeconds: Int = 300
)

@Serializable
data class PairingStatusResponse(
    val status: String,
    @SerialName("session_id") val sessionId: String = "",
    @SerialName("pairing_code") val pairingCode: String? = null,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("device_id") val deviceId: String? = null,
    @SerialName("device_name") val deviceName: String? = null,
    @SerialName("device_secret_token") val deviceSecretToken: String? = null,
    @SerialName("auto_skip_enabled") val autoSkipEnabled: Boolean = true,
    @SerialName("preferred_resolution") val preferredResolution: String = "480p",
    @SerialName("already_delivered") val alreadyDelivered: Boolean = false
)

@Serializable
data class HeartbeatRequest(
    @SerialName("is_screen_permission_granted") val isScreenPermissionGranted: Boolean,
    @SerialName("device_model") val deviceModel: String
)

@Serializable
data class HeartbeatResponse(
    @SerialName("device_id") val deviceId: String,
    val name: String = "Google TV",
    @SerialName("auto_skip_enabled") val autoSkipEnabled: Boolean = true,
    @SerialName("preferred_resolution") val preferredResolution: String = "480p",
    @SerialName("is_screen_permission_granted") val isScreenPermissionGranted: Boolean = false
)

@Serializable
data class IceServerDto(
    val urls: kotlinx.serialization.json.JsonElement,
    val username: String? = null,
    val credential: String? = null
)

@Serializable
data class IceServersResponse(
    val iceServers: List<IceServerDto> = emptyList(),
    val turnEnabled: Boolean = false
)

@Serializable
data class TvPresencePayload(
    val role: String = "tv",
    val online: Boolean = true,
    @SerialName("screen_ready") val screenReady: Boolean = false,
    @SerialName("auto_skip") val autoSkip: Boolean = true,
    @SerialName("accessibility_ready") val accessibilityReady: Boolean = false,
    @SerialName("app_version") val appVersion: String = "1.0.0"
)

@Serializable
data class StreamQuality(
    val width: Int = 848,
    val height: Int = 480,
    val fps: Int = 15
)

@Serializable
data class IceCandidatePayload(
    val candidate: String,
    val sdpMid: String? = null,
    val sdpMLineIndex: Int? = null
)

@Serializable
data class SignalPayload(
    val sdp: String? = null,
    val candidate: IceCandidatePayload? = null,
    val quality: StreamQuality? = null,
    @SerialName("frame_jpeg") val frameJpeg: String? = null,
    val width: Int? = null,
    val height: Int? = null
)

@Serializable
data class SignalMessage(
    val type: String,
    val sender: String,
    @SerialName("session_id") val sessionId: String? = null,
    val payload: SignalPayload? = null
)

@Serializable
data class CommandPayload(
    val key: String? = null,
    val url: String? = null,
    @SerialName("package_name") val packageName: String? = null,
    val text: String? = null,
    @SerialName("sender_name") val senderName: String? = null,
    @SerialName("duration_seconds") val durationSeconds: Int? = null,
    @SerialName("play_sound") val playSound: Boolean? = null,
    @SerialName("sleep_time") val sleepTime: String? = null,
    @SerialName("trigger_at_ms") val triggerAtMs: Long? = null,
    @SerialName("x_ratio") val xRatio: Float? = null,
    @SerialName("y_ratio") val yRatio: Float? = null,
    @SerialName("auto_skip_enabled") val autoSkipEnabled: Boolean? = null,
    @SerialName("auto_mute_ads_enabled") val autoMuteAdsEnabled: Boolean? = null,
    @SerialName("preferred_resolution") val preferredResolution: String? = null
)

@Serializable
data class TvCommandMessage(
    val id: String,
    val timestamp: Long = 0L,
    val action: String,
    val payload: CommandPayload = CommandPayload()
)

@Serializable
data class TvEventMessage(
    val type: String,
    @SerialName("cmd_id") val cmdId: String? = null,
    val message: String,
    val timestamp: Long = System.currentTimeMillis()
)
