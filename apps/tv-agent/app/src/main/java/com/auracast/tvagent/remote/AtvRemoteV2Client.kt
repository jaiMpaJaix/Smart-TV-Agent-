package com.auracast.tvagent.remote

import android.content.Context
import android.content.pm.PackageManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.math.BigInteger
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

data class AtvPairingResult(
    val ok: Boolean,
    val message: String
)

/**
 * Official Android TV Remote Protocol v2 client running locally inside the TV Agent.
 * Uses a self-contained software RSA-2048 X.509v3 PKCS#12 keystore in app private storage
 * (completely avoiding AndroidKeyStore Keymaster HAL bugs on Android 10-12 TV chipsets).
 */
class AtvRemoteV2Client(
    private val context: Context,
    private val scope: CoroutineScope,
    private val isPairedProvider: () -> Boolean,
    private val onPairedStateChanged: (paired: Boolean, connected: Boolean) -> Unit
) {

    private data class SocketAttemptOutcome(
        val socket: SSLSocket?,
        val diagnostics: String
    )

    private val connectMutex = Mutex()
    private val writeMutex = Mutex()
    private val pairingMutex = Mutex()
    private val certLock = Any()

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

    @Volatile
    private var lastWorkingHost: String? = null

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
                    val outcome = openTlsSocket(sslContext, PAIRING_PORT, readTimeoutMs = 15_000)
                    val socket = outcome.socket
                    if (socket == null) {
                        val svcInfo = inspectRemoteServicePackage()
                        val hint = if (outcome.diagnostics.contains("ECONNREFUSED", ignoreCase = true) ||
                            outcome.diagnostics.contains("refused", ignoreCase = true)
                        ) {
                            "Pastikan aplikasi sistem 'Android TV Remote Service' di Google Play Store TV sudah versi terbaru (v5+) lalu restart TV."
                        } else {
                            "Pastikan Wi-Fi TV aktif dan layanan Android TV Remote tidak dinonaktifkan di Setelan TV."
                        }
                        return@withContext AtvPairingResult(
                            ok = false,
                            message = "Gagal tersambung ke layanan Remote TV (port 6467). $hint [$svcInfo | ${outcome.diagnostics}]"
                        )
                    }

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

                    // Keep socket open up to 2 minutes waiting for user to enter the 6-char PIN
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
                        message = "Gagal memulai pairing Remote TV: ${e.javaClass.simpleName}: ${e.message ?: "tidak diketahui"}"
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
                val clientCert = loadOrCreateSoftwareKeyStore().getCertificate(KEY_ALIAS) as X509Certificate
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
                    message = "Gagal menyelesaikan pairing TV: ${e.javaClass.simpleName}: ${e.message ?: "tidak diketahui"}"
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
                val outcome = openTlsSocket(sslContext, REMOTE_PORT, readTimeoutMs = 10_000)
                val socket = outcome.socket ?: return@withLock false

                val input = socket.inputStream
                val output = socket.outputStream
                activeFeatures = DEFAULT_FEATURES

                var handshakeDone = false
                val deadline = System.currentTimeMillis() + 8_000L
                while (System.currentTimeMillis() < deadline && !handshakeDone) {
                    val raw = readFramed(input)
                    val fields = parseTopLevelFields(raw)

                    if (fields.containsKey(1)) {
                        val serverFeatures = parseFirstVarint(fields[1]!!, 1)?.toInt() ?: DEFAULT_FEATURES
                        activeFeatures = DEFAULT_FEATURES and serverFeatures
                        if (activeFeatures == 0) activeFeatures = DEFAULT_FEATURES
                        writeFramed(output, buildRemoteConfigureMessage(activeFeatures))
                    } else if (fields.containsKey(2)) {
                        writeFramed(output, buildRemoteSetActiveMessage(activeFeatures))
                    } else if (fields.containsKey(8)) {
                        val pingVal = parseFirstVarint(fields[8]!!, 1) ?: 0L
                        writeFramed(output, buildRemotePingResponseMessage(pingVal))
                    } else if (fields.containsKey(40)) {
                        handshakeDone = true
                    } else if (fields.containsKey(3)) {
                        socket.close()
                        return@withLock false
                    }
                }

                if (!handshakeDone) {
                    socket.close()
                    return@withLock false
                }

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
    ): SocketAttemptOutcome {
        val hosts = buildCandidateHosts()
        val errors = mutableListOf<String>()

        for (host in hosts) {
            val attempt = tryOpenSingleTlsSocket(sslContext, host, port, readTimeoutMs)
            if (attempt.socket != null) {
                lastWorkingHost = host
                return attempt
            }
            errors.add("$host:$port->${attempt.diagnostics}")
        }

        // If direct port 6467 failed on all local interfaces, probe mDNS for _androidtvremote2._tcp.
        if (port == PAIRING_PORT) {
            val discovered = discoverLocalNsdEndpoint()
            if (discovered != null) {
                val (nsdHost, nsdRemotePort) = discovered
                val nsdPairPort = if (nsdRemotePort == REMOTE_PORT) PAIRING_PORT else nsdRemotePort + 1
                val attempt = tryOpenSingleTlsSocket(sslContext, nsdHost, nsdPairPort, readTimeoutMs)
                if (attempt.socket != null) {
                    lastWorkingHost = nsdHost
                    return attempt
                }
                errors.add("mDNS($nsdHost:$nsdPairPort)->${attempt.diagnostics}")
            }
        }

        return SocketAttemptOutcome(
            socket = null,
            diagnostics = errors.take(3).joinToString("; ")
        )
    }

    private fun tryOpenSingleTlsSocket(
        sslContext: SSLContext,
        host: String,
        port: Int,
        readTimeoutMs: Int
    ): SocketAttemptOutcome {
        var rawSocket: Socket? = null
        var sslSocket: SSLSocket? = null
        return try {
            rawSocket = Socket()
            rawSocket.connect(InetSocketAddress(host, port), 2_500)
            rawSocket.tcpNoDelay = true
            sslSocket = sslContext.socketFactory.createSocket(
                rawSocket,
                host,
                port,
                true
            ) as SSLSocket

            val supported = sslSocket.supportedProtocols
            val preferred = listOf("TLSv1.2", "TLSv1.3").filter { it in supported }
            if (preferred.isNotEmpty()) {
                sslSocket.enabledProtocols = preferred.toTypedArray()
            }
            sslSocket.soTimeout = readTimeoutMs
            sslSocket.startHandshake()
            SocketAttemptOutcome(sslSocket, "OK")
        } catch (e: Exception) {
            runCatching { sslSocket?.close() }
            runCatching { rawSocket?.close() }
            val reason = "${e.javaClass.simpleName}(${e.message?.take(60) ?: ""})"
            SocketAttemptOutcome(null, reason)
        }
    }

    private fun buildCandidateHosts(): List<String> {
        val hosts = mutableListOf<String>()
        lastWorkingHost?.let { hosts.add(it) }
        if ("127.0.0.1" !in hosts) hosts.add("127.0.0.1")
        if ("::1" !in hosts) hosts.add("::1")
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
                    } else if (addr is Inet6Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                        val ip = addr.hostAddress?.substringBefore('%')
                        if (!ip.isNullOrBlank() && ip !in hosts) {
                            hosts.add(ip)
                        }
                    }
                }
            }
        } catch (_: Exception) {
            // Loopback addresses are already included
        }
        return hosts
    }

    @Suppress("DEPRECATION")
    private fun discoverLocalNsdEndpoint(): Pair<String, Int>? {
        val nsd = context.applicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
            ?: return null
        val latch = CountDownLatch(1)
        var found: Pair<String, Int>? = null
        val localIps = buildCandidateHosts().toSet()

        val discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(serviceType: String?, errorCode: Int) {
                latch.countDown()
            }

            override fun onStopDiscoveryFailed(serviceType: String?, errorCode: Int) = Unit
            override fun onDiscoveryStarted(serviceType: String?) = Unit
            override fun onDiscoveryStopped(serviceType: String?) = Unit
            override fun onServiceLost(serviceInfo: NsdServiceInfo?) = Unit

            override fun onServiceFound(serviceInfo: NsdServiceInfo?) {
                val info = serviceInfo ?: return
                try {
                    nsd.resolveService(info, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(si: NsdServiceInfo?, errorCode: Int) = Unit
                        override fun onServiceResolved(si: NsdServiceInfo?) {
                            val host = si?.host?.hostAddress ?: return
                            val port = si.port
                            if (host in localIps && port > 0) {
                                found = host to port
                                latch.countDown()
                            }
                        }
                    })
                } catch (_: Exception) {
                    // Ignore resolve errors
                }
            }
        }

        return try {
            nsd.discoverServices("_androidtvremote2._tcp.", NsdManager.PROTOCOL_DNS_SD, discoveryListener)
            latch.await(1_800L, TimeUnit.MILLISECONDS)
            found
        } catch (_: Exception) {
            null
        } finally {
            runCatching { nsd.stopServiceDiscovery(discoveryListener) }
        }
    }

    private fun inspectRemoteServicePackage(): String {
        return try {
            val info = context.packageManager.getPackageInfo(
                "com.google.android.tv.remote.service",
                PackageManager.GET_META_DATA
            )
            "RemoteService v${info.versionName ?: "?"}"
        } catch (_: Exception) {
            "RemoteService tidak terdeteksi"
        }
    }

    // ---- Pure-software RSA-2048 X.509v3 PKCS#12 client keystore (zero AndroidKeyStore HAL bugs) ----

    private fun buildMutualTlsContext(): SSLContext {
        val keyStore = loadOrCreateSoftwareKeyStore()
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply {
            init(keyStore, P12_PASSWORD)
        }

        val trustLocalTv = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }

        return SSLContext.getInstance("TLS").apply {
            init(kmf.keyManagers, arrayOf<TrustManager>(trustLocalTv), SecureRandom())
        }
    }

    private fun loadOrCreateSoftwareKeyStore(): KeyStore {
        synchronized(certLock) {
            val file = File(context.applicationContext.filesDir, P12_FILE_NAME)
            if (file.exists()) {
                try {
                    val ks = KeyStore.getInstance("PKCS12")
                    FileInputStream(file).use { ks.load(it, P12_PASSWORD) }
                    if (ks.containsAlias(KEY_ALIAS) && ks.getCertificate(KEY_ALIAS) is X509Certificate) {
                        return ks
                    }
                } catch (_: Exception) {
                    runCatching { file.delete() }
                }
            }

            val kpg = KeyPairGenerator.getInstance("RSA").apply {
                initialize(2048, SecureRandom())
            }
            val keyPair = kpg.generateKeyPair()
            val cert = generateSelfSignedX509Cert(keyPair.public.encoded, keyPair.private)

            val ks = KeyStore.getInstance("PKCS12").apply {
                load(null, P12_PASSWORD)
                setKeyEntry(KEY_ALIAS, keyPair.private, P12_PASSWORD, arrayOf(cert))
            }
            FileOutputStream(file).use { ks.store(it, P12_PASSWORD) }
            return ks
        }
    }

    private fun generateSelfSignedX509Cert(
        subjectPublicKeyInfoDer: ByteArray,
        privateKey: java.security.PrivateKey
    ): X509Certificate {
        // OIDs: sha256WithRSAEncryption (1.2.840.113549.1.1.11), CN (2.5.4.3), BasicConstraints (2.5.29.19)
        val oidSha256Rsa = byteArrayOf(0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x01, 0x0B)
        val oidCn = byteArrayOf(0x55, 0x04, 0x03)
        val oidBasicConstraints = byteArrayOf(0x55, 0x1D, 0x13)

        val algId = derTlv(0x30, derOid(oidSha256Rsa) + byteArrayOf(0x05, 0x00))
        val cnAva = derTlv(0x30, derOid(oidCn) + derTlv(0x0C, "auracast-tv-remote".toByteArray(Charsets.UTF_8)))
        val name = derTlv(0x30, derTlv(0x31, cnAva))
        val validity = derTlv(
            0x30,
            derTlv(0x17, "250101000000Z".toByteArray(Charsets.US_ASCII)) +
                derTlv(0x17, "380101000000Z".toByteArray(Charsets.US_ASCII))
        )
        val bcValue = derTlv(0x04, derTlv(0x30, derTlv(0x01, byteArrayOf(0xFF.toByte()))))
        val bcExt = derTlv(0x30, derOid(oidBasicConstraints) + derTlv(0x01, byteArrayOf(0xFF.toByte())) + bcValue)
        val extensions = derTlv(0xA3, derTlv(0x30, bcExt))

        val serial = BigInteger(62, SecureRandom()).abs().add(BigInteger.ONE)
        val tbs = derTlv(
            0x30,
            derTlv(0xA0, derInteger(BigInteger.valueOf(2L))) +
                derInteger(serial) +
                algId +
                name +
                validity +
                name +
                subjectPublicKeyInfoDer +
                extensions
        )

        val signatureBytes = Signature.getInstance("SHA256withRSA").apply {
            initSign(privateKey)
            update(tbs)
        }.sign()

        val certDer = derTlv(0x30, tbs + algId + derBitString(signatureBytes))
        val factory = CertificateFactory.getInstance("X.509")
        return factory.generateCertificate(ByteArrayInputStream(certDer)) as X509Certificate
    }

    private fun derLength(len: Int): ByteArray {
        if (len < 0x80) return byteArrayOf(len.toByte())
        val bytes = BigInteger.valueOf(len.toLong()).toByteArray().let {
            if (it.size > 1 && it[0] == 0.toByte()) it.copyOfRange(1, it.size) else it
        }
        return byteArrayOf((0x80 or bytes.size).toByte()) + bytes
    }

    private fun derTlv(tag: Int, content: ByteArray): ByteArray {
        return byteArrayOf(tag.toByte()) + derLength(content.size) + content
    }

    private fun derOid(oidBytes: ByteArray): ByteArray = derTlv(0x06, oidBytes)

    private fun derInteger(value: BigInteger): ByteArray = derTlv(0x02, value.toByteArray())

    private fun derBitString(bytes: ByteArray): ByteArray = derTlv(0x03, byteArrayOf(0x00) + bytes)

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
        writeTagVarint(out, 1, 2L)
        writeTagVarint(out, 2, STATUS_OK.toLong())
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
        writeTagVarint(out, 1, 3L)
        writeTagVarint(out, 2, 6L)
        return out.toByteArray()
    }

    private fun buildPairingOptions(): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, buildHexEncoding())
        writeTagVarint(out, 3, 1L)
        return out.toByteArray()
    }

    private fun buildPairingConfiguration(): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, buildHexEncoding())
        writeTagVarint(out, 2, 1L)
        return out.toByteArray()
    }

    private fun buildPairingSecret(hashBytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        writeTagBytes(out, 1, hashBytes)
        return out.toByteArray()
    }

    private fun buildRemoteConfigureMessage(features: Int): ByteArray {
        val devInfo = ByteArrayOutputStream()
        writeTagVarint(devInfo, 3, 1L)
        writeTagString(devInfo, 4, "1")
        writeTagString(devInfo, 5, "atvremote")
        writeTagString(devInfo, 6, "1.0.0")

        val cfg = ByteArrayOutputStream()
        writeTagVarint(cfg, 1, features.toLong())
        writeTagBytes(cfg, 2, devInfo.toByteArray())

        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 1, cfg.toByteArray())
        return msg.toByteArray()
    }

    private fun buildRemoteSetActiveMessage(features: Int): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, features.toLong())
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 2, inner.toByteArray())
        return msg.toByteArray()
    }

    private fun buildRemotePingResponseMessage(val1: Long): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, val1)
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 9, inner.toByteArray())
        return msg.toByteArray()
    }

    private fun buildRemoteKeyInjectMessage(keyCode: Int, direction: Int): ByteArray {
        val inner = ByteArrayOutputStream()
        writeTagVarint(inner, 1, keyCode.toLong())
        writeTagVarint(inner, 2, direction.toLong())
        val msg = ByteArrayOutputStream()
        writeTagBytes(msg, 10, inner.toByteArray())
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
        private const val P12_FILE_NAME = "auracast_atv_remote_v2.p12"
        private const val KEY_ALIAS = "auracast_atv_remote"
        private val P12_PASSWORD = charArrayOf('a', 'u', 'r', 'a', '2', '0', '2', '6')

        // PING (1) | KEY (2) | POWER (32) | VOLUME (64) | APP_LINK (512)
        private const val DEFAULT_FEATURES = 1 or 2 or 32 or 64 or 512

        const val DIRECTION_START_LONG = 1
        const val DIRECTION_END_LONG = 2
        const val DIRECTION_SHORT = 3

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
