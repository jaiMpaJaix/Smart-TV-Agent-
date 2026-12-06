package com.auracast.tvagent.webrtc

import android.content.Context
import android.content.Intent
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
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets

class WebRTCManager(
    private val context: Context,
    private val scope: CoroutineScope,
    private val sendSignal: suspend (SignalMessage) -> Unit,
    private val onDataChannelCommand: suspend (TvCommandMessage) -> TvEventMessage,
    private val onStreamStateChanged: (Boolean) -> Unit,
    private val onProjectionRevoked: () -> Unit
) {

    @Volatile
    private var projectionIntent: Intent? = null
    private var eglBase: EglBase? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var capturerHelper: ScreenCapturerHelper? = null

    private var peerConnection: PeerConnection? = null
    private var controlDataChannel: DataChannel? = null
    private var activeSessionId: String? = null
    private var disconnectWatchdogJob: Job? = null
    private val pendingIceCandidates = mutableListOf<IceCandidate>()
    @Volatile
    private var remoteDescriptionSet = false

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
            val encoderFactory = DefaultVideoEncoderFactory(egl.eglBaseContext, true, true)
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
        pendingIceCandidates.clear()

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
                            onStreamStateChanged(true)
                        }

                        PeerConnection.IceConnectionState.DISCONNECTED,
                        PeerConnection.IceConnectionState.FAILED,
                        PeerConnection.IceConnectionState.CLOSED -> {
                            // PRD F2: auto-stop capturer if disconnected > 10 seconds
                            startDisconnectWatchdog()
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

    private fun startDisconnectWatchdog() {
        disconnectWatchdogJob?.cancel()
        disconnectWatchdogJob = scope.launch {
            delay(DISCONNECT_TIMEOUT_MS)
            stopStream()
        }
    }

    fun stopStream() {
        disconnectWatchdogJob?.cancel()
        disconnectWatchdogJob = null
        remoteDescriptionSet = false
        pendingIceCandidates.clear()
        activeSessionId = null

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
                PeerConnection.IceServer.builder("stun:stun.l.google.com:19302")
                    .createIceServer()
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
        private const val DISCONNECT_TIMEOUT_MS = 10_000L
    }
}
