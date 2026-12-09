package com.auracast.tvagent.webrtc

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import org.webrtc.EglBase
import org.webrtc.PeerConnectionFactory
import org.webrtc.ScreenCapturerAndroid
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoSource
import org.webrtc.VideoTrack

/**
 * Manages on-demand Android MediaProjection screen capture (480p@15fps or 720p@20fps).
 * Capturer is ONLY created when Web sends REQUEST_STREAM and stopped immediately on STOP_STREAM
 * or disconnect so Google TV stays cool and consumes zero idle bandwidth.
 */
class ScreenCapturerHelper(
    private val context: Context,
    private val eglBase: EglBase,
    private val onProjectionRevoked: () -> Unit
) {

    @Volatile
    private var projectionIntent: Intent? = null

    private var screenCapturer: ScreenCapturerAndroid? = null
    private var surfaceTextureHelper: SurfaceTextureHelper? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null

    fun setMediaProjectionIntent(data: Intent?) {
        projectionIntent = data?.let { Intent(it) }
    }

    fun hasProjectionPermission(): Boolean = projectionIntent != null

    fun startCapture(
        factory: PeerConnectionFactory,
        width: Int,
        height: Int,
        fps: Int
    ): VideoTrack? {
        val data = projectionIntent ?: return null
        stopCapture()

        // Round to multiples of 16 so Android TV 10-14 hardware H.264/VP8 MediaCodec encoders never drop frames
        val safeWidth = ((width.coerceIn(480, 1280)) / 16) * 16
        val safeHeight = ((height.coerceIn(270, 720)) / 16) * 16
        val safeFps = fps.coerceIn(5, 30)

        val callback = object : MediaProjection.Callback() {
            override fun onStop() {
                projectionIntent = null
                stopCapture()
                onProjectionRevoked()
            }
        }

        return try {
            val capturer = ScreenCapturerAndroid(Intent(data), callback)
            val helper = SurfaceTextureHelper.create("AuraCastCaptureThread", eglBase.eglBaseContext)
            val source = factory.createVideoSource(true)
            capturer.initialize(helper, context.applicationContext, source.capturerObserver)
            capturer.startCapture(safeWidth, safeHeight, safeFps)

            val track = factory.createVideoTrack("auracast_screen_v0", source).apply {
                setEnabled(true)
            }

            screenCapturer = capturer
            surfaceTextureHelper = helper
            videoSource = source
            videoTrack = track

            track
        } catch (_: Throwable) {
            // Android 14+ forbids reusing a consumed MediaProjection token. Revoke cleanly instead of crashing.
            projectionIntent = null
            stopCapture()
            onProjectionRevoked()
            null
        }
    }

    fun stopCapture() {
        try {
            screenCapturer?.stopCapture()
        } catch (_: Exception) {
            // Ignore if already stopped
        }
        try {
            screenCapturer?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        screenCapturer = null

        try {
            videoTrack?.setEnabled(false)
            videoTrack?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        videoTrack = null

        try {
            videoSource?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        videoSource = null

        try {
            surfaceTextureHelper?.dispose()
        } catch (_: Exception) {
            // Ignore
        }
        surfaceTextureHelper = null
    }
}
