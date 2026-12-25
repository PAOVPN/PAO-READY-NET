package com.pao.v2raynet.core

import android.net.Network
import android.net.VpnService
import com.jcraft.jsch.SocketFactory
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.PushbackInputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.Collections
import java.util.WeakHashMap
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Custom JSch [SocketFactory] supporting:
 * 1. VpnService.protect(socket) loop prevention on raw TCP sockets.
 * 2. Optional HTTP Proxy host:port routing (defaulting to SSH host:port).
 * 3. Optional TLS/SSL + SNI handshake (for port 443 / SSL+Payload / WS-TLS).
 * 4. HTTP Injector / SocksHttp custom payload expansion:
 *    - `[crlf]`, `\r\n`, `[lfcr]`, `[cr]`, `[lf]`
 *    - Normalizes `Upgrade: [ua]`, `Upgrade:[ua]`, and `Upgrade:User-Agent:` to `Upgrade: websocket` + `Connection: Upgrade`
 *    - Automatically injects `Connection: Upgrade` before `\r\n\r\n` when `Upgrade: websocket` is present without `Connection:`
 *    - `[host]`, `[port]`, `[host_port]`, `[ssh]`, `[sni]`, `[protocol]`, `[ua]`, `[raw]`, `[netData]`
 *    - `[split]` and `[delay_split]` chunked flush with 150ms pause
 * 5. Exact byte-by-byte HTTP response header reader (handles multi-request pipelined responses
 *    and preserves subsequent SSH-2.0 banner bytes).
 */
