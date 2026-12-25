package com.pao.v2raynet.core

import android.content.Context
import android.os.Build
import android.system.Os
import com.google.gson.JsonObject
import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.jcraft.jsch.SocketFactory
import com.pao.v2raynet.data.ServerNode
import com.pao.v2raynet.data.ServerRepository
import com.pao.v2raynet.data.VpnProtocol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import libv2ray.CoreCallbackHandler
import libv2ray.CoreController
import libv2ray.Libv2ray
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Properties
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Performs REAL end-to-end protocol latency checks across all 6 supported VPN protocols
 * without ever raw-pinging carrier bug hosts or SNIs:
 *
 * - VLESS, VMess, Shadowsocks: Spawns an isolated temporary Xray/Libv2ray CoreController on a
 *   free localhost SOCKS5 port and sends a real HTTP 204 GET to http://www.gstatic.com/generate_24.
 * - SSH: Performs a real JSch SSH authentication/handshake via [PayloadSocketFactory] and verifies
 *   a real HTTP 204 GET to http://www.gstatic.com/generate_24 through ChannelDirectTCPIP.
 * - SlowDNS: Starts a temporary `libdnstt.so` process on a free local port and performs a real
 *   JSch SSH + HTTP 204 check (when SSH credentials are set) or direct SOCKS5 HTTP 204 check.
 * - ZiVPN UDP: Starts a temporary `libhysteria.so` UDP client on a free local SOCKS5 port and
 *   verifies real HTTP 204 proxy connectivity to http://www.gstatic.com/generate_24.
 *
 * Returns real round-trip latency in ms (> 0) ONLY when the server genuinely passes authentication
 * and returns HTTP 204 (or 200) with > 0 raw response bytes within the strict 5-second timeout.
 * Returns 0 on any timeout, error, expired config, wrong credentials, or missing binary.
 */
object RealLatencyTester {

    const val TIMEOUT_MS = 5000L
    private const val TEST_HOST = "www.gstatic.com"
    private const val TEST_PORT = 80
    private const val TEST_PATH = "/generate_24"
    private const val LOCALHOST = "127.0.0.1"

    // Serialize temporary Libv2ray CoreController instances to prevent Go runtime collisions.
    private val xrayMutex = Mutex()
    private val watchdogExecutor = Executors.newCachedThreadPool { r ->
        Thread(r, "latency-watchdog").apply { isDaemon = true }
    }

    suspend fun measureRealLatencyMs(context: Context, node: ServerNode): Int =
        withContext(Dispatchers.IO) {
            val expiry = node.expiresAt?.trim()?.takeIf { it.isNotBlank() }
            if (expiry != null && ServerRepository.isDateExpired(expiry)) {
                return@withContext 0
            }
            if (node.host.isBlank() && node.nameserver.isNullOrBlank()) {
                return@withContext 0
            }

            when (node.protocol) {
                VpnProtocol.VLESS,
                VpnProtocol.VMESS,
                VpnProtocol.SHADOWSOCKS -> measureXrayHttp204(context, node)
                VpnProtocol.SSH -> measureSshHttp204(node)
                VpnProtocol.SLOWDNS -> measureSlowDnsHttp204(context, node)
                VpnProtocol.ZIVPN -> measureZiVpnHttp204(context, node)
            }
        }

