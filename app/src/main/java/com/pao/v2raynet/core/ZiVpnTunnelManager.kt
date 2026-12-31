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
 * Exception carrying full untruncated `libhysteria.so` diagnostics (stderr/stdout + `-h` output)
 * so the UI can display a scrollable `AlertDialog` instead of a truncated `Toast`.
 */
class ZiVpnExecutionException(
    message: String,
    val diagnostic: TunnelDiagnosticError
) : IllegalStateException(message)

/**
 * Manages ZiVPN UDP (`zahidbd2/udp-zivpn` / `libuz.so` modified Hysteria core) tunnels using the
 * native `libhysteria.so` binary extracted into `applicationInfo.nativeLibraryDir`:
 * 1. Runs `libhysteria.so -h` (capturing BOTH stdout & stderr) before connecting to detect
 *    whether `-c` (JSON config mode) or `-s`/`-k`/`-o`/`-l` (short CLI flag mode) is supported.
 *    Never launches the unsupported `--server` flag.
 * 2. Writes a strict minimal `zivpn_client.json` (`server`, `obfs`, `auth`, `socks5.listen`,
 *    `insecure`) with NO extra unknown fields so strict Go JSON unmarshalers succeed.
 * 3. Captures full `stdout` + `stderr` output across attempts and waits 4 seconds for
 *    `127.0.0.1:10808`; on failure throws [ZiVpnExecutionException] with both the full run output
 *    and the full `-h` output for display in a scrollable `AlertDialog`.
 */
class ZiVpnTunnelManager(private val vpnService: VpnService) {

    @Volatile
    private var hysteriaProcess: Process? = null

    @Volatile
    private var logThread: Thread? = null

    @Volatile
    var resolvedServerIp: String? = null
        private set

    @Volatile
    private var lastOutputSnapshot: String = ""

    @Volatile
    private var lastHelpOutput: String = ""

    private val running = AtomicBoolean(false)

    fun isAlive(): Boolean = running.get() && (hysteriaProcess?.isAlive == true)

    fun getLastDiagnosticOutput(): String = lastOutputSnapshot

    fun getLastHelpOutput(): String = lastHelpOutput

    fun start(node: ServerNode, preResolvedIp: String? = null) {
        stop()
        lastOutputSnapshot = ""
        lastHelpOutput = ""

        val endpoint = parseEndpoint(node.host, node.portRange, node.port)
        if (endpoint.cleanHost.isBlank()) {
            throw IllegalArgumentException("Server IP / Host is required for ZiVPN UDP")
        }

        val password = node.password?.trim().orEmpty()
        if (password.isBlank()) {
            throw IllegalArgumentException("Password (auth) is required for ZiVPN UDP")
        }
        val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() }

        val effectivePortSpec = resolveEffectivePortSpec(endpoint.portSpec)
        val effectiveObfs = obfs ?: DEFAULT_OBFS

        val targetIp = preResolvedIp?.trim()?.takeIf { it.isNotBlank() }
            ?: resolveServerIp(endpoint.cleanHost)
        resolvedServerIp = targetIp

        val serverHostForConfig = targetIp ?: endpoint.cleanHost
        val serverAddress = formatServerAddress(serverHostForConfig, effectivePortSpec)
        val listenAddress = "${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}"
        val binaryFile = resolveHysteriaBinary(vpnService.applicationInfo.nativeLibraryDir)

        val configFile = writeClientConfig(
            serverHost = serverHostForConfig,
            portSpec = effectivePortSpec,
            obfs = effectiveObfs,
            password = password
        )

        val binaryScan = scanBinaryStrings(binaryFile)
        val helpOutput = probeHelpOutput(binaryFile, vpnService.filesDir)
        val combinedHelpAndHints = buildString {
            if (helpOutput.isNotBlank()) {
                append(helpOutput)
            } else {
                append("(empty output from $HYSTERIA_BINARY_NAME -h)")
            }
            if (binaryScan.hintText.isNotBlank()) {
                append("\n\n=== BINARY STRINGS (near wtf!!!No Idea / ZIVPN) ===\n")
                append(binaryScan.hintText)
            }
        }
        lastHelpOutput = combinedHelpAndHints
        if (helpOutput.isNotBlank()) {
            val helpSnippet = helpOutput
                .lineSequence()
                .map { it.trim() }
                .filter { it.isNotEmpty() }
                .take(12)
                .joinToString(" | ")
                .take(600)
            VpnRuntimeState.appendLog("ZIVPN", "$HYSTERIA_BINARY_NAME -h: $helpSnippet")
        } else {
            VpnRuntimeState.appendLog("ZIVPN", "$HYSTERIA_BINARY_NAME -h returned no output")
        }
        if (binaryScan.discoveredSubcommand != null) {
            VpnRuntimeState.appendLog(
                "ZIVPN",
                "Binary scan detected candidate subcommand: ${binaryScan.discoveredSubcommand}"
            )
        }

