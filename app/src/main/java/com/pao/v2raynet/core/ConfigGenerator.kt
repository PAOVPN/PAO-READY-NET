package com.pao.v2raynet.core

import com.google.gson.GsonBuilder
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.pao.v2raynet.data.ServerNode
import com.pao.v2raynet.data.VpnProtocol

/**
 * Dynamically builds canonical Xray-core JSON configs consumed by AndroidLibXrayLite (libv2ray.aar).
 * Listens on local SOCKS5 127.0.0.1:10808 (TCP + UDP) so hev-socks5-tunnel (TProxyService) bridges
 * Android VpnService's TUN interface cleanly to Xray-core for VLESS, VMess, and Shadowsocks.
 */
object ConfigGenerator {

    const val LOCAL_SOCKS_HOST = "127.0.0.1"
    const val LOCAL_SOCKS_PORT = 10808

    private val gson = GsonBuilder().setPrettyPrinting().create()

    fun generateXrayConfig(
        node: ServerNode,
        bypassLan: Boolean = true,
        muxEnabled: Boolean = false,
        socksPort: Int = LOCAL_SOCKS_PORT,
        enableStats: Boolean = true,
        logLevel: String = "info"
    ): String {
        val root = JsonObject()

        // Info-level logging enables real-time connection & routing telemetry via onEmitStatus
        root.add("log", JsonObject().apply {
            addProperty("loglevel", logLevel)
        })

        // Enable Xray stats so queryAllOutboundTrafficStats() reports real uplink/downlink bytes
        if (enableStats) {
            root.add("stats", JsonObject())
            root.add("policy", JsonObject().apply {
                add("levels", JsonObject().apply {
                    add("8", JsonObject().apply {
                        addProperty("connIdle", 300)
                        addProperty("downlinkOnly", 1)
                        addProperty("handshake", 4)
                        addProperty("uplinkOnly", 1)
                    })
                })
                add("system", JsonObject().apply {
                    addProperty("statsOutboundUplink", true)
                    addProperty("statsOutboundDownlink", true)
                })
            })
        }

        // DNS configuration with bootstrap bypass rule for the proxy server hostname
        root.add("dns", JsonObject().apply {
            addProperty("tag", "dns-module")
            addProperty("queryStrategy", "UseIPv4")
            add("servers", JsonArray().apply {
                add("1.1.1.1")
                add("8.8.8.8")
                add("localhost")
            })
        })

        // Standard SOCKS5 inbound on 127.0.0.1:<socksPort> (UDP enabled for hev-socks5-tunnel)
        root.add("inbounds", JsonArray().apply {
            add(JsonObject().apply {
                addProperty("tag", "socks-in")
                addProperty("port", socksPort)
                addProperty("listen", LOCAL_SOCKS_HOST)
                addProperty("protocol", "socks")
                add("sniffing", JsonObject().apply {
                    addProperty("enabled", true)
                    add("destOverride", JsonArray().apply {
                        add("http")
                        add("tls")
                        add("quic")
                    })
                    addProperty("routeOnly", true)
                })
                add("settings", JsonObject().apply {
                    addProperty("auth", "noauth")
                    addProperty("udp", true)
                    addProperty("ip", LOCAL_SOCKS_HOST)
                    addProperty("userLevel", 8)
                })
            })
        })

        root.add("outbounds", JsonArray().apply {
            add(buildProxyOutbound(node, muxEnabled))
            add(JsonObject().apply {
                addProperty("tag", "direct")
                addProperty("protocol", "freedom")
                add("settings", JsonObject().apply {
                    addProperty("domainStrategy", "UseIPv4")
                })
            })
            add(JsonObject().apply {
                addProperty("tag", "block")
                addProperty("protocol", "blackhole")
            })
        })

        root.add("routing", JsonObject().apply {
            addProperty("domainStrategy", "AsIs")
            add("rules", JsonArray().apply {
                // Prevent DNS bootstrap deadlock when resolving the proxy server domain
                val cleanHost = node.host.trim()
                if (cleanHost.isNotBlank() && !isIpAddressLiteral(cleanHost)) {
                    add(JsonObject().apply {
                        addProperty("type", "field")
                        add("inboundTag", JsonArray().apply { add("dns-module") })
                        add("domain", JsonArray().apply { add("full:$cleanHost") })
                        addProperty("outboundTag", "direct")
                    })
                }

                // Bypass LAN / private subnets directly
                if (bypassLan) {
                    add(JsonObject().apply {
                        addProperty("type", "field")
                        add("ip", JsonArray().apply {
                            add("10.0.0.0/8")
                            add("172.16.0.0/12")
                            add("192.168.0.0/16")
                            add("127.0.0.0/8")
                        })
                        addProperty("outboundTag", "direct")
                    })
                }

                // Route all incoming SOCKS5 TCP & UDP traffic through the selected proxy outbound
                add(JsonObject().apply {
                    addProperty("type", "field")
                    add("inboundTag", JsonArray().apply { add("socks-in") })
                    addProperty("network", "tcp,udp")
                    addProperty("outboundTag", "proxy")
                })
            })
        })

        return gson.toJson(root)
    }

