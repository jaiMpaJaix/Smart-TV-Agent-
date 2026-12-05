package com.auracast.tvagent.service

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.auracast.tvagent.data.SecurePrefs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlin.math.abs

class AuraCastAccessibilityService : AccessibilityService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var skipDebounceJob: Job? = null
    @Volatile
    private var lastSkipClickMs: Long = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        val prefs = SecurePrefs(applicationContext)
        autoSkipEnabled = prefs.autoSkipEnabled
        instance = this
        _isConnected.value = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !autoSkipEnabled) return

        val pkg = event.packageName?.toString() ?: return
        if (pkg !in YOUTUBE_PACKAGES) return

        val type = event.eventType
        if (type != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED &&
            type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
        ) {
            return
        }

        // PRD F5: 400ms debounce so CPU stays cool on Google TV hardware
        skipDebounceJob?.cancel()
        skipDebounceJob = serviceScope.launch {
            delay(AUTO_SKIP_DEBOUNCE_MS)
            scanAndSkipYouTubeAd()
        }
    }

    override fun onInterrupt() {
        skipDebounceJob?.cancel()
    }

    override fun onDestroy() {
        skipDebounceJob?.cancel()
        serviceScope.cancel()
        if (instance === this) {
            instance = null
        }
        _isConnected.value = false
        super.onDestroy()
    }

    private fun scanAndSkipYouTubeAd() {
        val now = System.currentTimeMillis()
        if (now - lastSkipClickMs < SKIP_COOLDOWN_MS) return

        val root = rootInActiveWindow ?: return
        try {
            val match = findSkipAdNode(root, depth = 0) ?: return
            val target = findClickableSelfOrParent(match) ?: return

            if (target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                lastSkipClickMs = System.currentTimeMillis()
                onAdSkippedCallback?.invoke("Iklan YouTube berhasil dilewati otomatis")
            }
        } catch (_: Exception) {
            // Active window changed while traversing; ignore safely
        }
    }

    private fun findSkipAdNode(
        node: AccessibilityNodeInfo,
        depth: Int
    ): AccessibilityNodeInfo? {
        if (depth > MAX_TREE_DEPTH) return null

        val viewId = node.viewIdResourceName?.lowercase().orEmpty()
        if (SKIP_RESOURCE_IDS.any { viewId.endsWith(it) || viewId.contains(it) }) {
            if (node.isVisibleToUser) return node
        }

        val text = node.text?.toString()?.trim()?.lowercase().orEmpty()
        val desc = node.contentDescription?.toString()?.trim()?.lowercase().orEmpty()

        if (isSkipAdLabel(text) || isSkipAdLabel(desc)) {
            if (node.isVisibleToUser) return node
        }

        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findSkipAdNode(child, depth + 1)
            if (found != null) return found
        }

        return null
    }

    private fun isSkipAdLabel(raw: String): Boolean {
        if (raw.isBlank() || raw.length > 32) return false
        if (EXCLUDED_SKIP_PHRASES.any { raw.contains(it) }) return false
        return SKIP_EXACT_OR_PREFIX.any { phrase ->
            raw == phrase || raw.startsWith("$phrase ") || raw.startsWith("$phrase>")
        }
    }

    private fun findClickableSelfOrParent(
        node: AccessibilityNodeInfo
    ): AccessibilityNodeInfo? {
        var current: AccessibilityNodeInfo? = node
        var hops = 0
        while (current != null && hops < 4) {
            if (current.isClickable && current.isEnabled) {
                return current
            }
            current = current.parent
            hops += 1
        }
        return null
    }

    fun performGlobalKey(key: String): Boolean {
        return when (key) {
            "BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "RECENTS" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            else -> false
        }
    }

    fun performDpadKey(key: String): Pair<Boolean, String> {
        val root = rootInActiveWindow
            ?: return false to "Tidak ada jendela aktif yang dapat diakses."

        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            ?: root.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY)

        if (key == "OK") {
            val target = focused?.let { findClickableSelfOrParent(it) }
                ?: return false to "Tidak ada elemen fokus yang bisa diklik pada layar ini."
            val ok = target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            return if (ok) {
                true to "Tombol OK dieksekusi"
            } else {
                false to "Aplikasi aktif tidak merespons klik aksesibilitas."
            }
        }

        val candidates = mutableListOf<AccessibilityNodeInfo>()
        collectInteractiveNodes(root, candidates, depth = 0)
        if (candidates.isEmpty()) {
            return false to "Aplikasi aktif memakai kanvas kustom tanpa node aksesibilitas."
        }

        if (focused == null) {
            val first = candidates.first()
            val ok = focusNode(first)
            return ok to if (ok) "Fokus dipindahkan ke elemen pertama" else "Gagal memindahkan fokus."
        }

        val originRect = Rect()
        focused.getBoundsInScreen(originRect)
        val originCx = originRect.centerX()
        val originCy = originRect.centerY()

        var bestNode: AccessibilityNodeInfo? = null
        var bestScore = Long.MAX_VALUE
        val candidateRect = Rect()

        for (node in candidates) {
            if (node == focused) continue
            node.getBoundsInScreen(candidateRect)
            if (candidateRect.isEmpty) continue

            val cx = candidateRect.centerX()
            val cy = candidateRect.centerY()
            val dx = cx - originCx
            val dy = cy - originCy

            val matchesDirection = when (key) {
                "UP" -> dy < -8
                "DOWN" -> dy > 8
                "LEFT" -> dx < -8
                "RIGHT" -> dx > 8
                else -> false
            }
            if (!matchesDirection) continue

            val primary = if (key == "UP" || key == "DOWN") abs(dy).toLong() else abs(dx).toLong()
            val secondary = if (key == "UP" || key == "DOWN") abs(dx).toLong() else abs(dy).toLong()
            val score = primary + (secondary * 3L)

            if (score < bestScore) {
                bestScore = score
                bestNode = node
            }
        }

        val target = bestNode ?: return false to "Sudah berada di batas navigasi $key."
        val ok = focusNode(target)
        return ok to if (ok) "Navigasi $key berhasil" else "Gagal memindahkan fokus ke arah $key."
    }

    private fun focusNode(node: AccessibilityNodeInfo): Boolean {
        return node.performAction(AccessibilityNodeInfo.ACTION_FOCUS) ||
            node.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS)
    }

    private fun collectInteractiveNodes(
        node: AccessibilityNodeInfo,
        out: MutableList<AccessibilityNodeInfo>,
        depth: Int
    ) {
        if (depth > MAX_TREE_DEPTH || out.size >= 160) return

        if (node.isVisibleToUser && node.isEnabled && (node.isFocusable || node.isClickable)) {
            out.add(node)
        }

        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectInteractiveNodes(child, out, depth + 1)
        }
    }

    fun injectText(text: String): Pair<Boolean, String> {
        val root = rootInActiveWindow
            ?: return false to "Tidak ada jendela aktif untuk menerima input teks."

        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        val editable = if (focused != null && focused.isEditable) {
            focused
        } else {
            findFirstEditableNode(root, depth = 0)
        } ?: return false to "Buka kolom pencarian di TV terlebih dahulu sebelum mengirim teks."

        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        val ok = editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return if (ok) {
            true to "Teks berhasil dimasukkan ke TV"
        } else {
            false to "Kolom teks tidak menerima injeksi teks langsung."
        }
    }

    private fun findFirstEditableNode(
        node: AccessibilityNodeInfo,
        depth: Int
    ): AccessibilityNodeInfo? {
        if (depth > MAX_TREE_DEPTH) return null
        if (node.isVisibleToUser && node.isEnabled && node.isEditable) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findFirstEditableNode(child, depth + 1)
            if (found != null) return found
        }
        return null
    }

    companion object {
        private const val AUTO_SKIP_DEBOUNCE_MS = 400L
        private const val SKIP_COOLDOWN_MS = 2000L
        private const val MAX_TREE_DEPTH = 24

        private val YOUTUBE_PACKAGES = setOf(
            "com.google.android.youtube.tv",
            "com.google.android.youtube.tvmusic",
            "com.google.android.youtube",
            "com.teamsmart.videomanager.tv",
            "com.liskovsoft.smarttubetv",
            "com.liskovsoft.smarttubetv.beta"
        )

        private val SKIP_EXACT_OR_PREFIX = setOf(
            "skip",
            "skip ad",
            "skip ads",
            "lewati",
            "lewati iklan"
        )

        private val EXCLUDED_SKIP_PHRASES = setOf(
            "skip trial",
            "skip intro",
            "lewati intro",
            "skip recap"
        )

        private val SKIP_RESOURCE_IDS = setOf(
            "skip_ad_button",
            "skip_ad_button_text",
            "ad_skip_button"
        )

        @Volatile
        var instance: AuraCastAccessibilityService? = null
            private set

        @Volatile
        var autoSkipEnabled: Boolean = true
            private set

        @Volatile
        var onAdSkippedCallback: ((String) -> Unit)? = null

        private val _isConnected = MutableStateFlow(false)
        val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

        fun setAutoSkipEnabled(enabled: Boolean) {
            autoSkipEnabled = enabled
        }
    }
}
