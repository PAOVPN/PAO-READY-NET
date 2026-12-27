package com.pao.v2raynet.data

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.JsonParser
import com.google.gson.annotations.SerializedName
import com.google.gson.reflect.TypeToken
import com.pao.v2raynet.core.DeviceIdManager
import com.pao.v2raynet.core.SecurityGuard
import com.pao.v2raynet.core.SlowDnsTunnelManager
import com.pao.v2raynet.core.ZiVpnTunnelManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

enum class VpnProtocol(
    val jsonKey: String,
    val displayName: String,
    val shortBadge: String,
    val filterLabel: String
) {
    VLESS("vless", "VLESS", "VLESS", "VLESS"),
    VMESS("vmess", "VMess", "VMESS", "VMess"),
    SHADOWSOCKS("shadowsocks", "Shadowsocks", "SS", "Shadowsocks (SS)"),
    SSH("ssh", "SSH WS", "SSH", "SSH WS"),
    SLOWDNS("slowdns", "SlowDNS", "SLOWDNS", "SlowDNS"),
    ZIVPN("zivpn", "ZiVPN UDP", "ZIVPN", "ZiVPN UDP");

    companion object {
        fun fromJsonKey(key: String?): VpnProtocol? {
            val normalized = key?.trim()?.lowercase()
            return when (normalized) {
                "vless" -> VLESS
                "vmess" -> VMESS
                "ss", "shadowsocks" -> SHADOWSOCKS
                "ssh", "ssh-ws", "sshws", "ssh_ws", "ssh-ssl", "ssh-payload" -> SSH
                "slowdns", "dnstt", "dns", "slow_dns", "slow-dns" -> SLOWDNS
                "zivpn", "zivpn-udp", "zivpn_udp", "zivpn udp", "udp-zivpn", "udp_zivpn", "hysteria", "hysteria1", "hy" -> ZIVPN
                else -> null
            }
        }
    }
}

data class RemoteServerItem(
    val id: String? = null,
    val name: String = "Unnamed Server",
    val country: String? = null,
    val countryCode: String = "",
    val countryName: String? = null,
    val network: String? = null,
    val config: String? = null,
    val protocol: String = "vless",
    val host: String = "",
    val port: Int = 443,
    val uuid: String? = null,
    val username: String? = null,
    val password: String? = null,
    val proxyHost: String? = null,
    val proxyPort: Int? = null,
    val payload: String? = null,
    @SerializedName(value = "dnsResolver", alternate = ["dns", "dnsIp", "resolver"])
    val dnsResolver: String? = null,
    @SerializedName(value = "dnsMode", alternate = ["mode"])
    val dnsMode: String? = null,
    @SerializedName(value = "nameserver", alternate = ["ns", "nsDomain", "domain"])
    val nameserver: String? = null,
    @SerializedName(value = "obfs", alternate = ["obfsPassword", "obfuscation"])
    val obfs: String? = null,
    @SerializedName(value = "portRange", alternate = ["ports", "port_range"])
    val portRange: String? = null,
    val sni: String? = null,
    val wsHost: String? = null,
    val path: String? = null,
    @SerializedName(value = "publicKey", alternate = ["pubkey", "pbk"])
    val publicKey: String? = null,
    val transport: String? = null,
    val security: String? = null,
    val flow: String? = null,
    val fingerprint: String? = null,
    val shortId: String? = null,
    val alpn: String? = null,
    val alterId: Int = 0,
    val vmessSecurity: String? = null,
    val encryption: String? = null,
    val cipher: String? = null,
    val allowInsecure: Boolean = false,
    val info: String = "",
    val pingMs: Int = 0,
    val isProtected: Boolean = false,
    val expiresAt: String? = null,
    val lockedDeviceId: String? = null
)

data class RemoteServerResponse(
    val version: String = "v1",
    val announcement: String = ServerRepository.DEFAULT_ANNOUNCEMENT,
    @SerializedName("updatedAt")
    val updatedAt: String = "",
    val servers: List<RemoteServerItem> = emptyList()
)

data class ServerNode(
    val id: String,
    val name: String,
    val countryCode: String,
    val countryName: String,
    val protocol: VpnProtocol,
    val host: String,
    val port: Int,
    val uuid: String? = null,
    val username: String? = null,
    val password: String? = null,
    val proxyHost: String? = null,
    val proxyPort: Int? = null,
    val payload: String? = null,
    val dnsResolver: String? = null,
    val dnsMode: String? = null,
    val nameserver: String? = null,
    val obfs: String? = null,
    val portRange: String? = null,
    val sni: String? = null,
    val wsHost: String? = null,
    val path: String? = null,
    val publicKey: String? = null,
    val transport: String? = null,
    val security: String? = null,
    val flow: String? = null,
    val fingerprint: String? = null,
    val shortId: String? = null,
    val alpn: String? = null,
    val alterId: Int = 0,
    val vmessSecurity: String? = null,
    val encryption: String? = null,
    val cipher: String? = null,
    val allowInsecure: Boolean = false,
    val subtitle: String,
    val pingMs: Int = 0,
    val isProtected: Boolean = false,
    val isCustom: Boolean = false,
    val expiresAt: String? = null,
    val adminNote: String? = null,
    val lockedDeviceId: String? = null
)

data class VipConfigEnvelope(
    val format: String = "PAO_VIP_V1",
    val targetDeviceId: String? = null,
    val expiresAt: String? = null,
    val adminNote: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
    val servers: List<ServerNode> = emptyList()
)

data class VipImportResult(
    val servers: List<ServerNode>,
    val targetDeviceId: String? = null,
    val expiresAt: String? = null,
    val adminNote: String? = null
)

data class VipCountdownStatus(
    val text: String,
    val isExpired: Boolean,
    val isExpiringSoon: Boolean
)

data class CachedServerBundle(
    val version: String,
    val announcement: String,
    val servers: List<ServerNode>,
    val updatedAt: String
)

data class AutoSyncResult(
    val updated: Boolean,
    val bundle: CachedServerBundle
)

