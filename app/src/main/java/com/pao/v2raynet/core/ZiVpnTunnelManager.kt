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
 * Manages ZiVPN UDP (`zahidbd2/udp-zivpn` modified Hysteria v1 core) tunnels using the native
 * `libhysteria.so` binary extracted into `applicationInfo.nativeLibraryDir`:
 * 1. Writes `zivpn_client.json` in `cacheDir` in official ZiVPN UDP format:
 *    - `server`: `IP:6000-19999` (defaults to `6000-19999` if a single port or blank is supplied;
 *      uses pre-resolved IP so Go's static binary never fails `/etc/resolv.conf` DNS lookups on Android)
 *    - `protocol`: `"udp"`
 *    - `obfs`: user-supplied obfs string, defaulting to `"zivpn"` when blank
 *    - `auth` & `auth_str`: password (both keys included for compatibility)
 *    - `insecure`: `true`
 *    - `up_mbps` / `down_mbps`: `100`
 *    - `socks5`: `{ "listen": "127.0.0.1:10808", "disable_udp": false }`
 * 2. Executes `${applicationInfo.nativeLibraryDir}/libhysteria.so -c <config> client` (with
 *    automatic fallback to `client -c <config>` or `--config <config>` if CLI flags differ) using
 *    Android-safe `HOME`, `TMPDIR`, and `SSL_CERT_DIR` environment variables.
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

        val endpoint = parseEndpoint(node.host, node.portRange, node.port)
        if (endpoint.cleanHost.isBlank()) {
            throw IllegalArgumentException("Server IP / Host is required for ZiVPN UDP")
        }

        val password = node.password?.trim().orEmpty()
        if (password.isBlank()) {
            throw IllegalArgumentException("Password (auth_str) is required for ZiVPN UDP")
        }
        val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() }

        val effectivePortSpec = resolveEffectivePortSpec(endpoint.portSpec)
        val effectiveObfs = obfs ?: DEFAULT_OBFS

        val targetIp = preResolvedIp?.trim()?.takeIf { it.isNotBlank() }
            ?: resolveServerIp(endpoint.cleanHost)
        resolvedServerIp = targetIp

        val serverHostForConfig = targetIp ?: endpoint.cleanHost
        val binaryFile = resolveHysteriaBinary(vpnService.applicationInfo.nativeLibraryDir)

        val configFile = writeClientConfig(
            serverHost = serverHostForConfig,
            portSpec = effectivePortSpec,
            obfs = effectiveObfs,
            password = password
        )

        val candidates = buildCliCandidates(binaryFile, configFile)
        var lastError: Throwable? = null

        for ((index, cmd) in candidates.withIndex()) {
            val argsSummary = cmd.drop(1).joinToString(" ") { arg ->
                if (arg == configFile.absolutePath) configFile.name else arg
            }
            VpnRuntimeState.appendLog(
                "ZIVPN",
                "Starting $HYSTERIA_BINARY_NAME $argsSummary (server=${formatServerAddress(serverHostForConfig, effectivePortSpec)}, protocol=udp, obfs=$effectiveObfs)"
            )

            val process = try {
                ProcessBuilder(cmd)
                    .directory(vpnService.cacheDir)
                    .redirectErrorStream(true)
                    .apply {
                        configureAndroidGoEnv(environment(), vpnService.cacheDir)
                    }
                    .start()
            } catch (t: Throwable) {
                val abis = Build.SUPPORTED_ABIS.joinToString(",")
                throw IllegalStateException(
                    "Failed to execute $HYSTERIA_BINARY_NAME (${binaryFile.absolutePath}, size=${binaryFile.length()}B, canExec=${binaryFile.canExecute()}, abis=[$abis]): ${t.javaClass.simpleName}: ${t.message}",
                    t
                )
            }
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

            try {
                waitForSocksListener(process, recentOutput)
                return
            } catch (err: IllegalStateException) {
                lastError = err
                val errText = synchronized(recentOutput) { recentOutput.toString() }
                val canRetryFlags = index < candidates.lastIndex && isCliFlagError(errText)
                stop()
                if (!canRetryFlags) {
                    throw err
                }
                VpnRuntimeState.appendLog(
                    "ZIVPN",
                    "CLI flags rejected by $HYSTERIA_BINARY_NAME, retrying alternate ZiVPN flag order..."
                )
            }
        }
        throw lastError ?: IllegalStateException("Failed to start $HYSTERIA_BINARY_NAME")
    }

    private fun writeClientConfig(
        serverHost: String,
        portSpec: String,
        obfs: String?,
        password: String
    ): File {
        vpnService.cacheDir.mkdirs()
        val json = buildClientConfigJson(
            serverHost = serverHost,
            portSpec = portSpec,
            obfs = obfs,
            password = password,
            listenHost = ConfigGenerator.LOCAL_SOCKS_HOST,
            listenPort = ConfigGenerator.LOCAL_SOCKS_PORT
        )

        val configFile = File(vpnService.cacheDir, CONFIG_FILE_NAME)
        configFile.writeText(json.toString(), Charsets.UTF_8)
        try {
            configFile.setReadable(true, false)
        } catch (_: Throwable) {
        }

        val redacted = json.deepCopy().apply {
            addProperty("auth", "***")
            addProperty("auth_str", "***")
        }
        VpnRuntimeState.appendLog("ZIVPN", "Generated $CONFIG_FILE_NAME: $redacted")
        return configFile
    }

    private fun waitForSocksListener(process: Process, recentOutput: StringBuilder) {
        repeat(80) {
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

    data class ZiVpnEndpoint(
        val cleanHost: String,
        val primaryPort: Int,
        val portSpec: String
    )

    companion object {
        const val HYSTERIA_BINARY_NAME = "libhysteria.so"
        const val CONFIG_FILE_NAME = "zivpn_client.json"
        const val DEFAULT_PORT = 5667
        const val DEFAULT_PORT_RANGE = "6000-19999"
        const val DEFAULT_OBFS = "zivpn"
        const val DEFAULT_UP_MBPS = 100
        const val DEFAULT_DOWN_MBPS = 100

        /**
         * Resolves and verifies `libhysteria.so` inside `applicationInfo.nativeLibraryDir`.
         */
        fun resolveHysteriaBinary(nativeLibDir: String?): File {
            val dir = nativeLibDir?.takeIf { it.isNotBlank() }
                ?: throw IllegalStateException("Android nativeLibraryDir is unavailable for $HYSTERIA_BINARY_NAME")
            val binaryFile = File(dir, HYSTERIA_BINARY_NAME)
            if (!binaryFile.exists() || binaryFile.length() == 0L) {
                val abis = Build.SUPPORTED_ABIS.joinToString(",")
                throw IllegalStateException(
                    "$HYSTERIA_BINARY_NAME is missing from $dir (abis=[$abis]). " +
                        "Rebuild the APK via GitHub Actions with jniLibs packaging enabled."
                )
            }
            if (!binaryFile.canExecute()) {
                try {
                    binaryFile.setExecutable(true, false)
                } catch (_: Throwable) {
                }
            }
            return binaryFile
        }

        /**
         * Configures Android-safe environment variables for statically linked Go (`GOOS=linux`) binaries.
         */
        fun configureAndroidGoEnv(env: MutableMap<String, String>, cacheDir: File) {
            cacheDir.mkdirs()
            env["HOME"] = cacheDir.absolutePath
            env["TMPDIR"] = cacheDir.absolutePath
            env["SSL_CERT_DIR"] = "/system/etc/security/cacerts"
        }

        /**
         * Formats `host:portSpec`, bracketing bare IPv6 literals automatically.
         */
        fun formatServerAddress(host: String, portSpec: String): String {
            val clean = host.trim().trimStart('[').trimEnd(']')
            return if (clean.contains(':')) {
                "[$clean]:$portSpec"
            } else {
                "$clean:$portSpec"
            }
        }

        /**
         * Returns the CLI argument list candidates for ZiVPN-compatible `libhysteria.so`:
         * prefers `-c <config> client`, then falls back to `client -c <config>` and `--config <config>`.
         */
        fun buildCliCandidates(binaryFile: File, configFile: File): List<List<String>> = listOf(
            listOf(binaryFile.absolutePath, "-c", configFile.absolutePath, "client"),
            listOf(binaryFile.absolutePath, "client", "-c", configFile.absolutePath),
            listOf(binaryFile.absolutePath, "--config", configFile.absolutePath)
        )

        fun isCliFlagError(output: String): Boolean {
            if (output.isBlank()) return false
            val lower = output.lowercase()
            return lower.contains("unknown shorthand flag") ||
                lower.contains("unknown flag") ||
                lower.contains("unknown command") ||
                lower.contains("flag provided but not defined") ||
                lower.contains("usage:")
        }

        /**
         * Resolves the effective ZiVPN port specification for `zivpn_client.json`.
         * Preserves explicit port-hopping ranges (e.g. `6000-19999`, `20000-50000`) and
         * defaults blank or single-port values to `6000-19999`.
         */
        fun resolveEffectivePortSpec(portSpec: String?): String {
            val clean = portSpec?.trim().orEmpty()
            if (clean.contains('-') || clean.contains(',')) {
                val normalized = normalizePortSpec(clean).second
                if (normalized.contains('-') || normalized.contains(',')) {
                    return normalized
                }
            }
            return DEFAULT_PORT_RANGE
        }

        /**
         * Builds the official ZiVPN UDP client JSON configuration:
         * - `server`: `<IP>:6000-19999` (defaults to `6000-19999` when blank or single port)
         * - `protocol`: `"udp"`
         * - `obfs`: defaults to `"zivpn"` when blank
         * - `auth` and `auth_str`: password (both keys included for compatibility)
         * - `insecure`: `true`, `up_mbps`: `100`, `down_mbps`: `100`
         * - `socks5`: `{ "listen": "127.0.0.1:10808", "disable_udp": false }`
         */
        fun buildClientConfigJson(
            serverHost: String,
            portSpec: String,
            obfs: String?,
            password: String,
            listenHost: String = ConfigGenerator.LOCAL_SOCKS_HOST,
            listenPort: Int = ConfigGenerator.LOCAL_SOCKS_PORT
        ): JsonObject {
            val effectivePortSpec = resolveEffectivePortSpec(portSpec)
            val cleanObfs = obfs?.trim()?.takeIf { it.isNotBlank() } ?: DEFAULT_OBFS
            val cleanPassword = password.trim()
            return JsonObject().apply {
                addProperty("server", formatServerAddress(serverHost, effectivePortSpec))
                addProperty("protocol", "udp")
                addProperty("obfs", cleanObfs)
                addProperty("auth", cleanPassword)
                addProperty("auth_str", cleanPassword)
                addProperty("insecure", true)
                addProperty("up_mbps", DEFAULT_UP_MBPS)
                addProperty("down_mbps", DEFAULT_DOWN_MBPS)
                add("socks5", JsonObject().apply {
                    addProperty("listen", "$listenHost:$listenPort")
                    addProperty("disable_udp", false)
                })
            }
        }

        /**
         * Parses host + optional portRange/port (including embedded `IP:6000-19999` or `[IPv6]:6000-19999`).
         */
        fun parseEndpoint(
            rawHost: String,
            rawPortRange: String? = null,
            fallbackPort: Int = DEFAULT_PORT
        ): ZiVpnEndpoint {
            var host = rawHost.trim()
            var embeddedPortSpec: String? = null

            if (host.startsWith("[")) {
                val closeIdx = host.indexOf(']')
                if (closeIdx > 0) {
                    val after = host.substring(closeIdx + 1).trim()
                    host = host.substring(1, closeIdx).trim()
                    if (after.startsWith(":") && after.length > 1) {
                        embeddedPortSpec = after.substring(1).trim()
                    }
                }
            } else {
                val firstColon = host.indexOf(':')
                val lastColon = host.lastIndexOf(':')
                if (firstColon > 0 && firstColon == lastColon) {
                    val maybeSpec = host.substring(lastColon + 1).trim()
                    if (isValidPortSpec(maybeSpec)) {
                        embeddedPortSpec = maybeSpec
                        host = host.substring(0, lastColon).trim()
                    }
                }
            }

            val rawSpec = rawPortRange?.trim()?.takeIf { it.isNotBlank() }
                ?: embeddedPortSpec?.takeIf { it.isNotBlank() }
                ?: if (fallbackPort in 1..65535) fallbackPort.toString() else DEFAULT_PORT.toString()
            val (primaryPort, normalizedSpec) = normalizePortSpec(rawSpec)
            return ZiVpnEndpoint(
                cleanHost = host,
                primaryPort = primaryPort,
                portSpec = normalizedSpec
            )
        }

        /**
         * Parses a single port (`"5667"`), port-hopping range (`"6000-19999"` or `"6000:19999"`),
         * or comma-separated multi-port list (`"5667,6000-19999"`) into `(primaryPort, normalizedSpec)`.
         */
        fun normalizePortSpec(raw: String?): Pair<Int, String> {
            val clean = raw?.trim().orEmpty()
            if (clean.isBlank()) return DEFAULT_PORT to DEFAULT_PORT.toString()
            val segments = clean.split(',').mapNotNull { seg ->
                val token = seg.trim().replace(':', '-')
                if (token.isBlank()) return@mapNotNull null
                if (token.contains('-')) {
                    val parts = token.split('-', limit = 2)
                    val start = parts[0].trim().toIntOrNull()
                    val end = parts[1].trim().toIntOrNull()
                    if (start != null && end != null && start in 1..65535 && end in 1..65535 && start <= end) {
                        start to "$start-$end"
                    } else {
                        null
                    }
                } else {
                    val single = token.toIntOrNull()
                    if (single != null && single in 1..65535) {
                        single to single.toString()
                    } else {
                        null
                    }
                }
            }
            if (segments.isEmpty()) return DEFAULT_PORT to DEFAULT_PORT.toString()
            return segments.first().first to segments.joinToString(",") { it.second }
        }

        fun isValidPortSpec(raw: String?): Boolean {
            val clean = raw?.trim().orEmpty()
            if (clean.isBlank()) return false
            val partsList = clean.split(',')
            if (partsList.isEmpty()) return false
            return partsList.all { rawSeg ->
                val token = rawSeg.trim().replace(':', '-')
                if (token.isBlank()) {
                    false
                } else if (token.contains('-')) {
                    val parts = token.split('-', limit = 2)
                    val start = parts[0].trim().toIntOrNull() ?: return@all false
                    val end = parts[1].trim().toIntOrNull() ?: return@all false
                    start in 1..65535 && end in 1..65535 && start <= end
                } else {
                    val single = token.toIntOrNull() ?: return@all false
                    single in 1..65535
                }
            }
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