    private suspend fun measureXrayHttp204(context: Context, node: ServerNode): Int {
        // Reject configs missing mandatory credentials immediately.
        when (node.protocol) {
            VpnProtocol.VLESS, VpnProtocol.VMESS -> {
                if (node.uuid.isNullOrBlank()) return 0
            }
            VpnProtocol.SHADOWSOCKS -> {
                if (node.password.isNullOrBlank()) return 0
            }
            else -> return 0
        }

        return xrayMutex.withLock {
            val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
            var controller: CoreController? = null
            try {
                try {
                    Os.setenv("XRAY_VLESS_ALLOW_INSECURE", "true", true)
                    Os.setenv("xray.vless.allowInsecure", "true", true)
                } catch (_: Throwable) {
                }
                context.filesDir.mkdirs()
                Libv2ray.initCoreEnv(context.filesDir.absolutePath, "")

                val freePort = findFreeLocalPort() ?: return@withLock 0
                val configJson = ConfigGenerator.generateXrayConfig(
                    node = node,
                    bypassLan = true,
                    muxEnabled = false,
                    socksPort = freePort,
                    enableStats = false,
                    logLevel = "error"
                )

                val core = Libv2ray.newCoreController(object : CoreCallbackHandler {
                    override fun startup(): Long = 0L
                    override fun shutdown(): Long = 0L
                    override fun onEmitStatus(code: Long, message: String?): Long = 0L
                })
                controller = core
                core.startLoop(configJson, 0)

                val listenBudgetMs = remainingMs(deadlineMs).coerceAtMost(2000)
                if (!waitForLocalPort(LOCALHOST, freePort, listenBudgetMs)) {
                    return@withLock 0
                }

                val httpTimeoutMs = remainingMs(deadlineMs)
                if (httpTimeoutMs < 400) return@withLock 0
                performSocks5Http204(LOCALHOST, freePort, httpTimeoutMs)
            } catch (_: Throwable) {
                0
            } finally {
                try {
                    controller?.stopLoop()
                } catch (_: Throwable) {
                }
            }
        }
    }

    private fun measureSshHttp204(node: ServerNode): Int {
        val sshHost = node.host.trim()
        val sshPort = node.port.coerceIn(1, 65535)
        val user = node.username?.trim().orEmpty()
        val pass = node.password.orEmpty()
        if (sshHost.isBlank() || user.isBlank()) return 0

        val useTls = node.security.equals("tls", ignoreCase = true) ||
            node.transport.equals("ssl", ignoreCase = true)

        val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
        var session: Session? = null
        var channel: ChannelDirectTCPIP? = null
        val watchdogFuture = watchdogExecutor.scheduleStop({
            try { channel?.disconnect() } catch (_: Throwable) {}
            try { session?.disconnect() } catch (_: Throwable) {}
        }, TIMEOUT_MS)

        return try {
            val connectTimeout = remainingMs(deadlineMs).coerceIn(500, TIMEOUT_MS.toInt())
            val socketFactory = PayloadSocketFactory(
                vpnService = null,
                sshHost = sshHost,
                sshPort = sshPort,
                proxyHost = node.proxyHost,
                proxyPort = node.proxyPort,
                rawPayload = node.payload,
                sniHost = node.sni,
                useTls = useTls,
                handshakeTimeoutMs = connectTimeout,
                verboseLogging = false
            )

            val jsch = JSch()
            val jschSession = jsch.getSession(user, sshHost, sshPort).apply {
                setPassword(pass)
                setSocketFactory(socketFactory)
                setConfig(Properties().apply {
                    put("StrictHostKeyChecking", "no")
                    put("PreferredAuthentications", "password,keyboard-interactive")
                    put("Compression", "no")
                })
                timeout = connectTimeout
            }
            session = jschSession

            jschSession.connect(connectTimeout)
            if (!jschSession.isConnected) return 0

            val httpBudget = remainingMs(deadlineMs)
            if (httpBudget < 400) return 0

            val direct = jschSession.openChannel("direct-tcpip") as ChannelDirectTCPIP
            channel = direct
            direct.setHost(TEST_HOST)
            direct.setPort(TEST_PORT)
            direct.connect(httpBudget)

            performRawHttp204(direct.outputStream, direct.inputStream)
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
            try { channel?.disconnect() } catch (_: Throwable) {}
            try { session?.disconnect() } catch (_: Throwable) {}
        }
    }

