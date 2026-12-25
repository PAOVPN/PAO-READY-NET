package com.pao.v2raynet.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.IpPrefix
import android.net.TrafficStats
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import android.system.Os
import androidx.core.app.NotificationCompat
import com.google.gson.Gson
import com.pao.v2raynet.MainActivity
import com.pao.v2raynet.R
import com.pao.v2raynet.core.ConfigGenerator
import com.pao.v2raynet.core.CrashReporter
import com.pao.v2raynet.core.SecurityGuard
import com.pao.v2raynet.core.SlowDnsTunnelManager
import com.pao.v2raynet.core.SshWsTunnelManager
import com.pao.v2raynet.core.TunnelState
import com.pao.v2raynet.core.VpnRuntimeState
import com.pao.v2raynet.core.ZiVpnTunnelManager
import com.pao.v2raynet.data.ServerNode
import com.pao.v2raynet.data.VpnProtocol
import hev.htproxy.TProxyService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import libv2ray.CoreCallbackHandler
import libv2ray.CoreController
import libv2ray.Libv2ray
import java.io.File
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import javax.net.ssl.SSLSocketFactory

/**
 * Production Android VpnService bridging Android TUN -> Xray Core SOCKS5 (127.0.0.1:10808)
 * via hev-socks5-tunnel (TProxyService) for VLESS, VMess, and Shadowsocks.
 *
 * 1. AndroidLibXrayLite (libv2ray.aar) listens on SOCKS5 127.0.0.1:10808 (TCP + UDP).
 * 2. TProxyService (libhev-socks5-tunnel.so) forwards TUN packets (vpnInterface.fd) -> 127.0.0.1:10808.
 * 3. Loop Prevention: addDisallowedApplication(packageName) excludes app sockets from TUN.
 */
