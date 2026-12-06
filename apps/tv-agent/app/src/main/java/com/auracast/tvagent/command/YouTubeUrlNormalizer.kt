package com.auracast.tvagent.command

import android.net.Uri

data class NormalizedMediaUrl(
    val canonicalUrl: String,
    val uri: Uri,
    val isYouTube: Boolean,
    val videoId: String? = null
)

object YouTubeUrlNormalizer {

    private val URL_EXTRACT_REGEX = Regex("https?://[^\\s]+", RegexOption.IGNORE_CASE)
    private val VIDEO_ID_REGEX = Regex("^[A-Za-z0-9_-]{11}$")

    fun normalize(rawInput: String): NormalizedMediaUrl? {
        val trimmed = rawInput.trim()
        if (trimmed.isBlank()) return null

        val extracted = URL_EXTRACT_REGEX.find(trimmed)?.value ?: trimmed
        val withScheme = if (extracted.startsWith("http://", ignoreCase = true) ||
            extracted.startsWith("https://", ignoreCase = true)
        ) {
            extracted
        } else {
            "https://$extracted"
        }

        val parsed = try {
            Uri.parse(withScheme)
        } catch (_: Exception) {
            return null
        }

        val host = parsed.host?.lowercase().orEmpty()
        if (host.isBlank()) return null

        val isYouTube = host == "youtu.be" ||
            host == "youtube.com" ||
            host.endsWith(".youtube.com") ||
            host == "youtube-nocookie.com" ||
            host.endsWith(".youtube-nocookie.com")

        if (!isYouTube) {
            return NormalizedMediaUrl(
                canonicalUrl = withScheme,
                uri = parsed,
                isYouTube = false
            )
        }

        val videoId = extractYouTubeVideoId(parsed, host)
        if (videoId != null) {
            val builder = Uri.Builder()
                .scheme("https")
                .authority("www.youtube.com")
                .path("watch")
                .appendQueryParameter("v", videoId)

            parsed.getQueryParameter("list")?.takeIf { it.isNotBlank() }?.let { listId ->
                builder.appendQueryParameter("list", listId)
            }
            parsed.getQueryParameter("t")?.takeIf { it.isNotBlank() }?.let { startTime ->
                builder.appendQueryParameter("t", startTime)
            }

            val canonicalUri = builder.build()
            return NormalizedMediaUrl(
                canonicalUrl = canonicalUri.toString(),
                uri = canonicalUri,
                isYouTube = true,
                videoId = videoId
            )
        }

        // Keep playlist or channel URLs normalized onto www.youtube.com
        val normalizedHostUri = parsed.buildUpon()
            .scheme("https")
            .authority("www.youtube.com")
            .build()

        return NormalizedMediaUrl(
            canonicalUrl = normalizedHostUri.toString(),
            uri = normalizedHostUri,
            isYouTube = true,
            videoId = null
        )
    }

    private fun extractYouTubeVideoId(uri: Uri, host: String): String? {
        if (host == "youtu.be") {
            val candidate = uri.pathSegments.firstOrNull().orEmpty()
            return candidate.takeIf { VIDEO_ID_REGEX.matches(it) }
        }

        uri.getQueryParameter("v")?.let { v ->
            if (VIDEO_ID_REGEX.matches(v)) return v
        }

        val segments = uri.pathSegments
        if (segments.size >= 2) {
            val prefix = segments[0].lowercase()
            val candidate = segments[1]
            if (prefix in setOf("shorts", "live", "embed", "v") && VIDEO_ID_REGEX.matches(candidate)) {
                return candidate
            }
        }

        return null
    }
}
