package com.auracast.tvagent.remote

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.math.BigInteger
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey
import java.util.Date
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509ExtendedKeyManager
import javax.net.ssl.X509TrustManager
import javax.security.auth.x500.X500Principal

data class AtvPairingResult(
    val ok: Boolean,
    val message: String
)

/**
 * Official Android TV Remote Protocol v2 client running locally inside the TV Agent.
 * Connects over mutual TLS to the TV's built-in Android TV Remote Service
 * (port 6467 for user-consented 6-hex PIN pairing, port 6466 for hardware KeyEvent injection).
 *
 * Once paired once, injects real Linux/Android KeyEvents (KEYCODE_DPAD_*, KEYCODE_BACK,
 * KEYCODE_HOME, KEYCODE_SLEEP, media keys) that work inside YouTube TV Cobalt, profile pickers,
 * Netflix, Vidio, Disney+, and games across Android TV 10, 11, 12, 13, and 14.
 */
class AtvRemoteV2Client(
    private val scope: CoroutineScope,
    private val isPairedProvider: () -> Boolean,
    private val onPairedStateChanged: (paired: Boolean, connected: Boolean) -> Unit
) {

    private val connectMutex = Mutex()
    private val writeMutex = Mutex()
    private val pairingMutex = Mutex()

    @Volatile
    private var remoteSocket: SSLSocket? = null

    @Volatile
    private var remoteOutput: OutputStream? = null

    @Volatile
    private var remoteReady: Boolean = false

    @Volatile
    private var activeFeatures: Int = DEFAULT_FEATURES

    @Volatile
    private var pairingSocket: SSLSocket? = null

    @Volatile
    private var pairingServerCert: X509Certificate? = null

    private var maintainJob: Job? = null
    private var readerJob: Job? = null

    fun isConnected(): Boolean = remoteReady && remoteSocket?.isClosed == false

    fun startMaintainingConnection() {
        if (!isPairedProvider()) {
            onPairedStateChanged(false, false)
            return
        }
        if (maintainJob?.isActive == true) return
        maintainJob = scope.launch(Dispatchers.IO) {
            while (isActive && isPairedProvider()) {
                if (!isConnected()) {
                    connectRemoteSession()
                }
                delay(5_000L)
            }
        }
    }

    fun stop() {
        maintainJob?.cancel()
        maintainJob = null
        closePairingSocket()
        closeRemoteSocket()
    }

    /**
     * Step 1 of pairing: connects to local Android TV Remote Service on port 6467 and
     * performs the Polo v2 handshake until Google TV displays its official 6-character PIN dialog.
     */
    suspend fun startPairing(clientName: String = "AuraCast Remote"): AtvPairingResult =
        withContext(Dispatchers.IO) {
            pairingMutex.withLock {
                closePairingSocket()
                try {
                    val sslContext = buildMutualTlsContext()
                    val socket = openTlsSocket(sslContext, PAIRING_PORT, readTimeoutMs = 15_000)
                        ?: return@withContext AtvPairingResult(
                            ok = false,
                            message = "Layanan Android TV Remote Service (port 6467) tidak merespons di TV ini. Pastikan fitur Remote Android TV aktif di Setelan TV."
                        )

                    val input = socket.inputStream
                    val output = socket.outputStream

                    // 1. PairingRequest
                    writeFramed(
                        output,
                        buildOuterMessage(
                            fieldTag = 10,
                            fieldBytes = buildPairingRequest("atvremote", clientName)
                        )
                    )
                    val ack1 = parseOuterMessage(readFramed(input))
                    if (ack1.status != STATUS_OK || !ack1.hasField(11)) {
                        socket.close()
                        return@withContext AtvPairingResult(
                            ok = false,
                            message = "TV menolak permintaan pairing (status ${ack1.status}). Coba ulangi."
                        )
                    }

                    // 2. Options (6-character hexadecimal PIN, client is INPUT role)
                    writeFramed(
                        output,
                        buildOuterMessage(fieldTag = 20, fieldBytes = buildPairingOptions())
                    )
                    val ack2 = parseOuterMessage(readFramed(input))
                    if (ack2.status != STATUS_OK || !ack2.hasField(20)) {
                        socket.close()
                        return@withContext AtvPairingResult(
                            ok = false,
                            message = "Negosiasi opsi pairing gagal (status ${ack2.status})."
                        )
                    }

                    // 3. Configuration -> triggers official 6-char hex PIN dialog on Google TV screen
                    writeFramed(
                        output,
                        buildOuterMessage(fieldTag = 30, fieldBytes = buildPairingConfiguration())
                    )
                    val ack3 = parseOuterMessage(readFramed(input))
                    if (ack3.status != STATUS_OK || !ack3.hasField(31)) {
                        socket.close()
                        return@withContext AtvPairingResult(
                            ok = false,
                            message = "Konfigurasi pairing ditolak TV (status ${ack3.status})."
                        )
                    }

                    val serverCert = socket.session.peerCertificates.firstOrNull() as? X509Certificate
                    if (serverCert == null) {
                        socket.close()
                        return@withContext AtvPairingResult(
                            ok = false,
                            message = "Sertifikat TLS Android TV Remote tidak terbaca."
                        )
                    }

                    // Keep socket open up to 2 minutes waiting for user to type the 6-char PIN
                    socket.soTimeout = 120_000
                    pairingSocket = socket
                    pairingServerCert = serverCert

                    AtvPairingResult(
                        ok = true,
                        message = "Kode pairing 6 karakter sudah muncul di layar TV. Ketik 6 huruf/angka tersebut di HP lalu tekan Konfirmasi."
                    )
                } catch (e: Exception) {
                    closePairingSocket()
                    AtvPairingResult(
                        ok = false,
                        message = "Gagal memulai pairing Remote TV: ${e.message ?: e.javaClass.simpleName}"
                    )
                }
            }
        }

    /**
     * Step 2 of pairing: verifies the 6-hex PIN entered by the user against the SHA-256
     * client+server RSA certificate digest, sends Secret, waits for SecretAck, then connects port 6466.
     */
    suspend fun confirmPairing(rawPin: String): AtvPairingResult = withContext(Dispatchers.IO) {
        pairingMutex.withLock {
            val pin = rawPin.trim().uppercase().replace(" ", "").replace("-", "")
            if (pin.length != 6 || !pin.all { it in '0'..'9' || it in 'A'..'F' }) {
                return@withContext AtvPairingResult(
                    ok = false,
                    message = "Kode harus tepat 6 karakter huruf/angka heksadesimal (0-9, A-F) sesuai layar TV."
                )
            }

            val socket = pairingSocket
            val serverCert = pairingServerCert
            if (socket == null || socket.isClosed || serverCert == null) {
                return@withContext AtvPairingResult(
                    ok = false,
                    message = "Sesi pairing sudah berakhir. Tekan Munculkan Kode di TV sekali lagi."
                )
            }

            try {
                val clientCert = getOrCreateClientCertificate()
                val clientPub = clientCert.publicKey as RSAPublicKey
                val serverPub = serverCert.publicKey as RSAPublicKey

                val pinBytes = hexToBytes(pin)
                val digest = MessageDigest.getInstance("SHA-256").apply {
                    update(bigIntToUnsignedBytes(clientPub.modulus))
                    update(bigIntToUnsignedBytes(clientPub.publicExponent))
                    update(bigIntToUnsignedBytes(serverPub.modulus))
                    update(bigIntToUnsignedBytes(serverPub.publicExponent))
                    update(pinBytes.copyOfRange(1, 3))
                }.digest()

                if (digest[0] != pinBytes[0]) {
                    // Checksum mismatch: do NOT close socket so user can immediately fix typo
                    return@withContext AtvPairingResult(
                        ok = false,
                        message = "Kode $pin tidak cocok dengan layar TV. Periksa kembali 6 karakter pada TV lalu coba lagi."
                    )
                }

                socket.soTimeout = 15_000
                writeFramed(
                    socket.outputStream,
                    buildOuterMessage(fieldTag = 40, fieldBytes = buildPairingSecret(digest))
                )
                val ack = parseOuterMessage(readFramed(socket.inputStream))
                closePairingSocket()

                if (ack.status != STATUS_OK || !ack.hasField(41)) {
                    return@withContext AtvPairingResult(
                        ok = false,
                        message = "TV menolak kode pairing (status ${ack.status}). Minta kode baru dan ulangi."
                    )
                }

                // Immediately connect to port 6466 so hardware D-Pad works right away
                onPairedStateChanged(true, false)
                val connected = connectRemoteSession()
                startMaintainingConnection()

                AtvPairingResult(
                    ok = true,
                    message = if (connected) {
                        "Remote Hardware TV aktif! Tombol Atas, Bawah, Kiri, Kanan, dan OK sekarang bekerja di YouTube, Netflix, dan semua aplikasi."
                    } else {
                        "Pairing berhasil! Menyambungkan layanan remote hardware TV..."
                    }
                )
            } catch (e: Exception) {
                closePairingSocket()
                AtvPairingResult(
                    ok = false,
                    message = "Gagal menyelesaikan pairing TV: ${e.message ?: e.javaClass.simpleName}"
                )
            }
        }
    }

    /**
     * Injects a real hardware KeyEvent via Android TV Remote Protocol v2 (port 6466).
     * Automatically reconnects on demand if the local TLS socket dropped during TV standby.
     */
    suspend fun sendKey(keyCode: Int, direction: Int = DIRECTION_SHORT): Boolean =
        withContext(Dispatchers.IO) {
            if (!isPairedProvider()) return@withContext false

            if (!isConnected()) {
                val ok = connectRemoteSession()
                if (!ok) return@withContext false
            }

            val payload = buildRemoteKeyInjectMessage(keyCode, direction)
            val sent = writeRemoteMessage(payload)
            if (sent) return@withContext true

            // One quick transparent reconnect + retry if socket closed cleanly on idle
            if (connectRemoteSession()) {
                return@withContext writeRemoteMessage(payload)
            }
            false
        }

    suspend fun connectRemoteSession(): Boolean = withContext(Dispatchers.IO) {
        if (!isPairedProvider()) return@withContext false
        connectMutex.withLock {
            if (isConnected()) return@withLock true
            closeRemoteSocket()

            try {
                val sslContext = buildMutualTlsContext()
                val socket = openTlsSocket(sslContext, REMOTE_PORT, readTimeoutMs = 10_000)
                    ?: return@withLock false

                val input = socket.inputStream
                val output = socket.outputStream
                activeFeatures = DEFAULT_FEATURES

                // Handshake loop until server sends RemoteStart (field 40)
                var handshakeDone = false
                val deadline = System.currentTimeMillis() + 8_000L
                while (System.currentTimeMillis() < deadline && !handshakeDone) {
                    val raw = readFramed(input)
                    val fields = parseTopLevelFields(raw)

                    if (fields.containsKey(1)) {
                        // RemoteConfigure: intersect supported features & reply
                        val serverFeatures = parseFirstVarint(fields[1]!!, 1)?.toInt() ?: DEFAULT_FEATURES
                        activeFeatures = DEFAULT_FEATURES and serverFeatures
                        if (activeFeatures == 0) activeFeatures = DEFAULT_FEATURES
                        writeFramed(output, buildRemoteConfigureMessage(activeFeatures))
                    } else if (fields.containsKey(2)) {
                        // RemoteSetActive: reply with active features
                        writeFramed(output, buildRemoteSetActiveMessage(activeFeatures))
                    } else if (fields.containsKey(8)) {
                        // RemotePingRequest: reply immediately
                        val pingVal = parseFirstVarint(fields[8]!!, 1) ?: 0L
                        writeFramed(output, buildRemotePingResponseMessage(pingVal))
                    } else if (fields.containsKey(40)) {
                        // RemoteStart: remote session is live!
                        handshakeDone = true
                    } else if (fields.containsKey(3)) {
                        // RemoteError
                        socket.close()
                        return@withLock false
                    }
                }

                if (!handshakeDone) {
                    socket.close()
                    return@withLock false
                }

                // Switch to steady-state read timeout (server pings every ~5s)
                socket.soTimeout = 25_000
                remoteSocket = socket
                remoteOutput = output
                remoteReady = true
                onPairedStateChanged(true, true)

                startReaderLoop(socket, input)
                true
            } catch (_: Exception) {
                closeRemoteSocket()
                onPairedStateChanged(isPairedProvider(), false)
                false
            }
        }
    }

    private fun startReaderLoop(socket: SSLSocket, input: InputStream) {
        readerJob?.cancel()
        readerJob = scope.launch(Dispatchers.IO) {
            try {
                while (isActive && !socket.isClosed && remoteSocket === socket) {
                    val raw = readFramed(input)
                    val fields = parseTopLevelFields(raw)

                    if (fields.containsKey(8)) {
                        val pingVal = parseFirstVarint(fields[8]!!, 1) ?: 0L
                        writeRemoteMessage(buildRemotePingResponseMessage(pingVal))
                    } else if (fields.containsKey(1)) {
                        val serverFeatures = parseFirstVarint(fields[1]!!, 1)?.toInt() ?: DEFAULT_FEATURES
                        activeFeatures = DEFAULT_FEATURES and serverFeatures
                        if (activeFeatures == 0) activeFeatures = DEFAULT_FEATURES
                        writeRemoteMessage(buildRemoteConfigureMessage(activeFeatures))
                    } else if (fields.containsKey(2)) {
                        writeRemoteMessage(buildRemoteSetActiveMessage(activeFeatures))
                    }
                }
            } catch (_: Exception) {
                // Socket closed or timed out; maintain loop or next sendKey will reconnect
            } finally {
                if (remoteSocket === socket) {
                    closeRemoteSocket()
                    onPairedStateChanged(isPairedProvider(), false)
                }
            }
        }
    }

    private suspend fun writeRemoteMessage(messageBytes: ByteArray): Boolean {
        return writeMutex.withLock {
            val out = remoteOutput ?: return@withLock false
            try {
                writeFramed(out, messageBytes)
                true
            } catch (_: Exception) {
                closeRemoteSocket()
                onPairedStateChanged(isPairedProvider(), false)
                false
            }
        }
    }

    private fun closePairingSocket() {
        val sock = pairingSocket
        pairingSocket = null
        pairingServerCert = null
        if (sock != null) {
            runCatching { sock.close() }
        }
    }

    private fun closeRemoteSocket() {
        remoteReady = false
        remoteOutput = null
        val sock = remoteSocket
        remoteSocket = null
        readerJob?.cancel()
        readerJob = null
        if (sock != null) {
            runCatching { sock.close() }
        }
    }

    private fun openTlsSocket(
        sslContext: SSLContext,
        port: Int,
        readTimeoutMs: Int
    ): SSLSocket? {
        val hosts = buildCandidateHosts()
        for (host in hosts) {
            var rawSocket: Socket? = null
            var sslSocket: SSLSocket? = null
            try {
                rawSocket = Socket()
                rawSocket.connect(InetSocketAddress(host, port), 3_000)
                rawSocket.tcpNoDelay = true
                sslSocket = sslContext.socketFactory.createSocket(
                    rawSocket,
                    host,
                    port,
                    true
                ) as SSLSocket

                // Prefer TLSv1.2 / TLSv1.3 for broad AndroidKeyStore RSA compatibility on Android 10-14 TVs
                val preferred = listOf("TLSv1.2", "TLSv1.3").filter {
                    it in sslSocket.supportedProtocols
                }
                if (preferred.isNotEmpty()) {
                    sslSocket.enabledProtocols = preferred.toTypedArray()
                }
                sslSocket.soTimeout = readTimeoutMs
                sslSocket.startHandshake()
                return sslSocket
            } catch (_: Exception) {
                runCatching { sslSocket?.close() }
                runCatching { rawSocket?.close() }
            }
        }
        return null
    }

    private fun buildCandidateHosts(): List<String> {
        val hosts = mutableListOf("127.0.0.1")
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress
                        if (!ip.isNullOrBlank() && ip !in hosts) {
                            hosts.add(ip)
                        }
                    }
                }
            }
        } catch (_: Exception) {
            // Loopback alone is usually sufficient
        }
        return hosts
    }

    private fun buildMutualTlsContext(): SSLContext {
        ensureClientKeyPairExists()
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val privateKey = keyStore.getKey(KEY_ALIAS, null) as PrivateKey
        val certChain = keyStore.getCertificateChain(KEY_ALIAS)
            .map { it as X509Certificate }
            .toTypedArray()

        val keyManager = object : X509ExtendedKeyManager() {
            override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?): Array<String> =
                arrayOf(KEY_ALIAS)

            override fun chooseClientAlias(
                keyType: Array<out String>?,
                issuers: Array<out Principal>?,
                socket: Socket?
            ): String = KEY_ALIAS

            override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?): Array<String> =
                emptyArray()

            override fun chooseServerAlias(
                keyType: String?,
                issuers: Array<out Principal>?,
                socket: Socket?
            ): String? = null

            override fun getCertificateChain(alias: String?): Array<X509Certificate> = certChain
            override fun getPrivateKey(alias: String?): PrivateKey = privateKey
        }

        // Local Android TV Remote Service uses a self-signed device cert verified via the 6-hex PIN hash
        val trustLocalTv = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }

        return SSLContext.getInstance("TLS").apply {
            init(arrayOf(keyManager), arrayOf<TrustManager>(trustLocalTv), SecureRandom())
        }
    }

    @Synchronized
    private fun ensureClientKeyPairExists() {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (keyStore.containsAlias(KEY_ALIAS)) return

        val now = System.currentTimeMillis()
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_DECRYPT
        )
            .setKeySize(2048)
            .setCertificateSubject(X500Principal("CN=auracast-tv-remote"))
            .setCertificateSerialNumber(BigInteger.valueOf(1000L))
            .setCertificateNotBefore(Date(now - 86_400_000L))
            .setCertificateNotAfter(Date(now + 3650L * 86_400_000L))
            .setDigests(
                KeyProperties.DIGEST_NONE,
                KeyProperties.DIGEST_SHA256,
                KeyProperties.DIGEST_SHA384,
                KeyProperties.DIGEST_SHA512
            )
            .setSignaturePaddings(
                KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,
                KeyProperties.SIGNATURE_PADDING_RSA_PSS
            )
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_PKCS1)
            .build()

        val kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, ANDROID_KEYSTORE)
        kpg.initialize(spec)
        kpg.generateKeyPair()
    }

    private fun getOrCreateClientCertificate(): X509Certificate {
        ensureClientKeyPairExists()
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        return keyStore.getCertificate(KEY_ALIAS) as X509Certificate
    }

    // ---- Varint-delimited Protobuf wire helpers (polo.proto & remotemessage.proto) ----

    private fun writeFramed(out: OutputStream, payload: ByteArray) {
        val frame = ByteArrayOutputStream(payload.size + 5)
        writeVarint(frame, payload.size.toLong())
        frame.write(payload)
        out.write(frame.toByteArray())
        out.flush()
    }

    private fun readFramed(input: InputStream): ByteArray {
        val length = readVarintFromStream(input).toInt()
        if (length < 0 || length > 262_144) {
            throw IOException("Invalid protobuf frame length: $length")
        }
        val buf = ByteArray(length)
        DataInputStream(input).readFully(buf)
        return buf
    }

    private fun readVarintFromStream(input: InputStream): Long {
        var result = 0L
        var shift = 0
        while (shift < 64) {
            val b = input.read()
            if (b == -1) throw EOFException("Stream closed while reading frame length")
            result = result or ((b and 0x7F).toLong() shl shift)
            if ((b and 0x80) == 0) return result
            shift += 7
        }
        throw IOException("Malformed varint")
    }

    private fun writeVarint(out: ByteArrayOutputStream, value: Long) {
        var v = value
        while (true) {
            if ((v and 0x7FL.inv()) == 0L) {
                out.write(v.toInt())
                return
            }
            out.write(((v.toInt() and 0x7F) or 0x80))
            v = v ushr 7
        }
    }

    private fun writeTagVarint(out: ByteArrayOutputStream, fieldNumber: Int, value: Long) {
        writeVarint(out, ((fieldNumber shl 3) or 0).toLong())
        writeVarint(out, value)
    }

    private fun writeTagBytes(out: ByteArrayOutputStream, fieldNumber: Int, bytes: ByteArray) {
        writeVarint(out, ((fieldNumber shl 3) or 2).toLong())
        writeVarint(out, bytes.size.toLong())
        out.write(bytes)
    }

    private fun writeTagString(out: ByteArrayOutputStream, fieldNumber: Int, value: String) {
        writeTagBytes(out, fieldNumber, value.toByteArray(Charsets.UTF_8))
    }

    private fun buildOuterMessage(fieldTag: Int, fieldBytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagVarint(out, 1, 2L) // protocol_version = 2
        writeTagVarint(out, 2, STATUS_OK.toLong()) // status = STATUS_OK (200)
        writeTagBytes(out, fieldTag, fieldBytes)
        return out.toByteArray()
    }

    private fun buildPairingRequest(serviceName: String, clientName: String): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagString(out, 1, serviceName)
        writeTagString(out, 2, clientName)
        return out.toByteArray()
    }

    private fun buildHexEncoding(): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagVarint(out, 1, 3L) // ENCODING_TYPE_HEXADECIMAL = 3
        writeTagVarint(out, 2, 6L) // symbol_length = 6
        return out.toByteArray()
    }

    private fun buildPairingOptions(): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, buildHexEncoding()) // input_encodings
        writeTagVarint(out, 3, 1L) // preferred_role = ROLE_TYPE_INPUT (1)
        return out.toByteArray()
    }

    private fun buildPairingConfiguration(): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, buildHexEncoding()) // encoding
        writeTagVarint(out, 2, 1L) // client_role = ROLE_TYPE_INPUT (1)
        return out.toByteArray()
    }

    private fun buildPairingSecret(hashBytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, hashBytes)
        return out.toByteArray()
    }

    private fun buildRemoteConfigureMessage(features: Int): ByteArray {
        val devInfo = ByteArrayOutputStream()
        writeTagVarint(devInfo, 3, 1L) // unknown1 = 1
        writeTagString(devInfo, 4, "1") // unknown2 = "1"
        writeTagString(devInfo, 5, "atvremote") // package_name
        writeTagString(devInfo, 6, "1.0.0") // app_version

        val cfg = ByteArrayOutputStream()
        writeTagVarint(cfg, 1, features.toLong()) // code1
        writeTagBytes(cfg, 2, devInfo.toByteArray()) // device_info

        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 1, cfg.toByteArray()) // remote_configure
        return msg.toByteArray()
    }

    private fun buildRemoteSetActiveMessage(features: Int): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, features.toLong())
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 2, inner.toByteArray()) // remote_set_active
        return msg.toByteArray()
    }

    private fun buildRemotePingResponseMessage(val1: Long): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, val1)
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 9, inner.toByteArray()) // remote_ping_response
        return msg.toByteArray()
    }

    private fun buildRemoteKeyInjectMessage(keyCode: Int, direction: Int): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, keyCode.toLong()) // key_code
        writeTagVarint(inner, 2, direction.toLong()) // direction = SHORT (3)
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 10, inner.toByteArray()) // remote_key_inject
        return msg.toByteArray()
    }

    private data class ParsedOuter(
        val status: Int,
        val fields: Set<Int>
    ) {
        fun hasField(num: Int): Boolean = num in fields
    }

    private fun parseOuterMessage(raw: ByteArray): ParsedOuter {
        val fieldNumbers = mutableSetOf<Int>()
        var status = 0
        var pos = 0
        while (pos < raw.size) {
            val (tag, nextPos) = decodeVarint(raw, pos)
            pos = nextPos
            val fieldNum = (tag ushr 3).toInt()
            val wireType = (tag and 0x7L).toInt()
            fieldNumbers.add(fieldNum)
            when (wireType) {
                0 -> {
                    val (v, p2) = decodeVarint(raw, pos)
                    if (fieldNum == 2) status = v.toInt()
                    pos = p2
                }
                1 -> pos += 8
                2 -> {
                    val (len, p2) = decodeVarint(raw, pos)
                    pos = p2 + len.toInt()
                }
                5 -> pos += 4
                else -> break
            }
        }
        return ParsedOuter(status = status, fields = fieldNumbers)
    }

    private fun parseTopLevelFields(raw: ByteArray): Map<Int, ByteArray> {
        val map = mutableMapOf<Int, ByteArray>()
        var pos = 0
        while (pos < raw.size) {
            val (tag, nextPos) = decodeVarint(raw, pos)
            pos = nextPos
            val fieldNum = (tag ushr 3).toInt()
            val wireType = (tag and 0x7L).toInt()
            when (wireType) {
                0 -> {
                    val (_, p2) = decodeVarint(raw, pos)
                    pos = p2
                }
                1 -> pos += 8
                2 -> {
                    val (len, p2) = decodeVarint(raw, pos)
                    val end = (p2 + len.toInt()).coerceAtMost(raw.size)
                    map[fieldNum] = raw.copyOfRange(p2, end)
                    pos = end
                }
                5 -> pos += 4
                else -> break
            }
        }
        return map
    }

    private fun parseFirstVarint(raw: ByteArray, targetField: Int): Long? {
        var pos = 0
        while (pos < raw.size) {
            val (tag, nextPos) = decodeVarint(raw, pos)
            pos = nextPos
            val fieldNum = (tag ushr 3).toInt()
            val wireType = (tag and 0x7L).toInt()
            when (wireType) {
                0 -> {
                    val (v, p2) = decodeVarint(raw, pos)
                    if (fieldNum == targetField) return v
                    pos = p2
                }
                1 -> pos += 8
                2 -> {
                    val (len, p2) = decodeVarint(raw, pos)
                    pos = p2 + len.toInt()
                }
                5 -> pos += 4
                else -> break
            }
        }
        return null
    }

    private fun decodeVarint(buf: ByteArray, start: Int): Pair<Long, Int> {
        var result = 0L
        var shift = 0
        var idx = start
        while (idx < buf.size && shift < 64) {
            val b = buf[idx++].toInt() and 0xFF
            result = result or ((b and 0x7F).toLong() shl shift)
            if ((b and 0x80) == 0) return result to idx
            shift += 7
        }
        return result to idx
    }

    private fun bigIntToUnsignedBytes(value: BigInteger): ByteArray {
        val raw = value.toByteArray()
        return if (raw.size > 1 && raw[0] == 0.toByte()) {
            raw.copyOfRange(1, raw.size)
        } else {
            raw
        }
    }

    private fun hexToBytes(hex: String): ByteArray {
        val out = ByteArray(hex.length / 2)
        for (i in out.indices) {
            out[i] = hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
        return out
    }

    companion object {
        private const val PAIRING_PORT = 6467
        private const val REMOTE_PORT = 6466
        private const val STATUS_OK = 200
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "auracast_atv_remote_v2_client"

        // PING (1) | KEY (2) | POWER (32) | VOLUME (64) | APP_LINK (512)
        private const val DEFAULT_FEATURES = 1 or 2 or 32 or 64 or 512

        const val DIRECTION_START_LONG = 1
        const val DIRECTION_END_LONG = 2
        const val DIRECTION_SHORT = 3

        // Android RemoteKeyCode constants (remotemessage.proto)
        const val KEYCODE_HOME = 3
        const val KEYCODE_BACK = 4
        const val KEYCODE_DPAD_UP = 19
        const val KEYCODE_DPAD_DOWN = 20
        const val KEYCODE_DPAD_LEFT = 21
        const val KEYCODE_DPAD_RIGHT = 22
        const val KEYCODE_DPAD_CENTER = 23
        const val KEYCODE_VOLUME_UP = 24
        const val KEYCODE_VOLUME_DOWN = 25
        const val KEYCODE_POWER = 26
        const val KEYCODE_ENTER = 66
        const val KEYCODE_MEDIA_PLAY_PAUSE = 85
        const val KEYCODE_MEDIA_STOP = 86
        const val KEYCODE_MEDIA_NEXT = 87
        const val KEYCODE_MEDIA_PREVIOUS = 88
        const val KEYCODE_MEDIA_REWIND = 89
        const val KEYCODE_MEDIA_FAST_FORWARD = 90
        const val KEYCODE_VOLUME_MUTE = 164
        const val KEYCODE_APP_SWITCH = 187
        const val KEYCODE_SLEEP = 223
    }
}
