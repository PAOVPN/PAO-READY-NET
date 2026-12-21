package com.pao.v2raynet.core

import android.net.VpnService
import android.os.Build
import com.google.gson.JsonObject
import com.pao.v2raynet.data.ServerNode
import java.io.File
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Manages ZiVPN UDP (`zahidbd2/udp-zivpn`) tunnels using the native `libhysteria.so` binary
 * extracted into `applicationInfo.nativeLibraryDir`:
 * 1. Writes `zivpn_client.json` in `cacheDir` with server, obfs, auth_str, insecure,
 *    bandwidth caps (100 Mbps up/down), and local SOCKS5 listener on `127.0.0.1:10808`.
 * 2. Executes `${applicationInfo.nativeLibraryDir}/libhysteria.so client -c <config>`.
 * 3. Streams process output (stdout + stderr) into [VpnRuntimeState] Developer Logs.
 * 4. Provides VPS IP resolution & IPv4 CIDR exclusion helpers so VPN TUN never loops
 *    ZiVPN UDP packets back into `tun0`.
 */
class ZiVpnTunnelManager(private val vpnService: VpnService) {

    @Volatile
    private var hysteriaProcess: Process? = null

    @Volatile
    private var logThread: Thread? = null

    @Volatile
    var resolvedServerIp: String? = null
        private set

    private val running = AtomicBoolean(false)

    fun isAlive(): Boolean = running.get() && (hysteriaProcess?.isAlive == true)

    fun start(node: ServerNode, preResolvedIp: String? = null) {
        stop()

        val cleanHost = node.host.trim()
        if (cleanHost.isBlank()) {
            throw IllegalArgumentException("Server IP / Host is required for ZiVPN UDP")
        }

        val portSpec = normalizePortSpec(node.portRange?.takeIf { it.isNotBlank() } ?: node.port.toString()).second
        val password = node.password?.trim().orEmpty()
        if (password.isBlank()) {
            throw IllegalArgumentException("Password (auth_str) is required for ZiVPN UDP")
        }
        val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() } ?: DEFAULT_OBFS

        resolvedServerIp = preResolvedIp?.takeIf { it.isNotBlank() } ?: resolveServerIp(cleanHost)

        val binaryFile = File(vpnService.applicationInfo.nativeLibraryDir, HYSTERIA_BINARY_NAME)
        if (!binaryFile.exists()) {
            throw IllegalStateException(
                "$HYSTERIA_BINARY_NAME not found in ${vpnService.applicationInfo.nativeLibraryDir}. " +
                    "Build APK with ZiVPN Hysteria download step enabled."
            )
        }
        if (!binaryFile.canExecute()) {
            binaryFile.setExecutable(true, false)
        }

        val configFile = writeClientConfig(
            host = cleanHost,
            portSpec = portSpec,
            obfs = obfs,
            password = password
        )

        val cmd = listOf(
            binaryFile.absolutePath,
            "client",
            "-c",
            configFile.absolutePath
        )

        VpnRuntimeState.appendLog(
            "ZIVPN",
            "Starting $HYSTERIA_BINARY_NAME client -c ${configFile.name} (server=$cleanHost:$portSpec, obfs=$obfs)"
        )

        val process = ProcessBuilder(cmd)
            .redirectErrorStream(true)
            .start()
        hysteriaProcess = process
        running.set(true)