    private fun isIpAddressLiteral(host: String): Boolean {
        val ipv4 = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$")
        return ipv4.matches(host) || host.contains(":")
    }

    private fun buildProxyOutbound(node: ServerNode, muxEnabled: Boolean): JsonObject {
        val outbound = JsonObject()
        outbound.addProperty("tag", "proxy")

        val cleanHost = node.host.trim()
        val validPort = node.port.coerceIn(1, 65535)
        val safeUuid = node.uuid?.trim()?.takeIf { it.isNotBlank() }
            ?: "00000000-0000-0000-0000-000000000000"

        when (node.protocol) {
            VpnProtocol.VLESS -> {
                val streamSettings = buildStreamSettings(node)
                val security = streamSettings.get("security")?.asString.orEmpty()
                val network = streamSettings.get("network")?.asString.orEmpty()

                outbound.addProperty("protocol", "vless")
                outbound.add("settings", JsonObject().apply {
                    add("vnext", JsonArray().apply {
                        add(JsonObject().apply {
                            addProperty("address", cleanHost)
                            addProperty("port", validPort)
                            add("users", JsonArray().apply {
                                add(JsonObject().apply {
                                    addProperty("id", safeUuid)
                                    addProperty(
                                        "encryption",
                                        node.encryption?.trim()?.ifBlank { "none" } ?: "none"
                                    )
                                    addProperty("level", 8)

                                    val explicitFlow = node.flow?.trim()?.takeIf { it.isNotBlank() }
                                    val resolvedFlow = explicitFlow ?: if (
                                        security.equals("reality", ignoreCase = true) &&
                                        network.equals("tcp", ignoreCase = true)
                                    ) {
                                        "xtls-rprx-vision"
                                    } else {
                                        null
                                    }
                                    if (!resolvedFlow.isNullOrBlank()) {
                                        addProperty("flow", resolvedFlow)
                                    }
                                })
                            })
                        })
                    })
                })
                outbound.add("streamSettings", streamSettings)
            }

            VpnProtocol.VMESS -> {
                outbound.addProperty("protocol", "vmess")
                outbound.add("settings", JsonObject().apply {
                    add("vnext", JsonArray().apply {
                        add(JsonObject().apply {
                            addProperty("address", cleanHost)
                            addProperty("port", validPort)
                            add("users", JsonArray().apply {
                                add(JsonObject().apply {
                                    addProperty("id", safeUuid)
                                    addProperty("alterId", node.alterId.coerceAtLeast(0))
                                    addProperty(
                                        "security",
                                        node.vmessSecurity?.trim()?.ifBlank { "auto" } ?: "auto"
                                    )
                                    addProperty("level", 8)
                                })
                            })
                        })
                    })
                })
                outbound.add("streamSettings", buildStreamSettings(node))
            }

            VpnProtocol.SHADOWSOCKS -> {
                outbound.addProperty("protocol", "shadowsocks")
                val rawPass = node.password.orEmpty()
                val explicitCipher = node.cipher?.trim()?.takeIf { it.isNotBlank() }
                val (method, secret) = when {
                    explicitCipher != null && rawPass.startsWith("$explicitCipher:") -> {
                        explicitCipher to rawPass.removePrefix("$explicitCipher:")
                    }
                    rawPass.contains(":") -> {
                        val parts = rawPass.split(":", limit = 2)
                        parts[0].trim().ifBlank { "aes-256-gcm" } to parts[1]
                    }
                    else -> {
                        (explicitCipher ?: "aes-256-gcm") to rawPass
                    }
                }
                outbound.add("settings", JsonObject().apply {
                    add("servers", JsonArray().apply {
                        add(JsonObject().apply {
                            addProperty("address", cleanHost)
                            addProperty("port", validPort)
                            addProperty("method", method)
                            addProperty("password", secret)
                            addProperty("uot", true)
                            addProperty("level", 8)
                        })
                    })
                })
                outbound.add("streamSettings", JsonObject().apply {
                    addProperty("network", "tcp")
                    addProperty("security", "none")
                })
            }

            VpnProtocol.SSH,
            VpnProtocol.SLOWDNS,
            VpnProtocol.ZIVPN -> {
                // SSH WS, SlowDNS, and ZiVPN UDP tunnels are handled directly on 127.0.0.1:10808 (not Xray-core).
                // Provide a valid fallback outbound to satisfy exhaustive enum handling in Xray JSON generation.
                outbound.addProperty("protocol", "freedom")
                outbound.add("settings", JsonObject().apply {
                    addProperty("domainStrategy", "UseIPv4")
                })
            }
        }

        if (muxEnabled && node.protocol == VpnProtocol.VMESS) {
            outbound.add("mux", JsonObject().apply {
                addProperty("enabled", true)
                addProperty("concurrency", 8)
            })
        }

        return outbound
    }

