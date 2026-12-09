package com.auracast.tvagent.webrtc

import android.content.Context
import android.content.Intent
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.util.Base64
import com.auracast.tvagent.data.AuraCastJson
import com.auracast.tvagent.data.IceCandidatePayload
import com.auracast.tvagent.data.IceServerDto
import com.auracast.tvagent.data.SignalMessage
import com.auracast.tvagent.data.SignalPayload
import com.auracast.tvagent.data.StreamQuality
import com.auracast.tvagent.data.TvCommandMessage
import com.auracast.tvagent.data.TvEventMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.VideoFrame
import org.webrtc.VideoSink
import org.webrtc.VideoTrack
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean

class WebRTCManager(
    private val context: Context,
    private val scope: CoroutineScope,
    private val sendSignal: suspend (SignalMessage) -> Unit,
    private val onDataChannelCommand: suspend (TvCommandMessage) -> TvEventMessage,
    private val onStreamStateChanged: (Boolean) -> Unit,
    private val onProjectionRevoked: () -> Unit
) {

    private data class EncodedRelayFrame(
        val base64Jpeg: String,
        val width: Int,
        val height: Int
    )

    @Volatile
    private var projectionIntent: Intent? = null
    private var eglBase: EglBase? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var capturerHelper: ScreenCapturerHelper? = null

    private var peerConnection: PeerConnection? = null
    private var controlDataChannel: DataChannel? = null
    private var activeVideoTrack: VideoTrack? = null
    private var activeSessionId: String? = null
    private var disconnectWatchdogJob: Job? = null
    private var relaySafetyTimeoutJob: Job? = null
    private val pendingIceCandidates = mutableListOf<IceCandidate>()

    @Volatile
    private var remoteDescriptionSet = false

    @Volatile
    private var relayFallbackActive = false

    @Volatile
    private var lastRelaySentMs = 0L

    @Volatile
    private var lastCachedFrame: EncodedRelayFrame? = null

    private val encodingRelayFrame = AtomicBoolean(false)

    private val relayVideoSink = VideoSink { frame ->
        val needInitialCache = lastCachedFrame == null
        if (!relayFallbackActive && !needInitialCache) return@VideoSink

        val now = System.currentTimeMillis()
        if (!needInitialCache && now - lastRelaySentMs < RELAY_FRAME_INTERVAL_MS) {
            return@VideoSink
        }
        if (!encodingRelayFrame.compareAndSet(false, true)) {
            return@VideoSink
        }

        frame.retain()
        scope.launch(Dispatchers.Default) {
            try {
                val encoded = encodeFrameToJpeg(frame)
                if (encoded != null) {
                    lastCachedFrame = encoded
                    if (relayFallbackActive) {
                        lastRelaySentMs = System.currentTimeMillis()
                        sendRelayFrame(encoded)
                    }
                }
            } finally {
                frame.release()
                encodingRelayFrame.set(false)
            }
        }
    }

    @Synchronized
    private fun ensureWebRtcInitialized(): Boolean {
        if (peerConnectionFactory != null && eglBase != null && capturerHelper != null) {
            return true
        }
        return try {
            val egl = EglBase.create()
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                    .setEnableInternalTracer(false)
                    .createInitializationOptions()
            )
            // Disable H.264 High Profile for broad compatibility across Android TV 10-14 chipsets
            val encoderFactory = DefaultVideoEncoderFactory(egl.eglBaseContext, true, false)
            val decoderFactory = DefaultVideoDecoderFactory(egl.eglBaseContext)
            val factory = PeerConnectionFactory.builder()
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .createPeerConnectionFactory()
            val helper = ScreenCapturerHelper(
                context = context.applicationContext,
                eglBase = egl,
                onProjectionRevoked = {
                    projectionIntent = null
                    stopStream()
                    onProjectionRevoked()
                }
            )
            projectionIntent?.let { helper.setMediaProjectionIntent(it) }

            eglBase = egl
            peerConnectionFactory = factory
            capturerHelper = helper
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun setMediaProjectionIntent(data: Intent?) {
        projectionIntent = data?.let { Intent(it) }
        capturerHelper?.setMediaProjectionIntent(data)
    }

    fun hasScreenPermission(): Boolean = projectionIntent != null

    fun isDataChannelOpen(): Boolean =
        controlDataChannel?.state() == DataChannel.State.OPEN

    fun sendEventOverDataChannel(event: TvEventMessage): Boolean {
        val dc = controlDataChannel ?: return false
        if (dc.state() != DataChannel.State.OPEN) return false
        return try {
            val bytes = AuraCastJson.encodeToString(event).toByteArray(StandardCharsets.UTF_8)
            dc.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), false))
        } catch (_: Exception) {
            false
        }
    }

    fun startStream(
        sessionId: String?,
        quality: StreamQuality,
        iceServerDtos: List<IceServerDto>
    ): Boolean {
        if (!hasScreenPermission() || !ensureWebRtcInitialized()) {
            return false
        }
        val factory = peerConnectionFactory ?: return false
        val helper = capturerHelper ?: return false

        stopStream()
        activeSessionId = sessionId
        remoteDescriptionSet = false
        relayFallbackActive = false
        lastCachedFrame = null
        synchronized(pendingIceCandidates) {
            pendingIceCandidates.clear()
        }

        val iceServers = toWebRtcIceServers(iceServerDtos)
        val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }

        val pc = factory.createPeerConnection(
            rtcConfig,
            object : PeerConnection.Observer {
                override fun onIceCandidate(candidate: IceCandidate?) {
                    candidate ?: return
                    scope.launch(Dispatchers.IO) {
                        sendSignal(
                            SignalMessage(
                                type = "ICE_CANDIDATE",
                                sender = "tv",
                                sessionId = activeSessionId,
                                payload = SignalPayload(
                                    candidate = IceCandidatePayload(
                                        candidate = candidate.sdp,
                                        sdpMid = candidate.sdpMid,
                                        sdpMLineIndex = candidate.sdpMLineIndex
                                    )
                                )
                            )
                        )
                    }
                }

                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                    when (state) {
                        PeerConnection.IceConnectionState.CONNECTED,
                        PeerConnection.IceConnectionState.COMPLETED -> {
                            disconnectWatchdogJob?.cancel()
                            // Upgrade seamlessly from Relay Fallback to full 15-20 FPS WebRTC
                            relayFallbackActive = false
                            relaySafetyTimeoutJob?.cancel()
                            onStreamStateChanged(true)
                        }

                        PeerConnection.IceConnectionState.DISCONNECTED,
                        PeerConnection.IceConnectionState.FAILED,
                        PeerConnection.IceConnectionState.CLOSED -> {
                            if (!relayFallbackActive) {
                                startDisconnectWatchdog()
                            }
                        }

                        else -> Unit
                    }
                }

                override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
                override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
                override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
                override fun onAddStream(stream: MediaStream?) = Unit
                override fun onRemoveStream(stream: MediaStream?) = Unit
                override fun onDataChannel(dc: DataChannel?) = Unit
                override fun onRenegotiationNeeded() = Unit
                override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) = Unit
            }
        ) ?: return false

        peerConnection = pc

        // Create ordered "control" DataChannel (PRD F3)
        val dcInit = DataChannel.Init().apply {
            ordered = true
        }
        val dc = pc.createDataChannel("control", dcInit)
        dc.registerObserver(object : DataChannel.Observer {
            override fun onBufferedAmountChange(previousAmount: Long) = Unit
            override fun onStateChange() = Unit
            override fun onMessage(buffer: DataChannel.Buffer?) {
                val buf = buffer ?: return
                if (buf.binary) return
                val bytes = ByteArray(buf.data.remaining())
                buf.data.get(bytes)
                val raw = String(bytes, StandardCharsets.UTF_8)
                scope.launch(Dispatchers.Default) {
                    try {
                        val cmd = AuraCastJson.decodeFromString<TvCommandMessage>(raw)
                        val reply = onDataChannelCommand(cmd)
                        sendEventOverDataChannel(reply)
                    } catch (_: Exception) {
                        // Ignore invalid command JSON
                    }
                }
            }
        })
        controlDataChannel = dc

        // Attach on-demand MediaProjection video track
        val videoTrack = helper.startCapture(
            factory = factory,
            width = quality.width,
            height = quality.height,
            fps = quality.fps
        ) ?: run {
            stopStream()
            return false
        }

        activeVideoTrack = videoTrack
        videoTrack.addSink(relayVideoSink)
        pc.addTrack(videoTrack, listOf("auracast_stream"))

        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }

        pc.createOffer(object : SimpleSdpObserver() {
            override fun onCreateSuccess(sdp: SessionDescription?) {
                val offer = sdp ?: return
                pc.setLocalDescription(object : SimpleSdpObserver() {
                    override fun onSetSuccess() {
                        scope.launch(Dispatchers.IO) {
                            sendSignal(
                                SignalMessage(
                                    type = "OFFER",
                                    sender = "tv",
                                    sessionId = activeSessionId,
                                    payload = SignalPayload(sdp = offer.description)
                                )
                            )
                        }
                    }
                }, offer)
            }
        }, constraints)

        return true
    }

    /**
     * Activates low-bandwidth JPEG frame relay over Supabase Realtime WebSocket whenever
     * direct WebRTC ICE cannot penetrate cellular 4G/5G CGNAT without a TURN server.
     */
    fun enableRelayFallback(sessionId: String?, quality: StreamQuality): Boolean {
        if (!hasScreenPermission() || !ensureWebRtcInitialized()) {
            return false
        }
        val factory = peerConnectionFactory ?: return false
        val helper = capturerHelper ?: return false

        if (!sessionId.isNullOrBlank()) {
            activeSessionId = sessionId
        }

        if (activeVideoTrack == null) {
            val videoTrack = helper.startCapture(
                factory = factory,
                width = quality.width,
                height = quality.height,
                fps = quality.fps
            ) ?: return false
            activeVideoTrack = videoTrack
            videoTrack.addSink(relayVideoSink)
        }

        disconnectWatchdogJob?.cancel()
        relayFallbackActive = true
        lastRelaySentMs = 0L
        onStreamStateChanged(true)

        // Immediately send the cached frame so even a static TV Home screen appears right away
        lastCachedFrame?.let { cached ->
            scope.launch(Dispatchers.IO) {
                if (relayFallbackActive) {
                    sendRelayFrame(cached)
                }
            }
        }

        // Safety auto-stop after 5.5 minutes if web disconnects without sending STOP_STREAM
        relaySafetyTimeoutJob?.cancel()
        relaySafetyTimeoutJob = scope.launch {
            delay(RELAY_MAX_DURATION_MS)
            if (relayFallbackActive) {
                stopStream()
            }
        }

        return true
    }

    fun handleAnswer(sdp: String) {
        val pc = peerConnection ?: return
        val answer = SessionDescription(SessionDescription.Type.ANSWER, sdp)
        pc.setRemoteDescription(object : SimpleSdpObserver() {
            override fun onSetSuccess() {
                remoteDescriptionSet = true
                synchronized(pendingIceCandidates) {
                    pendingIceCandidates.forEach { pc.addIceCandidate(it) }
                    pendingIceCandidates.clear()
                }
            }
        }, answer)
    }

    fun handleRemoteIceCandidate(payload: IceCandidatePayload) {
        val candidate = IceCandidate(
            payload.sdpMid.orEmpty(),
            payload.sdpMLineIndex ?: 0,
            payload.candidate
        )
        val pc = peerConnection
        if (pc == null || !remoteDescriptionSet) {
            synchronized(pendingIceCandidates) {
                pendingIceCandidates.add(candidate)
            }
            return
        }
        pc.addIceCandidate(candidate)
    }

    private suspend fun sendRelayFrame(frame: EncodedRelayFrame) {
        sendSignal(
            SignalMessage(
                type = "VIDEO_FRAME",
                sender = "tv",
                sessionId = activeSessionId,
                payload = SignalPayload(
                    frameJpeg = frame.base64Jpeg,
                    width = frame.width,
                    height = frame.height
                )
            )
        )
    }

    private fun encodeFrameToJpeg(frame: VideoFrame): EncodedRelayFrame? {
        val i420 = try {
            frame.buffer.toI420()
        } catch (_: Throwable) {
            null
        } ?: return null

        return try {
            val srcW = i420.width
            val srcH = i420.height
            if (srcW < 16 || srcH < 16) return null

            val step = if (srcW >= 768) 2 else 1
            val outW = ((srcW / step) / 2) * 2
            val outH = ((srcH / step) / 2) * 2
            if (outW < 16 || outH < 16) return null

            val yBuf = i420.dataY
            val uBuf = i420.dataU
            val vBuf = i420.dataV
            val yStride = i420.strideY
            val uStride = i420.strideU
            val vStride = i420.strideV
            val yBase = yBuf.position()
            val uBase = uBuf.position()
            val vBase = vBuf.position()
            val yMax = yBuf.limit() - 1
            val uMax = uBuf.limit() - 1
            val vMax = vBuf.limit() - 1

            val nv21 = ByteArray(outW * outH * 3 / 2)
            var dstY = 0
            for (y in 0 until outH) {
                val srcRow = yBase + (y * step) * yStride
                for (x in 0 until outW) {
                    val idx = (srcRow + x * step).coerceAtMost(yMax)
                    nv21[dstY++] = yBuf.get(idx)
                }
            }

            val maxSrcChromaY = ((srcH + 1) / 2) - 1
            val maxSrcChromaX = ((srcW + 1) / 2) - 1
            var dstUv = outW * outH
            for (cy in 0 until (outH / 2)) {
                val srcCy = (cy * step).coerceAtMost(maxSrcChromaY)
                val vRow = vBase + srcCy * vStride
                val uRow = uBase + srcCy * uStride
                for (cx in 0 until (outW / 2)) {
                    val srcCx = (cx * step).coerceAtMost(maxSrcChromaX)
                    nv21[dstUv++] = vBuf.get((vRow + srcCx).coerceAtMost(vMax))
                    nv21[dstUv++] = uBuf.get((uRow + srcCx).coerceAtMost(uMax))
                }
            }

            val yuvImage = YuvImage(nv21, ImageFormat.NV21, outW, outH, null)
            val baos = ByteArrayOutputStream()
            yuvImage.compressToJpeg(Rect(0, 0, outW, outH), 50, baos)
            var jpegBytes = baos.toByteArray()
            if (jpegBytes.size > MAX_RELAY_JPEG_BYTES) {
                baos.reset()
                yuvImage.compressToJpeg(Rect(0, 0, outW, outH), 34, baos)
                jpegBytes = baos.toByteArray()
            }
            if (jpegBytes.isEmpty() || jpegBytes.size > MAX_RELAY_JPEG_BYTES * 2) {
                return null
            }

            EncodedRelayFrame(
                base64Jpeg = Base64.encodeToString(jpegBytes, Base64.NO_WRAP),
                width = outW,
                height = outH
            )
        } catch (_: Throwable) {
            null
        } finally {
            i420.release()
        }
    }

    private fun startDisconnectWatchdog() {
        disconnectWatchdogJob?.cancel()
        disconnectWatchdogJob = scope.launch {
            delay(DISCONNECT_TIMEOUT_MS)
            if (!relayFallbackActive) {
                stopStream()
            }
        }
    }

    fun stopStream() {
        disconnectWatchdogJob?.cancel()
        disconnectWatchdogJob = null
        relaySafetyTimeoutJob?.cancel()
        relaySafetyTimeoutJob = null
        relayFallbackActive = false
        lastCachedFrame = null
        remoteDescriptionSet = false
        synchronized(pendingIceCandidates) {
            pendingIceCandidates.clear()
        }
        activeSessionId = null

        try {
            activeVideoTrack?.removeSink(relayVideoSink)
        } catch (_: Exception) {
            // Ignore
        }
        activeVideoTrack = null

        capturerHelper?.stopCapture()

        try {
            controlDataChannel?.unregisterObserver()
            controlDataChannel?.close()
            controlDataChannel?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        controlDataChannel = null

        try {
            peerConnection?.close()
            peerConnection?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        peerConnection = null

        onStreamStateChanged(false)
    }

    fun release() {
        stopStream()
        try {
            peerConnectionFactory?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        peerConnectionFactory = null
        capturerHelper = null
        try {
            eglBase?.release()
        } catch (_: Exception) {
            // Ignore
        }
        eglBase = null
    }

    private fun toWebRtcIceServers(dtos: List<IceServerDto>): List<PeerConnection.IceServer> {
        val result = mutableListOf<PeerConnection.IceServer>()

        for (dto in dtos) {
            val urls = when (val element = dto.urls) {
                is JsonPrimitive -> listOfNotNull(element.content.takeIf { it.isNotBlank() })
                is JsonArray -> element.mapNotNull { (it as? JsonPrimitive)?.content?.takeIf { s -> s.isNotBlank() } }
                else -> emptyList()
            }
            if (urls.isEmpty()) continue

            val builder = PeerConnection.IceServer.builder(urls)
            if (!dto.username.isNullOrBlank()) {
                builder.setUsername(dto.username)
            }
            if (!dto.credential.isNullOrBlank()) {
                builder.setPassword(dto.credential)
            }
            result.add(builder.createIceServer())
        }

        if (result.isEmpty()) {
            result.add(
                PeerConnection.IceServer.builder(
                    listOf(
                        "stun:stun.cloudflare.com:3478",
                        "stun:stun.l.google.com:19302",
                        "stun:stun1.l.google.com:19302"
                    )
                ).createIceServer()
            )
        }

        return result
    }

    private open class SimpleSdpObserver : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription?) = Unit
        override fun onSetSuccess() = Unit
        override fun onCreateFailure(error: String?) = Unit
        override fun onSetFailure(error: String?) = Unit
    }

    companion object {
        private const val DISCONNECT_TIMEOUT_MS = 12_000L
        private const val RELAY_FRAME_INTERVAL_MS = 650L
        private const val RELAY_MAX_DURATION_MS = 330_000L
        private const val MAX_RELAY_JPEG_BYTES = 70_000
    }
}