class PayloadSocketFactory(
    private val vpnService: VpnService?,
    private val sshHost: String,
    private val sshPort: Int,
    private val proxyHost: String?,
    private val proxyPort: Int?,
    private val rawPayload: String?,
    private val sniHost: String?,
    private val useTls: Boolean,
    private val handshakeTimeoutMs: Int = HANDSHAKE_TIMEOUT_MS,
    private val verboseLogging: Boolean = true,
    private val bindNetwork: Network? = null
) : SocketFactory {

    private val socketInputStreams =
        Collections.synchronizedMap(WeakHashMap<Socket, PushbackInputStream>())

    override fun createSocket(host: String, port: Int): Socket {
        val targetSshHost = sshHost.ifBlank { host }.trim()
        val targetSshPort = if (sshPort in 1..65535) sshPort else port.coerceIn(1, 65535)

        val cleanProxyHost = proxyHost?.trim()?.takeIf { it.isNotBlank() }
        val connectHost = cleanProxyHost ?: targetSshHost
        val connectPort = if (cleanProxyHost != null) {
            proxyPort?.takeIf { it in 1..65535 } ?: targetSshPort
        } else {
            targetSshPort
        }

        if (verboseLogging) {
            VpnRuntimeState.appendLog(
                "CORE",
                "Connecting SSH socket -> $connectHost:$connectPort (target=$targetSshHost:$targetSshPort, tls=$useTls)"
            )
        }

        val tcpSocket = Socket()
        if (vpnService != null) {
            vpnService.protect(tcpSocket)
        } else if (bindNetwork != null) {
            try {
                bindNetwork.bindSocket(tcpSocket)
            } catch (_: Throwable) {
            }
        }
        tcpSocket.tcpNoDelay = true
        tcpSocket.keepAlive = true
        tcpSocket.soTimeout = handshakeTimeoutMs
        tcpSocket.connect(InetSocketAddress(connectHost, connectPort), handshakeTimeoutMs)

        val effectiveSocket: Socket = if (useTls) {
            val sniName = sniHost?.trim()?.takeIf { it.isNotBlank() } ?: connectHost
            val sslFactory = SSLSocketFactory.getDefault() as SSLSocketFactory
            val sslSocket = sslFactory.createSocket(
                tcpSocket,
                connectHost,
                connectPort,
                true
            ) as SSLSocket
            try {
                val params = sslSocket.sslParameters
                if (!isIpLiteral(sniName)) {
                    params.serverNames = listOf(SNIHostName(sniName))
                    sslSocket.sslParameters = params
                }
            } catch (_: Throwable) {
                // Fallback if platform rejects SNIHostName
            }
            sslSocket.soTimeout = handshakeTimeoutMs
            sslSocket.startHandshake()
            if (verboseLogging) {
                VpnRuntimeState.appendLog("INFO", "TLS/SNI handshake complete (SNI=$sniName)")
            }
            sslSocket
        } else {
            tcpSocket
        }

        val pushbackInput = PushbackInputStream(effectiveSocket.getInputStream(), PUSHBACK_BUFFER_SIZE)
        socketInputStreams[effectiveSocket] = pushbackInput

        val payloadTemplate = rawPayload?.takeIf { it.isNotBlank() }
            ?: if (cleanProxyHost != null && !useTls) {
                "CONNECT [host_port] [protocol][crlf]Host: [host_port][crlf][crlf]"
            } else {
                null
            }

        if (!payloadTemplate.isNullOrBlank()) {
            executeHttpPayloadHandshake(
                socket = effectiveSocket,
                input = pushbackInput,
                template = payloadTemplate,
                sshHost = targetSshHost,
                sshPort = targetSshPort,
                sniHost = sniHost?.trim()?.takeIf { it.isNotBlank() } ?: targetSshHost
            )
        } else {
            if (verboseLogging) {
                VpnRuntimeState.appendLog("INFO", "Direct SSH socket ready (no HTTP payload)")
            }
        }

        // Clear handshake read timeout before passing stream to JSch session
        effectiveSocket.soTimeout = 0
        return effectiveSocket
    }

    override fun getInputStream(socket: Socket): InputStream =
        socketInputStreams[socket] ?: socket.getInputStream()

    override fun getOutputStream(socket: Socket): OutputStream = socket.getOutputStream()

    private fun executeHttpPayloadHandshake(
        socket: Socket,
        input: PushbackInputStream,
        template: String,
        sshHost: String,
        sshPort: Int,
        sniHost: String
    ) {
        val out = socket.getOutputStream()

        val expanded = expandPayloadPlaceholders(template, sshHost, sshPort, sniHost)
        val requestCount = countHttpRequests(expanded)
        val chunks = SPLIT_TAG_REGEX.split(expanded)

        if (verboseLogging) {
            VpnRuntimeState.appendLog(
                "INFO",
                "Sending HTTP payload ($requestCount request${if (requestCount > 1) "s" else ""}, ${chunks.size} chunk${if (chunks.size > 1) "s" else ""})..."
            )
        }

        chunks.forEachIndexed { index, chunk ->
            if (chunk.isNotEmpty()) {
                out.write(chunk.toByteArray(Charsets.ISO_8859_1))
                out.flush()
            }
            if (index < chunks.lastIndex) {
                Thread.sleep(SPLIT_DELAY_MS)
            }
        }

        var accepted = false
        var lastRejectedStatus = ""
        var responseIndex = 0
        val maxResponses = (requestCount + 2).coerceAtLeast(2)

        while (responseIndex < maxResponses) {
            responseIndex++
            val headerBlock = readHttpHeaderBlock(input)
            if (headerBlock.isBlank()) {
                if (accepted) return
                val detail = lastRejectedStatus.ifBlank {
                    "Empty HTTP response from proxy/WebSocket server"
                }
                throw IllegalStateException(detail)
            }

            val lines = headerBlock.split("\r\n", "\n").filter { it.isNotBlank() }
            val statusLine = lines.firstOrNull()?.trim().orEmpty()
            if (statusLine.isEmpty()) {
                if (accepted) return
                throw IllegalStateException("Empty HTTP response from proxy/WebSocket server")
            }

            val labelPrefix = if (requestCount > 1) "HTTP Response [$responseIndex]" else "HTTP Response"
            if (verboseLogging) {
                VpnRuntimeState.appendLog("CORE", "$labelPrefix: $statusLine")
            }

            val statusCode = parseHttpStatusCode(statusLine)

            // 101 Switching Protocols immediately transitions socket to WebSocket/SSH binary stream
            if (statusCode == 101) {
                return
            }

            // Informational 1xx (e.g. 100 Continue): read the real response header next
            if (statusCode in 100..199) {
                continue
            }

            if (statusCode in 200..299) {
                accepted = true
                if (responseIndex >= requestCount) {
                    return
                }
                drainHttpBodyIfPresent(input, lines)
                if (!peekForNextHttpResponse(socket, input)) {
                    return
                }
                continue
            }

            // Non-2xx response (e.g., Cloudflare 400/403/405 for first request in a 2-request payload)
            lastRejectedStatus = "Proxy/WebSocket rejected handshake: $statusLine"
            if (responseIndex < requestCount) {
                drainHttpBodyIfPresent(input, lines)
                continue
            }

            throw IllegalStateException(lastRejectedStatus)
        }

        if (!accepted) {
            throw IllegalStateException(
                lastRejectedStatus.ifBlank { "Proxy/WebSocket handshake did not return 101 or 200" }
            )
        }
    }

    /**
     * Checks briefly whether a pipelined second HTTP response (`HTTP/...`) is waiting on the stream,
     * pushing all peeked bytes back into [input] so `SSH-2.0-...` banners are never consumed.
     */
    private fun peekForNextHttpResponse(socket: Socket, input: PushbackInputStream): Boolean {
        val prevTimeout = socket.soTimeout
        return try {
            socket.soTimeout = PEEK_TIMEOUT_MS
            val probe = ByteArray(5)
            var count = 0
            while (count < probe.size) {
                val b = input.read()
                if (b == -1) break
                probe[count++] = b.toByte()
            }
            if (count > 0) {
                input.unread(probe, 0, count)
            }
            count >= 5 && String(probe, 0, count, Charsets.ISO_8859_1)
                .equals("HTTP/", ignoreCase = true)
        } catch (_: SocketTimeoutException) {
            false
        } finally {
            try {
                socket.soTimeout = prevTimeout
            } catch (_: Throwable) {
                // Ignore if socket closed
            }
        }
    }

    private fun drainHttpBodyIfPresent(input: InputStream, headerLines: List<String>) {
        var contentLength = -1L
        var isChunked = false

        for (line in headerLines.drop(1)) {
            val colon = line.indexOf(':')
            if (colon <= 0) continue
            val name = line.substring(0, colon).trim()
            val value = line.substring(colon + 1).trim()
            if (name.equals("Content-Length", ignoreCase = true)) {
                contentLength = value.toLongOrNull() ?: -1L
            } else if (name.equals("Transfer-Encoding", ignoreCase = true) &&
                value.contains("chunked", ignoreCase = true)
            ) {
                isChunked = true
            }
        }

        if (isChunked) {
            drainChunkedBody(input)
        } else if (contentLength in 1L..MAX_DRAIN_BYTES) {
            var remaining = contentLength
            while (remaining > 0L) {
                if (input.read() == -1) break
                remaining--
            }
        }
    }

    private fun drainChunkedBody(input: InputStream) {
        var totalDrained = 0L
        while (totalDrained < MAX_DRAIN_BYTES) {
            val sizeLine = readAsciiLine(input)?.trim() ?: break
            val hexSize = sizeLine.substringBefore(';').trim()
            val chunkSize = hexSize.toLongOrNull(16) ?: break
            if (chunkSize <= 0L) {
                // Consume trailing headers up to empty line
                while (true) {
                    val trailer = readAsciiLine(input) ?: break
                    if (trailer.isEmpty()) break
                }
                break
            }
            var remaining = chunkSize
            while (remaining > 0L && totalDrained < MAX_DRAIN_BYTES) {
                if (input.read() == -1) return
                remaining--
                totalDrained++
            }
            // Consume CRLF after chunk payload
            readAsciiLine(input)
        }
    }

    private fun readAsciiLine(input: InputStream): String? {
        val out = ByteArrayOutputStream(64)
        var sawAny = false
        while (out.size() < MAX_HEADER_BYTES) {
            val b = input.read()
            if (b == -1) {
                return if (sawAny) out.toString(Charsets.ISO_8859_1.name()).trimEnd('\r') else null
            }
            sawAny = true
            if (b == '\n'.code) break
            out.write(b)
        }
        return out.toString(Charsets.ISO_8859_1.name()).trimEnd('\r')
    }

    private fun readHttpHeaderBlock(input: InputStream): String {
        val buffer = ByteArrayOutputStream(512)
        var state = 0 // Tracks \r\n\r\n (or \n\n)

        while (buffer.size() < MAX_HEADER_BYTES) {
            val b = input.read()
            if (b == -1) break
            buffer.write(b)

            when (b) {
                '\r'.code -> {
                    state = when (state) {
                        0, 2 -> state + 1
                        else -> 1
                    }
                }
                '\n'.code -> {
                    state = when (state) {
                        1 -> 2
                        3 -> 4
                        2 -> 4 // Tolerate bare \n\n
                        else -> 0
                    }
                }
                else -> state = 0
            }

            if (state == 4) break
        }

        return buffer.toString(Charsets.ISO_8859_1.name())
    }

    private fun parseHttpStatusCode(statusLine: String): Int {
        val parts = statusLine.split(Regex("\\s+"))
        return parts.getOrNull(1)?.toIntOrNull() ?: -1
    }

    private fun isIpLiteral(host: String): Boolean {
        val ipv4 = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$")
        return ipv4.matches(host) || host.contains(":")
    }

    companion object {
        private const val HANDSHAKE_TIMEOUT_MS = 15_000
        private const val PEEK_TIMEOUT_MS = 400
        private const val SPLIT_DELAY_MS = 150L
        private const val MAX_HEADER_BYTES = 16_384
        private const val MAX_DRAIN_BYTES = 1_048_576L
        private const val PUSHBACK_BUFFER_SIZE = 64

        private val SPLIT_TAG_REGEX = Regex("\\[(?:delay_)?split\\]", RegexOption.IGNORE_CASE)
        private val MALFORMED_UPGRADE_REGEX = Regex(
            "(?im)(^|\\r\\n|\\[(?:delay_)?split\\])[ \\t]*Upgrade\\s*:\\s*(?:\\[ua\\]|User-Agent\\s*:[^\\r\\n]*?)(?=\\s*(?:\\r\\n|$|\\[(?:delay_)?split\\]))"
        )
        private val UPGRADE_WEBSOCKET_REGEX = Regex(
            "(?im)(?:^|\\r\\n|\\[(?:delay_)?split\\])[ \\t]*Upgrade\\s*:\\s*websocket\\b"
        )
        private val CONNECTION_HEADER_REGEX = Regex(
            "(?im)(?:^|\\r\\n|\\[(?:delay_)?split\\])[ \\t]*Connection\\s*:"
        )
        private val CONNECTION_UPGRADE_LINE_REGEX = Regex(
            "(?im)(?:^|\\r\\n)[ \\t]*Connection\\s*:\\s*Upgrade[ \\t]*(?=\\r\\n|$)"
        )

        private const val DEFAULT_MOBILE_UA =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

        fun countHttpRequests(expandedPayload: String): Int {
            val count = expandedPayload
                .split("\r\n\r\n")
                .count { block -> SPLIT_TAG_REGEX.replace(block, "").isNotBlank() }
            return count.coerceAtLeast(1)
        }

        fun expandPayloadPlaceholders(
            template: String,
            sshHost: String,
            sshPort: Int,
            sniHost: String = sshHost
        ): String {
            val hostPort = "$sshHost:$sshPort"

            // 1. Expand line endings first so header boundaries are well-defined
            var result = template
                .replace("\\r\\n", "\r\n")
                .replace("\\r", "\r")
                .replace("\\n", "\n")
                .replace("[crlf]", "\r\n", ignoreCase = true)
                .replace("[lfcr]", "\n\r", ignoreCase = true)
                .replace("[cr]", "\r", ignoreCase = true)
                .replace("[lf]", "\n", ignoreCase = true)
                .replace(Regex("(?<!\r)\n"), "\r\n")
                .replace(Regex("\r(?!\n)"), "\r\n")

            // 2. Fix Upgrade: [ua] / Upgrade:[ua] / Upgrade:User-Agent:... BEFORE replacing [ua]
            result = MALFORMED_UPGRADE_REGEX.replace(result) { match ->
                "${match.groupValues[1]}Upgrade: websocket\r\nConnection: Upgrade"
            }

            // 3. Expand remaining HTTP Injector / SocksHttp placeholders
            result = result
                .replace("[host_port]", hostPort, ignoreCase = true)
                .replace("[ssh]", hostPort, ignoreCase = true)
                .replace("[host]", sshHost, ignoreCase = true)
                .replace("[sni]", sniHost, ignoreCase = true)
                .replace("[port]", sshPort.toString(), ignoreCase = true)
                .replace("[protocol]", "HTTP/1.1", ignoreCase = true)
                .replace("[ua]", DEFAULT_MOBILE_UA, ignoreCase = true)
                .replace("[raw]", "CONNECT $hostPort HTTP/1.1", ignoreCase = true)
                .replace("[netData]", "CONNECT $hostPort HTTP/1.1", ignoreCase = true)
                .replace("[method]", "CONNECT", ignoreCase = true)

            if (!result.endsWith("\r\n\r\n")) {
                result = if (result.endsWith("\r\n")) "$result\r\n" else "$result\r\n\r\n"
            }

            // 4. Normalize each HTTP request block: ensure Connection: Upgrade is present whenever
            //    Upgrade: websocket is used, and remove duplicate Connection: Upgrade lines if any.
            val normalizedBlocks = result
                .split("\r\n\r\n")
                .mapNotNull { rawBlock ->
                    if (rawBlock.isBlank()) return@mapNotNull null

                    var block = rawBlock.trimEnd('\r', '\n')

                    // If step 2 inserted Connection: Upgrade alongside another Connection: header,
                    // deduplicate redundant exact "Connection: Upgrade" lines.
                    var connMatchCount = CONNECTION_HEADER_REGEX.findAll(block).count()
                    if (connMatchCount > 1) {
                        val dupMatch = CONNECTION_UPGRADE_LINE_REGEX.find(block)
                        if (dupMatch != null) {
                            block = block.removeRange(dupMatch.range)
                            block = block.trimStart('\r', '\n')
                            connMatchCount = CONNECTION_HEADER_REGEX.findAll(block).count()
                        }
                    }

                    if (UPGRADE_WEBSOCKET_REGEX.containsMatchIn(block) && connMatchCount == 0) {
                        block = "$block\r\nConnection: Upgrade"
                    }

                    block
                }

            return if (normalizedBlocks.isEmpty()) {
                "\r\n\r\n"
            } else {
                normalizedBlocks.joinToString("\r\n\r\n") + "\r\n\r\n"
            }
        }
    }
}
