package com.pao.v2raynet.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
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
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Properties
import java.util.UUID
import java.util.concurrent.Executors
import javax.net.ssl.SSLSocketFactory

/**
 * Shared real connectivity & latency verification engine used by BOTH [com.pao.v2raynet.service.PaoVpnService]
 * (for the active tunnel's bottom LATENCY card) and "Ping All" across all 6 protocols:
 *
 * - Single HTTP 204 probe implementation: `http://cp.cloudflare.com/generate_204` with fallback
 *   to `https://www.gstatic.com/generate_204` (TLS) — returning real RTT in ms ONLY when HTTP 204
 *   or 200 is returned with > 0 raw response bytes.
 * - For the currently CONNECTED active server: reuses the live local SOCKS5 proxy (127.0.0.1:10808)
 *   directly instead of spinning up a duplicate tunnel core.
 * - For other servers while VPN is active: decrypts any locked config payload via [ServerRepository],
 *   resolves the underlying non-VPN physical [Network] via [ConnectivityManager] to bypass `tun0`,
 *   and tests each protocol using its real engine with the exact same env setup & HTTP 204 verifier.
 */
object RealLatencyTester {

    const val TIMEOUT_MS = 6500L
    private const val LOCALHOST = "127.0.0.1"

    private val PROBE_TARGETS = listOf(
        Triple("cp.cloudflare.com", 80, false),
        Triple("www.gstatic.com", 443, true)
    )

    // Serialize temporary Libv2ray CoreController instances to prevent Go runtime collisions.
    private val xrayMutex = Mutex()
    private val watchdogExecutor = Executors.newCachedThreadPool { r ->
        Thread(r, "latency-watchdog").apply { isDaemon = true }
    }

    data class ConnectivityCheckResult(
        val ok: Boolean,
        val statusCode: Int,
        val bytesReceived: Int,
        val latencyMs: Int,
        val endpoint: String,
        val error: String? = null
    )

    /**
     * Applies identical allowInsecure environment flags / properties for AndroidLibXrayLite
     * across both active VPN sessions and temporary latency checks.
     */
    fun configureXrayAllowInsecureEnv(onWarning: ((String) -> Unit)? = null) {
        try {
            Os.setenv("XRAY_VLESS_ALLOW_INSECURE", "true", true)
            Os.setenv("XRAY_VLESS_ALLOWINSECURE", "true", true)
            Os.setenv("xray.vless.allowInsecure", "true", true)
            Os.setenv("xray.vless.allow_insecure", "1", true)
        } catch (t: Throwable) {
            onWarning?.invoke("Os.setenv warning: ${t.message}")
        }

        try {
            System.setProperty("xray.vless.allowInsecure", "true")
            System.setProperty("XRAY_VLESS_ALLOW_INSECURE", "true")
        } catch (t: Throwable) {
            onWarning?.invoke("System.setProperty warning: ${t.message}")
        }

        try {
            val envSetter = Libv2ray::class.java.methods.firstOrNull { method ->
                (method.name == "setEnv" || method.name == "setEnvVariable") &&
                    method.parameterTypes.size == 2 &&
                    method.parameterTypes[0] == String::class.java &&
                    method.parameterTypes[1] == String::class.java
            }
            envSetter?.invoke(null, "XRAY_VLESS_ALLOW_INSECURE", "true")
            envSetter?.invoke(null, "xray.vless.allowInsecure", "true")
        } catch (_: Throwable) {
            // Optional helper depending on Libv2ray build
        }
    }