        val recentOutput = StringBuilder()
        logThread = Thread({
            try {
                process.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                    var line = reader.readLine()
                    while (line != null) {
                        val trimmed = line.trim()
                        if (trimmed.isNotEmpty()) {
                            synchronized(recentOutput) {
                                if (recentOutput.length < 1024) {
                                    if (recentOutput.isNotEmpty()) recentOutput.append(" | ")
                                    recentOutput.append(trimmed)
                                }
                            }
                            VpnRuntimeState.appendLog("ZIVPN", trimmed)
                        }
                        line = reader.readLine()
                    }
                }
            } catch (_: Throwable) {
            }
        }, "zivpn-log-reader").apply {
            isDaemon = true
            start()
        }

        waitForSocksListener(process, recentOutput)
    }

    private fun writeClientConfig(
        host: String,
        portSpec: String,
        obfs: String,
        password: String
    ): File {
        vpnService.cacheDir.mkdirs()
        val formattedServer = if (host.contains(':') && !host.startsWith("[")) {
            "[$host]:$portSpec"
        } else {
            "$host:$portSpec"
        }

        val json = JsonObject().apply {
            addProperty("server", formattedServer)
            addProperty("obfs", obfs)
            addProperty("auth_str", password)
            addProperty("insecure", true)
            addProperty("up_mbps", DEFAULT_UP_MBPS)
            addProperty("down_mbps", DEFAULT_DOWN_MBPS)
            add("socks5", JsonObject().apply {
                addProperty(
                    "listen",
                    "${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                )
            })
        }

        val configFile = File(vpnService.cacheDir, CONFIG_FILE_NAME)
        configFile.writeText(json.toString(), Charsets.UTF_8)
        VpnRuntimeState.appendLog("ZIVPN", "Generated $CONFIG_FILE_NAME in cacheDir")
        return configFile
    }

    private fun waitForSocksListener(process: Process, recentOutput: StringBuilder) {
        repeat(65) {
            if (!process.isAlive) {
                val exitCode = try {
                    process.exitValue()
                } catch (_: Throwable) {
                    -1
                }
                val errText = synchronized(recentOutput) { recentOutput.toString() }
                throw IllegalStateException(
                    "$HYSTERIA_BINARY_NAME exited early (code=$exitCode)${if (errText.isNotBlank()) ": $errText" else ""}"
                )
            }
            val ready = try {
                Socket().use { probe ->
                    vpnService.protect(probe)
                    probe.connect(
                        InetSocketAddress(
                            ConfigGenerator.LOCAL_SOCKS_HOST,
                            ConfigGenerator.LOCAL_SOCKS_PORT
                        ),
                        120
                    )
                }
                true
            } catch (_: Throwable) {
                false
            }
            if (ready) {
                VpnRuntimeState.appendLog(
                    "OK",
                    "ZiVPN UDP SOCKS5 ready on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
                )
                return
            }
            Thread.sleep(120L)
        }
        throw IllegalStateException(
            "Timed out waiting for $HYSTERIA_BINARY_NAME SOCKS5 on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
        )
    }

    fun stop() {
        running.set(false)
        val proc = hysteriaProcess
        hysteriaProcess = null
        if (proc != null) {
            try {
                proc.destroy()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && proc.isAlive) {
                    proc.destroyForcibly()
                }
            } catch (_: Throwable) {
            }
        }
        try {
            logThread?.interrupt()
        } catch (_: Throwable) {
        }
        logThread = null
    }

    companion object {
        const val HYSTERIA_BINARY_NAME = "libhysteria.so"
        const val CONFIG_FILE_NAME = "zivpn_client.json"
        const val DEFAULT_PORT = 5667
        const val DEFAULT_PORT_RANGE = "6000-19999"
        const val DEFAULT_OBFS = "zivpn"
        const val DEFAULT_UP_MBPS = 100
        const val DEFAULT_DOWN_MBPS = 100

        /**
         * Parses a single port (`"5667"`) or range (`"6000-19999"`) into `(primaryPort, normalizedSpec)`.
         */
        fun normalizePortSpec(raw: String?): Pair<Int, String> {
            val clean = raw?.trim().orEmpty()
            if (clean.isBlank()) return DEFAULT_PORT to DEFAULT_PORT.toString()
            if (clean.contains('-')) {
                val parts = clean.split('-', limit = 2)
                val start = parts[0].trim().toIntOrNull()
                val end = parts[1].trim().toIntOrNull()
                if (start != null && end != null && start in 1..65535 && end in 1..65535 && start <= end) {
                    return start to "$start-$end"
                }
            }
            val single = clean.toIntOrNull()
            if (single != null && single in 1..65535) {
                return single to single.toString()
            }
            return DEFAULT_PORT to DEFAULT_PORT.toString()
        }

        fun isValidPortSpec(raw: String?): Boolean {
            val clean = raw?.trim().orEmpty()
            if (clean.isBlank()) return false
            if (clean.contains('-')) {
                val parts = clean.split('-', limit = 2)
                val start = parts[0].trim().toIntOrNull() ?: return false
                val end = parts[1].trim().toIntOrNull() ?: return false
                return start in 1..65535 && end in 1..65535 && start <= end
            }
            val single = clean.toIntOrNull() ?: return false
            return single in 1..65535
        }

        /**
         * Resolves a hostname or IP literal to a clean IP string (preferring IPv4).
         */
        fun resolveServerIp(host: String): String? {
            val clean = host.trim().trimStart('[').trimEnd(']')
            if (clean.isBlank()) return null
            return try {
                val all = InetAddress.getAllByName(clean)
                val chosen = all.firstOrNull { it is Inet4Address } ?: all.firstOrNull()
                chosen?.hostAddress?.substringBefore('%')?.trim()
            } catch (_: Throwable) {
                null
            }
        }

        /**
         * Computes the minimal list of IPv4 CIDR routes covering `0.0.0.0/0` minus `excludeIp/32`.
         * Used on Android API 24–32 where `VpnService.Builder.excludeRoute` is unavailable.
         */
        fun computeIpv4ComplementRoutes(excludeIp: String): List<Pair<String, Int>> {
            val addr = try {
                InetAddress.getByName(excludeIp.trim())
            } catch (_: Throwable) {
                return listOf("0.0.0.0" to 0)
            }
            if (addr !is Inet4Address) return listOf("0.0.0.0" to 0)
            val bytes = addr.address
            val target = ((bytes[0].toLong() and 0xFFL) shl 24) or
                ((bytes[1].toLong() and 0xFFL) shl 16) or
                ((bytes[2].toLong() and 0xFFL) shl 8) or
                (bytes[3].toLong() and 0xFFL)

            val routes = ArrayList<Pair<String, Int>>(32)
            for (prefixLen in 1..32) {
                val bit = 1L shl (32 - prefixLen)
                val siblingNet = (target and (-(bit shl 1) and 0xFFFFFFFFL)) xor (target and bit) xor bit
                val netIp = "${(siblingNet ushr 24) and 0xFFL}." +
                    "${(siblingNet ushr 16) and 0xFFL}." +
                    "${(siblingNet ushr 8) and 0xFFL}." +
                    "${siblingNet and 0xFFL}"
                routes.add(netIp to prefixLen)
            }
            return routes
        }
    }
}