    private fun buildStreamSettings(node: ServerNode): JsonObject {
        val stream = JsonObject()
        val hasPath = !node.path.isNullOrBlank()

        val rawNetwork = when (node.transport?.trim()?.lowercase()) {
            "raw", "tcp" -> "tcp"
            "ws", "websocket" -> "ws"
            "grpc" -> "grpc"
            "httpupgrade" -> "httpupgrade"
            "xhttp", "splithttp" -> "xhttp"
            else -> if (hasPath) "ws" else "tcp"
        }

        val normalizedSecurity = when (node.security?.trim()?.lowercase()) {
            "reality" -> if (!node.publicKey.isNullOrBlank()) "reality" else "none"
            "tls" -> "tls"
            "none" -> "none"
            else -> when {
                !node.publicKey.isNullOrBlank() -> "reality"
                node.port in listOf(443, 2053, 2083, 2087, 2096, 8443) -> "tls"
                else -> "none"
            }
        }

        if (normalizedSecurity == "reality") {
            val realityNetwork = if (rawNetwork in listOf("tcp", "grpc", "xhttp")) rawNetwork else "tcp"
            stream.addProperty("network", realityNetwork)
            stream.addProperty("security", "reality")
            stream.add("realitySettings", JsonObject().apply {
                addProperty("show", false)
                addProperty("fingerprint", node.fingerprint?.trim()?.ifBlank { "chrome" } ?: "chrome")
                addProperty(
                    "serverName",
                    node.sni?.trim()?.takeIf { it.isNotBlank() }
                        ?: node.wsHost?.trim()?.takeIf { it.isNotBlank() }
                        ?: node.host.trim()
                )
                addProperty("publicKey", node.publicKey.orEmpty().trim())
                addProperty("shortId", node.shortId.orEmpty().trim())
            })
            if (realityNetwork == "grpc") {
                stream.add("grpcSettings", JsonObject().apply {
                    addProperty("serviceName", node.path?.trim()?.trimStart('/')?.ifBlank { "grpc" } ?: "grpc")
                })
            } else if (realityNetwork == "xhttp") {
                val headerHost = node.wsHost?.trim()?.takeIf { it.isNotBlank() }
                    ?: node.sni?.trim()?.takeIf { it.isNotBlank() }
                stream.add("xhttpSettings", JsonObject().apply {
                    addProperty("path", node.path?.trim()?.ifBlank { "/" } ?: "/")
                    if (!headerHost.isNullOrBlank()) {
                        addProperty("host", headerHost)
                    }
                })
            }
            return stream
        }

        stream.addProperty("network", rawNetwork)

        if (normalizedSecurity == "tls") {
            stream.addProperty("security", "tls")
            stream.add("tlsSettings", JsonObject().apply {
                val sniHost = node.sni?.trim()?.takeIf { it.isNotBlank() }
                    ?: node.wsHost?.trim()?.takeIf { it.isNotBlank() }
                    ?: node.host.trim()
                addProperty("serverName", sniHost)
                addProperty("allowInsecure", node.allowInsecure)
                val fp = node.fingerprint?.trim()?.takeIf { it.isNotBlank() }
                if (fp != null) {
                    addProperty("fingerprint", fp)
                }
                val alpnList = node.alpn?.split(",")
                    ?.map { it.trim() }
                    ?.filter { it.isNotBlank() }
                add("alpn", JsonArray().apply {
                    if (!alpnList.isNullOrEmpty()) {
                        alpnList.forEach { add(it) }
                    } else {
                        when (rawNetwork) {
                            "ws", "httpupgrade" -> add("http/1.1")
                            "grpc" -> add("h2")
                            else -> {
                                add("h2")
                                add("http/1.1")
                            }
                        }
                    }
                })
            })
        } else {
            stream.addProperty("security", "none")
        }

        val headerHost = node.wsHost?.trim()?.takeIf { it.isNotBlank() }
            ?: node.sni?.trim()?.takeIf { it.isNotBlank() }

        when (rawNetwork) {
            "ws" -> {
                stream.add("wsSettings", JsonObject().apply {
                    addProperty("path", node.path?.trim()?.ifBlank { "/" } ?: "/")
                    if (!headerHost.isNullOrBlank()) {
                        add("headers", JsonObject().apply {
                            addProperty("Host", headerHost)
                        })
                    }
                })
            }

            "grpc" -> {
                stream.add("grpcSettings", JsonObject().apply {
                    addProperty("serviceName", node.path?.trim()?.trimStart('/')?.ifBlank { "grpc" } ?: "grpc")
                    if (!headerHost.isNullOrBlank()) {
                        addProperty("authority", headerHost)
                    }
                })
            }

            "httpupgrade" -> {
                stream.add("httpupgradeSettings", JsonObject().apply {
                    addProperty("path", node.path?.trim()?.ifBlank { "/" } ?: "/")
                    if (!headerHost.isNullOrBlank()) {
                        addProperty("host", headerHost)
                    }
                })
            }

            "xhttp" -> {
                stream.add("xhttpSettings", JsonObject().apply {
                    addProperty("path", node.path?.trim()?.ifBlank { "/" } ?: "/")
                    if (!headerHost.isNullOrBlank()) {
                        addProperty("host", headerHost)
                    }
                })
            }
        }

        return stream
    }
}