class PaoVpnService : VpnService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val gson = Gson()

    private var vpnInterface: ParcelFileDescriptor? = null
    private var detachedTunFd: Int = -1
    private var coreController: CoreController? = null
    private var sshTunnelManager: SshWsTunnelManager? = null
    private var slowDnsTunnelManager: SlowDnsTunnelManager? = null
    private var ziVpnTunnelManager: ZiVpnTunnelManager? = null

    @Volatile
    private var tproxyStarted = false

    private var connectJob: Job? = null
    private var statsJob: Job? = null
    private var reconnectJob: Job? = null
    private var latencyTestJob: Job? = null

    private var tunnelWakeLock: PowerManager.WakeLock? = null

    private var activeNode: ServerNode? = null
    private var activeBypassLan: Boolean = true
    private var activeMuxEnabled: Boolean = false
    private var activeWakeLockEnabled: Boolean = true
    private var activeAutoReconnectEnabled: Boolean = true

    @Volatile
    private var userRequestedStop: Boolean = false

    @Volatile
    private var wasSessionConnected: Boolean = false

    private var reconnectAttempts: Int = 0

    override fun onCreate() {
        super.onCreate()
        CrashReporter.install(this)
        configureXrayAllowInsecureEnv()
        try {
            filesDir.mkdirs()
            Libv2ray.initCoreEnv(filesDir.absolutePath, "")
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Libv2ray.initCoreEnv failed: ${buildThrowableSummary(t)}")
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                userRequestedStop = true
                reconnectAttempts = 0
                reconnectJob?.cancel()
                reconnectJob = null
                latencyTestJob?.cancel()
                latencyTestJob = null
                connectJob?.cancel()
                connectJob = null
                stopAllTunnels(userInitiated = true)
                return START_NOT_STICKY
            }
            ACTION_TEST_LATENCY -> {
                runManualLatencyTest()
                return START_STICKY
            }
            ACTION_START -> {
                val securityAudit = SecurityGuard.audit(this)
                if (securityAudit.isVpnBlocked) {
                    startForegroundCompat(
                        buildNotification("PAO READY NET", "Security", "Connection Blocked")
                    )
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "Security protection blocked VPN start: ${securityAudit.primaryReason()}"
                    )
                    stopForegroundCompat()
                    stopSelf()
                    return START_NOT_STICKY
                }

                val nodeJson = intent.getStringExtra(EXTRA_SERVER_JSON)
                val bypassLan = intent.getBooleanExtra(EXTRA_BYPASS_LAN, true)
                val muxEnabled = intent.getBooleanExtra(EXTRA_MUX_ENABLED, false)
                val wakeLockEnabled = intent.getBooleanExtra(EXTRA_WAKE_LOCK, true)
                val autoReconnectEnabled = intent.getBooleanExtra(EXTRA_AUTO_RECONNECT, true)

                val node = try {
                    gson.fromJson(nodeJson, ServerNode::class.java)
                } catch (_: Throwable) {
                    null
                }

                if (node == null || (node.host.isBlank() && node.nameserver.isNullOrBlank())) {
                    // Always satisfy startForeground contract before stopping on API 26+/34+
                    startForegroundCompat(
                        buildNotification("PAO READY NET", "VPN", "Stopping...")
                    )
                    VpnRuntimeState.appendLog("WARN", "Cannot start VPN: no valid server selected")
                    stopForegroundCompat()
                    stopSelf()
                    return START_NOT_STICKY
                }

                userRequestedStop = false
                wasSessionConnected = false
                reconnectAttempts = 0
                reconnectJob?.cancel()
                reconnectJob = null

                activeNode = node
                activeBypassLan = bypassLan
                activeMuxEnabled = muxEnabled
                activeWakeLockEnabled = wakeLockEnabled
                activeAutoReconnectEnabled = autoReconnectEnabled

                startForegroundCompat(
                    buildNotification(node.name, node.protocol.displayName, "Connecting...")
                )
                launchTunnelPipeline(node, bypassLan, muxEnabled, isReconnect = false)
            }
        }
        return START_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog(
                "WARN",
                "startForeground failed: ${buildThrowableSummary(t)}"
            )
        }
    }

    private fun stopForegroundCompat() {
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (_: Throwable) {
            // Ignore
        }
    }

    private fun acquireWakeLock() {
        if (!activeWakeLockEnabled) return
        try {
            val pm = getSystemService(POWER_SERVICE) as? PowerManager ?: return
            if (tunnelWakeLock == null) {
                tunnelWakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "PAOV2RayNet::VpnTunnelWakeLock"
                ).apply {
                    setReferenceCounted(false)
                }
            }
            if (tunnelWakeLock?.isHeld != true) {
                tunnelWakeLock?.acquire(24 * 60 * 60 * 1000L)
                VpnRuntimeState.appendLog("INFO", "Partial WakeLock acquired for screen-off stability")
            }
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "WakeLock acquire warning: ${t.message}")
        }
    }

    private fun releaseWakeLock() {
        try {
            if (tunnelWakeLock?.isHeld == true) {
                tunnelWakeLock?.release()
            }
        } catch (_: Throwable) {
            // Ignore
        } finally {
            tunnelWakeLock = null
        }
    }

    private fun launchTunnelPipeline(
        node: ServerNode,
        bypassLan: Boolean,
        muxEnabled: Boolean,
        isReconnect: Boolean = false
    ) {
        connectJob?.cancel()
        latencyTestJob?.cancel()
        latencyTestJob = null
        stopAllTunnels(userInitiated = false, keepWakeLock = isReconnect)
        if (!isReconnect) {
            VpnRuntimeState.resetTraffic()
            VpnRuntimeState.clearConnectionError()
        }
        VpnRuntimeState.setState(TunnelState.CONNECTING)
        acquireWakeLock()

        connectJob = serviceScope.launch {
            try {
                configureXrayAllowInsecureEnv()
                try {
                    filesDir.mkdirs()
                    Libv2ray.initCoreEnv(filesDir.absolutePath, "")
                } catch (t: Throwable) {
                    throw IllegalStateException("Libv2ray.initCoreEnv failed: ${buildThrowableSummary(t)}", t)
                }

                var excludeVpsIp: String? = null
                // Step 1: Start local SOCKS5 proxy on 127.0.0.1:10808 (Xray-core, SSH WS, SlowDNS, or ZiVPN UDP)
                when (node.protocol) {
                    VpnProtocol.ZIVPN -> {
                        val portSpec = ZiVpnTunnelManager.normalizePortSpec(
                            node.portRange?.takeIf { it.isNotBlank() } ?: node.port.toString()
                        ).second
                        val obfsDisplay = node.obfs?.takeIf { it.isNotBlank() } ?: ZiVpnTunnelManager.DEFAULT_OBFS
                        excludeVpsIp = ZiVpnTunnelManager.resolveServerIp(node.host)
                        VpnRuntimeState.appendLog(
                            "ZIVPN",
                            "[1/3] Starting ZiVPN UDP (${node.host}:$portSpec, obfs=$obfsDisplay, ip=${excludeVpsIp ?: "unresolved"}) -> 127.0.0.1:10808"
                        )
                        val ziMgr = ZiVpnTunnelManager(this@PaoVpnService)
                        ziVpnTunnelManager = ziMgr
                        ziMgr.start(node, preResolvedIp = excludeVpsIp)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "ZiVPN UDP SOCKS5 listening on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                    VpnProtocol.SLOWDNS -> {
                        val dnsDisplay = node.dnsResolver?.takeIf { it.isNotBlank() } ?: "1.1.1.1:53"
                        val nsDisplay = node.nameserver?.takeIf { it.isNotBlank() } ?: node.host
                        val modeDisplay = SlowDnsTunnelManager.normalizeDnsMode(node.dnsMode, dnsDisplay).uppercase()
                        VpnRuntimeState.appendLog(
                            "SLOWDNS",
                            "[1/3] Starting SlowDNS ($modeDisplay $dnsDisplay, ns=$nsDisplay) -> 127.0.0.1:10808"
                        )
                        val slowMgr = SlowDnsTunnelManager(this@PaoVpnService)
                        slowDnsTunnelManager = slowMgr
                        slowMgr.start(node)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "SlowDNS SOCKS5 listening on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                    VpnProtocol.SSH -> {
                        val proxyDisplay = node.proxyHost?.takeIf { it.isNotBlank() }?.let {
                            "$it:${node.proxyPort ?: node.port}"
                        } ?: "${node.host}:${node.port}"
                        VpnRuntimeState.appendLog(
                            "CORE",
                            "[1/3] Starting SSH WS SOCKS5 (127.0.0.1:10808) -> ${node.host}:${node.port} via $proxyDisplay"
                        )
                        val sshMgr = SshWsTunnelManager(this@PaoVpnService)
                        sshTunnelManager = sshMgr
                        sshMgr.start(node)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "SSH WS SOCKS5 listening on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                    else -> {
                        VpnRuntimeState.appendLog(
                            "CORE",
                            "[1/3] Starting Xray-core SOCKS5 (127.0.0.1:10808) -> ${node.protocol.displayName} ${node.host}:${node.port}"
                        )
                        startXrayCoreSocks(node, bypassLan, muxEnabled)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "Xray-core listening on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                }

                // Step 2: Strict real HTTP 204 connectivity verification through local SOCKS5 proxy
                // before establishing full TUN routing or marking CONNECTED.
                VpnRuntimeState.setState(TunnelState.VERIFYING)
                updateNotification(node.name, node.protocol.displayName, "Verifying...")
                VpnRuntimeState.appendLog(
                    "INFO",
                    "[2/4] Verifying real internet access via ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT} (HTTP 204)..."
                )
                val check = verifyHttp204ThroughSocks(
                    socksHost = ConfigGenerator.LOCAL_SOCKS_HOST,
                    socksPort = ConfigGenerator.LOCAL_SOCKS_PORT,
                    totalTimeoutMs = CONNECTIVITY_TIMEOUT_MS
                )
                if (!check.ok) {
                    val detail = check.error
                        ?: "HTTP ${check.statusCode} (${check.bytesReceived}B received)"
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "Connectivity check failed (${check.endpoint}): $detail — auto-disconnecting"
                    )
                    VpnRuntimeState.setConnectionError(VpnRuntimeState.CONNECTION_FAILED_MESSAGE)
                    stopAllTunnels(userInitiated = false, preserveError = true)
                    stopForegroundCompat()
                    stopSelf()
                    return@launch
                }
                VpnRuntimeState.setVerifiedLatencyMs(check.latencyMs)
                VpnRuntimeState.appendLog(
                    "OK",
                    "Real HTTP ${check.statusCode} verified in ${check.latencyMs}ms (${check.bytesReceived}B received via ${check.endpoint})"
                )

                // Step 3: Establish Android VPN TUN interface with self-exclusion & VPS IP loop prevention
                VpnRuntimeState.appendLog(
                    "CORE",
                    "[3/4] Establishing VPN TUN (10.0.0.2/24, DNS 8.8.8.8 / 1.1.1.1${excludeVpsIp?.let { ", excl=$it" } ?: ""})..."
                )
                val tunPfd = establishVpnTun(node, excludeVpsIp)
                    ?: throw IllegalStateException("VpnService.Builder.establish() returned null")
                vpnInterface = tunPfd

                val tunFd = tunPfd.fd
                if (tunFd <= 0) {
                    throw IllegalStateException("Invalid TUN fd: $tunFd")
                }

                // Duplicate the TUN FD and detach ownership from ParcelFileDescriptor so
                // native hev-socks5-tunnel and Java vpnInterface.close() never double-close
                // the same FD and trigger an Android fdsan SIGABRT crash.
                val nativeTunFd = try {
                    ParcelFileDescriptor.dup(tunPfd.fileDescriptor).detachFd()
                } catch (t: Throwable) {
                    throw IllegalStateException(
                        "Failed to duplicate TUN fd: ${buildThrowableSummary(t)}",
                        t
                    )
                }
                if (nativeTunFd < 0) {
                    throw IllegalStateException("Invalid duplicated TUN fd: $nativeTunFd")
                }
                detachedTunFd = nativeTunFd

                // Step 4: Bridge TUN packets -> 127.0.0.1:10808 via hev-socks5-tunnel (TProxyService)
                val yamlFile = writeHevSocks5Yaml()
                VpnRuntimeState.appendLog(
                    "CORE",
                    "[4/4] Starting hev-socks5-tunnel (tunFd=$nativeTunFd -> 127.0.0.1:10808, cfg=${yamlFile.name})"
                )
                val startRes = TProxyService.safeStartService(yamlFile.absolutePath, nativeTunFd)
                startRes.onFailure { t ->
                    closeDetachedTunFd()
                    throw IllegalStateException(
                        "hev-socks5-tunnel native error: ${buildThrowableSummary(t)}",
                        t
                    )
                }
                tproxyStarted = true

                wasSessionConnected = true
                reconnectAttempts = 0
                VpnRuntimeState.setState(TunnelState.CONNECTED)
                VpnRuntimeState.appendLog(
                    "OK",
                    "Connected • ${node.name} (${node.protocol.displayName} :${node.port}) • ${check.latencyMs}ms real HTTP 204"
                )
                updateNotification(node.name, node.protocol.displayName, "Connected • ${check.latencyMs}ms")

                // Poll real outbound + TUN traffic counters and monitor tunnel health
                startTrafficStatsMonitor(
                    protocol = node.protocol,
                    protocolName = node.protocol.displayName,
                    useCustomTunnelCounters = (
                        node.protocol == VpnProtocol.SSH ||
                            node.protocol == VpnProtocol.SLOWDNS ||
                            node.protocol == VpnProtocol.ZIVPN
                        )
                )
            } catch (ce: CancellationException) {
                throw ce
            } catch (t: Throwable) {
                VpnRuntimeState.appendLog("WARN", "Tunnel start failed: ${buildThrowableSummary(t)}")
                if (activeAutoReconnectEnabled && wasSessionConnected && !userRequestedStop) {
                    scheduleAutoReconnect("Tunnel error: ${t.javaClass.simpleName}")
                } else {
                    VpnRuntimeState.setConnectionError(VpnRuntimeState.CONNECTION_FAILED_MESSAGE)
                    stopAllTunnels(userInitiated = false, preserveError = true)
                    stopForegroundCompat()
                    stopSelf()
                }
            }
        }
    }

    private data class ConnectivityCheckResult(
        val ok: Boolean,
        val statusCode: Int,
        val bytesReceived: Int,
        val latencyMs: Int,
        val endpoint: String,
        val error: String? = null
    )

    private fun runManualLatencyTest() {
        if (VpnRuntimeState.tunnelState.value != TunnelState.CONNECTED) return
        if (latencyTestJob?.isActive == true) return
        latencyTestJob = serviceScope.launch {
            VpnRuntimeState.setTestingLatency(true)
            try {
                VpnRuntimeState.appendLog(
                    "INFO",
                    "Re-testing real HTTP 204 latency via ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}..."
                )
                val check = verifyHttp204ThroughSocks(
                    socksHost = ConfigGenerator.LOCAL_SOCKS_HOST,
                    socksPort = ConfigGenerator.LOCAL_SOCKS_PORT,
                    totalTimeoutMs = CONNECTIVITY_TIMEOUT_MS
                )
                if (VpnRuntimeState.tunnelState.value != TunnelState.CONNECTED) return@launch
                if (check.ok) {
                    VpnRuntimeState.setVerifiedLatencyMs(check.latencyMs)
                    val node = activeNode
                    if (node != null) {
                        updateNotification(node.name, node.protocol.displayName, "Connected • ${check.latencyMs}ms")
                    }
                    VpnRuntimeState.appendLog(
                        "OK",
                        "HTTP ${check.statusCode} re-test OK: ${check.latencyMs}ms (${check.bytesReceived}B via ${check.endpoint})"
                    )
                } else {
                    val detail = check.error ?: "HTTP ${check.statusCode} (${check.bytesReceived}B)"
                    VpnRuntimeState.appendLog("WARN", "Latency re-test failed ($detail) — disconnecting")
                    VpnRuntimeState.setConnectionError(VpnRuntimeState.CONNECTION_FAILED_MESSAGE)
                    stopAllTunnels(userInitiated = false, preserveError = true)
                    stopForegroundCompat()
                    stopSelf()
                }
            } finally {
                VpnRuntimeState.setTestingLatency(false)
            }
        }
    }

    /**
     * Performs a real HTTP/HTTPS GET /generate_204 routed through the active local SOCKS5 proxy
     * using remote hostname resolution (ATYP=0x03) and a protected TCP socket to prevent loops.
     * Succeeds ONLY when HTTP 204 or 200 is returned with > 0 raw response bytes received.
     */
    private fun verifyHttp204ThroughSocks(
        socksHost: String,
        socksPort: Int,
        totalTimeoutMs: Long = CONNECTIVITY_TIMEOUT_MS
    ): ConnectivityCheckResult {
        val deadlineMs = System.currentTimeMillis() + totalTimeoutMs
        val targets = listOf(
            Triple("cp.cloudflare.com", 80, false),
            Triple("www.gstatic.com", 443, true)
        )
        var lastResult = ConnectivityCheckResult(
            ok = false,
            statusCode = 0,
            bytesReceived = 0,
            latencyMs = 0,
            endpoint = "cp.cloudflare.com",
            error = "No response"
        )

        for ((host, port, useTls) in targets) {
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
                timeoutMs = remainingMs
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
        timeoutMs: Int
    ): ConnectivityCheckResult {
        val scheme = if (useTls) "https" else "http"
        val endpoint = "$scheme://$targetHost/generate_204"
        val startNs = System.nanoTime()
        var rawSocket: Socket? = null
        var activeSocket: Socket? = null
        try {
            val sock = Socket()
            rawSocket = sock
            protect(sock)
            val connectTimeout = timeoutMs.coerceIn(500, 3500)
            sock.soTimeout = timeoutMs.coerceIn(500, 6500)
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

            val httpReq = "GET /generate_204 HTTP/1.1\r\n" +
                "Host: $targetHost\r\n" +
                "User-Agent: PAO-V2Ray/1.0\r\n" +
                "Connection: close\r\n\r\n"
            val httpOut = httpSocket.getOutputStream()
            val httpInp = httpSocket.getInputStream()
            val reqStartNs = System.nanoTime()
            httpOut.write(httpReq.toByteArray(Charsets.US_ASCII))
            httpOut.flush()

            val buffer = ByteArray(1024)
            var totalBytes = 0
            val headerBuilder = StringBuilder()
            while (totalBytes < 4096) {
                val read = httpInp.read(buffer)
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
                // Ignore
            }
            try {
                if (rawSocket !== activeSocket) {
                    rawSocket?.close()
                }
            } catch (_: Throwable) {
                // Ignore
            }
        }
    }

    private fun readFully(inp: java.io.InputStream, dest: ByteArray) {
        var offset = 0
        while (offset < dest.size) {
            val n = inp.read(dest, offset, dest.size - offset)
            if (n < 0) {
                throw java.io.EOFException("Unexpected EOF from SOCKS5 proxy")
            }
            offset += n
        }
    }

    private fun scheduleAutoReconnect(reason: String) {
        if (userRequestedStop || !activeAutoReconnectEnabled) return
        val node = activeNode ?: return
        if (reconnectJob?.isActive == true) return
        val securityAudit = SecurityGuard.audit(this)
        if (securityAudit.isVpnBlocked) {
            VpnRuntimeState.appendLog("WARN", "Auto-reconnect skipped: ${securityAudit.primaryReason()}")
            stopAllTunnels(userInitiated = false)
            return
        }
        val attempt = reconnectAttempts + 1
        if (attempt > MAX_RECONNECT_ATTEMPTS) {
            VpnRuntimeState.appendLog("WARN", "Auto-reconnect stopped after $MAX_RECONNECT_ATTEMPTS attempts")
            stopAllTunnels(userInitiated = false)
            return
        }
        reconnectAttempts = attempt
        val backoffMs = (attempt * 2500L).coerceAtMost(10000L)
        VpnRuntimeState.setState(TunnelState.CONNECTING)
        updateNotification(node.name, node.protocol.displayName, "Reconnecting ($attempt/$MAX_RECONNECT_ATTEMPTS)...")
        VpnRuntimeState.appendLog(
            "WARN",
            "Connection dropped ($reason). Auto-reconnecting in ${backoffMs / 1000}s (attempt $attempt/$MAX_RECONNECT_ATTEMPTS)..."
        )
        reconnectJob = serviceScope.launch {
            delay(backoffMs)
            if (!userRequestedStop && activeAutoReconnectEnabled) {
                launchTunnelPipeline(node, activeBypassLan, activeMuxEnabled, isReconnect = true)
            }
        }
    }

    private fun startXrayCoreSocks(
        node: ServerNode,
        bypassLan: Boolean,
        muxEnabled: Boolean
    ) {
        configureXrayAllowInsecureEnv()
        val configJson = ConfigGenerator.generateXrayConfig(node, bypassLan, muxEnabled)
        VpnRuntimeState.appendLog(
            "INFO",
            "Xray config ready: ${node.protocol.displayName} • net=${node.transport ?: "tcp"} • sec=${node.security ?: "none"} • port=${node.port}"
        )

        val controller = try {
            Libv2ray.newCoreController(object : CoreCallbackHandler {
                override fun startup(): Long {
                    return try {
                        VpnRuntimeState.appendLog("CORE", "AndroidLibXrayLite core startup complete")
                        0L
                    } catch (_: Throwable) {
                        0L
                    }
                }

                override fun shutdown(): Long {
                    return try {
                        VpnRuntimeState.appendLog("WARN", "AndroidLibXrayLite core shut down")
                        if (!userRequestedStop && wasSessionConnected &&
                            VpnRuntimeState.tunnelState.value == TunnelState.CONNECTED
                        ) {
                            if (activeAutoReconnectEnabled) {
                                scheduleAutoReconnect("Core stopped")
                            } else {
                                stopAllTunnels(userInitiated = false)
                            }
                        }
                        0L
                    } catch (_: Throwable) {
                        0L
                    }
                }

                override fun onEmitStatus(code: Long, message: String?): Long {
                    return try {
                        val raw = message?.trim().orEmpty()
                        if (raw.isNotEmpty()) {
                            raw.lineSequence()
                                .map { it.trim() }
                                .filter { it.isNotEmpty() }
                                .forEach { line ->
                                    val level = when {
                                        line.contains("error", ignoreCase = true) ||
                                            line.contains("failed", ignoreCase = true) ||
                                            line.contains("warn", ignoreCase = true) -> "WARN"
                                        else -> "INFO"
                                    }
                                    VpnRuntimeState.appendLog(level, "[XRAY] $line")
                                }
                        }
                        0L
                    } catch (_: Throwable) {
                        0L
                    }
                }
            })
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Libv2ray.newCoreController error: ${buildThrowableSummary(t)}")
            throw t
        }
        coreController = controller

        try {
            // Pass tunFd = 0 because hev-socks5-tunnel owns TUN packet I/O and forwards into 127.0.0.1:10808
            controller.startLoop(configJson, 0)
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Xray startLoop error: ${buildThrowableSummary(t)}")
            throw t
        }
    }

    private fun configureXrayAllowInsecureEnv() {
        try {
            Os.setenv("XRAY_VLESS_ALLOW_INSECURE", "true", true)
            Os.setenv("XRAY_VLESS_ALLOWINSECURE", "true", true)
            Os.setenv("xray.vless.allowInsecure", "true", true)
            Os.setenv("xray.vless.allow_insecure", "1", true)
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Os.setenv warning: ${t.message}")
        }

        try {
            System.setProperty("xray.vless.allowInsecure", "true")
            System.setProperty("XRAY_VLESS_ALLOW_INSECURE", "true")
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "System.setProperty warning: ${t.message}")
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

    private fun writeHevSocks5Yaml(): File {
        cacheDir.mkdirs()
        val yaml = """
            tunnel:
              mtu: 1500
              ipv4: 10.0.0.2
            socks5:
              port: ${ConfigGenerator.LOCAL_SOCKS_PORT}
              address: ${ConfigGenerator.LOCAL_SOCKS_HOST}
              udp: 'udp'
            misc:
              task-stack-size: 86016
              log-file: 'null'
              log-level: warn
        """.trimIndent() + "\n"

        val configFile = File(cacheDir, "hev-socks5-tunnel.yaml")
        configFile.writeText(yaml, Charsets.UTF_8)
        return configFile
    }

    private suspend fun waitForLocalSocksPort(host: String, port: Int) {
        repeat(30) {
            val ready = try {
                Socket().use { probe ->
                    protect(probe)
                    probe.connect(InetSocketAddress(host, port), 200)
                }
                true
            } catch (_: Throwable) {
                false
            }
            if (ready) return
            delay(120L)
        }
        throw IllegalStateException("Local SOCKS5 $host:$port did not start listening")
    }

    private fun establishVpnTun(
        node: ServerNode,
        excludeServerIp: String? = null
    ): ParcelFileDescriptor? {
        val builder = Builder()
            .setSession("PAO READY NET")
            .setMtu(1500)
            .addAddress("10.0.0.2", 24)
            .addDnsServer("8.8.8.8")
            .addDnsServer("1.1.1.1")

        val cleanExclude = excludeServerIp?.trim()?.takeIf { it.isNotBlank() }
        if (cleanExclude != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                builder.addRoute("0.0.0.0", 0)
                try {
                    val addr = InetAddress.getByName(cleanExclude)
                    val prefixLen = if (addr is Inet4Address) 32 else 128
                    builder.excludeRoute(IpPrefix(addr, prefixLen))
                    VpnRuntimeState.appendLog(
                        "ZIVPN",
                        "Excluded VPS IP $cleanExclude/$prefixLen from VPN TUN route (excludeRoute)"
                    )
                } catch (t: Throwable) {
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "excludeRoute($cleanExclude) warning: ${buildThrowableSummary(t)}"
                    )
                }
            } else {
                val complementRoutes = ZiVpnTunnelManager.computeIpv4ComplementRoutes(cleanExclude)
                complementRoutes.forEach { (netIp, prefixLen) ->
                    builder.addRoute(netIp, prefixLen)
                }
                VpnRuntimeState.appendLog(
                    "ZIVPN",
                    "Excluded VPS IP $cleanExclude/32 from VPN TUN via ${complementRoutes.size} CIDR route(s)"
                )
            }
        } else {
            builder.addRoute("0.0.0.0", 0)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            builder.setMetered(false)
        }

        // Exclude this app's UID from the VPN TUN so outbound sockets never loop back into tun0.
        try {
            builder.addDisallowedApplication(packageName)
            VpnRuntimeState.appendLog(
                "INFO",
                "Loop prevention: addDisallowedApplication($packageName) active (${node.name})"
            )
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog(
                "WARN",
                "addDisallowedApplication failed: ${buildThrowableSummary(t)}"
            )
        }

        return builder.establish()
    }

    private fun startTrafficStatsMonitor(
        protocol: VpnProtocol,
        protocolName: String,
        useCustomTunnelCounters: Boolean
    ) {
        statsJob?.cancel()
        statsJob = serviceScope.launch {
            var sessionDown = 0L
            var sessionUp = 0L
            var prevTproxyRx = 0L
            var prevTproxyTx = 0L
            var prevLocalDown = 0L
            var prevLocalUp = 0L
            var prevRx = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
            var prevTx = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)
            var loggedActiveFlow = false
            var stuckZeroDownSeconds = 0
            var secondsSinceProbe = 0
            var lastProbeDownSnapshot = 0L

            while (isActive && VpnRuntimeState.tunnelState.value == TunnelState.CONNECTED) {
                delay(1000L)

                if (useCustomTunnelCounters) {
                    val dropped = when (protocol) {
                        VpnProtocol.SSH -> sshTunnelManager?.isAlive() == false
                        VpnProtocol.SLOWDNS -> slowDnsTunnelManager?.isAlive() == false
                        VpnProtocol.ZIVPN -> ziVpnTunnelManager?.isAlive() == false
                        else -> false
                    }
                    if (dropped && !userRequestedStop) {
                        if (activeAutoReconnectEnabled) {
                            scheduleAutoReconnect("$protocolName socket dropped")
                        } else {
                            VpnRuntimeState.appendLog("WARN", "$protocolName tunnel disconnected")
                            stopAllTunnels(userInitiated = false)
                        }
                        break
                    }
                    val currDown = (sshTunnelManager?.getTotalDownBytes() ?: 0L) +
                        (slowDnsTunnelManager?.getTotalDownBytes() ?: 0L)
                    val currUp = (sshTunnelManager?.getTotalUpBytes() ?: 0L) +
                        (slowDnsTunnelManager?.getTotalUpBytes() ?: 0L)
                    if (currDown > 0L || currUp > 0L) {
                        val deltaDown = (currDown - prevLocalDown).coerceAtLeast(0L)
                        val deltaUp = (currUp - prevLocalUp).coerceAtLeast(0L)
                        prevLocalDown = currDown
                        prevLocalUp = currUp
                        sessionDown = currDown
                        sessionUp = currUp
                        VpnRuntimeState.updateTraffic(sessionDown, sessionUp, deltaDown, deltaUp)
                    } else {
                        val tproxyStats = TProxyService.safeGetStats()
                        if (tproxyStats != null && tproxyStats.size >= 4) {
                            val totalTx = tproxyStats[1].coerceAtLeast(0L)
                            val totalRx = tproxyStats[3].coerceAtLeast(0L)
                            val deltaDown = (totalRx - prevTproxyRx).coerceAtLeast(0L)
                            val deltaUp = (totalTx - prevTproxyTx).coerceAtLeast(0L)
                            prevTproxyRx = totalRx
                            prevTproxyTx = totalTx
                            sessionDown = totalRx
                            sessionUp = totalTx
                            VpnRuntimeState.updateTraffic(sessionDown, sessionUp, deltaDown, deltaUp)
                        }
                    }
                } else {
                    val statsRaw = try {
                        coreController?.queryAllOutboundTrafficStats().orEmpty()
                    } catch (_: Throwable) {
                        ""
                    }

                    if (statsRaw.isNotBlank()) {
                        var deltaDown = 0L
                        var deltaUp = 0L
                        statsRaw.split(";").forEach { entry ->
                            val parts = entry.split(",")
                            if (parts.size == 3 && parts[0] != "block") {
                                val bytes = parts[2].toLongOrNull() ?: 0L
                                when (parts[1]) {
                                    "downlink" -> deltaDown += bytes
                                    "uplink" -> deltaUp += bytes
                                }
                            }
                        }
                        sessionDown += deltaDown
                        sessionUp += deltaUp
                        VpnRuntimeState.updateTraffic(sessionDown, sessionUp, deltaDown, deltaUp)
                    } else {
                        val tproxyStats = TProxyService.safeGetStats()
                        if (tproxyStats != null && tproxyStats.size >= 4) {
                            val totalTx = tproxyStats[1].coerceAtLeast(0L)
                            val totalRx = tproxyStats[3].coerceAtLeast(0L)
                            val deltaDown = (totalRx - prevTproxyRx).coerceAtLeast(0L)
                            val deltaUp = (totalTx - prevTproxyTx).coerceAtLeast(0L)
                            prevTproxyRx = totalRx
                            prevTproxyTx = totalTx
                            sessionDown = totalRx
                            sessionUp = totalTx
                            VpnRuntimeState.updateTraffic(sessionDown, sessionUp, deltaDown, deltaUp)
                        } else {
                            val currRx = TrafficStats.getTotalRxBytes()
                            val currTx = TrafficStats.getTotalTxBytes()
                            if (currRx != TrafficStats.UNSUPPORTED.toLong() && currTx != TrafficStats.UNSUPPORTED.toLong()) {
                                val downBps = (currRx - prevRx).coerceAtLeast(0L)
                                val upBps = (currTx - prevTx).coerceAtLeast(0L)
                                prevRx = currRx
                                prevTx = currTx
                                sessionDown += downBps
                                sessionUp += upBps
                                VpnRuntimeState.updateTraffic(sessionDown, sessionUp, downBps, upBps)
                            }
                        }
                    }
                }

                if (!loggedActiveFlow && sessionDown > 0L) {
                    loggedActiveFlow = true
                    VpnRuntimeState.appendLog(
                        "OK",
                        "Live internet traffic verified via $protocolName (DL=${sessionDown}B / UL=${sessionUp}B)"
                    )
                }

                // Watchdog: if upload traffic is flowing while download stays stuck at 0 B/s
                // (or no new download bytes arrived in 45s of active upload), re-verify HTTP 204.
                if (sessionDown == 0L && sessionUp > 0L) {
                    stuckZeroDownSeconds++
                } else {
                    stuckZeroDownSeconds = 0
                }
                secondsSinceProbe++

                val shouldCheckZeroDown = stuckZeroDownSeconds >= 12
                val shouldCheckPeriodic = secondsSinceProbe >= 45 &&
                    sessionDown == lastProbeDownSnapshot &&
                    sessionUp > 0L

                if ((shouldCheckZeroDown || shouldCheckPeriodic) && !userRequestedStop) {
                    stuckZeroDownSeconds = 0
                    secondsSinceProbe = 0
                    lastProbeDownSnapshot = sessionDown
                    val health = verifyHttp204ThroughSocks(
                        socksHost = ConfigGenerator.LOCAL_SOCKS_HOST,
                        socksPort = ConfigGenerator.LOCAL_SOCKS_PORT,
                        totalTimeoutMs = 5500L
                    )
                    if (!isActive || VpnRuntimeState.tunnelState.value != TunnelState.CONNECTED) {
                        break
                    }
                    if (health.ok) {
                        VpnRuntimeState.setVerifiedLatencyMs(health.latencyMs)
                    } else {
                        val reason = health.error ?: "HTTP ${health.statusCode} (${health.bytesReceived}B)"
                        VpnRuntimeState.appendLog(
                            "WARN",
                            "Watchdog HTTP 204 check failed ($reason) — auto-disconnecting"
                        )
                        VpnRuntimeState.setConnectionError(VpnRuntimeState.CONNECTION_FAILED_MESSAGE)
                        stopAllTunnels(userInitiated = false, preserveError = true)
                        stopForegroundCompat()
                        stopSelf()
                        break
                    }
                }
            }
        }
    }

    private fun closeDetachedTunFd() {
        val fd = detachedTunFd
        detachedTunFd = -1
        if (fd >= 0) {
            try {
                ParcelFileDescriptor.adoptFd(fd).close()
            } catch (_: Throwable) {
                // Ignore if already closed natively
            }
        }
    }

    private fun stopAllTunnels(
        userInitiated: Boolean,
        keepWakeLock: Boolean = false,
        preserveError: Boolean = false
    ) {
        statsJob?.cancel()
        statsJob = null

        if (tproxyStarted) {
            TProxyService.safeStopService().onFailure { t ->
                VpnRuntimeState.appendLog("WARN", "TProxyStopService warning: ${buildThrowableSummary(t)}")
            }
            tproxyStarted = false
        }
        closeDetachedTunFd()

        try {
            ziVpnTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "ZiVPN tunnel stop warning: ${buildThrowableSummary(t)}")
        }
        ziVpnTunnelManager = null

        try {
            slowDnsTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "SlowDNS tunnel stop warning: ${buildThrowableSummary(t)}")
        }
        slowDnsTunnelManager = null

        try {
            sshTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "SSH tunnel stop warning: ${buildThrowableSummary(t)}")
        }
        sshTunnelManager = null

        try {
            coreController?.stopLoop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Xray stopLoop warning: ${buildThrowableSummary(t)}")
        }
        coreController = null

        try {
            vpnInterface?.close()
        } catch (_: Throwable) {
            // Ignore
        }
        vpnInterface = null

        if (!keepWakeLock) {
            releaseWakeLock()
        }

        VpnRuntimeState.setState(TunnelState.DISCONNECTED)
        if (!preserveError && userInitiated) {
            VpnRuntimeState.clearConnectionError()
        }
        if (userInitiated) {
            VpnRuntimeState.appendLog("WARN", "VPN tunnel stopped by user")
            stopForegroundCompat()
            stopSelf()
        }
    }

    private fun buildThrowableSummary(t: Throwable): String = buildString {
        append(t.javaClass.simpleName)
        val msg = t.message ?: t.localizedMessage
        if (!msg.isNullOrBlank()) {
            append(": ")
            append(msg)
        }
        var cause = t.cause
        var depth = 0
        while (cause != null && depth < 4) {
            append(" -> ")
            append(cause.javaClass.simpleName)
            val cMsg = cause.message
            if (!cMsg.isNullOrBlank()) {
                append(": ")
                append(cMsg)
            }
            cause = cause.cause
            depth++
        }
    }

    override fun onRevoke() {
        VpnRuntimeState.appendLog("WARN", "VPN permission revoked by system")
        userRequestedStop = true
        reconnectJob?.cancel()
        reconnectJob = null
        connectJob?.cancel()
        connectJob = null
        stopAllTunnels(userInitiated = true)
        super.onRevoke()
    }

    override fun onDestroy() {
        userRequestedStop = true
        reconnectJob?.cancel()
        reconnectJob = null
        connectJob?.cancel()
        connectJob = null
        stopAllTunnels(userInitiated = true)
        releaseWakeLock()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun updateNotification(serverName: String, protocol: String, status: String) {
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(NOTIFICATION_ID, buildNotification(serverName, protocol, status))
        } catch (_: Throwable) {
            // Ignore notification update errors
        }
    }

    private fun buildNotification(serverName: String, protocol: String, status: String): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "PAO READY NET Tunnel",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }

        val launchIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("PAO READY NET • $status")
            .setContentText("$serverName ($protocol)")
            .setSmallIcon(R.drawable.ic_vpn_notification)
            .setContentIntent(launchIntent)
            .setOngoing(true)
            .build()
    }

    companion object {
        init {
            try {
                Os.setenv("XRAY_VLESS_ALLOW_INSECURE", "true", true)
                Os.setenv("xray.vless.allowInsecure", "true", true)
                System.setProperty("xray.vless.allowInsecure", "true")
                System.setProperty("XRAY_VLESS_ALLOW_INSECURE", "true")
            } catch (_: Throwable) {
                // Ignore
            }
        }

        const val ACTION_START = "com.pao.v2raynet.START_VPN"
        const val ACTION_STOP = "com.pao.v2raynet.STOP_VPN"
        const val ACTION_TEST_LATENCY = "com.pao.v2raynet.TEST_LATENCY"
        const val EXTRA_SERVER_JSON = "extra_server_json"
        const val EXTRA_BYPASS_LAN = "extra_bypass_lan"
        const val EXTRA_MUX_ENABLED = "extra_mux_enabled"
        const val EXTRA_WAKE_LOCK = "extra_wake_lock"
        const val EXTRA_AUTO_RECONNECT = "extra_auto_reconnect"
        private const val CONNECTIVITY_TIMEOUT_MS = 6500L
        private const val MAX_RECONNECT_ATTEMPTS = 5
        private const val CHANNEL_ID = "pao_vpn_tunnel_channel"
        private const val NOTIFICATION_ID = 1001
    }
}