class ServerRepository(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val gson = Gson()
    private val deviceId: String by lazy {
        DeviceIdManager.getDeviceId(context.applicationContext ?: context)
    }

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun getServerUpdateUrl(): String = resolveDefaultUpdateUrl()

    fun setServerUpdateUrl(@Suppress("UNUSED_PARAMETER") url: String) {
        prefs.edit().putString(KEY_UPDATE_URL, resolveDefaultUpdateUrl()).apply()
    }

    fun getSelectedServerId(): String? = prefs.getString(KEY_SELECTED_SERVER_ID, null)

    fun setSelectedServerId(serverId: String?) {
        if (serverId.isNullOrBlank()) {
            prefs.edit().remove(KEY_SELECTED_SERVER_ID).apply()
        } else {
            prefs.edit().putString(KEY_SELECTED_SERVER_ID, serverId).apply()
        }
    }

    fun getLastSyncedLabel(): String {
        val saved = prefs.getString(KEY_LAST_SYNCED_LABEL, null)
        return if (saved.isNullOrBlank()) "Not synced" else saved
    }

    fun setLastSyncedLabel(label: String) {
        prefs.edit().putString(KEY_LAST_SYNCED_LABEL, label.trim()).apply()
    }

    fun getLastSyncedRemoteVersion(): String =
        prefs.getString(KEY_SYNCED_REMOTE_VERSION, "")?.trim().orEmpty()

    fun isWakeLockEnabled(): Boolean = prefs.getBoolean(KEY_WAKE_LOCK_ENABLED, true)

    fun setWakeLockEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_WAKE_LOCK_ENABLED, enabled).apply()
    }

    fun isAutoReconnectEnabled(): Boolean = prefs.getBoolean(KEY_AUTO_RECONNECT_ENABLED, true)

    fun setAutoReconnectEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_AUTO_RECONNECT_ENABLED, enabled).apply()
    }

    fun getCustomServers(): List<ServerNode> {
        val raw = prefs.getString(KEY_CUSTOM_SERVERS_JSON, null) ?: return emptyList()
        return try {
            val type = object : TypeToken<List<ServerNode>>() {}.type
            val list: List<ServerNode>? = gson.fromJson(raw, type)
            list.orEmpty()
                .filter { @Suppress("SENSELESS_COMPARISON") (it.protocol != null && it.host.isNotBlank()) }
                .map { it.copy(isCustom = true) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistCustomServers(customList: List<ServerNode>) {
        val normalized = customList.map { it.copy(isCustom = true) }
        prefs.edit().putString(KEY_CUSTOM_SERVERS_JSON, gson.toJson(normalized)).apply()
    }

    fun saveCustomServer(node: ServerNode): List<ServerNode> {
        val existing = getCustomServers().toMutableList()
        val entry = node.copy(isCustom = true)
        val idx = existing.indexOfFirst { it.id == entry.id }
        if (idx >= 0) {
            existing[idx] = entry
        } else {
            existing.add(0, entry)
        }
        persistCustomServers(existing)
        return existing
    }

    fun saveCustomServersBatch(nodes: List<ServerNode>): List<ServerNode> {
        var existing = getCustomServers()
        nodes.reversed().forEach { node ->
            existing = saveCustomServer(node)
        }
        return existing
    }

    fun deleteCustomServer(serverId: String): List<ServerNode> {
        val updated = getCustomServers().filterNot { it.id == serverId }
        persistCustomServers(updated)
        return updated
    }

    fun getRemoteServersOnly(): List<ServerNode> {
        val rawBundle = prefs.getString(KEY_SUBSCRIPTION_BUNDLE, null)
        if (!rawBundle.isNullOrBlank()) {
            try {
                val parsed = gson.fromJson(rawBundle, CachedServerBundle::class.java)
                if (parsed != null) {
                    return parsed.servers
                        .filter { @Suppress("SENSELESS_COMPARISON") (it.protocol != null && it.host.isNotBlank()) }
                        .map { it.copy(isCustom = false) }
                }
            } catch (_: Exception) {
            }
        }
        return emptyList()
    }

    fun getMergedServers(remoteServers: List<ServerNode> = getRemoteServersOnly()): List<ServerNode> {
        return getCustomServers() + remoteServers
    }

    fun loadCachedBundle(): CachedServerBundle {
        val customServers = getCustomServers()
        val rawBundle = prefs.getString(KEY_SUBSCRIPTION_BUNDLE, null)
        if (!rawBundle.isNullOrBlank()) {
            try {
                val parsed = gson.fromJson(rawBundle, CachedServerBundle::class.java)
                val validRemote = parsed?.servers.orEmpty()
                    .filter { @Suppress("SENSELESS_COMPARISON") (it.protocol != null && it.host.isNotBlank()) }
                    .map { it.copy(isCustom = false) }
                if (parsed != null && (validRemote.isNotEmpty() || customServers.isNotEmpty())) {
                    val syncedAt = parsed.updatedAt.ifBlank { getLastSyncedLabel() }
                    return parsed.copy(
                        version = parsed.version.ifBlank { DEFAULT_VERSION },
                        servers = customServers + validRemote,
                        updatedAt = syncedAt
                    )
                }
            } catch (_: Exception) {
            }
        }
        return CachedServerBundle(
            version = DEFAULT_VERSION,
            announcement = if (customServers.isEmpty()) {
                DEFAULT_ANNOUNCEMENT
            } else {
                "${customServers.size} custom server(s) ready • Tap Update Servers to sync"
            },
            servers = customServers,
            updatedAt = getLastSyncedLabel()
        )
    }

    /**
     * Fetches subscription from user's configured URL.
     * Supports JSON (RemoteServerResponse or JSON array), plain multi-line share URIs,
     * and Base64-encoded subscription bodies (VLESS, VMess, Shadowsocks). Preserves custom servers.
     */
    suspend fun fetchOnlineServers(customUrl: String? = null): Result<CachedServerBundle> =
        withContext(Dispatchers.IO) {
            val targetUrl = customUrl?.trim()?.takeIf { it.isNotBlank() } ?: resolveDefaultUpdateUrl()

            try {
                val request = Request.Builder()
                    .url(targetUrl)
                    .header("User-Agent", "PAO-V2Ray-NET/1.0")
                    .header("Accept", "*/*")
                    .header("Cache-Control", "no-cache")
                    .build()

                httpClient.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        return@withContext Result.failure(
                            IllegalStateException("HTTP ${response.code}: ${response.message}")
                        )
                    }

                    val body = response.body?.string().orEmpty().trim()
                    if (body.isBlank()) {
                        return@withContext Result.failure(IllegalStateException("Subscription response is empty"))
                    }

                    val remoteBundle = parseSubscriptionPayload(body)
                        .getOrElse { err ->
                            return@withContext Result.failure(err)
                        }

                    if (remoteBundle.servers.isEmpty()) {
                        return@withContext Result.failure(
                            IllegalStateException("Subscription contains 0 valid servers")
                        )
                    }

                    val nowStamp = formatSyncTimestamp()
                    val effectiveUpdatedAt = remoteBundle.updatedAt.ifBlank { nowStamp }
                    val storedBundle = remoteBundle.copy(
                        version = remoteBundle.version.ifBlank { DEFAULT_VERSION },
                        updatedAt = effectiveUpdatedAt
                    )
                    setLastSyncedLabel(effectiveUpdatedAt)
                    prefs.edit()
                        .putString(KEY_SUBSCRIPTION_BUNDLE, gson.toJson(storedBundle))
                        .putString(KEY_SYNCED_REMOTE_VERSION, storedBundle.version)
                        .apply()
                    Result.success(
                        storedBundle.copy(servers = getCustomServers() + storedBundle.servers)
                    )
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    /**
     * Silently checks remote servers.json on launch and applies the update only if the remote
     * `version` field changed (or if no remote servers have been synced yet).
     */
    suspend fun autoSyncIfVersionChanged(): Result<AutoSyncResult> =
        withContext(Dispatchers.IO) {
            val targetUrl = resolveDefaultUpdateUrl()
            try {
                val request = Request.Builder()
                    .url(targetUrl)
                    .header("User-Agent", "PAO-V2Ray-NET/1.0")
                    .header("Accept", "*/*")
                    .header("Cache-Control", "no-cache")
                    .build()

                httpClient.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        return@withContext Result.failure(
                            IllegalStateException("HTTP ${response.code}: ${response.message}")
                        )
                    }

                    val body = response.body?.string().orEmpty().trim()
                    if (body.isBlank()) {
                        return@withContext Result.failure(IllegalStateException("Subscription response is empty"))
                    }

                    val remoteBundle = parseSubscriptionPayload(body)
                        .getOrElse { err ->
                            return@withContext Result.failure(err)
                        }

                    if (remoteBundle.servers.isEmpty()) {
                        return@withContext Result.success(
                            AutoSyncResult(updated = false, bundle = loadCachedBundle())
                        )
                    }

                    val remoteVersion = remoteBundle.version.ifBlank { DEFAULT_VERSION }.trim()
                    val previousVersion = getLastSyncedRemoteVersion()
                    val hasCachedRemote = getRemoteServersOnly().isNotEmpty()

                    val shouldApply = !hasCachedRemote ||
                        previousVersion.isBlank() ||
                        !remoteVersion.equals(previousVersion, ignoreCase = true)

                    if (!shouldApply) {
                        return@withContext Result.success(
                            AutoSyncResult(updated = false, bundle = loadCachedBundle())
                        )
                    }

                    val nowStamp = formatSyncTimestamp()
                    val effectiveUpdatedAt = remoteBundle.updatedAt.ifBlank { nowStamp }
                    val storedBundle = remoteBundle.copy(
                        version = remoteVersion,
                        updatedAt = effectiveUpdatedAt
                    )
                    setLastSyncedLabel(effectiveUpdatedAt)
                    prefs.edit()
                        .putString(KEY_SUBSCRIPTION_BUNDLE, gson.toJson(storedBundle))
                        .putString(KEY_SYNCED_REMOTE_VERSION, remoteVersion)
                        .apply()

                    Result.success(
                        AutoSyncResult(
                            updated = true,
                            bundle = storedBundle.copy(servers = getCustomServers() + storedBundle.servers)
                        )
                    )
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    private fun parseSubscriptionPayload(rawBody: String): Result<CachedServerBundle> {
        val trimmed = rawBody.trim()

        // 0. Direct PAOVIP1: / paovip:// encrypted VIP payload
        if (trimmed.startsWith(PAOVIP_PREFIX, ignoreCase = true) ||
            trimmed.startsWith(PAOVIP_URI_PREFIX, ignoreCase = true)
        ) {
            return importVipConfig(trimmed, deviceId).map { vip ->
                CachedServerBundle(
                    version = DEFAULT_VERSION,
                    announcement = "Synced ${vip.servers.size} VIP server(s) from subscription",
                    servers = vip.servers.map { it.copy(isCustom = false, isProtected = true) },
                    updatedAt = ""
                )
            }
        }

        // 1. JSON format (RemoteServerResponse object or JSON array)
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
                val element = JsonParser.parseString(trimmed)
                if (element.isJsonObject) {
                    val obj = element.asJsonObject
                    if (obj.has("servers") && obj.get("servers").isJsonArray) {
                        val resp = gson.fromJson(obj, RemoteServerResponse::class.java)
                        var lastVipError: Throwable? = null
                        val mapped = resp?.servers.orEmpty()
                            .flatMapIndexed { idx, item ->
                                val res = item.toServerNodes(
                                    fallbackId = "sub-$idx",
                                    isCustom = false,
                                    currentDeviceId = deviceId
                                )
                                res.onFailure { lastVipError = it }
                                res.getOrDefault(emptyList())
                            }
                        if (mapped.isEmpty() && lastVipError != null) {
                            return Result.failure(lastVipError!!)
                        }
                        return Result.success(
                            CachedServerBundle(
                                version = resp?.version?.ifBlank { "SYNC" } ?: "SYNC",
                                announcement = resp?.announcement?.ifBlank {
                                    "Synced ${mapped.size} servers from subscription"
                                } ?: "Synced ${mapped.size} servers from subscription",
                                servers = mapped,
                                updatedAt = resp?.updatedAt.orEmpty()
                            )
                        )
                    }
                } else if (element.isJsonArray) {
                    val type = object : TypeToken<List<RemoteServerItem>>() {}.type
                    val items: List<RemoteServerItem>? = gson.fromJson(element, type)
                    var lastVipError: Throwable? = null
                    val mapped = items.orEmpty()
                        .flatMapIndexed { idx, item ->
                            val res = item.toServerNodes(
                                fallbackId = "sub-$idx",
                                isCustom = false,
                                currentDeviceId = deviceId
                            )
                            res.onFailure { lastVipError = it }
                            res.getOrDefault(emptyList())
                        }
                    if (mapped.isEmpty() && lastVipError != null) {
                        return Result.failure(lastVipError!!)
                    }
                    return Result.success(
                        CachedServerBundle(
                            version = "SYNC",
                            announcement = "Synced ${mapped.size} servers from JSON feed",
                            servers = mapped,
                            updatedAt = ""
                        )
                    )
                }
            } catch (_: Exception) {
            }
        }

        // 2. Plain URI list or Base64-encoded subscription text
        val imported = importConfigText(
            trimmed,
            markAsCustom = false,
            idPrefix = "sub",
            currentDeviceId = deviceId
        )
        return imported.map { nodes ->
            CachedServerBundle(
                version = "SUB",
                announcement = "Synced ${nodes.size} servers from subscription feed",
                servers = nodes.map { it.copy(isCustom = false) },
                updatedAt = ""
            )
        }
    }

    companion object {
        private const val PREFS_NAME = "pao_v2ray_prefs_v3"
        private const val KEY_SUBSCRIPTION_BUNDLE = "subscription_bundle_json"
        private const val KEY_CUSTOM_SERVERS_JSON = "custom_servers_json"
        private const val KEY_UPDATE_URL = "server_update_url"
        private const val KEY_SELECTED_SERVER_ID = "selected_server_id"
        private const val KEY_LAST_SYNCED_LABEL = "last_synced_label"
        private const val KEY_SYNCED_REMOTE_VERSION = "synced_remote_version"
        private const val KEY_WAKE_LOCK_ENABLED = "wake_lock_enabled"
        private const val KEY_AUTO_RECONNECT_ENABLED = "auto_reconnect_enabled"
        private const val PAOLOCK_PREFIX = "paolock://"
        private const val PAOVIP_PREFIX = "PAOVIP1:"
        private const val PAOVIP_URI_PREFIX = "paovip://"

        fun resolveDefaultUpdateUrl(): String = SecurityGuard.resolveUpdateEndpoint()
        const val DEFAULT_VERSION = "v4"
        const val DEFAULT_ANNOUNCEMENT =
            "No servers loaded • Tap Update Servers or Import VIP Config"

        private val staticGson = Gson()
        private val prettyGson = GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create()

        fun formatSyncTimestamp(date: Date = Date()): String =
            SimpleDateFormat("MMM dd, HH:mm", Locale.US).format(date)

        fun exportGitHubUpdateJson(
            servers: List<ServerNode>,
            announcement: String,
            version: String = DEFAULT_VERSION
        ): String {
            val items = servers.map { node ->
                val resolvedCode = detectCountryCode(node.name, node.host, node.countryCode)
                RemoteServerItem(
                    id = node.id,
                    name = node.name,
                    countryCode = resolvedCode,
                    countryName = resolvedCode.ifBlank { "UN" }.uppercase(Locale.US),
                    protocol = node.protocol.jsonKey,
                    host = node.host,
                    port = node.port,
                    uuid = node.uuid?.takeIf { it.isNotBlank() },
                    username = node.username?.takeIf { it.isNotBlank() },
                    password = node.password?.takeIf { it.isNotEmpty() },
                    proxyHost = node.proxyHost?.takeIf { it.isNotBlank() },
                    proxyPort = node.proxyPort,
                    payload = node.payload?.takeIf { it.isNotBlank() },
                    dnsResolver = node.dnsResolver?.takeIf { it.isNotBlank() },
                    dnsMode = node.dnsMode?.takeIf { it.isNotBlank() },
                    nameserver = node.nameserver?.takeIf { it.isNotBlank() },
                    obfs = node.obfs?.takeIf { it.isNotBlank() },
                    portRange = node.portRange?.takeIf { it.isNotBlank() },
                    sni = node.sni?.takeIf { it.isNotBlank() },
                    wsHost = node.wsHost?.takeIf { it.isNotBlank() },
                    path = node.path?.takeIf { it.isNotBlank() },
                    publicKey = node.publicKey?.takeIf { it.isNotBlank() },
                    transport = node.transport?.takeIf { it.isNotBlank() },
                    security = node.security?.takeIf { it.isNotBlank() },
                    flow = node.flow?.takeIf { it.isNotBlank() },
                    fingerprint = node.fingerprint?.takeIf { it.isNotBlank() },
                    shortId = node.shortId?.takeIf { it.isNotBlank() },
                    alpn = node.alpn?.takeIf { it.isNotBlank() },
                    alterId = node.alterId,
                    vmessSecurity = node.vmessSecurity?.takeIf { it.isNotBlank() },
                    encryption = node.encryption?.takeIf { it.isNotBlank() },
                    cipher = node.cipher?.takeIf { it.isNotBlank() },
                    allowInsecure = node.allowInsecure,
                    info = when (node.protocol) {
                        VpnProtocol.SLOWDNS -> "SlowDNS • Protected Config"
                        VpnProtocol.ZIVPN -> "ZiVPN UDP • Protected Config"
                        else -> "V2Ray • Protected"
                    },
                    pingMs = node.pingMs,
                    isProtected = node.isProtected
                )
            }
            val payload = RemoteServerResponse(
                version = version.trim().ifBlank { DEFAULT_VERSION },
                announcement = announcement.trim().ifBlank { DEFAULT_ANNOUNCEMENT },
                updatedAt = formatSyncTimestamp(),
                servers = items
            )
            return prettyGson.toJson(payload)
        }

        suspend fun measureServerLatencyMs(node: ServerNode): Int = withContext(Dispatchers.IO) {
            val targetHost = when (node.protocol) {
                VpnProtocol.SLOWDNS -> {
                    val raw = node.dnsResolver?.trim().orEmpty()
                    if (raw.startsWith("http", ignoreCase = true)) {
                        raw.substringAfter("://").substringBefore("/").substringBefore(":")
                    } else if (raw.startsWith("[")) {
                        raw.substringAfter("[").substringBefore("]")
                    } else {
                        raw.substringBefore(":")
                    }.ifBlank { node.host }
                }
                VpnProtocol.SSH -> node.proxyHost?.takeIf { it.isNotBlank() } ?: node.host
                else -> node.host
            }
            val targetPort = when (node.protocol) {
                VpnProtocol.SLOWDNS -> extractPortFromResolver(
                    node.dnsResolver,
                    node.dnsMode ?: "udp"
                ).takeIf { node.dnsMode != "udp" } ?: 53
                VpnProtocol.SSH -> node.proxyPort ?: node.port
                else -> node.port
            }.coerceIn(1, 65535)

            if (targetHost.isBlank()) return@withContext 0
            val start = System.currentTimeMillis()
            return@withContext try {
                Socket().use { sock ->
                    sock.connect(InetSocketAddress(targetHost, targetPort), 2500)
                }
                (System.currentTimeMillis() - start).toInt().coerceAtLeast(1)
            } catch (_: Exception) {
                0
            }
        }

        fun extractPortFromResolver(resolver: String?, mode: String): Int {
            val clean = resolver?.trim().orEmpty()
            if (clean.startsWith("https://", ignoreCase = true)) {
                val withoutScheme = clean.substringAfter("://").substringBefore("/")
                val colon = withoutScheme.lastIndexOf(':')
                if (colon > 0) {
                    withoutScheme.substring(colon + 1).toIntOrNull()?.takeIf { it in 1..65535 }?.let { return it }
                }
                return 443
            }
            if (clean.startsWith("http://", ignoreCase = true)) {
                return 80
            }
            if (clean.startsWith("[")) {
                val close = clean.indexOf(']')
                if (close > 0 && close + 1 < clean.length && clean[close + 1] == ':') {
                    clean.substring(close + 2).toIntOrNull()?.takeIf { it in 1..65535 }?.let { return it }
                }
            } else {
                val firstColon = clean.indexOf(':')
                val lastColon = clean.lastIndexOf(':')
                if (lastColon > 0 && firstColon == lastColon) {
                    clean.substring(lastColon + 1).toIntOrNull()?.takeIf { it in 1..65535 }?.let { return it }
                }
            }
            return when (mode.lowercase()) {
                "doh" -> 443
                "dot" -> 853
                else -> 53
            }
        }

        private fun RemoteServerItem.toServerNodes(
            fallbackId: String,
            isCustom: Boolean,
            currentDeviceId: String = ""
        ): Result<List<ServerNode>> {
            val rawConfig = config?.trim()?.takeIf { it.isNotBlank() }
            if (rawConfig != null) {
                if (rawConfig.startsWith(PAOVIP_PREFIX, ignoreCase = true) ||
                    rawConfig.startsWith(PAOVIP_URI_PREFIX, ignoreCase = true)
                ) {
                    val vipResult = importVipConfig(rawConfig, currentDeviceId)
                    return vipResult.mapCatching { imported ->
                        val baseId = id?.takeIf { it.isNotBlank() } ?: fallbackId
                        val itemExpiry = expiresAt?.trim()?.takeIf { it.isNotBlank() }
                        if (itemExpiry != null && isDateExpired(itemExpiry)) {
                            throw IllegalStateException("This VIP Config expired on $itemExpiry")
                        }
                        val itemLockedDevice = lockedDeviceId?.trim()?.uppercase(Locale.US)?.takeIf { it.isNotBlank() }
                        if (itemLockedDevice != null &&
                            !itemLockedDevice.equals(currentDeviceId.trim(), ignoreCase = true)
                        ) {
                            throw IllegalStateException(
                                "This VIP Config is locked to Device ID $itemLockedDevice (Your ID: $currentDeviceId)"
                            )
                        }
                        imported.servers.mapIndexed { vipIdx, vipNode ->
                            val resolvedName = name.trim()
                                .takeIf { it.isNotBlank() && it != "Unnamed Server" }
                                ?: vipNode.name
                            val resolvedCode = detectCountryCode(
                                "${country.orEmpty()} $resolvedName",
                                vipNode.host,
                                countryCode.ifBlank { vipNode.countryCode }
                            )
                            val resolvedSub = network?.trim()?.takeIf { it.isNotBlank() }
                                ?: info.trim().ifBlank { vipNode.subtitle }
                            val nodeId = if (imported.servers.size == 1) {
                                baseId
                            } else {
                                "$baseId-$vipIdx"
                            }
                            vipNode.copy(
                                id = nodeId,
                                name = resolvedName,
                                countryCode = resolvedCode,
                                countryName = countryName?.takeIf { it.isNotBlank() }
                                    ?: resolvedCode.ifBlank { "UN" }.uppercase(Locale.US),
                                subtitle = resolvedSub,
                                pingMs = if (pingMs > 0) pingMs else vipNode.pingMs,
                                isProtected = true,
                                isCustom = isCustom,
                                expiresAt = itemExpiry ?: vipNode.expiresAt,
                                lockedDeviceId = itemLockedDevice ?: vipNode.lockedDeviceId
                            )
                        }
                    }
                }

                val parsedRes = parseShareUri(rawConfig)
                val parsed = parsedRes.getOrElse { return Result.failure(it) }
                val resolvedName = name.trim()
                    .takeIf { it.isNotBlank() && it != "Unnamed Server" }
                    ?: parsed.name
                val resolvedCode = detectCountryCode(
                    "${country.orEmpty()} $resolvedName",
                    parsed.host,
                    countryCode.ifBlank { parsed.countryCode }
                )
                val resolvedSub = network?.trim()?.takeIf { it.isNotBlank() }
                    ?: info.trim().ifBlank { parsed.subtitle }
                return Result.success(
                    listOf(
                        parsed.copy(
                            id = id?.takeIf { it.isNotBlank() } ?: fallbackId,
                            name = resolvedName,
                            countryCode = resolvedCode,
                            countryName = countryName?.takeIf { it.isNotBlank() }
                                ?: resolvedCode.ifBlank { "UN" }.uppercase(Locale.US),
                            subtitle = resolvedSub,
                            pingMs = if (pingMs > 0) pingMs else parsed.pingMs,
                            isProtected = isProtected || parsed.isProtected,
                            isCustom = isCustom,
                            expiresAt = expiresAt?.trim()?.takeIf { it.isNotBlank() } ?: parsed.expiresAt,
                            lockedDeviceId = lockedDeviceId?.trim()?.uppercase(Locale.US)?.takeIf { it.isNotBlank() }
                                ?: parsed.lockedDeviceId
                        )
                    )
                )
            }

            val single = toLegacyServerNode(fallbackId, isCustom)
                ?: return Result.failure(IllegalArgumentException("Invalid server entry"))
            return Result.success(listOf(single))
        }

        private fun RemoteServerItem.toServerNode(fallbackId: String, isCustom: Boolean): ServerNode? =
            toServerNodes(fallbackId, isCustom).getOrNull()?.firstOrNull()

        private fun RemoteServerItem.toLegacyServerNode(fallbackId: String, isCustom: Boolean): ServerNode? {

            val proto = VpnProtocol.fromJsonKey(protocol) ?: return null

            if (proto == VpnProtocol.SLOWDNS) {
                val ns = nameserver?.trim()?.takeIf { it.isNotBlank() }
                    ?: sni?.trim()?.takeIf { it.isNotBlank() }
                    ?: host.trim()
                val resolver = dnsResolver?.trim()?.takeIf { it.isNotBlank() }
                    ?: proxyHost?.trim()?.takeIf { it.isNotBlank() }
                    ?: host.trim()
                if (ns.isBlank() || resolver.isBlank()) return null

                val mode = SlowDnsTunnelManager.normalizeDnsMode(dnsMode, resolver)
                val resolvedPort = extractPortFromResolver(resolver, mode)
                val code = detectCountryCode(name, ns, countryCode)
                val defaultSub = "SlowDNS • ${mode.uppercase()} • $resolver"

                return ServerNode(
                    id = id?.takeIf { it.isNotBlank() } ?: fallbackId,
                    name = name.ifBlank { "SlowDNS $ns" },
                    countryCode = code,
                    countryName = countryName?.takeIf { it.isNotBlank() } ?: code.ifBlank { "UN" }.uppercase(),
                    protocol = VpnProtocol.SLOWDNS,
                    host = ns,
                    port = resolvedPort,
                    username = username?.trim()?.takeIf { it.isNotBlank() },
                    password = password,
                    dnsResolver = resolver,
                    dnsMode = mode,
                    nameserver = ns,
                    publicKey = publicKey?.trim(),
                    subtitle = info.ifBlank { defaultSub },
                    pingMs = pingMs,
                    isProtected = isProtected,
                    isCustom = isCustom,
                    expiresAt = expiresAt?.trim()?.takeIf { it.isNotBlank() },
                    lockedDeviceId = lockedDeviceId?.trim()?.uppercase(Locale.US)?.takeIf { it.isNotBlank() }
                )
            }

            if (proto == VpnProtocol.ZIVPN) {
                val endpoint = ZiVpnTunnelManager.parseEndpoint(host, portRange, port)
                val cleanHost = endpoint.cleanHost
                if (cleanHost.isBlank()) return null
                val primaryPort = endpoint.primaryPort
                val normalizedSpec = endpoint.portSpec
                val cleanObfs = obfs?.trim()?.takeIf { it.isNotBlank() }
                val code = detectCountryCode(name, cleanHost, countryCode)
                val obfsLabel = if (cleanObfs != null) " • obfs=$cleanObfs" else ""
                val defaultSub = "ZiVPN UDP • :$normalizedSpec$obfsLabel"

                return ServerNode(
                    id = id?.takeIf { it.isNotBlank() } ?: fallbackId,
                    name = name.ifBlank { "ZiVPN $cleanHost" },
                    countryCode = code,
                    countryName = countryName?.takeIf { it.isNotBlank() } ?: code.ifBlank { "UN" }.uppercase(),
                    protocol = VpnProtocol.ZIVPN,
                    host = cleanHost,
                    port = primaryPort,
                    portRange = if (normalizedSpec.contains('-') || normalizedSpec.contains(',')) normalizedSpec else null,
                    password = password,
                    obfs = cleanObfs,
                    subtitle = info.ifBlank { defaultSub },
                    pingMs = pingMs,
                    isProtected = isProtected,
                    isCustom = isCustom,
                    expiresAt = expiresAt?.trim()?.takeIf { it.isNotBlank() },
                    lockedDeviceId = lockedDeviceId?.trim()?.uppercase(Locale.US)?.takeIf { it.isNotBlank() }
                )
            }

            if (host.isBlank() || port !in 1..65535) return null

            val code = detectCountryCode(name, host, countryCode)
            val validPort = port.coerceIn(1, 65535)
            val validProxyPort = proxyPort?.takeIf { it in 1..65535 }
            val cleanProxyHost = proxyHost?.trim()?.takeIf { it.isNotBlank() }
            val defaultSub = if (proto == VpnProtocol.SSH) {
                buildString {
                    append("SSH WS • :$validPort")
                    if (cleanProxyHost != null) {
                        append(" via $cleanProxyHost:${validProxyPort ?: validPort}")
                    }
                }
            } else {
                "${proto.displayName} • :$validPort"
            }
            return ServerNode(
                id = id?.takeIf { it.isNotBlank() } ?: fallbackId,
                name = name.ifBlank { "${proto.shortBadge} $host" },
                countryCode = code,
                countryName = countryName?.takeIf { it.isNotBlank() } ?: code.uppercase(),
                protocol = proto,
                host = host.trim(),
                port = validPort,
                uuid = uuid?.trim(),
                username = username?.trim(),
                password = password,
                proxyHost = cleanProxyHost,
                proxyPort = validProxyPort,
                payload = payload,
                sni = sni?.trim(),
                wsHost = wsHost?.trim(),
                path = path?.trim(),
                publicKey = publicKey?.trim(),
                transport = transport?.trim()?.lowercase(),
                security = security?.trim()?.lowercase(),
                flow = flow?.trim(),
                fingerprint = fingerprint?.trim(),
                shortId = shortId?.trim(),
                alpn = alpn?.trim(),
                alterId = alterId,
                vmessSecurity = vmessSecurity?.trim(),
                encryption = encryption?.trim(),
                cipher = cipher?.trim(),
                allowInsecure = allowInsecure,
                subtitle = info.ifBlank { defaultSub },
                pingMs = pingMs,
                isProtected = isProtected,
                isCustom = isCustom,
                expiresAt = expiresAt?.trim()?.takeIf { it.isNotBlank() },
                lockedDeviceId = lockedDeviceId?.trim()?.uppercase(Locale.US)?.takeIf { it.isNotBlank() }
            )
        }

        private fun lockKeySpec(): SecretKeySpec {
            val seedBytes = SecurityGuard.resolveAesSeedBytes()
            return try {
                val digest = MessageDigest.getInstance("SHA-256").digest(seedBytes)
                SecretKeySpec(digest, "AES")
            } finally {
                seedBytes.fill(0)
            }
        }

        fun exportLockedConfig(node: ServerNode): String {
            val payload = staticGson.toJson(
                node.copy(isProtected = true, isCustom = true)
            )
            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, lockKeySpec(), GCMParameterSpec(128, iv))
            val encrypted = cipher.doFinal(payload.toByteArray(Charsets.UTF_8))
            val combined = ByteArray(iv.size + encrypted.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
            val encoded = Base64.encodeToString(
                combined,
                Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
            )
            return "$PAOLOCK_PREFIX$encoded"
        }

        fun exportVipConfig(
            nodes: List<ServerNode>,
            targetDeviceId: String? = null,
            expiresAt: String? = null,
            adminNote: String? = null
        ): String {
            require(nodes.isNotEmpty()) { "Select at least one server to export" }
            val cleanDevice = targetDeviceId?.trim()?.uppercase()?.ifBlank { null }
            val cleanExpiry = expiresAt?.trim()?.ifBlank { null }
            val cleanNote = adminNote?.trim()?.ifBlank { null }

            val sanitizedNodes = nodes.map { node ->
                node.copy(
                    isProtected = true,
                    isCustom = true,
                    expiresAt = cleanExpiry ?: node.expiresAt,
                    adminNote = cleanNote ?: node.adminNote,
                    lockedDeviceId = cleanDevice ?: node.lockedDeviceId
                )
            }
            val envelope = VipConfigEnvelope(
                format = "PAO_VIP_V1",
                targetDeviceId = cleanDevice,
                expiresAt = cleanExpiry,
                adminNote = cleanNote,
                createdAt = System.currentTimeMillis(),
                servers = sanitizedNodes
            )
            val json = staticGson.toJson(envelope)
            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, lockKeySpec(), GCMParameterSpec(128, iv))
            val encrypted = cipher.doFinal(json.toByteArray(Charsets.UTF_8))
            val combined = ByteArray(iv.size + encrypted.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
            return "$PAOVIP_PREFIX${Base64.encodeToString(combined, Base64.NO_WRAP)}"
        }

        private fun urlEncodeComponent(value: String): String {
            return try {
                URLEncoder.encode(value, "UTF-8").replace("+", "%20")
            } catch (_: Exception) {
                value
            }
        }

        fun exportStandardShareUri(node: ServerNode): String {
            return when (node.protocol) {
                VpnProtocol.VLESS -> {
                    val params = mutableListOf<String>()
                    params.add("encryption=${urlEncodeComponent(node.encryption?.takeIf { it.isNotBlank() } ?: "none")}")
                    params.add("security=${urlEncodeComponent(node.security?.takeIf { it.isNotBlank() } ?: "none")}")
                    params.add("type=${urlEncodeComponent(node.transport?.takeIf { it.isNotBlank() } ?: "tcp")}")
                    node.wsHost?.takeIf { it.isNotBlank() }?.let { params.add("host=${urlEncodeComponent(it)}") }
                    node.sni?.takeIf { it.isNotBlank() }?.let { params.add("sni=${urlEncodeComponent(it)}") }
                    node.path?.takeIf { it.isNotBlank() }?.let { params.add("path=${urlEncodeComponent(it)}") }
                    node.fingerprint?.takeIf { it.isNotBlank() }?.let { params.add("fp=${urlEncodeComponent(it)}") }
                    node.publicKey?.takeIf { it.isNotBlank() }?.let { params.add("pbk=${urlEncodeComponent(it)}") }
                    node.shortId?.takeIf { it.isNotBlank() }?.let { params.add("sid=${urlEncodeComponent(it)}") }
                    node.flow?.takeIf { it.isNotBlank() }?.let { params.add("flow=${urlEncodeComponent(it)}") }
                    node.alpn?.takeIf { it.isNotBlank() }?.let { params.add("alpn=${urlEncodeComponent(it)}") }
                    if (node.allowInsecure) params.add("allowInsecure=1")
                    "vless://${urlEncodeComponent(node.uuid.orEmpty())}@${node.host}:${node.port}?${params.joinToString("&")}#${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.VMESS -> {
                    val payloadMap = linkedMapOf<String, String>(
                        "v" to "2",
                        "ps" to node.name,
                        "add" to node.host,
                        "port" to node.port.toString(),
                        "id" to node.uuid.orEmpty(),
                        "aid" to node.alterId.toString(),
                        "scy" to (node.vmessSecurity?.takeIf { it.isNotBlank() } ?: "auto"),
                        "net" to (node.transport?.takeIf { it.isNotBlank() } ?: "tcp"),
                        "type" to "none",
                        "host" to node.wsHost.orEmpty(),
                        "path" to node.path.orEmpty(),
                        "tls" to if (node.security == "tls") "tls" else ""
                    )
                    node.sni?.takeIf { it.isNotBlank() }?.let { payloadMap["sni"] = it }
                    node.fingerprint?.takeIf { it.isNotBlank() }?.let { payloadMap["fp"] = it }
                    node.alpn?.takeIf { it.isNotBlank() }?.let { payloadMap["alpn"] = it }
                    if (node.allowInsecure) payloadMap["allowInsecure"] = "1"
                    val json = staticGson.toJson(payloadMap)
                    val encoded = Base64.encodeToString(json.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    "vmess://$encoded"
                }
                VpnProtocol.SHADOWSOCKS -> {
                    val method = node.cipher?.takeIf { it.isNotBlank() } ?: "aes-256-gcm"
                    val rawPass = node.password.orEmpty()
                    val cred = if (rawPass.contains(":") && rawPass.startsWith("$method:")) {
                        rawPass
                    } else {
                        val secret = if (rawPass.contains(":")) rawPass.substringAfter(":") else rawPass
                        "$method:$secret"
                    }
                    val encodedCred = Base64.encodeToString(
                        cred.toByteArray(Charsets.UTF_8),
                        Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
                    )
                    "ss://$encodedCred@${node.host}:${node.port}#${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.SSH -> {
                    val user = urlEncodeComponent(node.username?.takeIf { it.isNotBlank() } ?: "root")
                    val pass = urlEncodeComponent(node.password.orEmpty())
                    val params = mutableListOf<String>()
                    node.proxyHost?.takeIf { it.isNotBlank() }?.let { pHost ->
                        val pPort = node.proxyPort ?: node.port
                        params.add("proxy=${urlEncodeComponent("$pHost:$pPort")}")
                    }
                    node.sni?.takeIf { it.isNotBlank() }?.let { params.add("sni=${urlEncodeComponent(it)}") }
                    node.security?.takeIf { it.isNotBlank() }?.let { params.add("security=${urlEncodeComponent(it)}") }
                    node.transport?.takeIf { it.isNotBlank() }?.let { params.add("type=${urlEncodeComponent(it)}") }
                    node.payload?.takeIf { it.isNotBlank() }?.let { params.add("payload=${urlEncodeComponent(it)}") }
                    val query = if (params.isNotEmpty()) "?${params.joinToString("&")}" else ""
                    "ssh://$user:$pass@${node.host}:${node.port}$query#${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.SLOWDNS -> {
                    val ns = node.nameserver?.takeIf { it.isNotBlank() } ?: node.host
                    val resolver = node.dnsResolver?.takeIf { it.isNotBlank() } ?: "1.1.1.1:53"
                    val mode = node.dnsMode?.takeIf { it.isNotBlank() } ?: "udp"
                    val params = mutableListOf<String>()
                    params.add("dns=${urlEncodeComponent(resolver)}")
                    params.add("mode=${urlEncodeComponent(mode)}")
                    node.publicKey?.takeIf { it.isNotBlank() }?.let { params.add("pubkey=${urlEncodeComponent(it)}") }
                    node.username?.takeIf { it.isNotBlank() }?.let { params.add("user=${urlEncodeComponent(it)}") }
                    node.password?.takeIf { it.isNotEmpty() }?.let { params.add("pass=${urlEncodeComponent(it)}") }
                    "slowdns://${urlEncodeComponent(ns)}?${params.joinToString("&")}#${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.ZIVPN -> {
                    val pass = urlEncodeComponent(node.password.orEmpty())
                    val portSpec = node.portRange?.takeIf { it.isNotBlank() } ?: node.port.toString()
                    val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() }
                    val params = mutableListOf<String>()
                    if (obfs != null) {
                        params.add("obfs=${urlEncodeComponent(obfs)}")
                    }
                    if (portSpec.contains('-') || portSpec.contains(',')) {
                        params.add("ports=${urlEncodeComponent(portSpec)}")
                    }
                    val query = if (params.isNotEmpty()) "?${params.joinToString("&")}" else ""
                    "zivpn://$pass@${node.host}:${node.port}$query#${urlEncodeComponent(node.name)}"
                }
            }
        }

        fun exportConfigForDialog(
            node: ServerNode,
            locked: Boolean,
            targetDeviceId: String? = null,
            expiresAt: String? = null
        ): String {
            val cleanDevice = targetDeviceId?.trim()?.uppercase(Locale.US)?.ifBlank { null }
            val cleanExpiry = expiresAt?.trim()?.ifBlank { null }
            if (locked) {
                return exportVipConfig(
                    nodes = listOf(node),
                    targetDeviceId = cleanDevice,
                    expiresAt = cleanExpiry
                )
            }
            if (cleanDevice == null && cleanExpiry == null) {
                return exportStandardShareUri(node)
            }
            val resolvedCode = detectCountryCode(node.name, node.host, node.countryCode)
            val unlockedItem = RemoteServerItem(
                id = node.id,
                name = node.name,
                countryCode = resolvedCode,
                countryName = resolvedCode.ifBlank { "UN" }.uppercase(Locale.US),
                protocol = node.protocol.jsonKey,
                host = node.host,
                port = node.port,
                uuid = node.uuid?.takeIf { it.isNotBlank() },
                username = node.username?.takeIf { it.isNotBlank() },
                password = node.password?.takeIf { it.isNotEmpty() },
                proxyHost = node.proxyHost?.takeIf { it.isNotBlank() },
                proxyPort = node.proxyPort,
                payload = node.payload?.takeIf { it.isNotBlank() },
                dnsResolver = node.dnsResolver?.takeIf { it.isNotBlank() },
                dnsMode = node.dnsMode?.takeIf { it.isNotBlank() },
                nameserver = node.nameserver?.takeIf { it.isNotBlank() },
                obfs = node.obfs?.takeIf { it.isNotBlank() },
                portRange = node.portRange?.takeIf { it.isNotBlank() },
                sni = node.sni?.takeIf { it.isNotBlank() },
                wsHost = node.wsHost?.takeIf { it.isNotBlank() },
                path = node.path?.takeIf { it.isNotBlank() },
                publicKey = node.publicKey?.takeIf { it.isNotBlank() },
                transport = node.transport?.takeIf { it.isNotBlank() },
                security = node.security?.takeIf { it.isNotBlank() },
                flow = node.flow?.takeIf { it.isNotBlank() },
                fingerprint = node.fingerprint?.takeIf { it.isNotBlank() },
                shortId = node.shortId?.takeIf { it.isNotBlank() },
                alpn = node.alpn?.takeIf { it.isNotBlank() },
                alterId = node.alterId,
                vmessSecurity = node.vmessSecurity?.takeIf { it.isNotBlank() },
                encryption = node.encryption?.takeIf { it.isNotBlank() },
                cipher = node.cipher?.takeIf { it.isNotBlank() },
                allowInsecure = node.allowInsecure,
                info = node.subtitle,
                pingMs = node.pingMs,
                isProtected = false,
                expiresAt = cleanExpiry,
                lockedDeviceId = cleanDevice
            )
            return prettyGson.toJson(unlockedItem)
        }

        fun importVipConfig(rawContent: String, currentDeviceId: String): Result<VipImportResult> {
            val trimmed = rawContent.trim()
            if (trimmed.isBlank()) {
                return Result.failure(IllegalArgumentException("VIP config file or text is empty"))
            }

            if (trimmed.startsWith(PAOVIP_PREFIX, ignoreCase = true) ||
                trimmed.startsWith(PAOVIP_URI_PREFIX, ignoreCase = true)
            ) {
                return try {
                    val encodedPayload = when {
                        trimmed.startsWith(PAOVIP_PREFIX, ignoreCase = true) ->
                            trimmed.substring(PAOVIP_PREFIX.length).trim()
                        else ->
                            trimmed.substring(PAOVIP_URI_PREFIX.length).trim()
                    }
                    val rawBytes = decodeBase64BytesFlexible(encodedPayload)
                    if (rawBytes.size <= 12) {
                        return Result.failure(IllegalArgumentException("Corrupted encrypted VIP config payload"))
                    }
                    val iv = rawBytes.copyOfRange(0, 12)
                    val ciphertext = rawBytes.copyOfRange(12, rawBytes.size)
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.DECRYPT_MODE, lockKeySpec(), GCMParameterSpec(128, iv))
                    val decryptedJson = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
                    val envelope = staticGson.fromJson(decryptedJson, VipConfigEnvelope::class.java)
                        ?: return Result.failure(IllegalArgumentException("Invalid decrypted VIP config envelope"))

                    val targetId = envelope.targetDeviceId?.trim()?.uppercase()?.ifBlank { null }
                    if (targetId != null && !targetId.equals(currentDeviceId.trim(), ignoreCase = true)) {
                        return Result.failure(
                            IllegalStateException(
                                "This VIP Config is locked to Device ID $targetId (Your ID: $currentDeviceId)"
                            )
                        )
                    }

                    val expiry = envelope.expiresAt?.trim()?.ifBlank { null }
                    if (expiry != null && isDateExpired(expiry)) {
                        return Result.failure(
                            IllegalStateException("This VIP Config expired on $expiry")
                        )
                    }

                    val note = envelope.adminNote?.trim()?.ifBlank { null }
                    val stamp = System.currentTimeMillis()
                    val importedServers = envelope.servers
                        .filter { @Suppress("SENSELESS_COMPARISON") (it.protocol != null) }
                        .mapIndexed { idx, node ->
                            node.copy(
                                id = "vip-$stamp-$idx",
                                isProtected = true,
                                isCustom = true,
                                expiresAt = expiry ?: node.expiresAt,
                                adminNote = note ?: node.adminNote,
                                lockedDeviceId = targetId ?: node.lockedDeviceId
                            )
                        }

                    if (importedServers.isEmpty()) {
                        return Result.failure(IllegalArgumentException("VIP Config contains 0 valid servers"))
                    }

                    Result.success(
                        VipImportResult(
                            servers = importedServers,
                            targetDeviceId = targetId,
                            expiresAt = expiry,
                            adminNote = note
                        )
                    )
                } catch (e: IllegalStateException) {
                    Result.failure(e)
                } catch (e: Exception) {
                    Result.failure(
                        IllegalArgumentException("Failed to decrypt VIP config: ${e.localizedMessage ?: "Invalid format"}")
                    )
                }
            }

            // Fallback: paolock:// or plain JSON/URI inside .pao/.vip file
            return importConfigText(trimmed, markAsCustom = true, idPrefix = "vip").fold(
                onSuccess = { nodes ->
                    nodes.forEach { n ->
                        val lockId = n.lockedDeviceId?.trim()?.uppercase()?.ifBlank { null }
                        if (lockId != null && !lockId.equals(currentDeviceId.trim(), ignoreCase = true)) {
                            return Result.failure(
                                IllegalStateException(
                                    "This VIP Config is locked to Device ID $lockId (Your ID: $currentDeviceId)"
                                )
                            )
                        }
                        val exp = n.expiresAt?.trim()?.ifBlank { null }
                        if (exp != null && isDateExpired(exp)) {
                            return Result.failure(
                                IllegalStateException("This VIP Config expired on $exp")
                            )
                        }
                    }
                    val importedNodes = nodes.map { it.copy(isCustom = true) }
                    Result.success(VipImportResult(servers = importedNodes))
                },
                onFailure = { err -> Result.failure(err) }
            )
        }

        fun parseExpiryMillis(rawDate: String): Long? {
            val clean = rawDate.trim()
            if (clean.isBlank()) return null
            val formats = listOf(
                "yyyy-MM-dd HH:mm:ss",
                "yyyy-MM-dd HH:mm",
                "yyyy-MM-dd'T'HH:mm:ss",
                "yyyy-MM-dd'T'HH:mm",
                "yyyy-MM-dd",
                "yyyy/MM/dd"
            )
            for (pattern in formats) {
                try {
                    val sdf = SimpleDateFormat(pattern, Locale.US).apply { isLenient = false }
                    val parsed = sdf.parse(clean) ?: continue
                    val cal = Calendar.getInstance().apply {
                        time = parsed
                        if (pattern == "yyyy-MM-dd" || pattern == "yyyy/MM/dd") {
                            set(Calendar.HOUR_OF_DAY, 23)
                            set(Calendar.MINUTE, 59)
                            set(Calendar.SECOND, 59)
                            set(Calendar.MILLISECOND, 999)
                        }
                    }
                    return cal.timeInMillis
                } catch (_: Exception) {
                }
            }
            return null
        }

        fun isDateExpired(rawDate: String): Boolean {
            val millis = parseExpiryMillis(rawDate) ?: return false
            return System.currentTimeMillis() > millis
        }

        fun formatVipExpirationCountdown(
            rawDate: String?,
            nowMillis: Long = System.currentTimeMillis()
        ): VipCountdownStatus? {
            val clean = rawDate?.trim()?.takeIf { it.isNotBlank() } ?: return null
            val targetMs = parseExpiryMillis(clean) ?: return VipCountdownStatus(
                text = "VIP Expires on: $clean",
                isExpired = false,
                isExpiringSoon = false
            )
            val diff = targetMs - nowMillis
            if (diff <= 0L) {
                return VipCountdownStatus(
                    text = "VIP Expired ($clean)",
                    isExpired = true,
                    isExpiringSoon = true
                )
            }
            val totalMinutes = (diff / 60_000L).coerceAtLeast(1L)
            val days = totalMinutes / (24L * 60L)
            val hours = (totalMinutes % (24L * 60L)) / 60L
            val minutes = totalMinutes % 60L
            return VipCountdownStatus(
                text = "VIP Expires in: ${days}d ${hours}h ${minutes}m",
                isExpired = false,
                isExpiringSoon = diff < 24L * 3_600_000L
            )
        }

        private fun decodeLockedConfig(raw: String): Result<ServerNode> {
            return try {
                val clean = raw.trim().removePrefix(PAOLOCK_PREFIX)
                    .removePrefix("PAOLOCK://")
                    .trim()
                val rawBytes = decodeBase64BytesFlexible(clean)
                if (rawBytes.size <= 12) {
                    return Result.failure(IllegalArgumentException("Corrupted paolock:// payload"))
                }
                val iv = rawBytes.copyOfRange(0, 12)
                val ciphertext = rawBytes.copyOfRange(12, rawBytes.size)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, lockKeySpec(), GCMParameterSpec(128, iv))
                val decryptedJson = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
                val parsed = staticGson.fromJson(decryptedJson, ServerNode::class.java)
                    ?: return Result.failure(IllegalArgumentException("Invalid decrypted server JSON"))
                @Suppress("SENSELESS_COMPARISON")
                if (parsed.protocol == null) {
                    return Result.failure(IllegalArgumentException("Unsupported protocol in paolock://"))
                }
                Result.success(
                    parsed.copy(
                        id = "custom-${System.currentTimeMillis()}",
                        isProtected = true,
                        isCustom = true
                    )
                )
            } catch (e: Exception) {
                Result.failure(
                    IllegalArgumentException("Failed to decrypt paolock:// config: ${e.localizedMessage ?: "Invalid key"}")
                )
            }
        }

        fun importConfigText(
            rawContent: String,
            markAsCustom: Boolean = true,
            idPrefix: String = "custom",
            currentDeviceId: String = ""
        ): Result<List<ServerNode>> {
            val trimmed = rawContent.trim()
            if (trimmed.isBlank()) {
                return Result.failure(IllegalArgumentException("Configuration input or file is empty"))
            }

            // 1. JSON file (.pao / .vip / servers.json)
            if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
                try {
                    val element = JsonParser.parseString(trimmed)
                    val imported = mutableListOf<ServerNode>()
                    var lastJsonError: Throwable? = null
                    if (element.isJsonObject) {
                        val obj = element.asJsonObject
                        if (obj.has("servers") && obj.get("servers").isJsonArray) {
                            val resp = staticGson.fromJson(obj, RemoteServerResponse::class.java)
                            resp?.servers?.forEachIndexed { idx, item ->
                                item.toServerNodes(
                                    fallbackId = "$idPrefix-${System.currentTimeMillis()}-$idx",
                                    isCustom = markAsCustom,
                                    currentDeviceId = currentDeviceId
                                ).onSuccess { imported.addAll(it) }
                                    .onFailure { lastJsonError = it }
                            }
                        } else if (obj.has("protocol") || obj.has("config")) {
                            val item = staticGson.fromJson(obj, RemoteServerItem::class.java)
                            item?.toServerNodes(
                                fallbackId = "$idPrefix-${System.currentTimeMillis()}",
                                isCustom = markAsCustom,
                                currentDeviceId = currentDeviceId
                            )?.onSuccess { imported.addAll(it) }
                                ?.onFailure { lastJsonError = it }
                        }
                    } else if (element.isJsonArray) {
                        val type = object : TypeToken<List<RemoteServerItem>>() {}.type
                        val list: List<RemoteServerItem>? = staticGson.fromJson(element, type)
                        list?.forEachIndexed { idx, item ->
                            item.toServerNodes(
                                fallbackId = "$idPrefix-${System.currentTimeMillis()}-$idx",
                                isCustom = markAsCustom,
                                currentDeviceId = currentDeviceId
                            ).onSuccess { imported.addAll(it) }
                                .onFailure { lastJsonError = it }
                        }
                    }
                    if (imported.isNotEmpty()) {
                        return Result.success(imported)
                    }
                    if (lastJsonError != null) {
                        return Result.failure(lastJsonError!!)
                    }
                } catch (_: Exception) {
                }
            }

            // 2. If payload looks like Base64-encoded subscription text (no "://" and not PAOVIP1:), decode it first
            val normalizedText = if (
                !trimmed.contains("://") &&
                !trimmed.startsWith(PAOVIP_PREFIX, ignoreCase = true)
            ) {
                runCatching {
                    val decoded = decodeBase64Flexible(trimmed.replace("\\s+".toRegex(), ""))
                    if (decoded.contains("://") || decoded.trim().startsWith(PAOVIP_PREFIX, ignoreCase = true)) {
                        decoded
                    } else {
                        trimmed
                    }
                }.getOrDefault(trimmed)
            } else {
                trimmed
            }

            // 3. Multi-line or single-line URI / PAOVIP1 list
            val lines = normalizedText.lines()
                .map { it.trim() }
                .filter { line ->
                    line.isNotBlank() && !line.startsWith("#") && !line.startsWith("//")
                }

            val parsedNodes = mutableListOf<ServerNode>()
            var lastError: Throwable? = null
            val stamp = System.currentTimeMillis()
            lines.forEachIndexed { idx, line ->
                if (line.startsWith(PAOVIP_PREFIX, ignoreCase = true) ||
                    line.startsWith(PAOVIP_URI_PREFIX, ignoreCase = true)
                ) {
                    importVipConfig(line, currentDeviceId)
                        .onSuccess { vipRes ->
                            vipRes.servers.forEachIndexed { vipIdx, vipNode ->
                                parsedNodes.add(
                                    vipNode.copy(
                                        id = "$idPrefix-$stamp-$idx-$vipIdx",
                                        isProtected = true,
                                        isCustom = markAsCustom
                                    )
                                )
                            }
                        }
                        .onFailure { err -> lastError = err }
                } else {
                    parseShareUri(line)
                        .onSuccess { node ->
                            parsedNodes.add(
                                node.copy(
                                    id = "$idPrefix-$stamp-$idx",
                                    isCustom = markAsCustom
                                )
                            )
                        }
                        .onFailure { err -> lastError = err }
                }
            }

            if (parsedNodes.isNotEmpty()) {
                return Result.success(parsedNodes)
            }

            return Result.failure(
                lastError ?: IllegalArgumentException("No valid vless://, vmess://, ss://, ssh://, slowdns://, zivpn://, paolock://, or PAOVIP1: config found")
            )
        }

        fun parseShareUri(rawInput: String): Result<ServerNode> {
            val raw = rawInput.trim()
            if (raw.isBlank()) {
                return Result.failure(IllegalArgumentException("Clipboard / URI is empty"))
            }

            return try {
                when {
                    raw.startsWith(PAOLOCK_PREFIX, ignoreCase = true) -> decodeLockedConfig(raw)
                    raw.startsWith("vless://", ignoreCase = true) -> parseVlessUri(raw)
                    raw.startsWith("vmess://", ignoreCase = true) -> parseVmessUri(raw)
                    raw.startsWith("ss://", ignoreCase = true) -> parseShadowsocksUri(raw)
                    raw.startsWith("ssh://", ignoreCase = true) -> parseSshUri(raw)
                    raw.startsWith("slowdns://", ignoreCase = true) ||
                        raw.startsWith("dnstt://", ignoreCase = true) -> parseSlowDnsUri(raw)
                    raw.startsWith("zivpn://", ignoreCase = true) ||
                        raw.startsWith("hysteria://", ignoreCase = true) ||
                        raw.startsWith("udp://", ignoreCase = true) -> parseZiVpnUri(raw)
                    else -> Result.failure(
                        IllegalArgumentException(
                            "Unsupported scheme. Use vless://, vmess://, ss://, ssh://, slowdns://, zivpn://, or paolock://"
                        )
                    )
                }
            } catch (e: Exception) {
                Result.failure(
                    IllegalArgumentException(e.localizedMessage ?: "Failed to parse configuration URI")
                )
            }
        }

        private data class ParsedUriParts(
            val userInfo: String,
            val host: String,
            val port: Int?,
            val params: Map<String, String>,
            val fragment: String?
        )

        private fun splitUriParts(raw: String, defaultPort: Int): ParsedUriParts {
            val afterScheme = raw.substringAfter("://")
            val fragIdx = afterScheme.indexOf('#')
            val beforeFrag = if (fragIdx >= 0) afterScheme.substring(0, fragIdx) else afterScheme
            val fragment = if (fragIdx >= 0) decodeFragment(afterScheme.substring(fragIdx + 1)) else null

            val queryIdx = beforeFrag.indexOf('?')
            val authority = if (queryIdx >= 0) beforeFrag.substring(0, queryIdx) else beforeFrag
            val rawQuery = if (queryIdx >= 0) beforeFrag.substring(queryIdx + 1) else null
            val params = parseQueryParams(rawQuery)

            val atIdx = authority.lastIndexOf('@')
            val userInfo = if (atIdx >= 0) urlDecode(authority.substring(0, atIdx)) else ""
            val hostPortRaw = (if (atIdx >= 0) authority.substring(atIdx + 1) else authority).substringBefore("/")

            val (host, port) = if (hostPortRaw.startsWith("[")) {
                val closeBracket = hostPortRaw.indexOf(']')
                if (closeBracket <= 0) throw IllegalArgumentException("Invalid IPv6 host in URI")
                val h = hostPortRaw.substring(1, closeBracket)
                val portStr = hostPortRaw.substring(closeBracket + 1).removePrefix(":")
                val parsedPort = if (portStr.isBlank()) defaultPort else portStr.toIntOrNull()
                h to parsedPort
            } else {
                val colonIdx = hostPortRaw.lastIndexOf(':')
                if (colonIdx > 0) {
                    hostPortRaw.substring(0, colonIdx) to hostPortRaw.substring(colonIdx + 1).toIntOrNull()
                } else {
                    hostPortRaw to defaultPort
                }
            }

            return ParsedUriParts(
                userInfo = userInfo,
                host = host.trim(),
                port = port,
                params = params,
                fragment = fragment
            )
        }

        private fun parseVlessUri(raw: String): Result<ServerNode> {
            val parts = splitUriParts(raw, 443)
            val host = parts.host.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing host in vless:// URI")
            val port = parts.port?.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("Invalid port in vless:// URI (must be 1-65535)")
            val uuid = parts.userInfo.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing UUID in vless:// URI")

            val params = parts.params
            val remark = parts.fragment ?: "VLESS $host:$port"
            val network = when (params["type"]?.trim()?.lowercase()) {
                "ws", "websocket" -> "ws"
                "grpc" -> "grpc"
                "httpupgrade" -> "httpupgrade"
                "xhttp", "splithttp" -> "xhttp"
                "raw", "tcp", "", null -> "tcp"
                else -> params["type"]!!.trim().lowercase()
            }
            val pubKey = params["pbk"]?.takeIf { it.isNotBlank() }
            val security = params["security"]?.trim()?.lowercase()?.ifBlank { null }
                ?: when {
                    pubKey != null -> "reality"
                    port in listOf(443, 2053, 2083, 2087, 2096, 8443) -> "tls"
                    else -> "none"
                }

            val wsHost = params["host"]?.takeIf { it.isNotBlank() }
            val sni = params["sni"]?.takeIf { it.isNotBlank() } ?: wsHost
            val path = params["path"]?.takeIf { it.isNotBlank() }
                ?: params["serviceName"]?.takeIf { it.isNotBlank() }
            val shortId = params["sid"]?.takeIf { it.isNotBlank() }
            val fingerprint = params["fp"]?.takeIf { it.isNotBlank() }
            val flow = params["flow"]?.takeIf { it.isNotBlank() }
            val encryption = params["encryption"]?.takeIf { it.isNotBlank() } ?: "none"
            val alpn = params["alpn"]?.takeIf { it.isNotBlank() }
            val allowInsecure = params["allowInsecure"] == "1" ||
                params["allowInsecure"].equals("true", ignoreCase = true) ||
                params["insecure"] == "1" ||
                params["insecure"].equals("true", ignoreCase = true)
            val country = inferCountryCode(remark, host)

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = remark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.VLESS,
                    host = host,
                    port = port,
                    uuid = uuid,
                    sni = sni,
                    wsHost = wsHost,
                    path = path,
                    publicKey = pubKey,
                    shortId = shortId,
                    fingerprint = fingerprint,
                    flow = flow,
                    alpn = alpn,
                    encryption = encryption,
                    allowInsecure = allowInsecure,
                    transport = network,
                    security = security,
                    subtitle = "VLESS • ${network.uppercase()} / ${security.uppercase()} • :$port",
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseVmessUri(raw: String): Result<ServerNode> {
            val afterScheme = raw.substringAfter("://").trim()
            val encoded = afterScheme.substringBefore("#").trim()
            val fallbackRemark = afterScheme.substringAfter("#", "").let { decodeFragment(it) }
            val decodedJson = decodeBase64Flexible(encoded)
            val obj = JsonParser.parseString(decodedJson).asJsonObject

            val host = obj.get("add")?.asString?.trim()?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing 'add' host in vmess:// JSON")
            val port = obj.get("port")?.let { el ->
                if (el.isJsonPrimitive) el.asString.trim().toIntOrNull() else null
            }?.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("Invalid port in vmess:// JSON (must be 1-65535)")
            val uuid = obj.get("id")?.asString?.trim()?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing 'id' UUID in vmess:// JSON")

            val remark = obj.get("ps")?.asString?.trim()?.takeIf { it.isNotBlank() }
                ?: fallbackRemark
                ?: "VMess $host:$port"
            val network = when (obj.get("net")?.asString?.trim()?.lowercase()) {
                "ws", "websocket" -> "ws"
                "grpc" -> "grpc"
                "httpupgrade" -> "httpupgrade"
                "xhttp", "splithttp" -> "xhttp"
                "h2", "http" -> "ws"
                else -> "tcp"
            }
            val tlsFlag = obj.get("tls")?.asString?.trim()?.lowercase().orEmpty()
            val security = if (tlsFlag == "tls" || tlsFlag == "1" || tlsFlag == "true") "tls" else "none"
            val wsHost = obj.get("host")?.asString?.trim()?.takeIf { it.isNotBlank() }
            val sni = obj.get("sni")?.asString?.trim()?.takeIf { it.isNotBlank() } ?: wsHost
            val path = obj.get("path")?.asString?.trim()?.takeIf { it.isNotBlank() }
            val fp = obj.get("fp")?.asString?.trim()?.takeIf { it.isNotBlank() }
            val alpn = obj.get("alpn")?.asString?.trim()?.takeIf { it.isNotBlank() }
            val alterId = (obj.get("aid") ?: obj.get("alterId"))?.let { el ->
                if (el.isJsonPrimitive) el.asString.trim().toIntOrNull() else null
            } ?: 0
            val scy = (obj.get("scy") ?: obj.get("security"))?.asString?.trim()?.takeIf { it.isNotBlank() }
                ?: "auto"
            val allowInsecure = obj.get("allowInsecure")?.let {
                it.asString == "1" || it.asString.equals("true", ignoreCase = true)
            } ?: false
            val country = inferCountryCode(remark, host)

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = remark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.VMESS,
                    host = host,
                    port = port,
                    uuid = uuid,
                    sni = sni,
                    wsHost = wsHost,
                    path = path,
                    fingerprint = fp,
                    alpn = alpn,
                    alterId = alterId,
                    vmessSecurity = scy,
                    allowInsecure = allowInsecure,
                    transport = network,
                    security = security,
                    subtitle = "VMess • ${network.uppercase()} / ${security.uppercase()} • :$port",
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseShadowsocksUri(raw: String): Result<ServerNode> {
            val withoutScheme = raw.substringAfter("://")
            val fragmentSplit = withoutScheme.split("#", limit = 2)
            val remark = fragmentSplit.getOrNull(1)?.let { urlDecode(it) }?.takeIf { it.isNotBlank() }
            val mainAndQuery = fragmentSplit[0]
            val mainPart = mainAndQuery.substringBefore("?")

            val (methodAndPass, hostPort) = if (mainPart.contains("@")) {
                val atIdx = mainPart.lastIndexOf('@')
                val leftRaw = mainPart.substring(0, atIdx)
                val rightRaw = mainPart.substring(atIdx + 1)
                val decodedUser = urlDecode(leftRaw)
                val credRaw = if (decodedUser.contains(":")) {
                    decodedUser
                } else {
                    decodeBase64Flexible(leftRaw)
                }
                credRaw to rightRaw
            } else {
                val decoded = decodeBase64Flexible(mainPart)
                val atIdx = decoded.lastIndexOf('@')
                if (atIdx <= 0) {
                    throw IllegalArgumentException("Invalid ss:// URI format")
                }
                decoded.substring(0, atIdx) to decoded.substring(atIdx + 1)
            }

            val cleanHostPort = hostPort.substringBefore("/")
            val (host, port) = if (cleanHostPort.startsWith("[")) {
                val close = cleanHostPort.indexOf(']')
                if (close <= 0) throw IllegalArgumentException("Invalid IPv6 host in ss:// URI")
                val h = cleanHostPort.substring(1, close)
                val p = cleanHostPort.substring(close + 1).removePrefix(":").toIntOrNull()
                h to p
            } else {
                val lastColon = cleanHostPort.lastIndexOf(':')
                if (lastColon <= 0) throw IllegalArgumentException("Missing port in ss:// URI")
                cleanHostPort.substring(0, lastColon) to cleanHostPort.substring(lastColon + 1).toIntOrNull()
            }

            val validPort = port?.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("Invalid port in ss:// URI (must be 1-65535)")
            if (host.isBlank()) throw IllegalArgumentException("Missing host in ss:// URI")

            val credParts = methodAndPass.split(":", limit = 2)
            val method = credParts[0].trim().ifBlank { "aes-256-gcm" }
            val secret = credParts.getOrElse(1) { "" }
            val finalRemark = remark ?: "SS $host:$validPort"
            val country = inferCountryCode(finalRemark, host)

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = finalRemark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.SHADOWSOCKS,
                    host = host.trim(),
                    port = validPort,
                    password = "$method:$secret",
                    cipher = method,
                    subtitle = "Shadowsocks • $method • :$validPort",
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseSshUri(raw: String): Result<ServerNode> {
            val parts = splitUriParts(raw, 22)
            val host = parts.host.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing host in ssh:// URI")
            val port = parts.port?.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("Invalid port in ssh:// URI (must be 1-65535)")

            val credParts = parts.userInfo.split(":", limit = 2)
            val username = credParts.getOrNull(0)?.trim()?.takeIf { it.isNotBlank() } ?: "root"
            val password = credParts.getOrElse(1) { "" }

            val params = parts.params
            val proxyParam = params["proxy"]?.trim()?.takeIf { it.isNotBlank() }
            var proxyHost = params["proxyHost"]?.trim()?.takeIf { it.isNotBlank() }
            var proxyPort = params["proxyPort"]?.trim()?.toIntOrNull()?.takeIf { it in 1..65535 }
            if (proxyParam != null) {
                val colon = proxyParam.lastIndexOf(':')
                if (colon > 0) {
                    proxyHost = proxyParam.substring(0, colon).trim()
                    proxyPort = proxyParam.substring(colon + 1).toIntOrNull()?.takeIf { it in 1..65535 }
                } else {
                    proxyHost = proxyParam
                }
            }

            val sni = params["sni"]?.trim()?.takeIf { it.isNotBlank() }
            val payload = params["payload"]?.takeIf { it.isNotBlank() }
            val security = params["security"]?.trim()?.lowercase()?.ifBlank { null }
                ?: if (params["tls"] == "1" || params["tls"].equals("true", ignoreCase = true) || port == 443) {
                    if (!sni.isNullOrBlank() && payload.isNullOrBlank()) "tls" else "none"
                } else {
                    "none"
                }
            val transport = params["type"]?.trim()?.lowercase()
                ?: params["transport"]?.trim()?.lowercase()
                ?: if (security == "tls") "ssl" else "ws"

            val remark = parts.fragment ?: "SSH WS $host:$port"
            val country = inferCountryCode(remark, host)
            val sub = buildString {
                append("SSH WS • :$port")
                if (!proxyHost.isNullOrBlank()) {
                    append(" via $proxyHost:${proxyPort ?: port}")
                }
            }

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = remark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.SSH,
                    host = host,
                    port = port,
                    username = username,
                    password = password,
                    proxyHost = proxyHost,
                    proxyPort = proxyPort,
                    payload = payload,
                    sni = sni,
                    transport = transport,
                    security = security,
                    subtitle = sub,
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseSlowDnsUri(raw: String): Result<ServerNode> {
            val afterScheme = raw.substringAfter("://").trim()
            val beforeFrag = afterScheme.substringBefore("#")
            val rawFrag = if (afterScheme.contains('#')) afterScheme.substringAfter('#') else null
            val fallbackRemark = decodeFragment(rawFrag)

            // Support Base64 JSON slowdns://<base64>
            if (!beforeFrag.contains('?') && !beforeFrag.contains('@') && !beforeFrag.contains('.')) {
                val decoded = runCatching { decodeBase64Flexible(beforeFrag) }.getOrNull()
                if (!decoded.isNullOrBlank() && decoded.trim().startsWith("{")) {
                    val obj = JsonParser.parseString(decoded).asJsonObject
                    val ns = (obj.get("ns") ?: obj.get("nameserver") ?: obj.get("domain") ?: obj.get("host"))
                        ?.asString?.trim()?.takeIf { it.isNotBlank() }
                        ?: throw IllegalArgumentException("Missing nameserver in slowdns:// JSON")
                    val resolver = (obj.get("dns") ?: obj.get("dnsResolver") ?: obj.get("dnsIp") ?: obj.get("resolver"))
                        ?.asString?.trim()?.takeIf { it.isNotBlank() }
                        ?: "1.1.1.1:53"
                    val pubKey = (obj.get("pubkey") ?: obj.get("publicKey") ?: obj.get("pbk"))
                        ?.asString?.trim()?.takeIf { it.isNotBlank() }
                        ?: throw IllegalArgumentException("Missing pubkey in slowdns:// JSON")
                    val mode = SlowDnsTunnelManager.normalizeDnsMode(
                        (obj.get("mode") ?: obj.get("dnsMode"))?.asString,
                        resolver
                    )
                    val user = (obj.get("user") ?: obj.get("username"))?.asString?.trim()?.takeIf { it.isNotBlank() }
                    val pass = (obj.get("pass") ?: obj.get("password"))?.asString
                    val remark = (obj.get("ps") ?: obj.get("name") ?: obj.get("remark"))
                        ?.asString?.trim()?.takeIf { it.isNotBlank() }
                        ?: fallbackRemark
                        ?: "SlowDNS $ns"
                    val resolvedPort = extractPortFromResolver(resolver, mode)
                    val country = inferCountryCode(remark, ns)
                    return Result.success(
                        ServerNode(
                            id = "custom-${System.currentTimeMillis()}",
                            name = remark,
                            countryCode = country,
                            countryName = country.uppercase(),
                            protocol = VpnProtocol.SLOWDNS,
                            host = ns,
                            port = resolvedPort,
                            username = user,
                            password = pass,
                            dnsResolver = resolver,
                            dnsMode = mode,
                            nameserver = ns,
                            publicKey = pubKey,
                            subtitle = "SlowDNS • ${mode.uppercase()} • $resolver",
                            pingMs = 0,
                            isProtected = false,
                            isCustom = true
                        )
                    )
                }
            }

            // URL-style slowdns://[user[:pass]@]nameserver?dns=...&mode=udp|doh|dot&pubkey=...#Remark
            val parts = splitUriParts(raw, 53)
            val params = parts.params
            val ns = params["ns"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["nameserver"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["domain"]?.trim()?.takeIf { it.isNotBlank() }
                ?: parts.host.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing nameserver in slowdns:// URI")

            var resolver = params["dns"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["dnsResolver"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["resolver"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["dnsIp"]?.trim()?.takeIf { it.isNotBlank() }
                ?: if (!params["ns"].isNullOrBlank() && parts.host.isNotBlank()) parts.host else "1.1.1.1:53"

            val dnsPortParam = params["port"]?.trim()?.toIntOrNull()?.takeIf { it in 1..65535 }
            if (dnsPortParam != null && !resolver.contains(':') && !resolver.startsWith("http", ignoreCase = true)) {
                resolver = "$resolver:$dnsPortParam"
            }

            val mode = SlowDnsTunnelManager.normalizeDnsMode(
                params["mode"] ?: params["dnsMode"] ?: params["type"],
                resolver
            )

            var pubKey = params["pubkey"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["publicKey"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["pbk"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["key"]?.trim()?.takeIf { it.isNotBlank() }

            var username = params["user"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["username"]?.trim()?.takeIf { it.isNotBlank() }
            var password = params["pass"] ?: params["password"]

            if (parts.userInfo.isNotBlank()) {
                if (parts.userInfo.contains(':')) {
                    val cred = parts.userInfo.split(':', limit = 2)
                    if (username.isNullOrBlank()) username = cred[0].trim().takeIf { it.isNotBlank() }
                    if (password == null) password = cred[1]
                } else if (pubKey.isNullOrBlank() && parts.userInfo.length >= 32) {
                    pubKey = parts.userInfo.trim()
                } else if (username.isNullOrBlank()) {
                    username = parts.userInfo.trim()
                }
            }

            if (pubKey.isNullOrBlank()) {
                throw IllegalArgumentException("Missing public key (pubkey=) in slowdns:// URI")
            }

            val resolvedPort = extractPortFromResolver(resolver, mode)
            val remark = parts.fragment ?: "SlowDNS $ns"
            val country = inferCountryCode(remark, ns)

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = remark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.SLOWDNS,
                    host = ns,
                    port = resolvedPort,
                    username = username,
                    password = password,
                    dnsResolver = resolver,
                    dnsMode = mode,
                    nameserver = ns,
                    publicKey = pubKey,
                    subtitle = "SlowDNS • ${mode.uppercase()} • $resolver",
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseZiVpnUri(raw: String): Result<ServerNode> {
            val parts = splitUriParts(raw, ZiVpnTunnelManager.DEFAULT_PORT)
            val params = parts.params
            val cleanHost = parts.host.trim()
            if (cleanHost.isBlank()) {
                throw IllegalArgumentException("Missing server host/IP in zivpn:// URI")
            }
            val rawPortSpec = params["ports"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["portRange"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["port"]?.trim()?.takeIf { it.isNotBlank() }
                ?: parts.port?.toString()
                ?: ZiVpnTunnelManager.DEFAULT_PORT.toString()
            val (primaryPort, normalizedSpec) = ZiVpnTunnelManager.normalizePortSpec(rawPortSpec)
            val password = params["auth_str"]?.takeIf { it.isNotBlank() }
                ?: params["auth"]?.takeIf { it.isNotBlank() }
                ?: params["pass"]?.takeIf { it.isNotBlank() }
                ?: params["password"]?.takeIf { it.isNotBlank() }
                ?: parts.userInfo.trim().takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Missing password (auth_str) in zivpn:// URI")
            val obfs = params["obfs"]?.trim()?.takeIf { it.isNotBlank() }
                ?: params["obfsParam"]?.trim()?.takeIf { it.isNotBlank() }
            val remark = parts.fragment ?: "ZiVPN $cleanHost"
            val country = inferCountryCode(remark, cleanHost)
            val obfsLabel = if (obfs != null) " • obfs=$obfs" else ""

            return Result.success(
                ServerNode(
                    id = "custom-${System.currentTimeMillis()}",
                    name = remark,
                    countryCode = country,
                    countryName = country.uppercase(),
                    protocol = VpnProtocol.ZIVPN,
                    host = cleanHost,
                    port = primaryPort,
                    portRange = if (normalizedSpec.contains('-') || normalizedSpec.contains(',')) normalizedSpec else null,
                    password = password,
                    obfs = obfs,
                    subtitle = "ZiVPN UDP • :$normalizedSpec$obfsLabel",
                    pingMs = 0,
                    isProtected = false,
                    isCustom = true
                )
            )
        }

        private fun parseQueryParams(rawQuery: String?): Map<String, String> {
            if (rawQuery.isNullOrBlank()) return emptyMap()
            return rawQuery.split("&")
                .mapNotNull { pair ->
                    val idx = pair.indexOf('=')
                    if (idx <= 0) null
                    else urlDecode(pair.substring(0, idx)) to urlDecode(pair.substring(idx + 1))
                }
                .toMap()
        }

        private fun decodeFragment(rawFragment: String?): String? {
            if (rawFragment.isNullOrBlank()) return null
            return urlDecode(rawFragment).trim().takeIf { it.isNotBlank() }
        }

        private fun urlDecode(value: String): String {
            return try {
                URLDecoder.decode(value.replace("+", "%2B"), "UTF-8")
            } catch (_: Exception) {
                value
            }
        }

        private fun decodeBase64BytesFlexible(input: String): ByteArray {
            val clean = input.trim().replace("-", "+").replace("_", "/")
            val padded = when (clean.length % 4) {
                2 -> "$clean=="
                3 -> "$clean="
                else -> clean
            }
            return Base64.decode(padded, Base64.DEFAULT)
        }

        private fun decodeBase64Flexible(input: String): String {
            return String(decodeBase64BytesFlexible(input), Charsets.UTF_8)
        }

        private fun inferCountryCode(name: String, host: String): String {
            return detectCountryCode(name, host, null)
        }

        fun detectCountryCode(
            name: String,
            host: String = "",
            explicitCode: String? = null
        ): String {
            // 1. Detect any Unicode Regional Indicator Flag Emoji in name (e.g. 🇲🇲, 🇹🇭, 🇸🇬, 🇺🇸, 🇯🇵, 🇬🇧)
            extractFlagEmojiCountryCode(name)?.let { return it }

            // 2. Detect explicit country prefix or known country/city/carrier keyword in name
            detectCountryFromText(name)?.let { return it }

            // 3. Respect explicit 2-letter ISO code if valid
            val cleanExplicit = explicitCode?.trim()?.lowercase(Locale.US).orEmpty()
            if (cleanExplicit.length == 2 && cleanExplicit.all { it in 'a'..'z' }) {
                return if (cleanExplicit == "uk") "gb" else cleanExplicit
            }

            // 4. Fallback to host inspection (no wrong UK default)
            detectCountryFromText(host)?.let { return it }
            return ""
        }

        private fun extractFlagEmojiCountryCode(text: String): String? {
            var i = 0
            while (i < text.length) {
                val cp1 = text.codePointAt(i)
                val nextIdx = i + Character.charCount(cp1)
                if (cp1 in 0x1F1E6..0x1F1FF && nextIdx < text.length) {
                    val cp2 = text.codePointAt(nextIdx)
                    if (cp2 in 0x1F1E6..0x1F1FF) {
                        val c1 = ('a'.code + (cp1 - 0x1F1E6)).toChar()
                        val c2 = ('a'.code + (cp2 - 0x1F1E6)).toChar()
                        return "$c1$c2"
                    }
                }
                i = nextIdx
            }
            return null
        }

        private fun detectCountryFromText(text: String): String? {
            val lower = text.lowercase(Locale.US).trim()
            if (lower.isBlank()) return null

            // Check multi-character country/city names first
            val keywordMap = listOf(
                "myanmar" to "mm",
                "burma" to "mm",
                "yangon" to "mm",
                "mandalay" to "mm",
                "thailand" to "th",
                "thai" to "th",
                "bangkok" to "th",
                "singapore" to "sg",
                "united states" to "us",
                "america" to "us",
                "los angeles" to "us",
                "new york" to "us",
                "japan" to "jp",
                "tokyo" to "jp",
                "osaka" to "jp",
                "united kingdom" to "gb",
                "britain" to "gb",
                "england" to "gb",
                "london" to "gb",
                "korea" to "kr",
                "seoul" to "kr",
                "indonesia" to "id",
                "jakarta" to "id",
                "hong kong" to "hk",
                "hongkong" to "hk",
                "taiwan" to "tw",
                "taipei" to "tw",
                "malaysia" to "my",
                "vietnam" to "vn",
                "hanoi" to "vn",
                "germany" to "de",
                "frankfurt" to "de",
                "france" to "fr",
                "paris" to "fr",
                "netherlands" to "nl",
                "amsterdam" to "nl",
                "india" to "in",
                "mumbai" to "in",
                "australia" to "au",
                "sydney" to "au",
                "canada" to "ca",
                "toronto" to "ca",
                "finland" to "fi",
                "helsinki" to "fi",
                "philippines" to "ph",
                "manila" to "ph",
                "cambodia" to "kh",
                "laos" to "la"
            )
            for ((keyword, code) in keywordMap) {
                if (lower.contains(keyword)) return code
            }

            // Check delimited 2-3 letter tokens (e.g. "MM-DT", "TH 01", "[SG]", "US2", "JP-VIP")
            val tokens = lower.split(Regex("[^a-z]+")).filter { it.isNotBlank() }
            val leadingLetters = tokens.firstOrNull()
            val tokenMap = mapOf(
                "mm" to "mm", "mmr" to "mm",
                "th" to "th", "tha" to "th", "bkk" to "th",
                "sg" to "sg", "sgp" to "sg",
                "us" to "us", "usa" to "us",
                "jp" to "jp", "jpn" to "jp",
                "gb" to "gb", "uk" to "gb", "gbr" to "gb",
                "kr" to "kr", "kor" to "kr",
                "id" to "id", "idn" to "id",
                "hk" to "hk", "hkg" to "hk",
                "tw" to "tw", "twn" to "tw",
                "my" to "my", "mys" to "my",
                "vn" to "vn", "vnm" to "vn",
                "de" to "de", "deu" to "de",
                "fr" to "fr", "fra" to "fr",
                "nl" to "nl", "nld" to "nl",
                "in" to "in", "ind" to "in",
                "au" to "au", "aus" to "au",
                "ca" to "ca", "can" to "ca",
                "fi" to "fi", "fin" to "fi",
                "ph" to "ph", "phl" to "ph",
                "kh" to "kh", "la" to "la"
            )
            if (leadingLetters != null && tokenMap.containsKey(leadingLetters)) {
                return tokenMap[leadingLetters]
            }
            for (tok in tokens) {
                tokenMap[tok]?.let { return it }
            }
            return null
        }

        fun countryCodeToFlagEmoji(countryCode: String?): String {
            val normalized = when (val c = countryCode?.trim()?.lowercase(Locale.US).orEmpty()) {
                "uk" -> "gb"
                else -> c
            }
            if (normalized.length != 2 || !normalized.all { it in 'a'..'z' }) {
                return "🌐"
            }
            val first = Character.toChars(0x1F1E6 + (normalized[0].code - 'a'.code))
            val second = Character.toChars(0x1F1E6 + (normalized[1].code - 'a'.code))
            return String(first) + String(second)
        }
    }
}
