package com.auracast.tvagent.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.View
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
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs

class AuraCastAccessibilityService : AccessibilityService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var skipDebounceJob: Job? = null
    private var youtubePollingJob: Job? = null
    private lateinit var adAudioGuard: AdAudioGuard

    @Volatile
    private var currentForegroundPackage: String = ""

    @Volatile
    private var lastSkipClickMs: Long = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        val prefs = SecurePrefs(applicationContext)
        autoSkipEnabled = prefs.autoSkipEnabled
        autoMuteAdsEnabled = prefs.autoMuteAdsEnabled
        adAudioGuard = AdAudioGuard(applicationContext) { muted, message ->
            onAdMuteStateChanged?.invoke(muted, message)
        }.apply {
            enabled = autoMuteAdsEnabled
        }
        instance = this
        _isConnected.value = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return

        val pkg = event.packageName?.toString()?.takeIf { it.isNotBlank() }
        if (pkg != null && event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            currentForegroundPackage = pkg
            syncYouTubeAdPolling(pkg)
        } else if (pkg != null && pkg in YOUTUBE_PACKAGES) {
            currentForegroundPackage = pkg
            syncYouTubeAdPolling(pkg)
        }

        if (!autoSkipEnabled && !autoMuteAdsEnabled) return

        val activePkg = pkg ?: currentForegroundPackage
        if (activePkg !in YOUTUBE_PACKAGES) {
            if (::adAudioGuard.isInitialized) {
                adAudioGuard.onLeftYouTubeOrDisabled()
            }
            return
        }

        // Direct event check catches YouTube TV (Cobalt) TYPE_ANNOUNCEMENT / TYPE_VIEW_FOCUSED
        // ad cues (for Auto-Mute) and skip cues (for Auto-Skip) even when the HTML5 tree is sparse.
        if (inspectEventForAdOrSkip(event)) {
            return
        }

        // Event-driven 350ms debounced scan alongside periodic 600ms YouTube polling
        skipDebounceJob?.cancel()
        skipDebounceJob = serviceScope.launch {
            delay(AUTO_SKIP_DEBOUNCE_MS)
            scanAndSkipYouTubeAd(manual = false)
        }
    }

    private fun inspectEventForAdOrSkip(event: AccessibilityEvent): Boolean {
        val candidateTexts = buildList {
            event.text?.forEach { cs ->
                val raw = cs?.toString().orEmpty()
                if (raw.isNotBlank()) add(raw)
            }
            event.contentDescription?.toString()?.takeIf { it.isNotBlank() }?.let { add(it) }
        }
        if (candidateTexts.isEmpty()) return false

        val normalizedList = candidateTexts.map { it to normalizeLabel(it) }

        if (autoMuteAdsEnabled && ::adAudioGuard.isInitialized) {
            val hasAdSignal = normalizedList.any { (_, norm) ->
                isAdActiveLabel(norm) || isSkipAdLabel(norm)
            }
            if (hasAdSignal) {
                adAudioGuard.onAdSignalDetected()
            }
        }

        if (!autoSkipEnabled) return false

        val now = System.currentTimeMillis()
        if (now - lastSkipClickMs < SKIP_COOLDOWN_MS) return false

        val matchedRaw = normalizedList.firstOrNull { (_, norm) -> isSkipAdLabel(norm) }?.first
            ?: return false

        val sourceClicked = event.source?.let { clickSkipNodeWithFallback(it) } == true
        val triggered = sourceClicked || (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                performGlobalAction(GLOBAL_ACTION_DPAD_CENTER)
        )

        if (triggered) {
            lastSkipClickMs = System.currentTimeMillis()
            val msg = "Iklan YouTube dilewati otomatis (${matchedRaw.trim()})"
            onAdSkippedCallback?.invoke(msg)
            schedulePostSkipUnmute()
            return true
        }

        val injector = hardwareKeyInjector
        if (injector != null) {
            lastSkipClickMs = System.currentTimeMillis()
            serviceScope.launch {
                val sent = injector(23) // KEYCODE_DPAD_CENTER
                if (sent) {
                    val msg = "Iklan YouTube dilewati otomatis via Remote Hardware (${matchedRaw.trim()})"
                    onAdSkippedCallback?.invoke(msg)
                    schedulePostSkipUnmute()
                }
            }
            return true
        }
        return false
    }

    private fun schedulePostSkipUnmute() {
        if (!::adAudioGuard.isInitialized) return
        serviceScope.launch {
            delay(900L)
            adAudioGuard.onNoAdSignal(forceImmediate = true)
        }
    }

    private fun syncYouTubeAdPolling(pkg: String) {
        if (pkg in YOUTUBE_PACKAGES && (autoSkipEnabled || autoMuteAdsEnabled)) {
            if (youtubePollingJob?.isActive != true) {
                youtubePollingJob = serviceScope.launch {
                    while (isActive && (autoSkipEnabled || autoMuteAdsEnabled)) {
                        val activePkg = rootInActiveWindow?.packageName?.toString()
                            ?: currentForegroundPackage
                        if (activePkg !in YOUTUBE_PACKAGES) {
                            if (::adAudioGuard.isInitialized) {
                                adAudioGuard.onLeftYouTubeOrDisabled()
                            }
                            break
                        }
                        scanAndSkipYouTubeAd(manual = false)
                        delay(YOUTUBE_POLL_INTERVAL_MS)
                    }
                }
            }
        } else {
            youtubePollingJob?.cancel()
            youtubePollingJob = null
            if (::adAudioGuard.isInitialized) {
                adAudioGuard.onLeftYouTubeOrDisabled()
            }
        }
    }

    override fun onInterrupt() {
        skipDebounceJob?.cancel()
        youtubePollingJob?.cancel()
        if (::adAudioGuard.isInitialized) {
            adAudioGuard.onLeftYouTubeOrDisabled()
        }
    }

    override fun onDestroy() {
        skipDebounceJob?.cancel()
        youtubePollingJob?.cancel()
        if (::adAudioGuard.isInitialized) {
            adAudioGuard.onLeftYouTubeOrDisabled()
        }
        serviceScope.cancel()
        if (instance === this) {
            instance = null
        }
        _isConnected.value = false
        super.onDestroy()
    }

    suspend fun triggerManualSkipAd(): Pair<Boolean, String> =
        withContext(Dispatchers.Main) {
            scanAndSkipYouTubeAd(manual = true)
        }

    suspend fun inspectCurrentScreen(): String = withContext(Dispatchers.Main) {
        val roots = collectRootNodes()
        val pkg = roots.firstOrNull()?.packageName?.toString()
            ?: currentForegroundPackage.ifBlank { "tidak diketahui" }
        val focused = findFocusedNode(roots)
        var nodeCount = 0
        for (root in roots) {
            countNodes(root, depth = 0) { nodeCount += 1 }
        }
        "App aktif: $pkg | Jendela: ${roots.size} | Elemen: $nodeCount | Fokus: ${if (focused != null) "ada" else "kosong"}"
    }

    private fun countNodes(node: AccessibilityNodeInfo, depth: Int, onVisit: () -> Unit) {
        if (depth > MAX_TREE_DEPTH) return
        onVisit()
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            countNodes(child, depth + 1, onVisit)
        }
    }

    private fun collectRootNodes(): List<AccessibilityNodeInfo> {
        val roots = mutableListOf<AccessibilityNodeInfo>()
        try {
            val allWindows = windows
            if (!allWindows.isNullOrEmpty()) {
                // Prioritize focused / active application windows first
                val sorted = allWindows.sortedByDescending {
                    (if (it.isActive) 4 else 0) + (if (it.isFocused) 2 else 0)
                }
                for (win in sorted) {
                    val root = win.root ?: continue
                    if (roots.none { it == root }) {
                        roots.add(root)
                    }
                }
            }
        } catch (_: Exception) {
            // Fall back to rootInActiveWindow
        }

        val activeRoot = rootInActiveWindow
        if (activeRoot != null && roots.none { it == activeRoot }) {
            roots.add(0, activeRoot)
        }
        return roots
    }

    private fun scanAndSkipYouTubeAd(manual: Boolean): Pair<Boolean, String> {
        val now = System.currentTimeMillis()
        val roots = collectRootNodes()
        if (roots.isEmpty()) {
            return false to "Tidak ada jendela aktif yang terbaca di TV."
        }

        var scannedCount = 0
        var adSignalSeen = false
        var matchedSkipNode: AccessibilityNodeInfo? = null

        for (root in roots) {
            val scan = scanTreeForAdAndSkip(root, depth = 0) { scannedCount += 1 }
            if (scan.adSignalDetected) adSignalSeen = true
            if (matchedSkipNode == null && scan.skipNode != null) {
                matchedSkipNode = scan.skipNode
            }
        }

        if (::adAudioGuard.isInitialized) {
            if (adSignalSeen || matchedSkipNode != null) {
                adAudioGuard.onAdSignalDetected()
            } else {
                adAudioGuard.onNoAdSignal()
            }
        }

        val canClickSkip = manual || (autoSkipEnabled && now - lastSkipClickMs >= SKIP_COOLDOWN_MS)
        if (matchedSkipNode != null && canClickSkip) {
            val matchedLabel = (matchedSkipNode.text?.toString()
                ?: matchedSkipNode.contentDescription?.toString()
                ?: matchedSkipNode.viewIdResourceName
                ?: "Skip").trim()

            val triggered = clickSkipNodeWithFallback(matchedSkipNode)
            if (triggered) {
                lastSkipClickMs = System.currentTimeMillis()
                val msg = "Iklan YouTube dilewati otomatis ($matchedLabel)"
                onAdSkippedCallback?.invoke(msg)
                schedulePostSkipUnmute()
                return true to msg
            }
        }

        val activePkg = roots.firstOrNull()?.packageName?.toString() ?: currentForegroundPackage

        // When user explicitly taps "Lewati Iklan Sekarang" while YouTube TV is active,
        // Cobalt often pre-focuses the Skip pill even when its HTML5 DOM hides accessibility nodes.
        if (manual && activePkg in YOUTUBE_PACKAGES) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                performGlobalAction(GLOBAL_ACTION_DPAD_CENTER)
            ) {
                lastSkipClickMs = System.currentTimeMillis()
                val msg = "Perintah OK (DPAD Center) dikirim untuk melewati iklan YouTube TV"
                onAdSkippedCallback?.invoke(msg)
                schedulePostSkipUnmute()
                return true to msg
            }

            val injector = hardwareKeyInjector
            if (injector != null) {
                lastSkipClickMs = System.currentTimeMillis()
                serviceScope.launch {
                    injector(23) // KEYCODE_DPAD_CENTER
                    schedulePostSkipUnmute()
                }
                val msg = "Perintah OK hardware dikirim untuk melewati iklan YouTube TV"
                onAdSkippedCallback?.invoke(msg)
                return true to msg
            }

            val focused = findFocusedNode(roots)
            if (focused != null && clickSkipNodeWithFallback(focused)) {
                lastSkipClickMs = System.currentTimeMillis()
                val msg = "Elemen aktif YouTube TV diklik untuk melewati iklan"
                onAdSkippedCallback?.invoke(msg)
                schedulePostSkipUnmute()
                return true to msg
            }

            val dm = resources.displayMetrics
            if (dispatchTapGesture(dm.widthPixels * 0.90f, dm.heightPixels * 0.82f)) {
                lastSkipClickMs = System.currentTimeMillis()
                val msg = "Tap area tombol Lewati dikirim ke YouTube TV"
                onAdSkippedCallback?.invoke(msg)
                schedulePostSkipUnmute()
                return true to msg
            }
        }

        return false to "Tombol Lewati/Skip iklan belum ditemukan di layar aktif ($activePkg, $scannedCount elemen dipindai)."
    }

    private data class AdScanResult(
        val skipNode: AccessibilityNodeInfo?,
        val adSignalDetected: Boolean
    )

    private fun scanTreeForAdAndSkip(
        node: AccessibilityNodeInfo,
        depth: Int,
        onVisit: () -> Unit
    ): AdScanResult {
        if (depth > MAX_TREE_DEPTH) return AdScanResult(null, false)
        onVisit()

        val viewId = node.viewIdResourceName?.lowercase().orEmpty()
        val text = normalizeLabel(node.text?.toString().orEmpty())
        val desc = normalizeLabel(node.contentDescription?.toString().orEmpty())

        val hasSkipId = SKIP_RESOURCE_IDS.any { viewId.endsWith(it) || viewId.contains(it) }
        val isCountdown = isCountdownLabel(text) || isCountdownLabel(desc)
        var adSignal = isAdActiveLabel(text) || isAdActiveLabel(desc) || isCountdown ||
            AD_RESOURCE_IDS.any { viewId.contains(it) }

        if (!isCountdown && (hasSkipId || isSkipAdLabel(text) || isSkipAdLabel(desc))) {
            if (node.isVisibleToUser) {
                return AdScanResult(skipNode = node, adSignalDetected = true)
            }
        }

        var foundSkip: AccessibilityNodeInfo? = null
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val childRes = scanTreeForAdAndSkip(child, depth + 1, onVisit)
            if (childRes.adSignalDetected) adSignal = true
            if (foundSkip == null && childRes.skipNode != null) {
                foundSkip = childRes.skipNode
                break
            }
        }

        return AdScanResult(skipNode = foundSkip, adSignalDetected = adSignal)
    }

    private fun isAdActiveLabel(normalized: String): Boolean {
        if (normalized.isBlank() || normalized.length > 64) return false
        if (EXCLUDED_SKIP_PHRASES.any { normalized.contains(it) }) return false
        return AD_ACTIVE_PHRASES.any { phrase ->
            normalized == phrase ||
                normalized.startsWith("$phrase ") ||
                normalized.contains(" $phrase ") ||
                normalized.endsWith(" $phrase")
        }
    }

    private fun clickSkipNodeWithFallback(node: AccessibilityNodeInfo): Boolean {
        // Stage 1: Click clickable self or parent (native Android views / SmartTube)
        val clickable = findClickableSelfOrParent(node)
        if (clickable != null && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }

        // Stage 2: Direct ACTION_CLICK on matched node
        if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }

        // Stage 3: Real screen-coordinate tap gesture (essential for YouTube TV Cobalt HTML5 canvas)
        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (!rect.isEmpty && rect.width() > 4 && rect.height() > 4) {
            val tapX = rect.centerX().toFloat()
            val tapY = rect.centerY().toFloat()
            if (dispatchTapGesture(tapX, tapY)) {
                return true
            }
        }

        // Stage 4: Focus node + system DPAD Center (Android 13+)
        val focused = node.performAction(AccessibilityNodeInfo.ACTION_FOCUS) ||
            node.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS)
        if (focused && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (performGlobalAction(GLOBAL_ACTION_DPAD_CENTER)) {
                return true
            }
        }

        return false
    }

    private fun normalizeLabel(raw: String): String {
        return raw
            .replace('\u00A0', ' ')
            .replace('\n', ' ')
            .replace('\r', ' ')
            .replace(Regex("\\s+"), " ")
            .trim()
            .lowercase()
            .trim('•', '·', '>', '›', '»', '-', '|', ' ')
    }

    private fun isCountdownLabel(normalized: String): Boolean {
        if (normalized.isBlank()) return false
        return COUNTDOWN_MARKERS.any { normalized.contains(it) } ||
            Regex("\\b\\d+\\b").containsMatchIn(normalized)
    }

    private fun isSkipAdLabel(normalized: String): Boolean {
        if (normalized.isBlank() || normalized.length > 36) return false
        if (EXCLUDED_SKIP_PHRASES.any { normalized.contains(it) }) return false
        if (isCountdownLabel(normalized)) return false

        return SKIP_MATCH_PHRASES.any { phrase ->
            normalized == phrase ||
                normalized.startsWith("$phrase ") ||
                normalized.endsWith(" $phrase")
        }
    }

    private fun findClickableSelfOrParent(
        node: AccessibilityNodeInfo
    ): AccessibilityNodeInfo? {
        var current: AccessibilityNodeInfo? = node
        var hops = 0
        while (current != null && hops < 5) {
            if (current.isClickable && current.isEnabled) {
                return current
            }
            current = current.parent
            hops += 1
        }
        return null
    }

    suspend fun performGlobalKey(key: String): Boolean = withContext(Dispatchers.Main) {
        when (key) {
            "BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "RECENTS" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            else -> false
        }
    }

    suspend fun performLockScreen(): Boolean = withContext(Dispatchers.Main) {
        try {
            performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
        } catch (_: Exception) {
            false
        }
    }

    suspend fun tapNormalizedCoordinates(xRatio: Float, yRatio: Float): Pair<Boolean, String> =
        withContext(Dispatchers.Main) {
            val dm = resources.displayMetrics
            val safeX = (xRatio.coerceIn(0.02f, 0.98f) * dm.widthPixels)
            val safeY = (yRatio.coerceIn(0.02f, 0.98f) * dm.heightPixels)
            val ok = dispatchTapGesture(safeX, safeY)
            if (ok) {
                true to "Tap layar TV di (${(xRatio * 100).toInt()}%, ${(yRatio * 100).toInt()}%)"
            } else {
                false to "Gestur tap layar TV gagal dijalankan. Pastikan izin Aksesibilitas AuraCast aktif."
            }
        }

    suspend fun performDpadKey(key: String): Pair<Boolean, String> =
        withContext(Dispatchers.Main) {
            // Tier 1: Native OS-level DPAD global actions (Android 13 / API 33+).
            // Works inside Google TV Launcher, YouTube TV Cobalt, Netflix, Settings, everywhere.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val globalAction = when (key) {
                    "UP" -> GLOBAL_ACTION_DPAD_UP
                    "DOWN" -> GLOBAL_ACTION_DPAD_DOWN
                    "LEFT" -> GLOBAL_ACTION_DPAD_LEFT
                    "RIGHT" -> GLOBAL_ACTION_DPAD_RIGHT
                    "OK" -> GLOBAL_ACTION_DPAD_CENTER
                    else -> null
                }
                if (globalAction != null && performGlobalAction(globalAction)) {
                    return@withContext true to "Tombol $key dieksekusi (DPAD sistem)"
                }
            }

            // Tier 2: Android 10-12 (API 29-32) fallback using native focusSearch + click + gesture
            val roots = collectRootNodes()
            val root = roots.firstOrNull()
                ?: return@withContext false to "Tidak ada jendela aktif yang dapat diakses."

            val focused = findFocusedNode(roots)

            if (key == "OK") {
                val target = focused ?: findSelectedNode(roots)
                if (target != null) {
                    val clickable = findClickableSelfOrParent(target)
                    if (clickable != null && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                        return@withContext true to "Tombol OK dieksekusi"
                    }
                    if (target.performAction(AccessibilityNodeInfo.ACTION_CLICK) ||
                        target.performAction(AccessibilityNodeInfo.ACTION_SELECT)
                    ) {
                        return@withContext true to "Tombol OK dieksekusi"
                    }

                    // Gesture tap fallback on focused node's center coordinates
                    val rect = Rect()
                    target.getBoundsInScreen(rect)
                    if (!rect.isEmpty && dispatchTapGesture(rect.centerX().toFloat(), rect.centerY().toFloat())) {
                        return@withContext true to "Tombol OK dieksekusi (tap fokus)"
                    }
                } else {
                    // Android 10-12 canvas fallback (e.g., YouTube TV Cobalt when no native view is focused)
                    val dm = resources.displayMetrics
                    if (dispatchTapGesture(dm.widthPixels * 0.5f, dm.heightPixels * 0.5f)) {
                        return@withContext true to "Tombol OK dieksekusi (tap tengah layar)"
                    }
                }
                return@withContext false to "Elemen fokus pada layar ini tidak merespons klik aksesibilitas."
            }

            // 2a. Try Android's built-in directional focusSearch first (respects Leanback grids & rows)
            val viewDirection = when (key) {
                "UP" -> View.FOCUS_UP
                "DOWN" -> View.FOCUS_DOWN
                "LEFT" -> View.FOCUS_LEFT
                "RIGHT" -> View.FOCUS_RIGHT
                else -> 0
            }

            if (focused != null && viewDirection != 0) {
                val nextNative = focused.focusSearch(viewDirection)
                if (nextNative != null && nextNative != focused && focusNode(nextNative)) {
                    return@withContext true to "Navigasi $key berhasil"
                }
            }

            // 2b. Spatial node traversal across active window
            val candidates = mutableListOf<AccessibilityNodeInfo>()
            collectInteractiveNodes(root, candidates, depth = 0)

            if (candidates.isNotEmpty()) {
                if (focused == null) {
                    val first = candidates.first()
                    if (focusNode(first)) {
                        return@withContext true to "Fokus dipindahkan ke elemen pertama"
                    }
                } else {
                    val target = findNearestNodeInDirection(focused, candidates, key)
                    if (target != null && focusNode(target)) {
                        return@withContext true to "Navigasi $key berhasil"
                    }
                }
            }

            // 2c. Scroll container or dispatch directional swipe gesture for canvas apps (YouTube TV on Android 10-12)
            if (tryScrollDirection(root, key)) {
                return@withContext true to "Gulir $key dieksekusi"
            }

            if (dispatchDirectionalSwipe(key)) {
                return@withContext true to "Gestur arah $key dieksekusi"
            }

            val activePkg = root.packageName?.toString() ?: currentForegroundPackage
            if (activePkg in YOUTUBE_PACKAGES && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return@withContext false to "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) membatasi D-Pad aksesibilitas di dalam kanvas YouTube TV. Gunakan tombol Media (Play/Pause/Maju/Mundur) atau cari dan putar video langsung dari HP."
            }

            false to "Navigasi $key tidak didukung oleh aplikasi aktif ini ($activePkg)."
        }

    private fun findFocusedNode(roots: List<AccessibilityNodeInfo>): AccessibilityNodeInfo? {
        for (root in roots) {
            root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.let { return it }
            root.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY)?.let { return it }
        }
        return null
    }

    private fun findNearestNodeInDirection(
        focused: AccessibilityNodeInfo,
        candidates: List<AccessibilityNodeInfo>,
        key: String
    ): AccessibilityNodeInfo? {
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

            val dx = candidateRect.centerX() - originCx
            val dy = candidateRect.centerY() - originCy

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
        return bestNode
    }

    private fun tryScrollDirection(root: AccessibilityNodeInfo, key: String): Boolean {
        val scrollable = findScrollableNode(root, depth = 0) ?: return false
        val action = when (key) {
            "DOWN", "RIGHT" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            "UP", "LEFT" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            else -> return false
        }
        return scrollable.performAction(action)
    }

    private fun findScrollableNode(
        node: AccessibilityNodeInfo,
        depth: Int
    ): AccessibilityNodeInfo? {
        if (depth > 12) return null
        if (node.isVisibleToUser && node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findScrollableNode(child, depth + 1)
            if (found != null) return found
        }
        return null
    }

    private fun findSelectedNode(roots: List<AccessibilityNodeInfo>): AccessibilityNodeInfo? {
        for (root in roots) {
            val found = findSelectedNodeRecursive(root, depth = 0)
            if (found != null) return found
        }
        return null
    }

    private fun findSelectedNodeRecursive(
        node: AccessibilityNodeInfo,
        depth: Int
    ): AccessibilityNodeInfo? {
        if (depth > MAX_TREE_DEPTH) return null
        if (node.isVisibleToUser && node.isSelected && (node.isClickable || node.isFocusable)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findSelectedNodeRecursive(child, depth + 1)
            if (found != null) return found
        }
        return null
    }

    private fun focusNode(node: AccessibilityNodeInfo): Boolean {
        if (node.isFocusable && node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)) {
            return true
        }
        var parent = node.parent
        var hops = 0
        while (parent != null && hops < 3) {
            if (parent.isFocusable && parent.performAction(AccessibilityNodeInfo.ACTION_FOCUS)) {
                return true
            }
            parent = parent.parent
            hops += 1
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
    }

    private fun collectInteractiveNodes(
        node: AccessibilityNodeInfo,
        out: MutableList<AccessibilityNodeInfo>,
        depth: Int
    ) {
        if (depth > MAX_TREE_DEPTH || out.size >= 180) return

        if (node.isVisibleToUser && node.isEnabled && (node.isFocusable || node.isClickable)) {
            out.add(node)
        }

        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectInteractiveNodes(child, out, depth + 1)
        }
    }

    private fun dispatchTapGesture(x: Float, y: Float): Boolean {
        return try {
            val path = Path().apply { moveTo(x, y) }
            val stroke = GestureDescription.StrokeDescription(path, 0L, 60L)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    private fun dispatchDirectionalSwipe(key: String): Boolean {
        val dm = resources.displayMetrics
        val cx = dm.widthPixels / 2f
        val cy = dm.heightPixels / 2f
        val dist = minOf(dm.widthPixels, dm.heightPixels) * 0.25f

        val (startX, startY, endX, endY) = when (key) {
            "UP" -> Quad(cx, cy - dist / 2f, cx, cy + dist / 2f)
            "DOWN" -> Quad(cx, cy + dist / 2f, cx, cy - dist / 2f)
            "LEFT" -> Quad(cx - dist / 2f, cy, cx + dist / 2f, cy)
            "RIGHT" -> Quad(cx + dist / 2f, cy, cx - dist / 2f, cy)
            else -> return false
        }

        return try {
            val path = Path().apply {
                moveTo(startX, startY)
                lineTo(endX, endY)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0L, 140L)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    suspend fun injectText(text: String): Pair<Boolean, String> =
        withContext(Dispatchers.Main) {
            val roots = collectRootNodes()
            if (roots.isEmpty()) {
                return@withContext false to "Tidak ada jendela aktif."
            }

            val focused = findFocusedNode(roots)
            val editable = if (focused != null && isEditableInput(focused)) {
                focused
            } else {
                roots.firstNotNullOfOrNull { findFirstEditableNode(it, depth = 0) }
            } ?: return@withContext false to "NO_EDITABLE_FIELD"

            editable.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            editable.performAction(AccessibilityNodeInfo.ACTION_CLICK)

            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            }
            var inserted = editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)

            // Clipboard paste fallback for inputs that ignore ACTION_SET_TEXT
            if (!inserted) {
                try {
                    val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText("AuraCast", text))
                    inserted = editable.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                } catch (_: Exception) {
                    // Ignore clipboard errors
                }
            }

            if (!inserted) {
                return@withContext false to "NO_EDITABLE_FIELD"
            }

            // Submit the search / input automatically (Android 11+ ACTION_IME_ENTER)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                editable.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
            }

            true to "Teks \"$text\" dimasukkan ke kolom input TV"
        }

    private fun isEditableInput(node: AccessibilityNodeInfo): Boolean {
        if (!node.isEnabled || !node.isVisibleToUser) return false
        if (node.isEditable) return true
        val cls = node.className?.toString().orEmpty()
        return cls.contains("EditText", ignoreCase = true) ||
            cls.contains("SearchEditText", ignoreCase = true) ||
            cls.contains("AutoCompleteTextView", ignoreCase = true)
    }

    private fun findFirstEditableNode(
        node: AccessibilityNodeInfo,
        depth: Int
    ): AccessibilityNodeInfo? {
        if (depth > MAX_TREE_DEPTH) return null
        if (isEditableInput(node)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findFirstEditableNode(child, depth + 1)
            if (found != null) return found
        }
        return null
    }

    private data class Quad(val x1: Float, val y1: Float, val x2: Float, val y2: Float)

    companion object {
        private const val AUTO_SKIP_DEBOUNCE_MS = 350L
        private const val YOUTUBE_POLL_INTERVAL_MS = 600L
        private const val SKIP_COOLDOWN_MS = 2000L
        private const val MAX_TREE_DEPTH = 28

        private val YOUTUBE_PACKAGES = setOf(
            "com.google.android.youtube.tv",
            "com.google.android.youtube.tvmusic",
            "com.google.android.youtube",
            "com.teamsmart.videomanager.tv",
            "com.liskovsoft.smarttubetv",
            "com.liskovsoft.smarttubetv.beta"
        )

        private val AD_ACTIVE_PHRASES = setOf(
            "iklan",
            "bersponsor",
            "sponsored",
            "kunjungi pengiklan",
            "visit advertiser",
            "pelajari lebih lanjut",
            "about this ad",
            "tentang iklan ini",
            "video akan diputar setelah iklan",
            "video will play after ad",
            "iklan 1 dari",
            "iklan 2 dari",
            "ad 1 of",
            "ad 2 of"
        )

        private val AD_RESOURCE_IDS = setOf(
            "ad_badge",
            "ad_progress",
            "ad_overlay",
            "ad_countdown",
            "ad_info_button",
            "skip_ad"
        )

        private val SKIP_MATCH_PHRASES = setOf(
            "skip",
            "skip ad",
            "skip ads",
            "skip this ad",
            "skip video ad",
            "lewati",
            "lewati iklan",
            "lewati iklan ini",
            "lewati sekarang",
            "lewatkan",
            "lewatkan iklan"
        )

        private val COUNTDOWN_MARKERS = setOf(
            "dalam ",
            " in ",
            "detik",
            "second",
            "akan diputar",
            "video will play"
        )

        private val EXCLUDED_SKIP_PHRASES = setOf(
            "skip trial",
            "skip intro",
            "lewati intro",
            "skip recap",
            "lewati rekap",
            "skip preview"
        )

        private val SKIP_RESOURCE_IDS = setOf(
            "skip_ad_button",
            "skip_ad_button_text",
            "ad_skip_button",
            "skip_button"
        )

        @Volatile
        var instance: AuraCastAccessibilityService? = null
            private set

        @Volatile
        var autoSkipEnabled: Boolean = true
            private set

        @Volatile
        var autoMuteAdsEnabled: Boolean = true
            private set

        @Volatile
        var onAdSkippedCallback: ((String) -> Unit)? = null

        @Volatile
        var onAdMuteStateChanged: ((Boolean, String) -> Unit)? = null

        @Volatile
        var hardwareKeyInjector: (suspend (Int) -> Boolean)? = null

        private val _isConnected = MutableStateFlow(false)
        val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

        fun setAutoSkipEnabled(enabled: Boolean) {
            autoSkipEnabled = enabled
            val active = instance ?: return
            active.serviceScope.launch {
                val pkg = active.rootInActiveWindow?.packageName?.toString()
                    ?: active.currentForegroundPackage
                active.syncYouTubeAdPolling(pkg)
            }
        }

        fun setAutoMuteAdsEnabled(enabled: Boolean) {
            autoMuteAdsEnabled = enabled
            val active = instance ?: return
            active.serviceScope.launch {
                if (active::adAudioGuard.isInitialized) {
                    active.adAudioGuard.enabled = enabled
                    if (!enabled) {
                        active.adAudioGuard.onLeftYouTubeOrDisabled()
                    }
                }
                val pkg = active.rootInActiveWindow?.packageName?.toString()
                    ?: active.currentForegroundPackage
                active.syncYouTubeAdPolling(pkg)
            }
        }
    }
}