    /**
     * Finds the active non-VPN physical network (Wi-Fi / Cellular) so non-active server probes
     * can explicitly bypass any active `tun0` interface via `Network.bindSocket(...)`.
     */
    fun findPhysicalNetwork(context: Context): Network? {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return null
            var fallback: Network? = null
            @Suppress("DEPRECATION")
            for (network in cm.allNetworks) {
                val caps = cm.getNetworkCapabilities(network) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
                if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) continue
                if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                    return network
                }
                if (fallback == null) fallback = network
            }
            fallback
        } catch (_: Throwable) {
            null
        }
    }

    /**
     * Measures real HTTP 204 latency for [node].
     * Reuses the active live tunnel proxy if [node] is currently connected.
     */
    suspend fun measureRealLatencyMs(context: Context, node: ServerNode): Int =
        withContext(Dispatchers.IO) {
            val isActiveConnected =
                VpnRuntimeState.tunnelState.value == TunnelState.CONNECTED &&
                    node.id == VpnRuntimeState.activeServerId.value

            if (isActiveConnected) {
                val check = verifyHttp204ThroughSocks(
                    socksHost = ConfigGenerator.LOCAL_SOCKS_HOST,
                    socksPort = ConfigGenerator.LOCAL_SOCKS_PORT,
                    totalTimeoutMs = TIMEOUT_MS
                )
                return@withContext if (check.ok && check.latencyMs > 0) {
                    VpnRuntimeState.setVerifiedLatencyMs(check.latencyMs)
                    check.latencyMs
                } else {
                    // Keep existing verified live latency if currently connected so Ping All never
                    // falsely flips an active session to "Offline" on a transient probe hiccup.
                    VpnRuntimeState.verifiedLatencyMs.value.coerceAtLeast(0)
                }
            }

            val resolvedNode = resolveDecryptedNode(context, node)
            val expiry = resolvedNode.expiresAt?.trim()?.takeIf { it.isNotBlank() }
            if (expiry != null && ServerRepository.isDateExpired(expiry)) {
                return@withContext 0
            }
            if (resolvedNode.host.isBlank() && resolvedNode.nameserver.isNullOrBlank()) {
                return@withContext 0
            }

            val physicalNetwork = findPhysicalNetwork(context)
            when (resolvedNode.protocol) {
                VpnProtocol.VLESS,
                VpnProtocol.VMESS,
                VpnProtocol.SHADOWSOCKS -> measureXrayHttp204(context, resolvedNode)
                VpnProtocol.SSH -> measureSshHttp204(resolvedNode, physicalNetwork)
                VpnProtocol.SLOWDNS -> measureSlowDnsHttp204(context, resolvedNode)
                VpnProtocol.ZIVPN -> measureZiVpnHttp204(context, resolvedNode, physicalNetwork)
            }
        }

    /**
     * Ensures any encrypted `PAOVIP1:` / `paovip://` / `paolock://` node data is decrypted using
     * the exact same [ServerRepository] decryption flow before launching a core delay probe.
     */
    private fun resolveDecryptedNode(context: Context, node: ServerNode): ServerNode {
        val candidate = listOf(node.host, node.payload.orEmpty())
            .map { it.trim() }
            .firstOrNull {
                it.startsWith("PAOVIP1:", ignoreCase = true) ||
                    it.startsWith("paovip://", ignoreCase = true) ||
                    it.startsWith("paolock://", ignoreCase = true)
            } ?: return node

        val deviceId = DeviceIdManager.getDeviceId(context)
        val decrypted = if (candidate.startsWith("paolock://", ignoreCase = true)) {
            ServerRepository.importConfigText(candidate, markAsCustom = node.isCustom, currentDeviceId = deviceId)
                .getOrNull()
                ?.firstOrNull()
        } else {
            ServerRepository.importVipConfig(candidate, deviceId)
                .getOrNull()
                ?.servers
                ?.firstOrNull()
        }
        return decrypted?.copy(id = node.id, name = node.name, isProtected = node.isProtected) ?: node
    }

    /**
     * Performs a real HTTP/HTTPS GET /generate_204 routed through a local SOCKS5 proxy
     * using remote hostname resolution (ATYP=0x03).
     * Succeeds ONLY when HTTP 204 or 200 is returned with > 0 raw response bytes received.
     */
    fun verifyHttp204ThroughSocks(
        socksHost: String,
        socksPort: Int,
        totalTimeoutMs: Long = TIMEOUT_MS,
        protectSocket: ((Socket) -> Unit)? = null
    ): ConnectivityCheckResult {
        val deadlineMs = System.currentTimeMillis() + totalTimeoutMs
        var lastResult = ConnectivityCheckResult(
            ok = false,
            statusCode = 0,
            bytesReceived = 0,
            latencyMs = 0,
            endpoint = "cp.cloudflare.com",
            error = "No response"
        )

        for ((host, port, useTls) in PROBE_TARGETS) {
            val remainingMs = (deadlineMs - System.currentTimeMillis()).toInt()
            if (remainingMs < 700) {
                if (lastResult.error == null) {
                    lastResult = lastResult.copy(error = "Timed out after ${totalTimeoutMs}ms")
                }
                break
            }
            val result = probeSingleHttp204(
                socksHost = socksHost,
                socksPort = socksPort,
                targetHost = host,
                targetPort = port,
                useTls = useTls,
                timeoutMs = remainingMs,
                protectSocket = protectSocket
            )
            if (result.ok) return result
            lastResult = result
        }
        return lastResult
    }

    private fun probeSingleHttp204(
        socksHost: String,
        socksPort: Int,
        targetHost: String,
        targetPort: Int,
        useTls: Boolean,
        timeoutMs: Int,
        protectSocket: ((Socket) -> Unit)?
    ): ConnectivityCheckResult {
        val scheme = if (useTls) "https" else "http"
        val endpoint = "$scheme://$targetHost/generate_204"
        val startNs = System.nanoTime()
        var rawSocket: Socket? = null
        var activeSocket: Socket? = null
        try {
            val sock = Socket()
            rawSocket = sock
            protectSocket?.invoke(sock)
            val connectTimeout = timeoutMs.coerceIn(500, 3500)
            sock.soTimeout = timeoutMs.coerceIn(500, TIMEOUT_MS.toInt())
            sock.connect(InetSocketAddress(socksHost, socksPort), connectTimeout)

            val out = sock.getOutputStream()
            val inp = sock.getInputStream()

            // RFC 1928 SOCKS5 no-auth greeting
            out.write(byteArrayOf(0x05, 0x01, 0x00))
            out.flush()
            val greeting = ByteArray(2)
            readFully(inp, greeting)
            if (greeting[0].toInt() != 0x05 || greeting[1].toInt() != 0x00) {
                return ConnectivityCheckResult(false, 0, 0, 0, endpoint, "SOCKS5 handshake rejected")
            }

            // RFC 1928 CONNECT using remote domain resolution (ATYP=0x03)
            val hostBytes = targetHost.toByteArray(Charsets.US_ASCII)
            val req = ByteArray(4 + 1 + hostBytes.size + 2)
            req[0] = 0x05
            req[1] = 0x01 // CONNECT
            req[2] = 0x00
            req[3] = 0x03 // DOMAINNAME
            req[4] = hostBytes.size.toByte()
            System.arraycopy(hostBytes, 0, req, 5, hostBytes.size)
            req[5 + hostBytes.size] = ((targetPort shr 8) and 0xFF).toByte()
            req[6 + hostBytes.size] = (targetPort and 0xFF).toByte()
            out.write(req)
            out.flush()

            val replyHead = ByteArray(4)
            readFully(inp, replyHead)
            if (replyHead[0].toInt() != 0x05 || replyHead[1].toInt() != 0x00) {
                return ConnectivityCheckResult(
                    false,
                    0,
                    0,
                    0,
                    endpoint,
                    "SOCKS5 CONNECT failed (rep=${replyHead[1].toInt() and 0xFF})"
                )
            }
            // Drain bound address in SOCKS5 reply
            val skipLen = when (replyHead[3].toInt() and 0xFF) {
                0x01 -> 4
                0x04 -> 16
                0x03 -> {
                    val l = inp.read()
                    if (l < 0) return ConnectivityCheckResult(false, 0, 0, 0, endpoint, "EOF reading BND.ADDR")
                    l
                }
                else -> 0
            }
            if (skipLen > 0) {
                readFully(inp, ByteArray(skipLen))
            }
            readFully(inp, ByteArray(2)) // BND.PORT

            val elapsedSoFarMs = ((System.nanoTime() - startNs) / 1_000_000L).toInt()
            val remainingReadMs = (timeoutMs - elapsedSoFarMs).coerceAtLeast(500)
            sock.soTimeout = remainingReadMs

            val httpSocket = if (useTls) {
                val sslFactory = SSLSocketFactory.getDefault() as SSLSocketFactory
                sslFactory.createSocket(sock, targetHost, targetPort, true).also {
                    it.soTimeout = remainingReadMs
                }
            } else {
                sock
            }
            activeSocket = httpSocket

            val res = performRawHttp204Detailed(
                out = httpSocket.getOutputStream(),
                inp = httpSocket.getInputStream(),
                targetHost = targetHost,
                endpoint = endpoint
            )
            return res
        } catch (t: Throwable) {
            return ConnectivityCheckResult(
                ok = false,
                statusCode = 0,
                bytesReceived = 0,
                latencyMs = 0,
                endpoint = endpoint,
                error = buildThrowableSummary(t)
            )
        } finally {
            try {
                activeSocket?.close()
            } catch (_: Throwable) {
            }
            try {
                if (rawSocket !== activeSocket) {
                    rawSocket?.close()
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun performRawHttp204Detailed(
        out: OutputStream,
        inp: InputStream,
        targetHost: String,
        endpoint: String
    ): ConnectivityCheckResult {
        val httpReq = "GET /generate_204 HTTP/1.1\r\n" +
            "Host: $targetHost\r\n" +
            "User-Agent: PAO-V2Ray/1.0\r\n" +
            "Connection: close\r\n\r\n"
        val reqStartNs = System.nanoTime()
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

        val latencyMs = (((System.nanoTime() - reqStartNs) / 1_000_000L).toInt()).coerceAtLeast(1)
        if (totalBytes <= 0) {
            return ConnectivityCheckResult(false, 0, 0, latencyMs, endpoint, "0 bytes received")
        }
        val statusLine = headerBuilder.toString().lineSequence().firstOrNull().orEmpty()
        val statusCode = Regex("^HTTP/\\d\\.\\d\\s+(\\d{3})")
            .find(statusLine)
            ?.groupValues
            ?.getOrNull(1)
            ?.toIntOrNull() ?: 0
        val ok = (statusCode == 204 || statusCode == 200) && totalBytes > 0
        return ConnectivityCheckResult(
            ok = ok,
            statusCode = statusCode,
            bytesReceived = totalBytes,
            latencyMs = latencyMs,
            endpoint = endpoint,
            error = if (ok) null else "Unexpected response ($statusCode, ${totalBytes}B)"
        )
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
                configureXrayAllowInsecureEnv()
                runCatching {
                    context.filesDir.mkdirs()
                    Libv2ray.initCoreEnv(context.filesDir.absolutePath, "")
                }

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

                val listenBudgetMs = remainingMs(deadlineMs).coerceAtMost(3000)
                if (!waitForLocalPort(LOCALHOST, freePort, listenBudgetMs)) {
                    return@withLock 0
                }

                val httpTimeoutMs = remainingMs(deadlineMs).toLong()
                if (httpTimeoutMs < 500L) return@withLock 0
                val check = verifyHttp204ThroughSocks(LOCALHOST, freePort, httpTimeoutMs)
                if (check.ok) check.latencyMs else 0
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

    private fun measureSshHttp204(node: ServerNode, physicalNetwork: Network?): Int {
        val sshHost = node.host.trim()
        val sshPort = node.port.coerceIn(1, 65535)
        val user = node.username?.trim().orEmpty()
        val pass = node.password.orEmpty()
        if (sshHost.isBlank() || user.isBlank()) return 0

        val useTls = node.security.equals("tls", ignoreCase = true) ||
            node.transport.equals("ssl", ignoreCase = true)

        val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
        var session: Session? = null
        val watchdogFuture = watchdogExecutor.scheduleStop({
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
                verboseLogging = false,
                bindNetwork = physicalNetwork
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

            probeHttp204ThroughSshSession(jschSession, deadlineMs)
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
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
        val watchdogFuture = watchdogExecutor.scheduleStop({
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

            val listenBudget = remainingMs(deadlineMs).coerceAtMost(3000)
            if (!waitForLocalPort(LOCALHOST, dnsttPort, listenBudget, proc)) {
                return 0
            }

            val sshUser = node.username?.trim().orEmpty()
            val sshPass = node.password.orEmpty()
            val stepBudget = remainingMs(deadlineMs)
            if (stepBudget < 500) return 0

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

                probeHttp204ThroughSshSession(session, deadlineMs)
            } else {
                val check = verifyHttp204ThroughSocks(LOCALHOST, dnsttPort, stepBudget.toLong())
                if (check.ok) check.latencyMs else 0
            }
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
            try { sshSession?.disconnect() } catch (_: Throwable) {}
            destroyProcess(process)
            try { drainThread?.interrupt() } catch (_: Throwable) {}
        }
    }

    private fun probeHttp204ThroughSshSession(session: Session, deadlineMs: Long): Int {
        for ((host, port, useTls) in PROBE_TARGETS) {
            val budget = remainingMs(deadlineMs)
            if (budget < 400) break
            var channel: ChannelDirectTCPIP? = null
            try {
                val direct = session.openChannel("direct-tcpip") as ChannelDirectTCPIP
                channel = direct
                direct.setHost(host)
                direct.setPort(port)
                direct.connect(budget)

                val scheme = if (useTls) "https" else "http"
                val endpoint = "$scheme://$host/generate_204"
                if (useTls) {
                    // For HTTPS over SSH channel, skip raw plain-text probe and rely on HTTP 204 target.
                    continue
                }
                val res = performRawHttp204Detailed(
                    out = direct.outputStream,
                    inp = direct.inputStream,
                    targetHost = host,
                    endpoint = endpoint
                )
                if (res.ok) return res.latencyMs
            } catch (_: Throwable) {
                // Try fallback target
            } finally {
                try { channel?.disconnect() } catch (_: Throwable) {}
            }
        }
        return 0
    }

    private fun measureZiVpnHttp204(
        context: Context,
        node: ServerNode,
        physicalNetwork: Network?
    ): Int {
        val endpoint = ZiVpnTunnelManager.parseEndpoint(node.host, node.portRange, node.port)
        val password = node.password?.trim().orEmpty()
        if (endpoint.cleanHost.isBlank() || password.isBlank()) return 0

        val binaryFile = try {
            ZiVpnTunnelManager.resolveHysteriaBinary(context.applicationInfo.nativeLibraryDir)
        } catch (_: Throwable) {
            return 0
        }

        val resolvedIp = if (physicalNetwork != null) {
            try {
                val addrs = physicalNetwork.getAllByName(endpoint.cleanHost)
                addrs.firstOrNull { it is Inet4Address }?.hostAddress
                    ?: addrs.firstOrNull()?.hostAddress
                    ?: endpoint.cleanHost
            } catch (_: Throwable) {
                ZiVpnTunnelManager.resolveServerIp(endpoint.cleanHost) ?: endpoint.cleanHost
            }
        } else {
            ZiVpnTunnelManager.resolveServerIp(endpoint.cleanHost) ?: endpoint.cleanHost
        }

        val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() }
        val freePort = findFreeLocalPort() ?: return 0

        val configJson = ZiVpnTunnelManager.buildClientConfigJson(
            serverHost = resolvedIp.ifBlank { endpoint.cleanHost },
            portSpec = endpoint.portSpec,
            obfs = obfs,
            password = password,
            listenHost = LOCALHOST,
            listenPort = freePort
        )

        context.filesDir.mkdirs()
        val tempConfig = File(context.filesDir, "zivpn_ping_${UUID.randomUUID()}.json")
        val deadlineMs = System.currentTimeMillis() + TIMEOUT_MS
        var process: Process? = null
        var drainThread: Thread? = null
        val watchdogFuture = watchdogExecutor.scheduleStop({
            destroyProcess(process)
        }, TIMEOUT_MS)

        return try {
            tempConfig.writeText(configJson.toString(), Charsets.UTF_8)
            try { tempConfig.setReadable(true, false) } catch (_: Throwable) {}
            val helpOutput = ZiVpnTunnelManager.probeHelpOutput(binaryFile, context.filesDir)
            val scan = ZiVpnTunnelManager.scanBinaryStrings(binaryFile)
            val effectivePortSpec = ZiVpnTunnelManager.resolveEffectivePortSpec(endpoint.portSpec)
            val serverAddr = ZiVpnTunnelManager.formatServerAddress(
                resolvedIp.ifBlank { endpoint.cleanHost },
                effectivePortSpec
            )
            val candidates = ZiVpnTunnelManager.buildCliCandidates(
                binaryFile = binaryFile,
                configFile = tempConfig,
                helpOutput = helpOutput,
                serverAddress = serverAddr,
                inlineConfigJson = configJson.toString(),
                discoveredSubcommand = scan.discoveredSubcommand
            )
            var started = false
            for ((index, cmd) in candidates.withIndex()) {
                val proc = ProcessBuilder(cmd)
                    .directory(context.filesDir)
                    .redirectErrorStream(true)
                    .apply {
                        ZiVpnTunnelManager.configureAndroidGoEnv(environment(), context.filesDir)
                    }
                    .start()
                process = proc
                drainThread = drainProcessOutput(proc)

                val listenBudget = remainingMs(deadlineMs).coerceAtMost(4000)
                if (waitForLocalPort(LOCALHOST, freePort, listenBudget, proc)) {
                    started = true
                    break
                }
                val aliveAfter = proc.isAlive
                destroyProcess(proc)
                try { drainThread?.interrupt() } catch (_: Throwable) {}
                if (aliveAfter || index == candidates.lastIndex) break
            }
            if (!started) {
                return 0
            }

            val httpBudget = remainingMs(deadlineMs).toLong()
            if (httpBudget < 500L) return 0
            val check = verifyHttp204ThroughSocks(LOCALHOST, freePort, httpBudget)
            if (check.ok) check.latencyMs else 0
        } catch (_: Throwable) {
            0
        } finally {
            watchdogFuture.cancel(true)
            destroyProcess(process)
            try { drainThread?.interrupt() } catch (_: Throwable) {}
            try { tempConfig.delete() } catch (_: Throwable) {}
        }
    }

    private fun readFully(inp: InputStream, dest: ByteArray) {
        var offset = 0
        while (offset < dest.size) {
            val n = inp.read(dest, offset, dest.size - offset)
            if (n < 0) throw EOFException("Unexpected EOF from SOCKS5 proxy")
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

    private fun buildThrowableSummary(t: Throwable): String {
        val msg = t.message?.takeIf { it.isNotBlank() }
        return if (msg != null) "${t.javaClass.simpleName}: $msg" else t.javaClass.simpleName
    }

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