        val jsonContent = configFile.readText(Charsets.UTF_8)
        val candidates = buildCliCandidates(
            binaryFile = binaryFile,
            configFile = configFile,
            helpOutput = helpOutput,
            serverAddress = serverAddress,
            inlineConfigJson = jsonContent,
            discoveredSubcommand = binaryScan.discoveredSubcommand
        )
        val transcript = StringBuilder()
        var lastError: ZiVpnExecutionException? = null

        for ((index, cmd) in candidates.withIndex()) {
            val cmdSummary = formatCommandForLog(cmd, configFile, password)
            VpnRuntimeState.appendLog(
                "ZIVPN",
                "Starting [${index + 1}/${candidates.size}] $cmdSummary (server=$serverAddress, obfs=$effectiveObfs)"
            )

            val process = try {
                ProcessBuilder(cmd)
                    .directory(vpnService.filesDir)
                    .redirectErrorStream(true)
                    .apply {
                        configureAndroidGoEnv(environment(), vpnService.filesDir)
                    }
                    .start()
            } catch (t: Throwable) {
                val abis = Build.SUPPORTED_ABIS.joinToString(",")
                val execMsg = "Failed to execute $HYSTERIA_BINARY_NAME (${binaryFile.absolutePath}, size=${binaryFile.length()}B, canExec=${binaryFile.canExecute()}, abis=[$abis]): ${t.javaClass.simpleName}: ${t.message}"
                throw ZiVpnExecutionException(
                    execMsg,
                    TunnelDiagnosticError(
                        title = "ZiVPN Execution Failed",
                        command = cmdSummary,
                        exitStatus = "Process launch failed",
                        processOutput = execMsg,
                        helpOutput = helpOutput.ifBlank { "(empty output from $HYSTERIA_BINARY_NAME -h)" }
                    )
                )
            }
            hysteriaProcess = process
            running.set(true)

            val recentOutput = StringBuilder()
            val readerThread = Thread({
                try {
                    process.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                        var line = reader.readLine()
                        while (line != null) {
                            val trimmed = redactSecrets(line.trim(), password)
                            if (trimmed.isNotEmpty()) {
                                synchronized(recentOutput) {
                                    if (recentOutput.length < MAX_CAPTURED_OUTPUT_CHARS) {
                                        if (recentOutput.isNotEmpty()) recentOutput.append('\n')
                                        recentOutput.append(trimmed)
                                        lastOutputSnapshot = recentOutput.toString()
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
            logThread = readerThread

            try {
                waitForSocksListener(
                    process = process,
                    recentOutput = recentOutput,
                    readerThread = readerThread,
                    helpOutput = combinedHelpAndHints,
                    cmdSummary = cmdSummary
                )
                return
            } catch (err: ZiVpnExecutionException) {
                val errText = synchronized(recentOutput) { recentOutput.toString().trim() }
                if (transcript.isNotEmpty()) transcript.append("\n\n")
                transcript.append("Attempt ${index + 1}/${candidates.size}: $cmdSummary\n")
                transcript.append("${err.diagnostic.exitStatus}\n")
                transcript.append(errText.ifBlank { "(no stdout/stderr output)" })

                val fullErr = ZiVpnExecutionException(
                    err.message ?: "ZiVPN failed",
                    err.diagnostic.copy(processOutput = transcript.toString())
                )
                lastError = fullErr

                val canRetryFlags = index < candidates.lastIndex && isCliFlagError(errText)
                stop()
                if (!canRetryFlags) {
                    throw fullErr
                }
                VpnRuntimeState.appendLog(
                    "ZIVPN",
                    "CLI flags rejected by $HYSTERIA_BINARY_NAME, retrying next supported syntax..."
                )
            }
        }
        throw lastError ?: ZiVpnExecutionException(
            "Failed to start $HYSTERIA_BINARY_NAME",
            TunnelDiagnosticError(
                title = "ZiVPN Failed",
                command = HYSTERIA_BINARY_NAME,
                exitStatus = "No candidate succeeded",
                processOutput = transcript.toString().ifBlank { "(no stdout/stderr output)" },
                helpOutput = helpOutput.ifBlank { "(empty output from $HYSTERIA_BINARY_NAME -h)" }
            )
        )
    }

    private fun writeClientConfig(
        serverHost: String,
        portSpec: String,
        obfs: String?,
        password: String
    ): File {
        vpnService.filesDir.mkdirs()
        val json = buildClientConfigJson(
            serverHost = serverHost,
            portSpec = portSpec,
            obfs = obfs,
            password = password,
            listenHost = ConfigGenerator.LOCAL_SOCKS_HOST,
            listenPort = ConfigGenerator.LOCAL_SOCKS_PORT
        )

        val configFile = File(vpnService.filesDir, CONFIG_FILE_NAME)
        configFile.writeText(json.toString(), Charsets.UTF_8)
        try {
            configFile.setReadable(true, false)
        } catch (_: Throwable) {
        }

        val redacted = json.deepCopy().apply {
            addProperty("auth", "***")
        }
        VpnRuntimeState.appendLog("ZIVPN", "Generated ${configFile.absolutePath}: $redacted")
        return configFile
    }

    private fun waitForSocksListener(
        process: Process,
        recentOutput: StringBuilder,
        readerThread: Thread,
        helpOutput: String,
        cmdSummary: String
    ) {
        val deadlineMs = System.currentTimeMillis() + SOCKS_WAIT_TIMEOUT_MS
        while (System.currentTimeMillis() < deadlineMs) {
            if (!process.isAlive) {
                try {
                    readerThread.join(400L)
                } catch (_: InterruptedException) {
                }
                val exitCode = try {
                    process.exitValue()
                } catch (_: Throwable) {
                    -1
                }
                val errText = synchronized(recentOutput) { recentOutput.toString().trim() }
                val exitStatus = "Exit code: $exitCode"
                val detail = errText.ifBlank { "(no stdout/stderr output)" }
                throw ZiVpnExecutionException(
                    "$HYSTERIA_BINARY_NAME exited (code=$exitCode)",
                    TunnelDiagnosticError(
                        title = "ZiVPN Error (code=$exitCode)",
                        command = cmdSummary,
                        exitStatus = exitStatus,
                        processOutput = detail,
                        helpOutput = helpOutput.ifBlank { "(empty output from $HYSTERIA_BINARY_NAME -h)" }
                    )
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
                        100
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
            Thread.sleep(100L)
        }
        try {
            readerThread.join(250L)
        } catch (_: InterruptedException) {
        }
        val exitStatus = if (process.isAlive) {
            "Timed out after 4s (process still running)"
        } else {
            val code = try { process.exitValue() } catch (_: Throwable) { -1 }
            "Timed out after 4s (exit code=$code)"
        }
        val errText = synchronized(recentOutput) { recentOutput.toString().trim() }
        val detail = errText.ifBlank { "(no stdout/stderr output)" }
        throw ZiVpnExecutionException(
            "ZiVPN timeout (4s) on ${ConfigGenerator.LOCAL_SOCKS_HOST}:${ConfigGenerator.LOCAL_SOCKS_PORT}",
            TunnelDiagnosticError(
                title = "ZiVPN Timeout (4s)",
                command = cmdSummary,
                exitStatus = exitStatus,
                processOutput = detail,
                helpOutput = helpOutput.ifBlank { "(empty output from $HYSTERIA_BINARY_NAME -h)" }
            )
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
        const val SOCKS_WAIT_TIMEOUT_MS = 4000L
        private const val HELP_PROBE_TIMEOUT_MS = 2500L
        private const val MAX_CAPTURED_OUTPUT_CHARS = 16384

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
         * Probes `libhysteria.so -h` (falling back to `--help`, plus `client -h` when a `client`
         * subcommand exists) so startup automatically selects the exact flags supported by the
         * bundled binary.
         */
        fun probeHelpOutput(binaryFile: File, cacheDir: File): String {
            var output = runQuickHelpCommand(listOf(binaryFile.absolutePath, "-h"), cacheDir)
            if (output.isBlank()) {
                output = runQuickHelpCommand(listOf(binaryFile.absolutePath, "--help"), cacheDir)
            }
            if (hasSubcommand(output, "client") && !hasAnyFlag(output, listOf("--server", "-s", "-c", "--config"))) {
                val clientHelp = runQuickHelpCommand(listOf(binaryFile.absolutePath, "client", "-h"), cacheDir)
                if (clientHelp.isNotBlank()) {
                    output = "$output\n$clientHelp"
                }
            }
            return output.trim()
        }

        private fun runQuickHelpCommand(cmd: List<String>, cacheDir: File): String {
            var proc: Process? = null
            return try {
                proc = ProcessBuilder(cmd)
                    .directory(cacheDir)
                    .redirectErrorStream(true)
                    .apply { configureAndroidGoEnv(environment(), cacheDir) }
                    .start()

                val buf = StringBuilder()
                val reader = Thread({
                    try {
                        proc.inputStream.bufferedReader(Charsets.UTF_8).use { r ->
                            var line = r.readLine()
                            while (line != null && buf.length < MAX_CAPTURED_OUTPUT_CHARS) {
                                if (buf.isNotEmpty()) buf.append('\n')
                                buf.append(line)
                                line = r.readLine()
                            }
                        }
                    } catch (_: Throwable) {
                    }
                }, "zivpn-help-probe").apply {
                    isDaemon = true
                    start()
                }

                val deadline = System.currentTimeMillis() + HELP_PROBE_TIMEOUT_MS
                while (proc.isAlive && System.currentTimeMillis() < deadline) {
                    Thread.sleep(50L)
                }
                if (proc.isAlive) {
                    proc.destroy()
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && proc.isAlive) {
                        proc.destroyForcibly()
                    }
                }
                try { reader.join(250L) } catch (_: InterruptedException) {}
                buf.toString().trim()
            } catch (_: Throwable) {
                ""
            } finally {
                try {
                    if (proc != null && proc.isAlive) {
                        proc.destroy()
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && proc.isAlive) {
                            proc.destroyForcibly()
                        }
                    }
                } catch (_: Throwable) {
                }
            }
        }

        private fun hasFlag(help: String, flag: String): Boolean {
            if (help.isBlank()) return false
            val regex = Regex("(^|[\\s,\\[|(])${Regex.escape(flag)}(?=[\\s=,\\]|):]|$)", RegexOption.MULTILINE)
            return regex.containsMatchIn(help)
        }

        private fun hasAnyFlag(help: String, flags: List<String>): Boolean =
            flags.any { hasFlag(help, it) }

        private fun hasSubcommand(help: String, name: String): Boolean {
            if (help.isBlank()) return false
            val regex = Regex("(?im)^\\s*${Regex.escape(name)}(\\s+|$)")
            return regex.containsMatchIn(help)
        }

        data class BinaryScanResult(
            val hintText: String,
            val discoveredSubcommand: String?
        )

        @Volatile
        private var cachedBinaryScanKey: String? = null

        @Volatile
        private var cachedBinaryScanResult: BinaryScanResult? = null

        /**
         * Scans `libhysteria.so` bytes in streaming 256KB chunks (with overlap) for printable ASCII
         * strings around `"wtf!!!No Idea"`, `"UDP tunneling from ZIVPN"`, and Go CLI usage cues.
         */
        fun scanBinaryStrings(binaryFile: File): BinaryScanResult {
            val key = "${binaryFile.absolutePath}:${binaryFile.length()}:${binaryFile.lastModified()}"
            if (cachedBinaryScanKey == key && cachedBinaryScanResult != null) {
                return cachedBinaryScanResult!!
            }

            val anchors = listOf(
                "wtf!!!No Idea",
                "UDP tunneling from ZIVPN",
                "Authors: ZI",
                "Usage of "
            )
            val collected = LinkedHashSet<String>()
            var discoveredSub: String? = null
            val chunkSize = 256 * 1024
            val overlap = 2048

            try {
                val carry = ByteArray(overlap)
                var carryLen = 0
                val readBuf = ByteArray(chunkSize)
                binaryFile.inputStream().use { inp ->
                    while (true) {
                        val n = inp.read(readBuf)
                        if (n <= 0) break
                        val total = carryLen + n
                        val window = ByteArray(total)
                        if (carryLen > 0) System.arraycopy(carry, 0, window, 0, carryLen)
                        System.arraycopy(readBuf, 0, window, carryLen, n)

                        val text = String(window, Charsets.ISO_8859_1)
                        for (anchor in anchors) {
                            var searchFrom = 0
                            while (collected.size < 60) {
                                val idx = text.indexOf(anchor, searchFrom, ignoreCase = false)
                                if (idx < 0) break
                                val start = (idx - 320).coerceAtLeast(0)
                                val end = (idx + anchor.length + 480).coerceAtMost(window.size)
                                val strings = extractPrintableRuns(window, start, end)
                                for (s in strings) {
                                    if (collected.size >= 60) break
                                    if (s.length in 3..140) {
                                        collected.add(s)
                                        if (discoveredSub == null) {
                                            val candidate = s.trim()
                                            if (candidate.matches(Regex("^[a-z][a-z0-9_-]{2,15}$")) &&
                                                candidate !in setOf("udp", "tcp", "true", "false", "json", "http", "https", "info", "warn", "error", "fatal", "debug", "socks", "socks5", "config", "server")
                                            ) {
                                                if (anchor == "wtf!!!No Idea" || candidate in setOf("zivpn", "hy", "uz", "run", "start", "tunnel", "proxy", "connect")) {
                                                    discoveredSub = candidate
                                                }
                                            }
                                        }
                                    }
                                }
                                searchFrom = idx + anchor.length
                            }
                        }

                        if (n >= overlap) {
                            System.arraycopy(readBuf, n - overlap, carry, 0, overlap)
                            carryLen = overlap
                        } else {
                            val keep = total.coerceAtMost(overlap)
                            System.arraycopy(window, total - keep, carry, 0, keep)
                            carryLen = keep
                        }
                        if (collected.size >= 60) break
                    }
                }
            } catch (_: Throwable) {
            }

            val result = BinaryScanResult(
                hintText = collected.joinToString("\n"),
                discoveredSubcommand = discoveredSub
            )
            cachedBinaryScanKey = key
            cachedBinaryScanResult = result
            return result
        }

        private fun extractPrintableRuns(bytes: ByteArray, from: Int, to: Int): List<String> {
            val out = mutableListOf<String>()
            val cur = StringBuilder()
            for (i in from until to) {
                val b = bytes[i].toInt() and 0xFF
                if (b in 0x20..0x7E) {
                    cur.append(b.toChar())
                } else {
                    if (cur.length >= 4) {
                        out.add(cur.toString().trim())
                    }
                    cur.setLength(0)
                }
            }
            if (cur.length >= 4) {
                out.add(cur.toString().trim())
            }
            return out
        }

        /**
         * Builds prioritized, deduplicated ZIVPN 1.5.0 (`libuz.so` / `Authors: ZI`) invocation
         * patterns in exact order:
         * - Pattern A: `libhysteria.so -c <zivpn_client.json>` (root default, no `client` subcommand)
         * - Pattern B: `libhysteria.so --config <zivpn_client.json>`
         * - Pattern C: `libhysteria.so zivpn -c <zivpn_client.json>`
         * - Pattern D: Discovered subcommand (if scanned from binary) and inline JSON (`-s`/`--config`)
         *   variants, followed by legacy `client` subcommand fallbacks.
         */
        fun buildCliCandidates(
            binaryFile: File,
            configFile: File,
            helpOutput: String = "",
            serverAddress: String = "",
            inlineConfigJson: String = "",
            discoveredSubcommand: String? = null
        ): List<List<String>> {
            val bin = binaryFile.absolutePath
            val cfg = configFile.absolutePath
            val candidates = LinkedHashSet<List<String>>()

            // Pattern A: ZIVPN 1.5.0 / libuz.so standard (-c directly on root command)
            candidates.add(listOf(bin, "-c", cfg))
            // Pattern B: --config directly on root command
            candidates.add(listOf(bin, "--config", cfg))
            // Pattern C: zivpn subcommand with -c
            candidates.add(listOf(bin, "zivpn", "-c", cfg))

            // Pattern D: Binary-discovered subcommand & inline JSON config variants
            val sub = discoveredSubcommand?.trim()?.takeIf { it.isNotBlank() && it != "zivpn" && it != "client" }
            if (sub != null) {
                candidates.add(listOf(bin, sub, "-c", cfg))
                candidates.add(listOf(bin, sub, "--config", cfg))
            }
            val compactJson = inlineConfigJson.trim()
            if (compactJson.isNotBlank()) {
                if (serverAddress.isNotBlank()) {
                    candidates.add(listOf(bin, "-s", serverAddress, "--config", compactJson))
                }
                candidates.add(listOf(bin, "--config", compactJson))
                candidates.add(listOf(bin, "-c", compactJson))
            }

            // Legacy Hysteria v1 subcommand fallbacks (tried only if A-D reject flags/mode)
            if (helpOutput.isNotBlank() && hasSubcommand(helpOutput, "client")) {
                candidates.add(listOf(bin, "client", "-c", cfg))
                candidates.add(listOf(bin, "-c", cfg, "client"))
            }
            candidates.add(listOf(bin, "client", "-c", cfg))
            candidates.add(listOf(bin, "-c", cfg, "client"))
            candidates.add(listOf(bin, "client", "--config", cfg))
            candidates.add(listOf(bin, "--config", cfg, "client"))

            return candidates.toList()
        }

        fun formatCommandForLog(cmd: List<String>, configFile: File, password: String): String {
            val secretFlags = setOf("--key", "-k", "--auth", "--auth_str", "--password")
            val out = mutableListOf<String>()
            var maskNext = false
            for ((idx, arg) in cmd.withIndex()) {
                when {
                    idx == 0 -> out.add(HYSTERIA_BINARY_NAME)
                    maskNext -> {
                        out.add("***")
                        maskNext = false
                    }
                    arg in secretFlags -> {
                        out.add(arg)
                        maskNext = true
                    }
                    arg == configFile.absolutePath -> out.add(configFile.name)
                    arg.trimStart().startsWith("{") -> out.add("<inline-json>")
                    else -> out.add(redactSecrets(arg, password))
                }
            }
            return out.joinToString(" ")
        }

        fun redactSecrets(text: String, password: String): String {
            if (text.isBlank() || password.length < 4) return text
            return text.replace(password, "***")
        }

        fun isCliFlagError(output: String): Boolean {
            if (output.isBlank()) return false
            val lower = output.lowercase()
            return lower.contains("wtf!!!no idea") ||
                lower.contains("wtf!") ||
                lower.contains("no idea") ||
                lower.contains("unknown shorthand flag") ||
                lower.contains("unknown flag") ||
                lower.contains("unknown command") ||
                lower.contains("flag provided but not defined") ||
                lower.contains("invalid option") ||
                lower.contains("unrecognized option") ||
                lower.contains("no such option") ||
                lower.contains("usage:") ||
                lower.contains("available commands:")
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

        const val DEFAULT_RECV_WINDOW_CONN = 131072
        const val DEFAULT_RECV_WINDOW = 33554432

        /**
         * Builds the exact ZiVPN 1.5.0 (`zahidbd2/udp-zivpn`) client JSON configuration:
         * - `server`: `"<IP>:6000-19999"`
         * - `obfs`: `"zivpn"` (defaults to `"zivpn"` when blank)
         * - `auth`: `"<password>"`
         * - `socks5`: `{ "listen": "127.0.0.1:10808" }`
         * - `insecure`: `true`
         * - `recv_window_conn`: `131072`, `recv_window`: `33554432`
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
                addProperty("obfs", cleanObfs)
                addProperty("auth", cleanPassword)
                add("socks5", JsonObject().apply {
                    addProperty("listen", "$listenHost:$listenPort")
                })
                addProperty("insecure", true)
                addProperty("recv_window_conn", DEFAULT_RECV_WINDOW_CONN)
                addProperty("recv_window", DEFAULT_RECV_WINDOW)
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
         * Returns literal IPv4 addresses immediately without blocking on DNS.
         */
        fun resolveServerIp(host: String): String? {
            val clean = host.trim().trimStart('[').trimEnd(']')
            if (clean.isBlank()) return null
            if (clean.matches(Regex("^\\d{1,3}(\\.\\d{1,3}){3}$"))) {
                return clean
            }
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