    private fun measureSlowDnsHttp204(context: Context, node: ServerNode): Int {
        val rawDns = node.dnsResolver?.trim()?.takeIf { it.isNotBlank() }
            ?: node.proxyHost?.trim()?.takeIf { it.isNotBlank() }
            ?: return 0
        val nsDomain = node.nameserver?.trim()?.takeIf { it.isNotBlank() }
            ?: node.host.trim().takeIf { it.isNotBlank() }
            ?: return 0
        val pubKey = node.publicKey?.trim()?.takeIf { it.isNotBlank() }
            ?: return 0

        val binaryFile = File(context.applicationInfo.nativeLibraryDir, SlowDnsTunnelManager.DNSTT_BINARY_NAME)
        if (!binaryFile.exists()) return 0
        if (!binaryFile.canExecute()) {
            try { binaryFile.setExecutable(true, false) } catch (_: Throwable) {}
        }

        val mode = SlowDnsTunnelManager.normalizeDnsMode(node.dnsMode, rawDns)
        val (flag, targetArg) = SlowDnsTunnelManager.buildDnsFlagAndTarget(mode, rawDns)
        val dnsttPort = findFreeLocalPort() ?: return 0

        val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
        var process: Process? = null
        var drainThread: Thread? = null
        var sshSession: Session? = null
        var channel: ChannelDirectTCPIP? = null
        val watchdogFuture = watchdogExecutor.scheduleStop({
            try { channel?.disconnect() } catch (_: Throwable) {}
            try { sshSession?.disconnect() } catch (_: Throwable) {}
            destroyProcess(process)
        }, TIMEOUT_MS)

        return try {
            val cmd = listOf(
                binaryFile.absolutePath,
                flag,
                targetArg,
                "-pubkey",
                pubKey,
                nsDomain,
                "$LOCALHOST:$dnsttPort"
            )
            val proc = ProcessBuilder(cmd).redirectErrorStream(true).start()
            process = proc
            drainThread = drainProcessOutput(proc)

            val listenBudget = remainingMs(deadlineMs).coerceAtMost(2500)
            if (!waitForLocalPort(LOCALHOST, dnsttPort, listenBudget, proc)) {
                return 0
            }

            val sshUser = node.username?.trim().orEmpty()
            val sshPass = node.password.orEmpty()
            val stepBudget = remainingMs(deadlineMs)
            if (stepBudget < 400) return 0

            if (sshUser.isNotBlank()) {
                val jsch = JSch()
                val session = jsch.getSession(sshUser, LOCALHOST, dnsttPort).apply {
                    setPassword(sshPass)
                    setSocketFactory(object : SocketFactory {
                        override fun createSocket(host: String, port: Int): Socket {
                            return Socket().apply {
                                tcpNoDelay = true
                                soTimeout = stepBudget
                                connect(InetSocketAddress(LOCALHOST, dnsttPort), stepBudget)
                            }
                        }
                        override fun getInputStream(socket: Socket): InputStream = socket.getInputStream()
                        override fun getOutputStream(socket: Socket): OutputStream = socket.getOutputStream()
                    })
                    setConfig(Properties().apply {
                        put("StrictHostKeyChecking", "no")
                        put("PreferredAuthentications", "password,keyboard-interactive")
                        put("Compression", "no")
                    })
                    timeout = stepBudget
                }
                sshSession = session
                session.connect(stepBudget)
                if (!session.isConnected) return 0

                val httpBudget = remainingMs(deadlineMs)
                if (httpBudget < 300) return 0

                val direct = session.openChannel("direct-tcpip") as ChannelDirectTCPIP
                channel = direct
                direct.setHost(TEST_HOST)
                direct.setPort(TEST_PORT)
                direct.connect(httpBudget)

                performRawHttp204(direct.outputStream, direct.inputStream)
            } else {
                performSocks5Http204(LOCALHOST, dnsttPort, stepBudget)
            }
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
            try { channel?.disconnect() } catch (_: Throwable) {}
            try { sshSession?.disconnect() } catch (_: Throwable) {}
            destroyProcess(process)
            try { drainThread?.interrupt() } catch (_: Throwable) {}
        }
    }

    private fun measureZiVpnHttp204(context: Context, node: ServerNode): Int {
        val cleanHost = node.host.trim()
        val password = node.password?.trim().orEmpty()
        if (cleanHost.isBlank() || password.isBlank()) return 0

        val binaryFile = File(context.applicationInfo.nativeLibraryDir, ZiVpnTunnelManager.HYSTERIA_BINARY_NAME)
        if (!binaryFile.exists()) return 0
        if (!binaryFile.canExecute()) {
            try { binaryFile.setExecutable(true, false) } catch (_: Throwable) {}
        }

        val portSpec = ZiVpnTunnelManager.normalizePortSpec(
            node.portRange?.takeIf { it.isNotBlank() } ?: node.port.toString()
        ).second
        val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() } ?: ZiVpnTunnelManager.DEFAULT_OBFS
        val freePort = findFreeLocalPort() ?: return 0

