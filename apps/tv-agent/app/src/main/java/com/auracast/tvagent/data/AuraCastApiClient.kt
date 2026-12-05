package com.auracast.tvagent.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class UnauthorizedDeviceException(message: String) : IOException(message)

class AuraCastApiClient(private val baseUrlProvider: () -> String) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private fun requireBaseUrl(): String {
        val url = baseUrlProvider().trim().removeSuffix("/")
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            throw IOException("AURACAST_WEB_URL belum dikonfigurasi pada build TV Agent.")
        }
        return url
    }

    suspend fun createPairingSession(deviceModel: String): Result<PairingCreateResponse> =
        withContext(Dispatchers.IO) {
            runCatching {
                val url = "${requireBaseUrl()}/api/pairing/create"
                val body = AuraCastJson.encodeToString(PairingCreateRequest(deviceModel))
                    .toRequestBody(jsonMediaType)

                val request = Request.Builder()
                    .url(url)
                    .post(body)
                    .build()

                client.newCall(request).execute().use { response ->
                    val raw = response.body?.string().orEmpty()
                    if (!response.isSuccessful) {
                        throw IOException("Gagal membuat sesi pairing (HTTP ${response.code}): $raw")
                    }
                    AuraCastJson.decodeFromString<PairingCreateResponse>(raw)
                }
            }
        }

    suspend fun pollPairingStatus(
        sessionId: String,
        pollToken: String
    ): Result<PairingStatusResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val url = "${requireBaseUrl()}/api/pairing/status?session_id=$sessionId"
            val request = Request.Builder()
                .url(url)
                .get()
                .header("Authorization", "Bearer $pollToken")
                .build()

            client.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    throw IOException("Gagal mengecek status pairing (HTTP ${response.code})")
                }
                AuraCastJson.decodeFromString<PairingStatusResponse>(raw)
            }
        }
    }

    suspend fun sendHeartbeat(
        deviceId: String,
        deviceSecretToken: String,
        isScreenPermissionGranted: Boolean,
        deviceModel: String
    ): Result<HeartbeatResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val url = "${requireBaseUrl()}/api/tv/heartbeat"
            val body = AuraCastJson.encodeToString(
                HeartbeatRequest(
                    isScreenPermissionGranted = isScreenPermissionGranted,
                    deviceModel = deviceModel
                )
            ).toRequestBody(jsonMediaType)

            val request = Request.Builder()
                .url(url)
                .post(body)
                .header("x-device-id", deviceId)
                .header("Authorization", "Bearer $deviceSecretToken")
                .build()

            client.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (response.code == 401) {
                    throw UnauthorizedDeviceException("Perangkat telah dihapus dari akun pemilik.")
                }
                if (!response.isSuccessful) {
                    throw IOException("Heartbeat gagal (HTTP ${response.code})")
                }
                AuraCastJson.decodeFromString<HeartbeatResponse>(raw)
            }
        }
    }

    suspend fun fetchIceServers(
        deviceId: String,
        deviceSecretToken: String
    ): Result<IceServersResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val url = "${requireBaseUrl()}/api/ice-servers"
            val request = Request.Builder()
                .url(url)
                .get()
                .header("x-device-id", deviceId)
                .header("Authorization", "Bearer $deviceSecretToken")
                .build()

            client.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    throw IOException("Gagal mengambil ICE server (HTTP ${response.code})")
                }
                AuraCastJson.decodeFromString<IceServersResponse>(raw)
            }
        }
    }
}