        val formattedServer = if (cleanHost.contains(':') && !cleanHost.startsWith("[")) {
            "[$cleanHost]:$portSpec"
        } else {
            "$cleanHost:$portSpec"
        }

        val configJson = JsonObject().apply {
            addProperty("server", formattedServer)
            addProperty("obfs", obfs)
            addProperty("auth_str", password)
            addProperty("insecure", true)
            addProperty("up_mbps", ZiVpnTunnelManager.DEFAULT_UP_MBPS)
            addProperty("down_mbps", ZiVpnTunnelManager.DEFAULT_DOWN_MBPS)
            add("socks5", JsonObject().apply {
                addProperty("listen", "$LOCALHOST:$freePort")
            })
        }

        context.cacheDir.mkdirs()
        val tempConfig = File(context.cacheDir, "zivpn_ping_${UUID.randomUUID()}.json")
        val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
        var process: Process? = null
        var drainThread: Thread? = null
        val watchdogFuture = watchdogExecutor.scheduleStop({
            destroyProcess(process)
        }, TIMEOUT_MS)

        return try {
            tempConfig.writeText(configJson.toString(), Charsets.UTF_8)
            val proc = ProcessBuilder(
                listOf(binaryFile.absolutePath, "client", "-c", tempConfig.absolutePath)
            ).redirectErrorStream(true).start()
            process = proc
            drainThread = drainProcessOutput(proc)

            val listenBudget = remainingMs(deadlineMs).coerceAtMost(2500)
            if (!waitForLocalPort(LOCALHOST, freePort, listenBudget, proc)) {
                return 0
            }

            val httpBudget = remainingMs(deadlineMs)
            if (httpBudget < 400) return 0
            performSocks5Http204(LOCALHOST, freePort, httpBudget)
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
            destroyProcess(process)
            try { drainThread?.interrupt() } catch (_: Throwable) {}
            try { tempConfig.delete() } catch (_: Throwable) {}
        }
    }

    /**
     * Connects via RFC 1928 SOCKS5 (using remote hostname resolution ATYP=0x03) and sends
     * GET /generate_24 HTTP/1.1 to http://www.gstatic.com/generate_24.
     * Returns measured RTT in ms ONLY if HTTP 204 or 200 is returned with > 0 raw bytes.
     */
    private fun performSocks5Http204(socksHost: String, socksPort: Int, timeoutMs: Int): Int {
        val deadlineMs = System.currentTimeMillis() + timeoutMs.coerceIn(400, TIMEOUT_MS.toInt())
        return try {
            Socket().use { sock ->
                val connectMs = remainingMs(deadlineMs).coerceIn(300, 2500)
                sock.soTimeout = remainingMs(deadlineMs).coerceIn(300, TIMEOUT_MS.toInt())
                sock.connect(InetSocketAddress(socksHost, socksPort), connectMs)

                val out = sock.getOutputStream()
                val inp = sock.getInputStream()

                // SOCKS5 greeting (no-auth)
                out.write(byteArrayOf(0x05, 0x01, 0x00))
                out.flush()
                val greeting = ByteArray(2)
                readFully(inp, greeting)
                if (greeting[0].toInt() != 0x05 || greeting[1].toInt() != 0x00) return 0

                // SOCKS5 CONNECT to www.gstatic.com:80 via ATYP=0x03 (remote DNS)
                val hostBytes = TEST_HOST.toByteArray(Charsets.US_ASCII)
                val req = ByteArray(4 + 1 + hostBytes.size + 2)
                req[0] = 0x05
                req[1] = 0x01
                req[2] = 0x00
                req[3] = 0x03
                req[4] = hostBytes.size.toByte()
                System.arraycopy(hostBytes, 0, req, 5, hostBytes.size)
                req[5 + hostBytes.size] = ((TEST_PORT shr 8) and 0xFF).toByte()
                req[6 + hostBytes.size] = (TEST_PORT and 0xFF).toByte()
                out.write(req)
                out.flush()

                val replyHead = ByteArray(4)
                readFully(inp, replyHead)
                if (replyHead[0].toInt() != 0x05 || replyHead[1].toInt() != 0x00) return 0

                val skipLen = when (replyHead[3].toInt() and 0xFF) {
                    0x01 -> 4
                    0x04 -> 16
                    0x03 -> {
                        val len = inp.read()
                        if (len < 0) return 0
                        len
                    }
                    else -> 0
                }
                if (skipLen > 0) readFully(inp, ByteArray(skipLen))
                readFully(inp, ByteArray(2))

                val readBudget = remainingMs(deadlineMs)
                if (readBudget < 200) return 0
                sock.soTimeout = readBudget

                performRawHttp204(out, inp)
            }
        } catch (_: Throwable) {
            0
        }
    }

    private fun performRawHttp204(out: OutputStream, inp: InputStream): Int {
        val httpReq = "GET $TEST_PATH HTTP/1.1\r\n" +
            "Host: $TEST_HOST\r\n" +
            "User-Agent: PAO-V2Ray/1.0\r\n" +
            "Connection: close\r\n\r\n"
        val startNs = System.nanoTime()
        out.write(httpReq.toByteArray(Charsets.US_ASCII))
        out.flush()

        val buffer = ByteArray(1024)
        var totalBytes = 0
        val headerBuilder = StringBuilder()
        while (totalBytes < 4096) {
            val read = inp.read(buffer)
            if (read <= 0) break
            totalBytes += read
            if (headerBuilder.length < 512) {
                headerBuilder.append(String(buffer, 0, read, Charsets.ISO_8859_1))
            }
            if (headerBuilder.contains("\r\n\r\n") || headerBuilder.contains("\n\n")) {
                break
            }
        }

        val elapsedMs = ((System.nanoTime() - startNs) / 1_000_000L).toInt().coerceAtLeast(1)
        if (totalBytes <= 0) return 0

        val statusLine = headerBuilder.toString().lineSequence().firstOrNull().orEmpty()
        val statusCode = Regex("^HTTP/\\d\\.\\d\\s+(\\d{3})")
            .find(statusLine)
            ?.groupValues
            ?.getOrNull(1)
            ?.toIntOrNull() ?: 0

        return if (statusCode == 204 || statusCode == 200) elapsedMs else 0
    }

    private fun readFully(inp: InputStream, dest: ByteArray) {
        var offset = 0
        while (offset < dest.size) {
            val n = inp.read(dest, offset, dest.size - offset)
            if (n < 0) throw EOFException("Unexpected EOF")
            offset += n
        }
    }

    private fun findFreeLocalPort(): Int? = try {
        ServerSocket(0).use { it.localPort }
    } catch (_: Throwable) {
        null
    }

    private fun waitForLocalPort(
        host: String,
        port: Int,
        timeoutMs: Int,
        process: Process? = null
    ): Boolean {
        val deadlineMs = System.currentTimeMillis() + timeoutMs.coerceAtLeast(200)
        while (System.currentTimeMillis() < deadlineMs) {
            if (process != null && !process.isAlive) return false
            val ready = try {
                Socket().use { probe ->
                    probe.connect(InetSocketAddress(host, port), 150)
                }
                true
            } catch (_: Throwable) {
                false
            }
            if (ready) return true
            try {
                Thread.sleep(90L)
            } catch (_: InterruptedException) {
                return false
            }
        }
        return false
    }

    private fun remainingMs(deadlineMs: Long): Int =
        (deadlineMs - System.currentTimeMillis()).toInt().coerceAtLeast(0)

    private fun drainProcessOutput(process: Process): Thread =
        Thread({
            try {
                process.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                    while (reader.readLine() != null) {
                        // Drain silently so process stdout/stderr buffer never fills up
                    }
                }
            } catch (_: Throwable) {
            }
        }, "ping-proc-drain").apply {
            isDaemon = true
            start()
        }

    private fun destroyProcess(process: Process?) {
        if (process == null) return
        try {
            process.destroy()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && process.isAlive) {
                process.destroyForcibly()
            }
        } catch (_: Throwable) {
        }
    }

    private fun java.util.concurrent.ExecutorService.scheduleStop(
        action: () -> Unit,
        delayMs: Long
    ): java.util.concurrent.Future<*> = submit {
        try {
            Thread.sleep(delayMs)
            action()
        } catch (_: InterruptedException) {
            // Cancelled normally before timeout
        }
    }
}
