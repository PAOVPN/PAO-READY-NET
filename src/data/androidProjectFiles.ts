import { EMPTY_SERVERS_PAYLOAD } from './vpnServers';

export interface AndroidProjectFile {
  path: string;
  name: string;
  group:
    | 'VPN Engine Core'
    | 'Kotlin Source'
    | 'Gradle & Build'
    | 'Manifest & Resources'
    | 'GitHub Actions & Config';
  language: 'kotlin' | 'xml' | 'yaml' | 'properties' | 'json' | 'proguard';
  summary: string;
  content: string;
}

export const BUILD_GRADLE_APP = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.pao.v2raynet"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pao.v2raynet"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64", "x86")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            isDebuggable = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        jniLibs {
            // Extracts libhev-socks5-tunnel.so, libdnstt.so, libhysteria.so, and libv2ray to nativeLibraryDir
            useLegacyPackaging = true
        }
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    // Core Android & Lifecycle
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.activity:activity-compose:1.9.3")

    // Jetpack Compose BOM & Material 3
    val composeBom = platform("androidx.compose:compose-bom:2024.09.03")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.foundation:foundation")

    // AndroidLibXrayLite (libv2ray.aar) for VLESS, VMess & Shadowsocks
    implementation(files("libs/libv2ray.aar"))

    // Coil for dynamic country flag image loading
    implementation("io.coil-kt:coil-compose:2.7.0")

    // OkHttp & Gson for Online Server JSON Fetching + Xray Config Generation
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.code.gson:gson:2.11.0")

    // JSch (mwiede fork) for SSH over WebSocket / Custom HTTP Proxy + Payload tunneling
    implementation("com.github.mwiede:jsch:0.2.21")

    // Kotlin Coroutines for async network fetch, engine supervision & stats
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Tooling & Testing
    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
}
`;

export const PAO_APPLICATION_KT = `package com.pao.v2raynet

import android.app.Application
import com.pao.v2raynet.core.CrashReporter

/**
 * Application entry point ensuring the global crash logger is registered before
 * any Activity or VpnService starts.
 */
class PaoApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashReporter.install(this)
    }
}
`;

export const DEVICE_ID_MANAGER_KT = `package com.pao.v2raynet.core

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import java.security.MessageDigest
import java.util.Locale

/**
 * Generates deterministic hardware-bound Device IDs (\`PAO-XXXX-XXXX\`) and verifies
 * hidden Admin Mode credentials using constant-time salted SHA-256 digests.
 */
object DeviceIdManager {

    private const val DEVICE_ID_SALT = "PAO-VPN-HW-DEVICE-SALT-2026"
    private const val ADMIN_PASSWORD_SALT = "PAO-ADMIN-SALT-2026:"
    private const val ADMIN_PASSWORD_SHA256_HEX =
        "47a828f287e479a12f1ecbb16e8de607bcc8296db033c0c9d04c9965765d3573"

    @Volatile
    private var cachedDeviceId: String? = null

    @SuppressLint("HardwareIds")
    fun getDeviceId(context: Context): String {
        cachedDeviceId?.let { return it }
        val appContext = context.applicationContext ?: context
        val androidId = try {
            Settings.Secure.getString(appContext.contentResolver, Settings.Secure.ANDROID_ID)
                ?.trim()
                .orEmpty()
        } catch (_: Throwable) {
            ""
        }

        val hardwareBasis = if (androidId.isNotBlank()) {
            androidId
        } else {
            "\${appContext.packageName}:\${Build.BOARD}:\${Build.BRAND}:\${Build.MODEL}"
        }

        val seed = "$hardwareBasis:$DEVICE_ID_SALT"
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(seed.toByteArray(Charsets.UTF_8))

        val hex = buildString(8) {
            for (i in 0 until 4) {
                append(String.format(Locale.US, "%02X", digest[i].toInt() and 0xFF))
            }
        }
        val formatted = "PAO-\${hex.substring(0, 4)}-\${hex.substring(4, 8)}"
        cachedDeviceId = formatted
        return formatted
    }

    fun copyDeviceId(context: Context): String {
        val deviceId = getDeviceId(context)
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        clipboard?.setPrimaryClip(ClipData.newPlainText("PAO Device ID", deviceId))
        Toast.makeText(context, "Device ID copied: $deviceId", Toast.LENGTH_SHORT).show()
        return deviceId
    }

    fun verifyAdminPassword(candidate: String): Boolean {
        if (candidate.isEmpty()) return false
        val actualDigest = MessageDigest.getInstance("SHA-256")
            .digest("$ADMIN_PASSWORD_SALT$candidate".toByteArray(Charsets.UTF_8))
        val expectedDigest = hexToBytes(ADMIN_PASSWORD_SHA256_HEX)
        return MessageDigest.isEqual(actualDigest, expectedDigest)
    }

    private fun hexToBytes(hex: String): ByteArray {
        val out = ByteArray(hex.length / 2)
        for (i in out.indices) {
            val idx = i * 2
            out[i] = hex.substring(idx, idx + 2).toInt(16).toByte()
        }
        return out
    }
}
`;

export const SECURITY_GUARD_KT = `package com.pao.v2raynet.core

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Debug
import com.pao.v2raynet.BuildConfig
import java.io.ByteArrayInputStream
import java.io.File
import java.security.MessageDigest
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.Locale

data class DetectedTool(
    val packageName: String,
    val label: String
)

data class SecurityAuditReport(
    val isRooted: Boolean,
    val isTampered: Boolean,
    val rootReasons: List<String>,
    val tamperReasons: List<String>,
    val detectedSniffers: List<DetectedTool>,
    val signatureSha256: String
) {
    val isExecutionBlocked: Boolean
        get() = isRooted || isTampered

    val isVpnBlocked: Boolean
        get() = isExecutionBlocked || detectedSniffers.isNotEmpty()

    fun primaryReason(): String {
        if (tamperReasons.isNotEmpty()) return tamperReasons.first()
        if (rootReasons.isNotEmpty()) return rootReasons.first()
        if (detectedSniffers.isNotEmpty()) {
            val first = detectedSniffers.first()
            return "Packet sniffer detected: \${first.label} (\${first.packageName})"
        }
        return "Security check passed"
    }
}

/**
 * Runtime integrity, anti-sniffing, anti-root, and obfuscated secret protection.
 */
object SecurityGuard {

    private class ObfuscatedSpec(
        val seed: Int,
        val payload: IntArray,
        val label: String
    )

    // Optional release signing certificate SHA-256 (lowercase hex, no colons) for strict keystore pinning.
    // Leave empty to accept any valid non-tampered developer release signing certificate.
    private const val PINNED_RELEASE_SIGNER_SHA256 = ""

    // Split XOR-obfuscated AES key seed chunks
    private val aesKeySeedChunks: Array<Pair<Int, IntArray>> = arrayOf(
        0x5A to intArrayOf(0x0A, 0x26, 0x3B, 0xAC, 0xD8, 0xA9, 0xFA, 0xF4, 0x9B),
        0xA3 to intArrayOf(0x8E, 0xFE, 0xF8, 0x9E, 0xFA, 0xA8, 0xBE, 0xBD, 0x40),
        0x37 to intArrayOf(0x1A, 0x12, 0x60, 0x73, 0x59, 0x48, 0xB7, 0xA4)
    )

    // Split XOR-obfuscated GitHub raw update URL chunks
    private val updateEndpointChunks: Array<Pair<Int, IntArray>> = arrayOf(
        0x6B to intArrayOf(
            0x03, 0x0C, 0xF1, 0xE2, 0xEC, 0x96, 0x96, 0xE9, 0xA1, 0x81,
            0x9A, 0xD4, 0x60, 0x7D, 0x55, 0x46, 0x4E
        ),
        0xC4 to intArrayOf(
            0xA6, 0xA4, 0xAD, 0x8E, 0x8A, 0x66, 0x7D, 0x71, 0x58, 0x5C,
            0x28, 0x27, 0x4E, 0x0E, 0x15, 0xEA, 0xBB
        ),
        0x2E to intArrayOf(
            0x7E, 0x7A, 0x07, 0x03, 0x32, 0x21, 0x53, 0xD9, 0xD7, 0xEC,
            0x9D, 0xEB, 0xF8, 0xA5, 0x85, 0x88, 0xD1
        ),
        0x91 to intArrayOf(
            0xFC, 0xFF, 0xC2, 0xD6, 0xEA, 0xA1, 0xBA, 0x9E, 0x8F, 0x63,
            0x61, 0x53, 0x03, 0x50, 0x34, 0x3B, 0x0F
        )
    )

    // Split XOR-obfuscated expected application package ID
    private val expectedPackageChunks: Array<Pair<Int, IntArray>> = arrayOf(
        0x4D to intArrayOf(0x2E, 0x35, 0x0A, 0x5A, 0xF1, 0xEF, 0xF4, 0x86),
        0xB7 to intArrayOf(0xC1, 0xF6, 0xA3, 0xBF, 0x92, 0x96, 0x60, 0x66)
    )

    // XOR-obfuscated packet capture / HTTP sniffer / MITM package signatures
    private val snifferSpecs: List<ObfuscatedSpec> = listOf(
        ObfuscatedSpec(0x31, intArrayOf(0x52, 0x51, 0x26, 0x76, 0x02, 0x07, 0x10, 0xFF, 0xF1, 0xCF, 0x9D, 0xA8, 0xB9, 0xAE, 0x97, 0x97, 0x60, 0x60, 0x7A, 0x5A, 0x4C), "HttpCanary"),
        ObfuscatedSpec(0x42, intArrayOf(0x21, 0x20, 0x31, 0x47, 0x11, 0xF6, 0xFF, 0xEE, 0xC2, 0xDE, 0xEA, 0xB9, 0xAA, 0x9F, 0x88, 0x66, 0x73, 0x71, 0x4D, 0x4B, 0x3F, 0x7D, 0x10, 0x1F, 0x1F, 0xEA, 0xFD, 0xD4, 0xC3), "HttpCanary Pro"),
        ObfuscatedSpec(0x53, intArrayOf(0x30, 0x0F, 0x00, 0x54, 0xF4, 0xFA, 0xC8, 0xC8, 0xDD, 0xAD, 0xA7, 0xCC, 0x87, 0x88, 0x7D, 0x66, 0x40, 0x51, 0x53, 0x2B, 0x25, 0x1D), "HttpCanary Sniffer"),
        ObfuscatedSpec(0x64, intArrayOf(0x05, 0x01, 0x0E, 0xA5, 0xFF, 0xD7, 0xD7, 0xC6, 0xBF, 0xB1, 0x8F, 0x81, 0x74, 0x7E, 0x34, 0x54, 0x47, 0x2D, 0x2D, 0x3A, 0x18, 0x01, 0xF7, 0xFD, 0xF9), "Packet Capture"),
        ObfuscatedSpec(0x75, intArrayOf(0x16, 0xED, 0xE2, 0xB2, 0xC4, 0xDF, 0xAD, 0xB8, 0xA8, 0x83, 0xD9, 0x6A, 0x74, 0x6A, 0x5C, 0x57, 0x37, 0x39, 0x3C, 0x0D, 0x09, 0xF2, 0xE6, 0xD2, 0xC8), "Network Capture"),
        ObfuscatedSpec(0x86, intArrayOf(0xE5, 0xFC, 0xCD, 0x83, 0xD7, 0xAE, 0xBA, 0x89, 0x9B, 0x92, 0x26, 0x7B, 0x47, 0x5B, 0x4B, 0x26, 0x24, 0x08, 0x13, 0x1C, 0xFA, 0xE3, 0xD1, 0xC3, 0xDB, 0xE5, 0xA8, 0x97, 0x9D), "Network Capture Pro"),
        ObfuscatedSpec(0x97, intArrayOf(0xF4, 0xCB, 0xDC, 0x90, 0xAE, 0xBF, 0x8A, 0x80, 0x90, 0x7A, 0x78, 0x48, 0x57, 0x32, 0x28, 0x23, 0x15, 0x19, 0xAF, 0xFE, 0xF8, 0xC9, 0xC5, 0xB0, 0xAA, 0xB1, 0x86, 0x82, 0x66), "PCAP Remote"),
        ObfuscatedSpec(0xA8, intArrayOf(0xCB, 0xDA, 0xAF, 0xE1, 0xB9, 0x84, 0x97, 0x6D, 0x65, 0x78, 0x46, 0x52, 0x22, 0x7F, 0x2C, 0x0E, 0x15, 0xEA, 0xE6, 0xFA, 0xF3, 0xDA, 0xA7, 0xA3, 0x94, 0x98, 0x88, 0x62), "PCAPdroid"),
        ObfuscatedSpec(0xB9, intArrayOf(0xD6, 0xB4, 0xB4, 0xCE, 0x9D, 0x88, 0x68, 0x6C, 0x58, 0x4A, 0x49, 0x27, 0x3C, 0x06), "ProxyDroid"),
        ObfuscatedSpec(0xEC, intArrayOf(0x8F, 0x96, 0x6B, 0x3D, 0x52, 0x48, 0x4B, 0x26, 0x36, 0x0D, 0x0B, 0x55, 0xE9, 0xFB, 0xC6, 0xDD, 0xD3, 0xA0, 0xB2), "Reqable"),
        ObfuscatedSpec(0x1D, intArrayOf(0x77, 0x5A, 0x19, 0x27, 0x3E, 0x70, 0x1F, 0x19, 0xEA, 0xE1, 0xF0, 0xCA, 0xCD, 0xB1, 0xB2, 0x92, 0x88, 0xD4, 0x66, 0x7A, 0x45, 0x5C, 0x54, 0x21, 0x31, 0x4C, 0x1F, 0x1D, 0xEA, 0xFD, 0xC6, 0xC4, 0xDE, 0xAB, 0xA7, 0x90, 0x84, 0x8C, 0x6E), "tPacketCapture"),
        ObfuscatedSpec(0x2E, intArrayOf(0x4D, 0x54, 0x25, 0x7B, 0x1A, 0x04, 0x4B, 0xBB, 0xB8, 0xC0, 0xD8, 0xDC, 0xB8, 0xBB, 0x81, 0x82), "Charles Proxy"),
        ObfuscatedSpec(0x3F, intArrayOf(0x5C, 0x23, 0x34, 0x48, 0x07, 0xE5, 0xE1, 0xFF, 0xD5, 0xDD, 0xAA, 0xE0, 0xBD, 0x81, 0x91, 0x66, 0x63, 0x79, 0x5B), "Fiddler"),
        ObfuscatedSpec(0x4A, intArrayOf(0x29, 0x38, 0x09, 0x5F, 0x0E, 0xEA, 0xFB, 0xCE, 0xD3, 0xD8, 0xA9, 0xAA, 0xC8, 0x80, 0x6E, 0x64, 0x7C, 0x41, 0x51, 0x33), "Packet Sniffer")
    )

    private val rootBinaryPaths = listOf(
        "/system/bin/su",
        "/system/xbin/su",
        "/sbin/su",
        "/system/sd/xbin/su",
        "/system/bin/failsafe/su",
        "/data/local/xbin/su",
        "/data/local/bin/su",
        "/data/local/su",
        "/su/bin/su",
        "/vendor/bin/su",
        "/apex/com.android.runtime/bin/su",
        "/system/app/Superuser.apk",
        "/sbin/magisk",
        "/system/bin/magisk"
    )

    private val rootManagerPackages = listOf(
        "com.topjohnwu.magisk" to "Magisk",
        "io.github.vvb2060.magisk" to "Magisk Alpha",
        "eu.chainfire.supersu" to "SuperSU",
        "com.koushikdutta.superuser" to "Superuser",
        "com.noshufou.android.su" to "Superuser",
        "me.phh.superuser" to "PHH Superuser"
    )

    private val hookFrameworkPackages = listOf(
        "de.robv.android.xposed.installer" to "Xposed Installer",
        "org.lsposed.manager" to "LSPosed Manager"
    )

    private fun decodeChunks(chunks: Array<Pair<Int, IntArray>>): ByteArray {
        var totalLen = 0
        for (chunk in chunks) {
            totalLen += chunk.second.size
        }
        val out = ByteArray(totalLen)
        var offset = 0
        for ((seed, data) in chunks) {
            for (i in data.indices) {
                val mask = (seed + i * 13) and 0xFF
                out[offset++] = (data[i] xor mask).toByte()
            }
        }
        return out
    }

    private fun decodeSingle(seed: Int, data: IntArray): String {
        val out = ByteArray(data.size)
        for (i in data.indices) {
            val mask = (seed + i * 13) and 0xFF
            out[i] = (data[i] xor mask).toByte()
        }
        return String(out, Charsets.UTF_8)
    }

    /** Reconstructs the AES key seed bytes in memory; caller should zero the returned array after use. */
    fun resolveAesSeedBytes(): ByteArray = decodeChunks(aesKeySeedChunks)

    /** Reconstructs the GitHub subscription update URL without exposing a single plaintext literal. */
    fun resolveUpdateEndpoint(): String {
        val bytes = decodeChunks(updateEndpointChunks)
        return try {
            String(bytes, Charsets.UTF_8)
        } finally {
            bytes.fill(0)
        }
    }

    private fun resolveExpectedBasePackageId(): String {
        val bytes = decodeChunks(expectedPackageChunks)
        return try {
            String(bytes, Charsets.UTF_8)
        } finally {
            bytes.fill(0)
        }
    }

    fun detectSniffingTools(context: Context): List<DetectedTool> {
        val pm = context.packageManager
        val found = LinkedHashMap<String, DetectedTool>()

        for (spec in snifferSpecs) {
            val pkg = decodeSingle(spec.seed, spec.payload)
            if (isPackageInstalled(pm, pkg)) {
                val label = resolveInstalledAppLabel(pm, pkg) ?: spec.label
                found[pkg] = DetectedTool(packageName = pkg, label = label)
            }
        }

        // Secondary scan across getInstalledPackages when visibility permits
        runCatching {
            val installed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getInstalledPackages(PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getInstalledPackages(0)
            }
            val targetMap = snifferSpecs.associateBy { decodeSingle(it.seed, it.payload) }
            for (info in installed) {
                val spec = targetMap[info.packageName]
                if (spec != null && !found.containsKey(info.packageName)) {
                    val label = info.applicationInfo?.loadLabel(pm)?.toString()?.takeIf { it.isNotBlank() }
                        ?: spec.label
                    found[info.packageName] = DetectedTool(
                        packageName = info.packageName,
                        label = label
                    )
                }
            }
        }

        return found.values.toList()
    }

    fun audit(context: Context): SecurityAuditReport {
        val appContext = context.applicationContext ?: context
        val pm = appContext.packageManager
        val sniffers = detectSniffingTools(appContext)
        val rootReasons = mutableListOf<String>()
        val tamperReasons = mutableListOf<String>()

        // 1. Root checks: build tags (test-keys), su binaries in standard paths & PATH, root managers
        val tags = Build.TAGS
        if (!tags.isNullOrBlank() && tags.contains("test-keys", ignoreCase = true)) {
            rootReasons.add("Unofficial OS build tags detected (test-keys)")
        }

        val foundSuPath = rootBinaryPaths.firstOrNull { path ->
            runCatching { File(path).exists() }.getOrDefault(false)
        }
        if (foundSuPath != null) {
            rootReasons.add("Root binary detected ($foundSuPath)")
        } else {
            val envPath = System.getenv("PATH").orEmpty()
            val pathSu = envPath.split(':').firstOrNull { dir ->
                dir.isNotBlank() && runCatching { File(dir, "su").exists() }.getOrDefault(false)
            }
            if (pathSu != null) {
                rootReasons.add("Root su binary detected in system PATH")
            }
        }

        for ((pkg, label) in rootManagerPackages) {
            if (isPackageInstalled(pm, pkg)) {
                rootReasons.add("Root management app installed ($label)")
            }
        }

        // 2. Signature & package/runtime integrity checks
        val expectedBasePkg = resolveExpectedBasePackageId()
        val actualPkg = appContext.packageName
        val validPackage = actualPkg == expectedBasePkg ||
            (BuildConfig.DEBUG && actualPkg == "$expectedBasePkg.debug")
        if (!validPackage) {
            tamperReasons.add("Package ID mismatch (repackaged APK)")
        }

        val certSha256 = readSigningCertificateSha256(appContext)
        if (certSha256.isBlank()) {
            tamperReasons.add("Missing or invalid APK signing certificate")
        } else if (
            PINNED_RELEASE_SIGNER_SHA256.isNotBlank() &&
            !BuildConfig.DEBUG &&
            !certSha256.equals(PINNED_RELEASE_SIGNER_SHA256, ignoreCase = true)
        ) {
            tamperReasons.add("APK signature verification failed (re-signed build)")
        }

        if (!BuildConfig.DEBUG) {
            val flags = appContext.applicationInfo.flags
            if ((flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                tamperReasons.add("Tampered debuggable manifest flag detected")
            }
            if (Debug.isDebuggerConnected() || Debug.waitingForDebugger()) {
                tamperReasons.add("Active debugger attached")
            }
            if (readTracerPid() > 0) {
                tamperReasons.add("Process instrumentation / ptrace attach detected")
            }
            if (detectHookLibrariesInMaps()) {
                tamperReasons.add("Runtime hooking framework detected in memory")
            }
        }

        for ((pkg, label) in hookFrameworkPackages) {
            if (isPackageInstalled(pm, pkg)) {
                tamperReasons.add("Hooking framework installed ($label)")
            }
        }

        return SecurityAuditReport(
            isRooted = rootReasons.isNotEmpty(),
            isTampered = tamperReasons.isNotEmpty(),
            rootReasons = rootReasons.distinct(),
            tamperReasons = tamperReasons.distinct(),
            detectedSniffers = sniffers,
            signatureSha256 = certSha256
        )
    }

    private fun isPackageInstalled(pm: PackageManager, packageName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun resolveInstalledAppLabel(pm: PackageManager, packageName: String): String? {
        return runCatching {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getApplicationInfo(packageName, PackageManager.ApplicationInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getApplicationInfo(packageName, 0)
            }
            pm.getApplicationLabel(info).toString().takeIf { it.isNotBlank() }
        }.getOrNull()
    }

    private fun readSigningCertificateSha256(context: Context): String {
        return try {
            val pm = context.packageManager
            val pkg = context.packageName
            val certBytes: ByteArray? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val info: PackageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.getPackageInfo(
                        pkg,
                        PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                    )
                } else {
                    @Suppress("DEPRECATION")
                    pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES)
                }
                val signingInfo = info.signingInfo
                val signers = if (signingInfo?.hasMultipleSigners() == true) {
                    signingInfo.apkContentsSigners
                } else {
                    signingInfo?.signingCertificateHistory
                }
                signers?.firstOrNull()?.toByteArray()
            } else {
                @Suppress("DEPRECATION")
                val info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES)
                @Suppress("DEPRECATION")
                info.signatures?.firstOrNull()?.toByteArray()
            }

            if (certBytes == null || certBytes.isEmpty()) return ""
            val certFactory = CertificateFactory.getInstance("X.509")
            val cert = certFactory.generateCertificate(ByteArrayInputStream(certBytes)) as? X509Certificate
                ?: return ""
            val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
            digest.joinToString("") { b -> String.format(Locale.US, "%02x", b.toInt() and 0xFF) }
        } catch (_: Throwable) {
            ""
        }
    }

    private fun readTracerPid(): Int {
        return runCatching {
            File("/proc/self/status").useLines { lines ->
                lines.firstOrNull { it.startsWith("TracerPid:") }
                    ?.substringAfter("TracerPid:")
                    ?.trim()
                    ?.toIntOrNull()
                    ?: 0
            }
        }.getOrDefault(0)
    }

    private fun detectHookLibrariesInMaps(): Boolean {
        return runCatching {
            val markers = listOf("frida", "xposed", "lsposed", "substrate")
            File("/proc/self/maps").useLines { lines ->
                lines.any { line ->
                    val lower = line.lowercase(Locale.US)
                    markers.any { lower.contains(it) }
                }
            }
        }.getOrDefault(false)
    }
}
`;

export const CRASH_REPORTER_KT = `package com.pao.v2raynet.core

import android.content.Context
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Installs a process-wide UncaughtExceptionHandler that persists fatal crash
 * stacktraces synchronously to SharedPreferences so they appear in the home
 * screen Connection Log on the next launch.
 */
object CrashReporter {

    private const val PREFS_NAME = "pao_crash_logger_prefs"
    private const val KEY_STACKTRACE = "last_crash_stacktrace"
    private const val KEY_TIMESTAMP = "last_crash_timestamp"
    private const val KEY_THREAD = "last_crash_thread"

    @Volatile
    private var installed = false

    @Volatile
    private var previousHandler: Thread.UncaughtExceptionHandler? = null

    fun install(context: Context) {
        if (installed) return
        synchronized(this) {
            if (installed) return
            val appContext = context.applicationContext
            previousHandler = Thread.getDefaultUncaughtExceptionHandler()
            Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
                runCatching {
                    saveCrash(appContext, thread.name, throwable)
                }
                val prev = previousHandler
                if (prev != null) {
                    prev.uncaughtException(thread, throwable)
                } else {
                    android.os.Process.killProcess(android.os.Process.myPid())
                    kotlin.system.exitProcess(10)
                }
            }
            installed = true
        }
    }

    private fun saveCrash(context: Context, threadName: String, throwable: Throwable) {
        val stackTrace = Log.getStackTraceString(throwable)
            .ifBlank { throwable.toString() }
            .take(6000)
        val ts = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_TIMESTAMP, ts)
            .putString(KEY_THREAD, threadName)
            .putString(KEY_STACKTRACE, stackTrace)
            .commit()
    }

    /**
     * Reads and clears any crash saved from the previous run, pushing lines
     * directly into [VpnRuntimeState] so the user can inspect them in Connection Log.
     * Returns true if a previous crash was found and restored.
     */
    fun restorePendingCrashToLog(context: Context): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val stack = prefs.getString(KEY_STACKTRACE, null) ?: return false
        val ts = prefs.getString(KEY_TIMESTAMP, "unknown") ?: "unknown"
        val thread = prefs.getString(KEY_THREAD, "unknown") ?: "unknown"

        prefs.edit()
            .remove(KEY_STACKTRACE)
            .remove(KEY_TIMESTAMP)
            .remove(KEY_THREAD)
            .apply()

        VpnRuntimeState.appendLog("WARN", "=== PREVIOUS CRASH DETECTED ($ts • thread=$thread) ===")
        stack.lineSequence()
            .map { it.trimEnd() }
            .filter { it.isNotBlank() }
            .take(35)
            .forEach { line ->
                VpnRuntimeState.appendLog("WARN", line)
            }
        VpnRuntimeState.appendLog("WARN", "=== END CRASH TRACE ===")
        return true
    }
}
`;

export const VPN_RUNTIME_STATE_KT = `package com.pao.v2raynet.core

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class TunnelState(val label: String) {
    DISCONNECTED("DISCONNECTED"),
    CONNECTING("CONNECTING..."),
    VERIFYING("VERIFYING..."),
    CONNECTED("CONNECTED")
}

data class LogEntry(
    val timestamp: String,
    val level: String,
    val message: String
)

data class TrafficSnapshot(
    val totalDownBytes: Long = 0L,
    val totalUpBytes: Long = 0L,
    val speedDownBps: Long = 0L,
    val speedUpBps: Long = 0L
)

data class TunnelDiagnosticError(
    val title: String,
    val command: String,
    val exitStatus: String,
    val processOutput: String,
    val helpOutput: String
)

/**
 * Process-wide reactive bridge between PaoVpnService and Jetpack Compose UI.
 */
object VpnRuntimeState {

    const val CONNECTION_FAILED_MESSAGE = "Connection Failed: Server expired or no internet access."

    private val _tunnelState = MutableStateFlow(TunnelState.DISCONNECTED)
    val tunnelState: StateFlow<TunnelState> = _tunnelState.asStateFlow()

    private val _traffic = MutableStateFlow(TrafficSnapshot())
    val traffic: StateFlow<TrafficSnapshot> = _traffic.asStateFlow()

    private val _verifiedLatencyMs = MutableStateFlow(0)
    val verifiedLatencyMs: StateFlow<Int> = _verifiedLatencyMs.asStateFlow()

    private val _isTestingLatency = MutableStateFlow(false)
    val isTestingLatency: StateFlow<Boolean> = _isTestingLatency.asStateFlow()

    private val _connectionError = MutableStateFlow<String?>(null)
    val connectionError: StateFlow<String?> = _connectionError.asStateFlow()

    private val _diagnosticError = MutableStateFlow<TunnelDiagnosticError?>(null)
    val diagnosticError: StateFlow<TunnelDiagnosticError?> = _diagnosticError.asStateFlow()

    private val _connectedSinceMs = MutableStateFlow(0L)
    val connectedSinceMs: StateFlow<Long> = _connectedSinceMs.asStateFlow()

    private val _activeServerId = MutableStateFlow<String?>(null)
    val activeServerId: StateFlow<String?> = _activeServerId.asStateFlow()

    private val _logs = MutableStateFlow(
        listOf(
            LogEntry(now(), "INFO", "PAO READY NET Engine ready • Waiting for connection")
        )
    )
    val logs: StateFlow<List<LogEntry>> = _logs.asStateFlow()

    fun setState(state: TunnelState) {
        _tunnelState.value = state
        when (state) {
            TunnelState.DISCONNECTED -> {
                _traffic.update { it.copy(speedDownBps = 0L, speedUpBps = 0L) }
                _verifiedLatencyMs.value = 0
                _isTestingLatency.value = false
                _connectedSinceMs.value = 0L
                _activeServerId.value = null
            }
            TunnelState.VERIFYING -> {
                _connectionError.value = null
                _diagnosticError.value = null
            }
            TunnelState.CONNECTED -> {
                _connectionError.value = null
                _diagnosticError.value = null
                if (_connectedSinceMs.value == 0L) {
                    _connectedSinceMs.value = System.currentTimeMillis()
                }
            }
            TunnelState.CONNECTING -> Unit
        }
    }

    fun setVerifiedLatencyMs(latencyMs: Int) {
        _verifiedLatencyMs.value = latencyMs.coerceAtLeast(0)
    }

    fun setTestingLatency(testing: Boolean) {
        _isTestingLatency.value = testing
    }

    fun setConnectionError(message: String?) {
        _connectionError.value = message
    }

    fun clearConnectionError() {
        _connectionError.value = null
    }

    fun setDiagnosticError(error: TunnelDiagnosticError?) {
        _diagnosticError.value = error
    }

    fun clearDiagnosticError() {
        _diagnosticError.value = null
    }

    fun setActiveServerId(serverId: String?) {
        _activeServerId.value = serverId
    }

    fun resetTraffic() {
        _traffic.value = TrafficSnapshot()
    }

    fun updateTraffic(totalDown: Long, totalUp: Long, downBps: Long, upBps: Long) {
        _traffic.value = TrafficSnapshot(
            totalDownBytes = totalDown,
            totalUpBytes = totalUp,
            speedDownBps = downBps,
            speedUpBps = upBps
        )
    }

    fun appendLog(level: String, message: String) {
        _logs.update { current ->
            (current + LogEntry(now(), level, message)).takeLast(150)
        }
    }

    fun clearLogs() {
        _logs.value = listOf(LogEntry(now(), "INFO", "Log buffer cleared"))
    }

    private fun now(): String =
        SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
}
`;

export const CONFIG_GENERATOR_KT = `package com.pao.v2raynet.core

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
        val ipv4 = Regex("^\\\\d{1,3}(\\\\.\\\\d{1,3}){3}$")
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
`;

export const TPROXY_SERVICE_KT = `package hev.htproxy

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Safe JNI bridge for heiher/hev-socks5-tunnel (libhev-socks5-tunnel.so).
 * Compiled in CI with -DPKGNAME=hev/htproxy -DCLSNAME=TProxyService.
 *
 * Method names and return types MUST match hev-jni.c's RegisterNatives table:
 * - TProxyStartService(Ljava/lang/String;I)Z
 * - TProxyStopService()Z
 * - TProxyIsRunning()Z
 * - TProxyGetStats()[J
 */
object TProxyService {

    @Volatile
    private var libraryLoaded = false

    @Volatile
    private var loadError: Throwable? = null

    @Volatile
    private var workerThread: Thread? = null

    private val startingOrRunning = AtomicBoolean(false)

    @JvmStatic
    external fun TProxyStartService(configPath: String, fd: Int): Boolean

    @JvmStatic
    external fun TProxyStopService(): Boolean

    @JvmStatic
    external fun TProxyIsRunning(): Boolean

    @JvmStatic
    external fun TProxyGetStats(): LongArray?

    @Synchronized
    fun ensureLoaded(): Result<Unit> {
        if (libraryLoaded) return Result.success(Unit)
        loadError?.let { return Result.failure(it) }
        return try {
            System.loadLibrary("hev-socks5-tunnel")
            libraryLoaded = true
            Result.success(Unit)
        } catch (t: Throwable) {
            loadError = t
            Result.failure(t)
        }
    }

    /**
     * Launches TProxyStartService on a dedicated daemon background Thread so:
     * 1. Blocking native tunnel loops never stall the caller's coroutine dispatcher.
     * 2. Native JNI thread attachment/stack limits never crash Dispatchers.IO.
     * 3. Immediate startup failures (false return / UnsatisfiedLinkError) surface cleanly.
     */
    fun safeStartService(configPath: String, fd: Int): Result<Unit> {
        val loadRes = ensureLoaded()
        if (loadRes.isFailure) {
            return Result.failure(
                loadRes.exceptionOrNull()
                    ?: UnsatisfiedLinkError("Failed to load libhev-socks5-tunnel.so")
            )
        }

        if (startingOrRunning.get()) {
            safeStopService()
        }

        val startupLatch = CountDownLatch(1)
        val startupError = AtomicReference<Throwable?>(null)
        val started = AtomicBoolean(false)

        val thread = Thread({
            try {
                startingOrRunning.set(true)
                val ok = TProxyStartService(configPath, fd)
                if (!ok) {
                    startupError.compareAndSet(
                        null,
                        IllegalStateException("TProxyStartService returned false")
                    )
                } else {
                    started.set(true)
                }
            } catch (t: Throwable) {
                startupError.compareAndSet(null, t)
            } finally {
                if (!started.get() || startupError.get() != null) {
                    startingOrRunning.set(false)
                }
                startupLatch.countDown()
            }
        }, "hev-socks5-tunnel").apply {
            isDaemon = true
            uncaughtExceptionHandler = Thread.UncaughtExceptionHandler { _, throwable ->
                startupError.compareAndSet(null, throwable)
                startingOrRunning.set(false)
                startupLatch.countDown()
            }
        }

        workerThread = thread
        try {
            thread.start()
            // Wait briefly so immediate errors or non-blocking pthread start results are observed.
            startupLatch.await(250L, TimeUnit.MILLISECONDS)
        } catch (t: Throwable) {
            startupError.compareAndSet(null, t)
        }

        val err = startupError.get()
        if (err != null) {
            startingOrRunning.set(false)
            return Result.failure(err)
        }
        return Result.success(Unit)
    }

    fun safeStopService(): Result<Unit> {
        if (!libraryLoaded) return Result.success(Unit)
        return try {
            TProxyStopService()
            try {
                workerThread?.join(600L)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
            workerThread = null
            startingOrRunning.set(false)
            Result.success(Unit)
        } catch (t: Throwable) {
            workerThread = null
            startingOrRunning.set(false)
            Result.failure(t)
        }
    }

    fun safeIsRunning(): Boolean {
        if (!libraryLoaded) return false
        return try {
            TProxyIsRunning()
        } catch (_: Throwable) {
            false
        }
    }

    fun safeGetStats(): LongArray? {
        if (!libraryLoaded) return null
        return try {
            TProxyGetStats()
        } catch (_: Throwable) {
            null
        }
    }
}
`;

export const PAYLOAD_SOCKET_FACTORY_KT = `package com.pao.v2raynet.core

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
 *    - \`[crlf]\`, \`\\r\\n\`, \`[lfcr]\`, \`[cr]\`, \`[lf]\`
 *    - Normalizes \`Upgrade: [ua]\`, \`Upgrade:[ua]\`, and \`Upgrade:User-Agent:\` to \`Upgrade: websocket\` + \`Connection: Upgrade\`
 *    - Automatically injects \`Connection: Upgrade\` before \`\\r\\n\\r\\n\` when \`Upgrade: websocket\` is present without \`Connection:\`
 *    - \`[host]\`, \`[port]\`, \`[host_port]\`, \`[ssh]\`, \`[sni]\`, \`[protocol]\`, \`[ua]\`, \`[raw]\`, \`[netData]\`
 *    - \`[split]\` and \`[delay_split]\` chunked flush with 150ms pause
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
                "Sending HTTP payload ($requestCount request\${if (requestCount > 1) "s" else ""}, \${chunks.size} chunk\${if (chunks.size > 1) "s" else ""})..."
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

            val lines = headerBlock.split("\\r\\n", "\\n").filter { it.isNotBlank() }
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
     * Checks briefly whether a pipelined second HTTP response (\`HTTP/...\`) is waiting on the stream,
     * pushing all peeked bytes back into [input] so \`SSH-2.0-...\` banners are never consumed.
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
                return if (sawAny) out.toString(Charsets.ISO_8859_1.name()).trimEnd('\\r') else null
            }
            sawAny = true
            if (b == '\\n'.code) break
            out.write(b)
        }
        return out.toString(Charsets.ISO_8859_1.name()).trimEnd('\\r')
    }

    private fun readHttpHeaderBlock(input: InputStream): String {
        val buffer = ByteArrayOutputStream(512)
        var state = 0 // Tracks \\r\\n\\r\\n (or \\n\\n)

        while (buffer.size() < MAX_HEADER_BYTES) {
            val b = input.read()
            if (b == -1) break
            buffer.write(b)

            when (b) {
                '\\r'.code -> {
                    state = when (state) {
                        0, 2 -> state + 1
                        else -> 1
                    }
                }
                '\\n'.code -> {
                    state = when (state) {
                        1 -> 2
                        3 -> 4
                        2 -> 4 // Tolerate bare \\n\\n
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
        val parts = statusLine.split(Regex("\\\\s+"))
        return parts.getOrNull(1)?.toIntOrNull() ?: -1
    }

    private fun isIpLiteral(host: String): Boolean {
        val ipv4 = Regex("^\\\\d{1,3}(\\\\.\\\\d{1,3}){3}$")
        return ipv4.matches(host) || host.contains(":")
    }

    companion object {
        private const val HANDSHAKE_TIMEOUT_MS = 15_000
        private const val PEEK_TIMEOUT_MS = 400
        private const val SPLIT_DELAY_MS = 150L
        private const val MAX_HEADER_BYTES = 16_384
        private const val MAX_DRAIN_BYTES = 1_048_576L
        private const val PUSHBACK_BUFFER_SIZE = 64

        private val SPLIT_TAG_REGEX = Regex("\\\\[(?:delay_)?split\\\\]", RegexOption.IGNORE_CASE)
        private val MALFORMED_UPGRADE_REGEX = Regex(
            "(?im)(^|\\\\r\\\\n|\\\\[(?:delay_)?split\\\\])[ \\\\t]*Upgrade\\\\s*:\\\\s*(?:\\\\[ua\\\\]|User-Agent\\\\s*:[^\\\\r\\\\n]*?)(?=\\\\s*(?:\\\\r\\\\n|$|\\\\[(?:delay_)?split\\\\]))"
        )
        private val UPGRADE_WEBSOCKET_REGEX = Regex(
            "(?im)(?:^|\\\\r\\\\n|\\\\[(?:delay_)?split\\\\])[ \\\\t]*Upgrade\\\\s*:\\\\s*websocket\\\\b"
        )
        private val CONNECTION_HEADER_REGEX = Regex(
            "(?im)(?:^|\\\\r\\\\n|\\\\[(?:delay_)?split\\\\])[ \\\\t]*Connection\\\\s*:"
        )
        private val CONNECTION_UPGRADE_LINE_REGEX = Regex(
            "(?im)(?:^|\\\\r\\\\n)[ \\\\t]*Connection\\\\s*:\\\\s*Upgrade[ \\\\t]*(?=\\\\r\\\\n|$)"
        )

        private const val DEFAULT_MOBILE_UA =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

        fun countHttpRequests(expandedPayload: String): Int {
            val count = expandedPayload
                .split("\\r\\n\\r\\n")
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
                .replace("\\\\r\\\\n", "\\r\\n")
                .replace("\\\\r", "\\r")
                .replace("\\\\n", "\\n")
                .replace("[crlf]", "\\r\\n", ignoreCase = true)
                .replace("[lfcr]", "\\n\\r", ignoreCase = true)
                .replace("[cr]", "\\r", ignoreCase = true)
                .replace("[lf]", "\\n", ignoreCase = true)
                .replace(Regex("(?<!\\r)\\n"), "\\r\\n")
                .replace(Regex("\\r(?!\\n)"), "\\r\\n")

            // 2. Fix Upgrade: [ua] / Upgrade:[ua] / Upgrade:User-Agent:... BEFORE replacing [ua]
            result = MALFORMED_UPGRADE_REGEX.replace(result) { match ->
                "\${match.groupValues[1]}Upgrade: websocket\\r\\nConnection: Upgrade"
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

            if (!result.endsWith("\\r\\n\\r\\n")) {
                result = if (result.endsWith("\\r\\n")) "$result\\r\\n" else "$result\\r\\n\\r\\n"
            }

            // 4. Normalize each HTTP request block: ensure Connection: Upgrade is present whenever
            //    Upgrade: websocket is used, and remove duplicate Connection: Upgrade lines if any.
            val normalizedBlocks = result
                .split("\\r\\n\\r\\n")
                .mapNotNull { rawBlock ->
                    if (rawBlock.isBlank()) return@mapNotNull null

                    var block = rawBlock.trimEnd('\\r', '\\n')

                    // If step 2 inserted Connection: Upgrade alongside another Connection: header,
                    // deduplicate redundant exact "Connection: Upgrade" lines.
                    var connMatchCount = CONNECTION_HEADER_REGEX.findAll(block).count()
                    if (connMatchCount > 1) {
                        val dupMatch = CONNECTION_UPGRADE_LINE_REGEX.find(block)
                        if (dupMatch != null) {
                            block = block.removeRange(dupMatch.range)
                            block = block.trimStart('\\r', '\\n')
                            connMatchCount = CONNECTION_HEADER_REGEX.findAll(block).count()
                        }
                    }

                    if (UPGRADE_WEBSOCKET_REGEX.containsMatchIn(block) && connMatchCount == 0) {
                        block = "$block\\r\\nConnection: Upgrade"
                    }

                    block
                }

            return if (normalizedBlocks.isEmpty()) {
                "\\r\\n\\r\\n"
            } else {
                normalizedBlocks.joinToString("\\r\\n\\r\\n") + "\\r\\n\\r\\n"
            }
        }
    }
}
`;

export const SSH_WS_TUNNEL_MANAGER_KT = `package com.pao.v2raynet.core

import android.net.VpnService
import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.pao.v2raynet.data.ServerNode
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Properties
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Manages an authenticated JSch SSH session over [PayloadSocketFactory] (WebSocket + HTTP Proxy +
 * HTTP Injector Custom Payload + optional TLS/SNI) and exposes an RFC 1928 local SOCKS5 server on
 * \`127.0.0.1:10808\` so \`hev-socks5-tunnel\` ([hev.htproxy.TProxyService]) forwards all device
 * TCP & DNS traffic seamlessly through the SSH tunnel.
 */
class SshWsTunnelManager(private val vpnService: VpnService) {

    @Volatile
    private var session: Session? = null

    @Volatile
    private var socksServerSocket: ServerSocket? = null

    @Volatile
    private var acceptThread: Thread? = null

    private var workerPool: ExecutorService? = null
    private val running = AtomicBoolean(false)

    private val totalDownBytes = AtomicLong(0L)
    private val totalUpBytes = AtomicLong(0L)

    fun getTotalDownBytes(): Long = totalDownBytes.get()
    fun getTotalUpBytes(): Long = totalUpBytes.get()
    fun isAlive(): Boolean = running.get() && (session?.isConnected == true)

    fun start(node: ServerNode) {
        stop()
        totalDownBytes.set(0L)
        totalUpBytes.set(0L)

        val sshHost = node.host.trim()
        val sshPort = node.port.coerceIn(1, 65535)
        val user = node.username?.trim().orEmpty()
        val pass = node.password.orEmpty()

        if (sshHost.isBlank()) {
            throw IllegalArgumentException("SSH Host is empty")
        }
        if (user.isBlank()) {
            throw IllegalArgumentException("SSH Username is required")
        }

        val useTls = node.security.equals("tls", ignoreCase = true) ||
            node.transport.equals("ssl", ignoreCase = true)

        val socketFactory = PayloadSocketFactory(
            vpnService = vpnService,
            sshHost = sshHost,
            sshPort = sshPort,
            proxyHost = node.proxyHost,
            proxyPort = node.proxyPort,
            rawPayload = node.payload,
            sniHost = node.sni,
            useTls = useTls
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
            serverAliveInterval = 15_000
            serverAliveCountMax = 3
        }

        VpnRuntimeState.appendLog("CORE", "Authenticating SSH session ($user@$sshHost:$sshPort)...")
        jschSession.connect(20_000)
        session = jschSession
        VpnRuntimeState.appendLog("OK", "SSH session authenticated (\${jschSession.serverVersion})")

        // Bind local RFC 1928 SOCKS5 dynamic listener on 127.0.0.1:10808
        val server = ServerSocket().apply {
            reuseAddress = true
            bind(
                InetSocketAddress(
                    InetAddress.getByName(ConfigGenerator.LOCAL_SOCKS_HOST),
                    ConfigGenerator.LOCAL_SOCKS_PORT
                ),
                128
            )
        }
        socksServerSocket = server
        workerPool = Executors.newCachedThreadPool()
        running.set(true)

        acceptThread = Thread({
            while (running.get() && !server.isClosed) {
                val client = try {
                    server.accept()
                } catch (_: Throwable) {
                    break
                }
                workerPool?.execute {
                    handleSocks5Client(client, jschSession)
                } ?: run {
                    try {
                        client.close()
                    } catch (_: Throwable) {
                    }
                }
            }
        }, "ssh-socks5-accept").apply {
            isDaemon = true
            start()
        }

        VpnRuntimeState.appendLog(
            "OK",
            "SSH dynamic SOCKS5 proxy listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
        )
    }

    fun stop() {
        running.set(false)
        try {
            socksServerSocket?.close()
        } catch (_: Throwable) {
        }
        socksServerSocket = null

        try {
            acceptThread?.interrupt()
        } catch (_: Throwable) {
        }
        acceptThread = null

        try {
            workerPool?.shutdownNow()
        } catch (_: Throwable) {
        }
        workerPool = null

        try {
            session?.disconnect()
        } catch (_: Throwable) {
        }
        session = null
    }

    private fun handleSocks5Client(client: Socket, sshSession: Session) {
        try {
            client.tcpNoDelay = true
            val input = client.getInputStream()
            val output = client.getOutputStream()

            // 1. SOCKS5 Greeting: [VER, NMETHODS, METHODS...]
            val ver = input.read()
            if (ver != 0x05) {
                client.close()
                return
            }
            val nMethods = input.read()
            if (nMethods <= 0) {
                client.close()
                return
            }
            val methods = ByteArray(nMethods)
            readFully(input, methods)
            // Accept NO AUTHENTICATION REQUIRED (0x00)
            output.write(byteArrayOf(0x05, 0x00))
            output.flush()

            // 2. SOCKS5 Request: [VER, CMD, RSV, ATYP, DST.ADDR, DST.PORT]
            val reqVer = input.read()
            val cmd = input.read()
            input.read() // RSV
            val atyp = input.read()
            if (reqVer != 0x05 || cmd < 0 || atyp < 0) {
                client.close()
                return
            }

            val destHost = when (atyp) {
                0x01 -> {
                    val addr = ByteArray(4)
                    readFully(input, addr)
                    InetAddress.getByAddress(addr).hostAddress ?: "0.0.0.0"
                }
                0x03 -> {
                    val len = input.read()
                    if (len <= 0) {
                        client.close()
                        return
                    }
                    val domain = ByteArray(len)
                    readFully(input, domain)
                    String(domain, Charsets.UTF_8)
                }
                0x04 -> {
                    val addr = ByteArray(16)
                    readFully(input, addr)
                    InetAddress.getByAddress(addr).hostAddress ?: "::"
                }
                else -> {
                    sendSocksReply(output, 0x08) // Address type not supported
                    client.close()
                    return
                }
            }

            val portHi = input.read()
            val portLo = input.read()
            if (portHi < 0 || portLo < 0) {
                client.close()
                return
            }
            val destPort = (portHi shl 8) or portLo

            when (cmd) {
                0x01 -> handleTcpConnect(client, input, output, sshSession, destHost, destPort)
                0x03 -> handleUdpAssociate(client, input, output, sshSession)
                else -> {
                    sendSocksReply(output, 0x07) // Command not supported
                    client.close()
                }
            }
        } catch (_: Throwable) {
            try {
                client.close()
            } catch (_: Throwable) {
            }
        }
    }

    private fun handleTcpConnect(
        client: Socket,
        clientIn: InputStream,
        clientOut: OutputStream,
        sshSession: Session,
        destHost: String,
        destPort: Int
    ) {
        if (!sshSession.isConnected) {
            sendSocksReply(clientOut, 0x01)
            client.close()
            return
        }

        var channel: ChannelDirectTCPIP? = null
        try {
            channel = (sshSession.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                setHost(destHost)
                setPort(destPort)
                setOrgIPAddress("127.0.0.1")
                setOrgPort(0)
            }
            val sshIn = channel.inputStream
            val sshOut = channel.outputStream
            channel.connect(12_000)

            sendSocksReply(clientOut, 0x00)

            val upPump = Thread({
                pumpStream(clientIn, sshOut, totalUpBytes)
                try {
                    channel.disconnect()
                } catch (_: Throwable) {
                }
            }, "ssh-up").apply {
                isDaemon = true
                start()
            }

            pumpStream(sshIn, clientOut, totalDownBytes)
            try {
                client.shutdownOutput()
            } catch (_: Throwable) {
            }
            try {
                upPump.join(300L)
            } catch (_: Throwable) {
            }
        } catch (_: Throwable) {
            try {
                sendSocksReply(clientOut, 0x05)
            } catch (_: Throwable) {
            }
        } finally {
            try {
                channel?.disconnect()
            } catch (_: Throwable) {
            }
            try {
                client.close()
            } catch (_: Throwable) {
            }
        }
    }

    /**
     * Handles SOCKS5 UDP ASSOCIATE from hev-socks5-tunnel:
     * Translates DNS queries (port 53) into DNS-over-TCP over SSH \`direct-tcpip\`
     * so DNS resolution works cleanly inside the encrypted SSH tunnel with zero leaks.
     */
    private fun handleUdpAssociate(
        controlSocket: Socket,
        controlIn: InputStream,
        controlOut: OutputStream,
        sshSession: Session
    ) {
        val udpSocket = DatagramSocket(0, InetAddress.getByName(ConfigGenerator.LOCAL_SOCKS_HOST))
        try {
            val localPort = udpSocket.localPort
            controlOut.write(
                byteArrayOf(
                    0x05, 0x00, 0x00, 0x01,
                    127, 0, 0, 1,
                    ((localPort ushr 8) and 0xFF).toByte(),
                    (localPort and 0xFF).toByte()
                )
            )
            controlOut.flush()

            // Monitor TCP control connection; closing it terminates the UDP association
            val controlWatcher = Thread({
                try {
                    val buf = ByteArray(64)
                    while (running.get() && !controlSocket.isClosed) {
                        if (controlIn.read(buf) == -1) break
                    }
                } catch (_: Throwable) {
                } finally {
                    try {
                        udpSocket.close()
                    } catch (_: Throwable) {
                    }
                }
            }, "socks5-udp-ctrl").apply {
                isDaemon = true
                start()
            }

            val recvBuf = ByteArray(4096)
            while (running.get() && !udpSocket.isClosed && sshSession.isConnected) {
                val packet = DatagramPacket(recvBuf, recvBuf.size)
                try {
                    udpSocket.receive(packet)
                } catch (_: Throwable) {
                    break
                }

                val data = packet.data
                val len = packet.length
                if (len < 10) continue

                val frag = data[2].toInt() and 0xFF
                if (frag != 0) continue

                val atyp = data[3].toInt() and 0xFF
                var offset = 4
                val dstHost: String = when (atyp) {
                    0x01 -> {
                        if (len < offset + 6) continue
                        val addr = data.copyOfRange(offset, offset + 4)
                        offset += 4
                        InetAddress.getByAddress(addr).hostAddress ?: continue
                    }
                    0x03 -> {
                        val dLen = data[offset].toInt() and 0xFF
                        offset += 1
                        if (len < offset + dLen + 2) continue
                        val hostStr = String(data, offset, dLen, Charsets.UTF_8)
                        offset += dLen
                        hostStr
                    }
                    0x04 -> {
                        if (len < offset + 18) continue
                        val addr = data.copyOfRange(offset, offset + 16)
                        offset += 16
                        InetAddress.getByAddress(addr).hostAddress ?: continue
                    }
                    else -> continue
                }

                val dstPort = ((data[offset].toInt() and 0xFF) shl 8) or
                    (data[offset + 1].toInt() and 0xFF)
                offset += 2

                val headerEnd = offset
                val payload = data.copyOfRange(headerEnd, len)
                totalUpBytes.addAndGet(payload.size.toLong())

                // Forward DNS (port 53) via DNS-over-TCP inside SSH tunnel (or protected UDP fallback)
                if (dstPort == 53) {
                    val clientAddr = packet.address
                    val clientPort = packet.port
                    val headerPrefix = data.copyOfRange(0, headerEnd)
                    workerPool?.execute {
                        val dnsReply = resolveDnsOverSshTcp(sshSession, dstHost, dstPort, payload)
                            ?: resolveDnsProtectedUdp(dstHost, dstPort, payload)
                        if (dnsReply != null && !udpSocket.isClosed) {
                            totalDownBytes.addAndGet(dnsReply.size.toLong())
                            val outPacketBytes = ByteArray(headerPrefix.size + dnsReply.size)
                            System.arraycopy(headerPrefix, 0, outPacketBytes, 0, headerPrefix.size)
                            System.arraycopy(dnsReply, 0, outPacketBytes, headerPrefix.size, dnsReply.size)
                            try {
                                udpSocket.send(
                                    DatagramPacket(outPacketBytes, outPacketBytes.size, clientAddr, clientPort)
                                )
                            } catch (_: Throwable) {
                            }
                        }
                    }
                }
            }
            controlWatcher.interrupt()
        } finally {
            try {
                udpSocket.close()
            } catch (_: Throwable) {
            }
            try {
                controlSocket.close()
            } catch (_: Throwable) {
            }
        }
    }

    private fun resolveDnsOverSshTcp(
        sshSession: Session,
        dnsHost: String,
        dnsPort: Int,
        queryPayload: ByteArray
    ): ByteArray? {
        if (!sshSession.isConnected) return null
        var channel: ChannelDirectTCPIP? = null
        return try {
            channel = (sshSession.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                setHost(dnsHost)
                setPort(dnsPort)
                setOrgIPAddress("127.0.0.1")
                setOrgPort(0)
            }
            val sshIn = channel.inputStream
            val sshOut = channel.outputStream
            channel.connect(6_000)

            val framed = ByteArray(2 + queryPayload.size)
            framed[0] = ((queryPayload.size ushr 8) and 0xFF).toByte()
            framed[1] = (queryPayload.size and 0xFF).toByte()
            System.arraycopy(queryPayload, 0, framed, 2, queryPayload.size)
            sshOut.write(framed)
            sshOut.flush()

            val dis = DataInputStream(sshIn)
            val respLen = dis.readUnsignedShort()
            if (respLen <= 0 || respLen > 4096) return null
            val resp = ByteArray(respLen)
            dis.readFully(resp)
            resp
        } catch (_: Throwable) {
            null
        } finally {
            try {
                channel?.disconnect()
            } catch (_: Throwable) {
            }
        }
    }

    private fun resolveDnsProtectedUdp(
        dnsHost: String,
        dnsPort: Int,
        queryPayload: ByteArray
    ): ByteArray? {
        return try {
            DatagramSocket().use { sock ->
                vpnService.protect(sock)
                sock.soTimeout = 4_000
                val addr = InetAddress.getByName(dnsHost)
                sock.send(DatagramPacket(queryPayload, queryPayload.size, addr, dnsPort))
                val buf = ByteArray(2048)
                val respPacket = DatagramPacket(buf, buf.size)
                sock.receive(respPacket)
                respPacket.data.copyOfRange(0, respPacket.length)
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun pumpStream(src: InputStream, dst: OutputStream, counter: AtomicLong) {
        val buf = ByteArray(16_384)
        try {
            while (running.get()) {
                val read = src.read(buf)
                if (read == -1) break
                if (read > 0) {
                    dst.write(buf, 0, read)
                    dst.flush()
                    counter.addAndGet(read.toLong())
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun sendSocksReply(out: OutputStream, rep: Int) {
        val reply = ByteArrayOutputStream(10)
        reply.write(0x05)
        reply.write(rep)
        reply.write(0x00)
        reply.write(0x01)
        reply.write(byteArrayOf(0, 0, 0, 0, 0, 0))
        out.write(reply.toByteArray())
        out.flush()
    }

    private fun readFully(input: InputStream, target: ByteArray) {
        var offset = 0
        while (offset < target.size) {
            val n = input.read(target, offset, target.size - offset)
            if (n < 0) throw EOFException("Unexpected EOF on SOCKS5 stream")
            offset += n
        }
    }
}
`;

export const SLOW_DNS_TUNNEL_MANAGER_KT = `package com.pao.v2raynet.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.VpnService
import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.jcraft.jsch.SocketFactory
import com.pao.v2raynet.data.ServerNode
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Properties
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Manages DNSTT SlowDNS tunnels using the native \`libdnstt.so\` binary extracted into
 * \`applicationInfo.nativeLibraryDir\`:
 * 1. Accepts ANY user-supplied Custom DNS IP/Port, DoH URL, or DoT Host:Port (no hardcoded whitelist).
 * 2. Supports UDP (\`-udp\`), DNS-over-HTTPS (\`-doh\`), and DNS-over-TLS (\`-dot\`).
 * 3. Runs \`libdnstt.so\` listening on \`127.0.0.1:7000\` and streams logs to [VpnRuntimeState].
 * 4. Bridges \`127.0.0.1:7000\` -> \`127.0.0.1:10808\` either via JSch SSH dynamic SOCKS5 (when
 *    SSH credentials are provided) or direct SOCKS5 TCP relay (when SSH credentials are empty).
 */
class SlowDnsTunnelManager(private val vpnService: VpnService) {

    @Volatile
    private var dnsttProcess: Process? = null

    @Volatile
    private var logThread: Thread? = null

    @Volatile
    private var sshSession: Session? = null

    @Volatile
    private var socksServerSocket: ServerSocket? = null

    @Volatile
    private var acceptThread: Thread? = null

    private var workerPool: ExecutorService? = null
    private val running = AtomicBoolean(false)

    private val totalDownBytes = AtomicLong(0L)
    private val totalUpBytes = AtomicLong(0L)

    fun getTotalDownBytes(): Long = totalDownBytes.get()
    fun getTotalUpBytes(): Long = totalUpBytes.get()
    fun isAlive(): Boolean = running.get() && (dnsttProcess?.isAlive == true)

    fun start(node: ServerNode) {
        stop()
        totalDownBytes.set(0L)
        totalUpBytes.set(0L)

        val rawDns = node.dnsResolver?.trim()?.takeIf { it.isNotBlank() }
            ?: node.proxyHost?.trim()?.takeIf { it.isNotBlank() }
            ?: throw IllegalArgumentException("Custom DNS IP / Resolver is required for SlowDNS")

        val nsDomain = node.nameserver?.trim()?.takeIf { it.isNotBlank() }
            ?: node.host.trim().takeIf { it.isNotBlank() }
            ?: throw IllegalArgumentException("Nameserver (NS Domain) is required for SlowDNS")

        val pubKey = node.publicKey?.trim()?.takeIf { it.isNotBlank() }
            ?: throw IllegalArgumentException("DNSTT Public Key is required for SlowDNS")

        val mode = normalizeDnsMode(node.dnsMode, rawDns)
        val (flag, targetArg) = buildDnsFlagAndTarget(mode, rawDns)

        val binaryFile = File(vpnService.applicationInfo.nativeLibraryDir, DNSTT_BINARY_NAME)
        if (!binaryFile.exists()) {
            throw IllegalStateException(
                "$DNSTT_BINARY_NAME not found in \${vpnService.applicationInfo.nativeLibraryDir}. " +
                    "Build APK with Go DNSTT step enabled."
            )
        }
        if (!binaryFile.canExecute()) {
            binaryFile.setExecutable(true, false)
        }

        val cmd = listOf(
            binaryFile.absolutePath,
            flag,
            targetArg,
            "-pubkey",
            pubKey,
            nsDomain,
            "$DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT"
        )

        VpnRuntimeState.appendLog(
            "SLOWDNS",
            "Starting $DNSTT_BINARY_NAME ($flag $targetArg, ns=$nsDomain -> $DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT)"
        )

        val process = ProcessBuilder(cmd)
            .redirectErrorStream(true)
            .start()
        dnsttProcess = process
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
                            VpnRuntimeState.appendLog("SLOWDNS", trimmed)
                        }
                        line = reader.readLine()
                    }
                }
            } catch (_: Throwable) {
            }
        }, "dnstt-log-reader").apply {
            isDaemon = true
            start()
        }

        waitForDnsttListener(process, recentOutput)

        val sshUser = node.username?.trim().orEmpty()
        val sshPass = node.password.orEmpty()

        if (sshUser.isNotBlank()) {
            startSshBridgeOverDnstt(sshUser, sshPass)
        } else {
            startDirectSocksRelayOverDnstt()
        }
    }

    private fun waitForDnsttListener(process: Process, recentOutput: StringBuilder) {
        repeat(65) {
            if (!process.isAlive) {
                val exitCode = try {
                    process.exitValue()
                } catch (_: Throwable) {
                    -1
                }
                val errText = synchronized(recentOutput) { recentOutput.toString() }
                throw IllegalStateException(
                    "libdnstt.so exited early (code=$exitCode)\${if (errText.isNotBlank()) ": $errText" else ""}"
                )
            }
            val ready = try {
                Socket().use { probe ->
                    vpnService.protect(probe)
                    probe.connect(InetSocketAddress(DNSTT_LISTEN_HOST, DNSTT_LISTEN_PORT), 120)
                }
                true
            } catch (_: Throwable) {
                false
            }
            if (ready) {
                VpnRuntimeState.appendLog(
                    "OK",
                    "DNSTT tunnel ready on $DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT"
                )
                return
            }
            Thread.sleep(120L)
        }
        throw IllegalStateException(
            "Timed out waiting for libdnstt.so on $DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT"
        )
    }

    private fun startSshBridgeOverDnstt(username: String, password: String) {
        val localSocketFactory = object : SocketFactory {
            override fun createSocket(host: String, port: Int): Socket {
                val sock = Socket()
                vpnService.protect(sock)
                sock.tcpNoDelay = true
                sock.keepAlive = true
                sock.connect(InetSocketAddress(DNSTT_LISTEN_HOST, DNSTT_LISTEN_PORT), 20_000)
                return sock
            }

            override fun getInputStream(socket: Socket): InputStream = socket.getInputStream()
            override fun getOutputStream(socket: Socket): OutputStream = socket.getOutputStream()
        }

        val jsch = JSch()
        val session = jsch.getSession(username, DNSTT_LISTEN_HOST, DNSTT_LISTEN_PORT).apply {
            setPassword(password)
            setSocketFactory(localSocketFactory)
            setConfig(Properties().apply {
                put("StrictHostKeyChecking", "no")
                put("PreferredAuthentications", "password,keyboard-interactive")
                put("Compression", "no")
            })
            serverAliveInterval = 15_000
            serverAliveCountMax = 3
        }

        VpnRuntimeState.appendLog(
            "SLOWDNS",
            "Authenticating SSH over SlowDNS ($username@$DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT)..."
        )
        session.connect(25_000)
        sshSession = session
        VpnRuntimeState.appendLog("OK", "SSH over SlowDNS authenticated (\${session.serverVersion})")

        val server = bindLocalSocksServer()
        acceptThread = Thread({
            while (running.get() && !server.isClosed) {
                val client = try {
                    server.accept()
                } catch (_: Throwable) {
                    break
                }
                workerPool?.execute {
                    handleSocks5ClientOverSsh(client, session)
                } ?: closeQuietly(client)
            }
        }, "slowdns-ssh-socks5").apply {
            isDaemon = true
            start()
        }

        VpnRuntimeState.appendLog(
            "OK",
            "SlowDNS + SSH SOCKS5 listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
        )
    }

    private fun startDirectSocksRelayOverDnstt() {
        val server = bindLocalSocksServer()
        acceptThread = Thread({
            while (running.get() && !server.isClosed) {
                val client = try {
                    server.accept()
                } catch (_: Throwable) {
                    break
                }
                workerPool?.execute {
                    relayClientDirectlyToDnstt(client)
                } ?: closeQuietly(client)
            }
        }, "slowdns-direct-relay").apply {
            isDaemon = true
            start()
        }

        VpnRuntimeState.appendLog(
            "OK",
            "SlowDNS direct SOCKS5 relay listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT} -> $DNSTT_LISTEN_HOST:$DNSTT_LISTEN_PORT"
        )
    }

    private fun bindLocalSocksServer(): ServerSocket {
        val server = ServerSocket().apply {
            reuseAddress = true
            bind(
                InetSocketAddress(
                    InetAddress.getByName(ConfigGenerator.LOCAL_SOCKS_HOST),
                    ConfigGenerator.LOCAL_SOCKS_PORT
                ),
                128
            )
        }
        socksServerSocket = server
        workerPool = Executors.newCachedThreadPool()
        return server
    }

    private fun relayClientDirectlyToDnstt(client: Socket) {
        var upstream: Socket? = null
        try {
            client.tcpNoDelay = true
            upstream = Socket().apply {
                vpnService.protect(this)
                tcpNoDelay = true
                keepAlive = true
                connect(InetSocketAddress(DNSTT_LISTEN_HOST, DNSTT_LISTEN_PORT), 12_000)
            }

            val clientIn = client.getInputStream()
            val clientOut = client.getOutputStream()
            val upIn = upstream.getInputStream()
            val upOut = upstream.getOutputStream()

            val upPump = Thread({
                pumpStream(clientIn, upOut, totalUpBytes)
                try {
                    upstream.shutdownOutput()
                } catch (_: Throwable) {
                }
            }, "dnstt-up").apply {
                isDaemon = true
                start()
            }

            pumpStream(upIn, clientOut, totalDownBytes)
            try {
                client.shutdownOutput()
            } catch (_: Throwable) {
            }
            try {
                upPump.join(300L)
            } catch (_: Throwable) {
            }
        } catch (_: Throwable) {
        } finally {
            closeQuietly(upstream)
            closeQuietly(client)
        }
    }

    fun stop() {
        running.set(false)

        try {
            socksServerSocket?.close()
        } catch (_: Throwable) {
        }
        socksServerSocket = null

        try {
            acceptThread?.interrupt()
        } catch (_: Throwable) {
        }
        acceptThread = null

        try {
            workerPool?.shutdownNow()
        } catch (_: Throwable) {
        }
        workerPool = null

        try {
            sshSession?.disconnect()
        } catch (_: Throwable) {
        }
        sshSession = null

        val proc = dnsttProcess
        dnsttProcess = null
        if (proc != null) {
            try {
                proc.destroy()
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                    if (proc.isAlive) {
                        proc.destroyForcibly()
                    }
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

    private fun handleSocks5ClientOverSsh(client: Socket, session: Session) {
        try {
            client.tcpNoDelay = true
            val input = client.getInputStream()
            val output = client.getOutputStream()

            val ver = input.read()
            if (ver != 0x05) {
                client.close()
                return
            }
            val nMethods = input.read()
            if (nMethods <= 0) {
                client.close()
                return
            }
            val methods = ByteArray(nMethods)
            readFully(input, methods)
            output.write(byteArrayOf(0x05, 0x00))
            output.flush()

            val reqVer = input.read()
            val cmd = input.read()
            input.read() // RSV
            val atyp = input.read()
            if (reqVer != 0x05 || cmd < 0 || atyp < 0) {
                client.close()
                return
            }

            val destHost = when (atyp) {
                0x01 -> {
                    val addr = ByteArray(4)
                    readFully(input, addr)
                    InetAddress.getByAddress(addr).hostAddress ?: "0.0.0.0"
                }
                0x03 -> {
                    val len = input.read()
                    if (len <= 0) {
                        client.close()
                        return
                    }
                    val domain = ByteArray(len)
                    readFully(input, domain)
                    String(domain, Charsets.UTF_8)
                }
                0x04 -> {
                    val addr = ByteArray(16)
                    readFully(input, addr)
                    InetAddress.getByAddress(addr).hostAddress ?: "::"
                }
                else -> {
                    sendSocksReply(output, 0x08)
                    client.close()
                    return
                }
            }

            val portHi = input.read()
            val portLo = input.read()
            if (portHi < 0 || portLo < 0) {
                client.close()
                return
            }
            val destPort = (portHi shl 8) or portLo

            when (cmd) {
                0x01 -> handleTcpConnect(client, input, output, session, destHost, destPort)
                0x03 -> handleUdpAssociate(client, input, output, session)
                else -> {
                    sendSocksReply(output, 0x07)
                    client.close()
                }
            }
        } catch (_: Throwable) {
            closeQuietly(client)
        }
    }

    private fun handleTcpConnect(
        client: Socket,
        clientIn: InputStream,
        clientOut: OutputStream,
        session: Session,
        destHost: String,
        destPort: Int
    ) {
        if (!session.isConnected) {
            sendSocksReply(clientOut, 0x01)
            closeQuietly(client)
            return
        }

        var channel: ChannelDirectTCPIP? = null
        try {
            channel = (session.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                setHost(destHost)
                setPort(destPort)
                setOrgIPAddress("127.0.0.1")
                setOrgPort(0)
            }
            val sshIn = channel.inputStream
            val sshOut = channel.outputStream
            channel.connect(15_000)

            sendSocksReply(clientOut, 0x00)

            val upPump = Thread({
                pumpStream(clientIn, sshOut, totalUpBytes)
                try {
                    channel.disconnect()
                } catch (_: Throwable) {
                }
            }, "slowdns-ssh-up").apply {
                isDaemon = true
                start()
            }

            pumpStream(sshIn, clientOut, totalDownBytes)
            try {
                client.shutdownOutput()
            } catch (_: Throwable) {
            }
            try {
                upPump.join(300L)
            } catch (_: Throwable) {
            }
        } catch (_: Throwable) {
            try {
                sendSocksReply(clientOut, 0x05)
            } catch (_: Throwable) {
            }
        } finally {
            try {
                channel?.disconnect()
            } catch (_: Throwable) {
            }
            closeQuietly(client)
        }
    }

    private fun handleUdpAssociate(
        controlSocket: Socket,
        controlIn: InputStream,
        controlOut: OutputStream,
        session: Session
    ) {
        val udpSocket = DatagramSocket(0, InetAddress.getByName(ConfigGenerator.LOCAL_SOCKS_HOST))
        try {
            val localPort = udpSocket.localPort
            controlOut.write(
                byteArrayOf(
                    0x05, 0x00, 0x00, 0x01,
                    127, 0, 0, 1,
                    ((localPort ushr 8) and 0xFF).toByte(),
                    (localPort and 0xFF).toByte()
                )
            )
            controlOut.flush()

            val controlWatcher = Thread({
                try {
                    val buf = ByteArray(64)
                    while (running.get() && !controlSocket.isClosed) {
                        if (controlIn.read(buf) == -1) break
                    }
                } catch (_: Throwable) {
                } finally {
                    try {
                        udpSocket.close()
                    } catch (_: Throwable) {
                    }
                }
            }, "slowdns-udp-ctrl").apply {
                isDaemon = true
                start()
            }

            val recvBuf = ByteArray(4096)
            while (running.get() && !udpSocket.isClosed && session.isConnected) {
                val packet = DatagramPacket(recvBuf, recvBuf.size)
                try {
                    udpSocket.receive(packet)
                } catch (_: Throwable) {
                    break
                }

                val data = packet.data
                val len = packet.length
                if (len < 10) continue
                val frag = data[2].toInt() and 0xFF
                if (frag != 0) continue

                val atyp = data[3].toInt() and 0xFF
                var offset = 4
                val dstHost: String = when (atyp) {
                    0x01 -> {
                        if (len < offset + 6) continue
                        val addr = data.copyOfRange(offset, offset + 4)
                        offset += 4
                        InetAddress.getByAddress(addr).hostAddress ?: continue
                    }
                    0x03 -> {
                        val dLen = data[offset].toInt() and 0xFF
                        offset += 1
                        if (len < offset + dLen + 2) continue
                        val hostStr = String(data, offset, dLen, Charsets.UTF_8)
                        offset += dLen
                        hostStr
                    }
                    0x04 -> {
                        if (len < offset + 18) continue
                        val addr = data.copyOfRange(offset, offset + 16)
                        offset += 16
                        InetAddress.getByAddress(addr).hostAddress ?: continue
                    }
                    else -> continue
                }

                val dstPort = ((data[offset].toInt() and 0xFF) shl 8) or
                    (data[offset + 1].toInt() and 0xFF)
                offset += 2

                val headerEnd = offset
                val payload = data.copyOfRange(headerEnd, len)
                totalUpBytes.addAndGet(payload.size.toLong())

                if (dstPort == 53) {
                    val clientAddr = packet.address
                    val clientPort = packet.port
                    val headerPrefix = data.copyOfRange(0, headerEnd)
                    workerPool?.execute {
                        val dnsReply = resolveDnsOverSshTcp(session, dstHost, dstPort, payload)
                        if (dnsReply != null && !udpSocket.isClosed) {
                            totalDownBytes.addAndGet(dnsReply.size.toLong())
                            val outPacketBytes = ByteArray(headerPrefix.size + dnsReply.size)
                            System.arraycopy(headerPrefix, 0, outPacketBytes, 0, headerPrefix.size)
                            System.arraycopy(dnsReply, 0, outPacketBytes, headerPrefix.size, dnsReply.size)
                            try {
                                udpSocket.send(
                                    DatagramPacket(outPacketBytes, outPacketBytes.size, clientAddr, clientPort)
                                )
                            } catch (_: Throwable) {
                            }
                        }
                    }
                }
            }
            controlWatcher.interrupt()
        } finally {
            try {
                udpSocket.close()
            } catch (_: Throwable) {
            }
            closeQuietly(controlSocket)
        }
    }

    private fun resolveDnsOverSshTcp(
        session: Session,
        dnsHost: String,
        dnsPort: Int,
        queryPayload: ByteArray
    ): ByteArray? {
        if (!session.isConnected) return null
        var channel: ChannelDirectTCPIP? = null
        return try {
            channel = (session.openChannel("direct-tcpip") as ChannelDirectTCPIP).apply {
                setHost(dnsHost)
                setPort(dnsPort)
                setOrgIPAddress("127.0.0.1")
                setOrgPort(0)
            }
            val sshIn = channel.inputStream
            val sshOut = channel.outputStream
            channel.connect(8_000)

            val framed = ByteArray(2 + queryPayload.size)
            framed[0] = ((queryPayload.size ushr 8) and 0xFF).toByte()
            framed[1] = (queryPayload.size and 0xFF).toByte()
            System.arraycopy(queryPayload, 0, framed, 2, queryPayload.size)
            sshOut.write(framed)
            sshOut.flush()

            val dis = DataInputStream(sshIn)
            val respLen = dis.readUnsignedShort()
            if (respLen <= 0 || respLen > 4096) return null
            val resp = ByteArray(respLen)
            dis.readFully(resp)
            resp
        } catch (_: Throwable) {
            null
        } finally {
            try {
                channel?.disconnect()
            } catch (_: Throwable) {
            }
        }
    }

    private fun pumpStream(src: InputStream, dst: OutputStream, counter: AtomicLong) {
        val buf = ByteArray(16_384)
        try {
            while (running.get()) {
                val read = src.read(buf)
                if (read == -1) break
                if (read > 0) {
                    dst.write(buf, 0, read)
                    dst.flush()
                    counter.addAndGet(read.toLong())
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun sendSocksReply(out: OutputStream, rep: Int) {
        val reply = ByteArrayOutputStream(10)
        reply.write(0x05)
        reply.write(rep)
        reply.write(0x00)
        reply.write(0x01)
        reply.write(byteArrayOf(0, 0, 0, 0, 0, 0))
        out.write(reply.toByteArray())
        out.flush()
    }

    private fun readFully(input: InputStream, target: ByteArray) {
        var offset = 0
        while (offset < target.size) {
            val n = input.read(target, offset, target.size - offset)
            if (n < 0) throw EOFException("Unexpected EOF on SOCKS5 stream")
            offset += n
        }
    }

    private fun closeQuietly(socket: Socket?) {
        try {
            socket?.close()
        } catch (_: Throwable) {
        }
    }

    companion object {
        const val DNSTT_BINARY_NAME = "libdnstt.so"
        const val DNSTT_LISTEN_HOST = "127.0.0.1"
        const val DNSTT_LISTEN_PORT = 7000

        fun normalizeDnsMode(rawMode: String?, rawResolver: String): String {
            val lower = rawMode?.trim()?.lowercase().orEmpty()
            return when {
                lower == "doh" || lower == "https" -> "doh"
                lower == "dot" || lower == "tls" -> "dot"
                lower == "udp" -> "udp"
                rawResolver.trim().startsWith("https://", ignoreCase = true) ||
                    rawResolver.trim().startsWith("http://", ignoreCase = true) -> "doh"
                rawResolver.trim().endsWith(":853") -> "dot"
                else -> "udp"
            }
        }

        fun buildDnsFlagAndTarget(mode: String, rawResolver: String): Pair<String, String> {
            val clean = rawResolver.trim()
            return when (mode.lowercase()) {
                "doh" -> {
                    val url = if (clean.startsWith("https://", ignoreCase = true) ||
                        clean.startsWith("http://", ignoreCase = true)
                    ) {
                        clean
                    } else {
                        "https://$clean/dns-query"
                    }
                    "-doh" to url
                }
                "dot" -> "-dot" to ensureHostPort(clean, 853)
                else -> "-udp" to ensureHostPort(clean, 53)
            }
        }

        fun ensureHostPort(rawHostPort: String, defaultPort: Int): String {
            val trimmed = rawHostPort.trim()
            if (trimmed.isBlank()) return "1.1.1.1:$defaultPort"

            // Bracketed IPv6 e.g. [2606:4700:4700::1111] or [2606:4700:4700::1111]:5353
            if (trimmed.startsWith("[")) {
                val closeIdx = trimmed.indexOf(']')
                return if (closeIdx > 0 && closeIdx + 1 < trimmed.length && trimmed[closeIdx + 1] == ':') {
                    trimmed
                } else if (closeIdx > 0) {
                    "\${trimmed.substring(0, closeIdx + 1)}:$defaultPort"
                } else {
                    trimmed
                }
            }

            // Unbracketed IPv6 literal (contains multiple colons)
            val firstColon = trimmed.indexOf(':')
            val lastColon = trimmed.lastIndexOf(':')
            if (firstColon != lastColon) {
                return "[$trimmed]:$defaultPort"
            }

            // IPv4 or hostname with optional :port
            return if (lastColon > 0) {
                val portPart = trimmed.substring(lastColon + 1).toIntOrNull()
                if (portPart != null && portPart in 1..65535) {
                    trimmed
                } else {
                    "\${trimmed.substring(0, lastColon)}:$defaultPort"
                }
            } else {
                "$trimmed:$defaultPort"
            }
        }

        /**
         * Reads the active non-VPN physical network's DNS servers (mobile SIM / Wi-Fi) from Android
         * [ConnectivityManager] so carrier internal DNS IPs (e.g. Dtac/True/AIS) can be auto-filled.
         */
        fun detectActiveNetworkDns(context: Context): List<String> {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return emptyList()

            val candidateNetworks = mutableListOf<android.net.Network>()
            val active = cm.activeNetwork
            val all = try {
                @Suppress("DEPRECATION")
                cm.allNetworks.toList()
            } catch (_: Throwable) {
                emptyList()
            }

            // Prefer non-VPN cellular networks first, then non-VPN Wi-Fi, then other non-VPN, then active
            val nonVpnNetworks = all.filter { net ->
                val caps = cm.getNetworkCapabilities(net)
                caps != null &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            }.sortedByDescending { net ->
                val caps = cm.getNetworkCapabilities(net)
                when {
                    caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> 2
                    caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> 1
                    else -> 0
                }
            }

            candidateNetworks.addAll(nonVpnNetworks)
            if (active != null && !candidateNetworks.contains(active)) {
                candidateNetworks.add(active)
            }

            for (net in candidateNetworks) {
                val linkProps = try {
                    cm.getLinkProperties(net)
                } catch (_: Throwable) {
                    null
                } ?: continue

                val servers = linkProps.dnsServers
                if (servers.isNotEmpty()) {
                    val ipv4 = servers.filterIsInstance<Inet4Address>()
                        .mapNotNull { it.hostAddress?.substringBefore('%')?.trim() }
                        .filter { it.isNotBlank() }
                    val ipv6 = servers.filterIsInstance<Inet6Address>()
                        .mapNotNull { it.hostAddress?.substringBefore('%')?.trim() }
                        .filter { it.isNotBlank() }
                    val combined = (ipv4 + ipv6).distinct()
                    if (combined.isNotEmpty()) return combined
                }
            }
            return emptyList()
        }

        fun detectPrimaryNetworkDns(context: Context): String? =
            detectActiveNetworkDns(context).firstOrNull()
    }
}
`;

export const ZIVPN_TUNNEL_MANAGER_KT = `package com.pao.v2raynet.core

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
 * Exception carrying full untruncated \`libhysteria.so\` diagnostics (stderr/stdout + \`-h\` output)
 * so the UI can display a scrollable \`AlertDialog\` instead of a truncated \`Toast\`.
 */
class ZiVpnExecutionException(
    message: String,
    val diagnostic: TunnelDiagnosticError
) : IllegalStateException(message)

/**
 * Manages ZiVPN UDP (\`zahidbd2/udp-zivpn\` / \`libuz.so\` modified Hysteria core) tunnels using the
 * native \`libhysteria.so\` binary extracted into \`applicationInfo.nativeLibraryDir\`:
 * 1. Runs \`libhysteria.so -h\` (capturing BOTH stdout & stderr) before connecting to detect
 *    whether \`-c\` (JSON config mode) or \`-s\`/\`-k\`/\`-o\`/\`-l\` (short CLI flag mode) is supported.
 *    Never launches the unsupported \`--server\` flag.
 * 2. Writes a strict minimal \`zivpn_client.json\` (\`server\`, \`obfs\`, \`auth\`, \`socks5.listen\`,
 *    \`insecure\`) with NO extra unknown fields so strict Go JSON unmarshalers succeed.
 * 3. Captures full \`stdout\` + \`stderr\` output across attempts and waits 4 seconds for
 *    \`127.0.0.1:10808\`; on failure throws [ZiVpnExecutionException] with both the full run output
 *    and the full \`-h\` output for display in a scrollable \`AlertDialog\`.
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
        val listenAddress = "\${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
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
                append("\\n\\n=== BINARY STRINGS (near wtf!!!No Idea / ZIVPN) ===\\n")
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
                "Binary scan detected candidate subcommand: \${binaryScan.discoveredSubcommand}"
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
                "Starting [\${index + 1}/\${candidates.size}] $cmdSummary (server=$serverAddress, obfs=$effectiveObfs)"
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
                val execMsg = "Failed to execute $HYSTERIA_BINARY_NAME (\${binaryFile.absolutePath}, size=\${binaryFile.length()}B, canExec=\${binaryFile.canExecute()}, abis=[$abis]): \${t.javaClass.simpleName}: \${t.message}"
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
                                        if (recentOutput.isNotEmpty()) recentOutput.append('\\n')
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
                if (transcript.isNotEmpty()) transcript.append("\\n\\n")
                transcript.append("Attempt \${index + 1}/\${candidates.size}: $cmdSummary\\n")
                transcript.append("\${err.diagnostic.exitStatus}\\n")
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
        VpnRuntimeState.appendLog("ZIVPN", "Generated \${configFile.absolutePath}: $redacted")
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
                    "ZiVPN UDP SOCKS5 ready on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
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
            "ZiVPN timeout (4s) on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}",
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
         * Resolves and verifies \`libhysteria.so\` inside \`applicationInfo.nativeLibraryDir\`.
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
         * Configures Android-safe environment variables for statically linked Go (\`GOOS=linux\`) binaries.
         */
        fun configureAndroidGoEnv(env: MutableMap<String, String>, cacheDir: File) {
            cacheDir.mkdirs()
            env["HOME"] = cacheDir.absolutePath
            env["TMPDIR"] = cacheDir.absolutePath
            env["SSL_CERT_DIR"] = "/system/etc/security/cacerts"
        }

        /**
         * Formats \`host:portSpec\`, bracketing bare IPv6 literals automatically.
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
         * Probes \`libhysteria.so -h\` (falling back to \`--help\`, plus \`client -h\` when a \`client\`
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
                    output = "$output\\n$clientHelp"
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
                                if (buf.isNotEmpty()) buf.append('\\n')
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
            val regex = Regex("(^|[\\\\s,\\\\[|(])\${Regex.escape(flag)}(?=[\\\\s=,\\\\]|):]|$)", RegexOption.MULTILINE)
            return regex.containsMatchIn(help)
        }

        private fun hasAnyFlag(help: String, flags: List<String>): Boolean =
            flags.any { hasFlag(help, it) }

        private fun hasSubcommand(help: String, name: String): Boolean {
            if (help.isBlank()) return false
            val regex = Regex("(?im)^\\\\s*\${Regex.escape(name)}(\\\\s+|$)")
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
         * Scans \`libhysteria.so\` bytes in streaming 256KB chunks (with overlap) for printable ASCII
         * strings around \`"wtf!!!No Idea"\`, \`"UDP tunneling from ZIVPN"\`, and Go CLI usage cues.
         */
        fun scanBinaryStrings(binaryFile: File): BinaryScanResult {
            val key = "\${binaryFile.absolutePath}:\${binaryFile.length()}:\${binaryFile.lastModified()}"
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
                hintText = collected.joinToString("\\n"),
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
         * Builds prioritized, deduplicated ZIVPN 1.5.0 (\`libuz.so\` / \`Authors: ZI\`) invocation
         * patterns in exact order:
         * - Pattern A: \`libhysteria.so -c <zivpn_client.json>\` (root default, no \`client\` subcommand)
         * - Pattern B: \`libhysteria.so --config <zivpn_client.json>\`
         * - Pattern C: \`libhysteria.so zivpn -c <zivpn_client.json>\`
         * - Pattern D: Discovered subcommand (if scanned from binary) and inline JSON (\`-s\`/\`--config\`)
         *   variants, followed by legacy \`client\` subcommand fallbacks.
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
         * Resolves the effective ZiVPN port specification for \`zivpn_client.json\`.
         * Preserves explicit port-hopping ranges (e.g. \`6000-19999\`, \`20000-50000\`) and
         * defaults blank or single-port values to \`6000-19999\`.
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
         * Builds the exact ZiVPN 1.5.0 (\`zahidbd2/udp-zivpn\`) client JSON configuration:
         * - \`server\`: \`"<IP>:6000-19999"\`
         * - \`obfs\`: \`"zivpn"\` (defaults to \`"zivpn"\` when blank)
         * - \`auth\`: \`"<password>"\`
         * - \`socks5\`: \`{ "listen": "127.0.0.1:10808" }\`
         * - \`insecure\`: \`true\`
         * - \`recv_window_conn\`: \`131072\`, \`recv_window\`: \`33554432\`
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
         * Parses host + optional portRange/port (including embedded \`IP:6000-19999\` or \`[IPv6]:6000-19999\`).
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
         * Parses a single port (\`"5667"\`), port-hopping range (\`"6000-19999"\` or \`"6000:19999"\`),
         * or comma-separated multi-port list (\`"5667,6000-19999"\`) into \`(primaryPort, normalizedSpec)\`.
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
            if (clean.matches(Regex("^\\\\d{1,3}(\\\\.\\\\d{1,3}){3}$"))) {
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
         * Computes the minimal list of IPv4 CIDR routes covering \`0.0.0.0/0\` minus \`excludeIp/32\`.
         * Used on Android API 24–32 where \`VpnService.Builder.excludeRoute\` is unavailable.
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
                val netIp = "\${(siblingNet ushr 24) and 0xFFL}." +
                    "\${(siblingNet ushr 16) and 0xFFL}." +
                    "\${(siblingNet ushr 8) and 0xFFL}." +
                    "\${siblingNet and 0xFFL}"
                routes.add(netIp to prefixLen)
            }
            return routes
        }
    }
}
`;

export const REAL_LATENCY_TESTER_KT = `package com.pao.v2raynet.core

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
 * - Single HTTP 204 probe implementation: \`http://cp.cloudflare.com/generate_204\` with fallback
 *   to \`https://www.gstatic.com/generate_204\` (TLS) — returning real RTT in ms ONLY when HTTP 204
 *   or 200 is returned with > 0 raw response bytes.
 * - For the currently CONNECTED active server: reuses the live local SOCKS5 proxy (127.0.0.1:10808)
 *   directly instead of spinning up a duplicate tunnel core.
 * - For other servers while VPN is active: decrypts any locked config payload via [ServerRepository],
 *   resolves the underlying non-VPN physical [Network] via [ConnectivityManager] to bypass \`tun0\`,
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
            onWarning?.invoke("Os.setenv warning: \${t.message}")
        }

        try {
            System.setProperty("xray.vless.allowInsecure", "true")
            System.setProperty("XRAY_VLESS_ALLOW_INSECURE", "true")
        } catch (t: Throwable) {
            onWarning?.invoke("System.setProperty warning: \${t.message}")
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
     * can explicitly bypass any active \`tun0\` interface via \`Network.bindSocket(...)\`.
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
     * Ensures any encrypted \`PAOVIP1:\` / \`paovip://\` / \`paolock://\` node data is decrypted using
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
                    lastResult = lastResult.copy(error = "Timed out after \${totalTimeoutMs}ms")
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
                    "SOCKS5 CONNECT failed (rep=\${replyHead[1].toInt() and 0xFF})"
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
        val httpReq = "GET /generate_204 HTTP/1.1\\r\\n" +
            "Host: $targetHost\\r\\n" +
            "User-Agent: PAO-V2Ray/1.0\\r\\n" +
            "Connection: close\\r\\n\\r\\n"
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
            if (headerBuilder.contains("\\r\\n\\r\\n") || headerBuilder.contains("\\n\\n")) {
                break
            }
        }

        val latencyMs = (((System.nanoTime() - reqStartNs) / 1_000_000L).toInt()).coerceAtLeast(1)
        if (totalBytes <= 0) {
            return ConnectivityCheckResult(false, 0, 0, latencyMs, endpoint, "0 bytes received")
        }
        val statusLine = headerBuilder.toString().lineSequence().firstOrNull().orEmpty()
        val statusCode = Regex("^HTTP/\\\\d\\\\.\\\\d\\\\s+(\\\\d{3})")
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
            error = if (ok) null else "Unexpected response ($statusCode, \${totalBytes}B)"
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
        val tempConfig = File(context.filesDir, "zivpn_ping_\${UUID.randomUUID()}.json")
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
        return if (msg != null) "\${t.javaClass.simpleName}: $msg" else t.javaClass.simpleName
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
`;

export const PAO_VPN_SERVICE_KT = `package com.pao.v2raynet.service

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
import com.pao.v2raynet.core.RealLatencyTester
import com.pao.v2raynet.core.SecurityGuard
import com.pao.v2raynet.core.SlowDnsTunnelManager
import com.pao.v2raynet.core.SshWsTunnelManager
import com.pao.v2raynet.core.TunnelDiagnosticError
import com.pao.v2raynet.core.TunnelState
import com.pao.v2raynet.core.VpnRuntimeState
import com.pao.v2raynet.core.ZiVpnExecutionException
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
            VpnRuntimeState.appendLog("WARN", "Libv2ray.initCoreEnv failed: \${buildThrowableSummary(t)}")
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
                        "Security protection blocked VPN start: \${securityAudit.primaryReason()}"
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
                VpnRuntimeState.setActiveServerId(node.id)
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
                "startForeground failed: \${buildThrowableSummary(t)}"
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
            VpnRuntimeState.appendLog("WARN", "WakeLock acquire warning: \${t.message}")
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
                    throw IllegalStateException("Libv2ray.initCoreEnv failed: \${buildThrowableSummary(t)}", t)
                }

                var excludeVpsIp: String? = null
                // Step 1: Start local SOCKS5 proxy on 127.0.0.1:10808 (Xray-core, SSH WS, SlowDNS, or ZiVPN UDP)
                when (node.protocol) {
                    VpnProtocol.ZIVPN -> {
                        val endpoint = ZiVpnTunnelManager.parseEndpoint(node.host, node.portRange, node.port)
                        val effectivePortSpec = ZiVpnTunnelManager.resolveEffectivePortSpec(endpoint.portSpec)
                        val obfsDisplay = node.obfs?.trim()?.takeIf { it.isNotBlank() } ?: ZiVpnTunnelManager.DEFAULT_OBFS
                        excludeVpsIp = ZiVpnTunnelManager.resolveServerIp(endpoint.cleanHost)
                        VpnRuntimeState.appendLog(
                            "ZIVPN",
                            "[1/3] Starting ZiVPN UDP (\${ZiVpnTunnelManager.formatServerAddress(endpoint.cleanHost, effectivePortSpec)}, protocol=udp, obfs=$obfsDisplay, ip=\${excludeVpsIp ?: "unresolved"}) -> 127.0.0.1:10808"
                        )
                        val ziMgr = ZiVpnTunnelManager(this@PaoVpnService)
                        ziVpnTunnelManager = ziMgr
                        ziMgr.start(node, preResolvedIp = excludeVpsIp)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "ZiVPN UDP SOCKS5 listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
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
                            "SlowDNS SOCKS5 listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                    VpnProtocol.SSH -> {
                        val proxyDisplay = node.proxyHost?.takeIf { it.isNotBlank() }?.let {
                            "$it:\${node.proxyPort ?: node.port}"
                        } ?: "\${node.host}:\${node.port}"
                        VpnRuntimeState.appendLog(
                            "CORE",
                            "[1/3] Starting SSH WS SOCKS5 (127.0.0.1:10808) -> \${node.host}:\${node.port} via $proxyDisplay"
                        )
                        val sshMgr = SshWsTunnelManager(this@PaoVpnService)
                        sshTunnelManager = sshMgr
                        sshMgr.start(node)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "SSH WS SOCKS5 listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                    else -> {
                        VpnRuntimeState.appendLog(
                            "CORE",
                            "[1/3] Starting Xray-core SOCKS5 (127.0.0.1:10808) -> \${node.protocol.displayName} \${node.host}:\${node.port}"
                        )
                        startXrayCoreSocks(node, bypassLan, muxEnabled)
                        waitForLocalSocksPort(ConfigGenerator.LOCAL_SOCKS_HOST, ConfigGenerator.LOCAL_SOCKS_PORT)
                        VpnRuntimeState.appendLog(
                            "OK",
                            "Xray-core listening on \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}"
                        )
                    }
                }

                // Step 2: Strict real HTTP 204 connectivity verification through local SOCKS5 proxy
                // before establishing full TUN routing or marking CONNECTED.
                VpnRuntimeState.setState(TunnelState.VERIFYING)
                updateNotification(node.name, node.protocol.displayName, "Verifying...")
                VpnRuntimeState.appendLog(
                    "INFO",
                    "[2/4] Verifying real internet access via \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT} (HTTP 204)..."
                )
                val check = verifyHttp204ThroughSocks(
                    socksHost = ConfigGenerator.LOCAL_SOCKS_HOST,
                    socksPort = ConfigGenerator.LOCAL_SOCKS_PORT,
                    totalTimeoutMs = CONNECTIVITY_TIMEOUT_MS
                )
                if (!check.ok) {
                    val detail = check.error
                        ?: "HTTP \${check.statusCode} (\${check.bytesReceived}B received)"
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "Connectivity check failed (\${check.endpoint}): $detail — auto-disconnecting"
                    )
                    val errorMessage = if (node.protocol == VpnProtocol.ZIVPN) {
                        val ziOut = ziVpnTunnelManager?.getLastDiagnosticOutput()?.takeIf { it.isNotBlank() }
                        val ziHelp = ziVpnTunnelManager?.getLastHelpOutput()?.takeIf { it.isNotBlank() }
                        VpnRuntimeState.setDiagnosticError(
                            TunnelDiagnosticError(
                                title = "ZiVPN HTTP 204 Failed",
                                command = "HTTP 204 check via 127.0.0.1:10808",
                                exitStatus = detail,
                                processOutput = ziOut ?: "(no stdout/stderr output)",
                                helpOutput = ziHelp ?: "(empty output from libhysteria.so -h)"
                            )
                        )
                        "ZiVPN HTTP 204 failed — tap for full log"
                    } else {
                        VpnRuntimeState.CONNECTION_FAILED_MESSAGE
                    }
                    VpnRuntimeState.setConnectionError(errorMessage)
                    stopAllTunnels(userInitiated = false, preserveError = true)
                    stopForegroundCompat()
                    stopSelf()
                    return@launch
                }
                VpnRuntimeState.setVerifiedLatencyMs(check.latencyMs)
                VpnRuntimeState.appendLog(
                    "OK",
                    "Real HTTP \${check.statusCode} verified in \${check.latencyMs}ms (\${check.bytesReceived}B received via \${check.endpoint})"
                )

                // Step 3: Establish Android VPN TUN interface with self-exclusion & VPS IP loop prevention
                VpnRuntimeState.appendLog(
                    "CORE",
                    "[3/4] Establishing VPN TUN (10.0.0.2/24, DNS 8.8.8.8 / 1.1.1.1\${excludeVpsIp?.let { ", excl=$it" } ?: ""})..."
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
                        "Failed to duplicate TUN fd: \${buildThrowableSummary(t)}",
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
                    "[4/4] Starting hev-socks5-tunnel (tunFd=$nativeTunFd -> 127.0.0.1:10808, cfg=\${yamlFile.name})"
                )
                val startRes = TProxyService.safeStartService(yamlFile.absolutePath, nativeTunFd)
                startRes.onFailure { t ->
                    closeDetachedTunFd()
                    throw IllegalStateException(
                        "hev-socks5-tunnel native error: \${buildThrowableSummary(t)}",
                        t
                    )
                }
                tproxyStarted = true

                wasSessionConnected = true
                reconnectAttempts = 0
                VpnRuntimeState.setState(TunnelState.CONNECTED)
                VpnRuntimeState.appendLog(
                    "OK",
                    "Connected • \${node.name} (\${node.protocol.displayName} :\${node.port}) • \${check.latencyMs}ms real HTTP 204"
                )
                updateNotification(node.name, node.protocol.displayName, "Connected • \${check.latencyMs}ms")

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
                VpnRuntimeState.appendLog("WARN", "Tunnel start failed: \${buildThrowableSummary(t)}")
                if (activeAutoReconnectEnabled && wasSessionConnected && !userRequestedStop) {
                    scheduleAutoReconnect("Tunnel error: \${t.javaClass.simpleName}")
                } else {
                    val errorMessage = when {
                        t is ZiVpnExecutionException -> {
                            VpnRuntimeState.setDiagnosticError(t.diagnostic)
                            "\${t.message ?: "ZiVPN failed"} — tap for full log"
                        }
                        node.protocol == VpnProtocol.ZIVPN -> {
                            t.message?.trim()?.takeIf { it.isNotBlank() }
                                ?: buildThrowableSummary(t)
                        }
                        else -> VpnRuntimeState.CONNECTION_FAILED_MESSAGE
                    }
                    VpnRuntimeState.setConnectionError(errorMessage)
                    stopAllTunnels(userInitiated = false, preserveError = true)
                    stopForegroundCompat()
                    stopSelf()
                }
            }
        }
    }

    private fun runManualLatencyTest() {
        if (VpnRuntimeState.tunnelState.value != TunnelState.CONNECTED) return
        if (latencyTestJob?.isActive == true) return
        latencyTestJob = serviceScope.launch {
            VpnRuntimeState.setTestingLatency(true)
            try {
                VpnRuntimeState.appendLog(
                    "INFO",
                    "Re-testing real HTTP 204 latency via \${ConfigGenerator.LOCAL_SOCKS_HOST}:\${ConfigGenerator.LOCAL_SOCKS_PORT}..."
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
                        updateNotification(node.name, node.protocol.displayName, "Connected • \${check.latencyMs}ms")
                    }
                    VpnRuntimeState.appendLog(
                        "OK",
                        "HTTP \${check.statusCode} re-test OK: \${check.latencyMs}ms (\${check.bytesReceived}B via \${check.endpoint})"
                    )
                } else {
                    val detail = check.error ?: "HTTP \${check.statusCode} (\${check.bytesReceived}B)"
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

    private fun verifyHttp204ThroughSocks(
        socksHost: String,
        socksPort: Int,
        totalTimeoutMs: Long = CONNECTIVITY_TIMEOUT_MS
    ): RealLatencyTester.ConnectivityCheckResult =
        RealLatencyTester.verifyHttp204ThroughSocks(
            socksHost = socksHost,
            socksPort = socksPort,
            totalTimeoutMs = totalTimeoutMs,
            protectSocket = { protect(it) }
        )

    private fun scheduleAutoReconnect(reason: String) {
        if (userRequestedStop || !activeAutoReconnectEnabled) return
        val node = activeNode ?: return
        if (reconnectJob?.isActive == true) return
        val securityAudit = SecurityGuard.audit(this)
        if (securityAudit.isVpnBlocked) {
            VpnRuntimeState.appendLog("WARN", "Auto-reconnect skipped: \${securityAudit.primaryReason()}")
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
            "Connection dropped ($reason). Auto-reconnecting in \${backoffMs / 1000}s (attempt $attempt/$MAX_RECONNECT_ATTEMPTS)..."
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
            "Xray config ready: \${node.protocol.displayName} • net=\${node.transport ?: "tcp"} • sec=\${node.security ?: "none"} • port=\${node.port}"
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
            VpnRuntimeState.appendLog("WARN", "Libv2ray.newCoreController error: \${buildThrowableSummary(t)}")
            throw t
        }
        coreController = controller

        try {
            // Pass tunFd = 0 because hev-socks5-tunnel owns TUN packet I/O and forwards into 127.0.0.1:10808
            controller.startLoop(configJson, 0)
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Xray startLoop error: \${buildThrowableSummary(t)}")
            throw t
        }
    }

    private fun configureXrayAllowInsecureEnv() {
        RealLatencyTester.configureXrayAllowInsecureEnv { msg ->
            VpnRuntimeState.appendLog("WARN", msg)
        }
    }

    private fun writeHevSocks5Yaml(): File {
        cacheDir.mkdirs()
        val yaml = """
            tunnel:
              mtu: 1500
              ipv4: 10.0.0.2
            socks5:
              port: \${ConfigGenerator.LOCAL_SOCKS_PORT}
              address: \${ConfigGenerator.LOCAL_SOCKS_HOST}
              udp: 'udp'
            misc:
              task-stack-size: 86016
              connect-timeout: 5000
              log-file: 'null'
              log-level: warn
        """.trimIndent() + "\\n"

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
            var excludedViaApi = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                try {
                    val addr = InetAddress.getByName(cleanExclude)
                    val prefixLen = if (addr is Inet4Address) 32 else 128
                    val prefix = IpPrefix(addr, prefixLen)
                    builder.addRoute("0.0.0.0", 0)
                    builder.excludeRoute(prefix)
                    excludedViaApi = true
                    VpnRuntimeState.appendLog(
                        "ZIVPN",
                        "Excluded VPS IP $cleanExclude/$prefixLen from VPN TUN route (excludeRoute)"
                    )
                } catch (t: Throwable) {
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "excludeRoute($cleanExclude) failed, falling back to CIDR complement routes: \${buildThrowableSummary(t)}"
                    )
                }
            }
            if (!excludedViaApi) {
                val complementRoutes = ZiVpnTunnelManager.computeIpv4ComplementRoutes(cleanExclude)
                complementRoutes.forEach { (netIp, prefixLen) ->
                    builder.addRoute(netIp, prefixLen)
                }
                VpnRuntimeState.appendLog(
                    "ZIVPN",
                    "Excluded VPS IP $cleanExclude/32 from VPN TUN via \${complementRoutes.size} CIDR route(s)"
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
                "Loop prevention: addDisallowedApplication($packageName) active (\${node.name})"
            )
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog(
                "WARN",
                "addDisallowedApplication failed: \${buildThrowableSummary(t)}"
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
                        "Live internet traffic verified via $protocolName (DL=\${sessionDown}B / UL=\${sessionUp}B)"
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
                        val reason = health.error ?: "HTTP \${health.statusCode} (\${health.bytesReceived}B)"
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
                VpnRuntimeState.appendLog("WARN", "TProxyStopService warning: \${buildThrowableSummary(t)}")
            }
            tproxyStarted = false
        }
        closeDetachedTunFd()

        try {
            ziVpnTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "ZiVPN tunnel stop warning: \${buildThrowableSummary(t)}")
        }
        ziVpnTunnelManager = null

        try {
            slowDnsTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "SlowDNS tunnel stop warning: \${buildThrowableSummary(t)}")
        }
        slowDnsTunnelManager = null

        try {
            sshTunnelManager?.stop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "SSH tunnel stop warning: \${buildThrowableSummary(t)}")
        }
        sshTunnelManager = null

        try {
            coreController?.stopLoop()
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog("WARN", "Xray stopLoop warning: \${buildThrowableSummary(t)}")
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
`;

export const SERVER_REPOSITORY_KT = `package com.pao.v2raynet.data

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
                "\${customServers.size} custom server(s) ready • Tap Update Servers to sync"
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
                            IllegalStateException("HTTP \${response.code}: \${response.message}")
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
     * \`version\` field changed (or if no remote servers have been synced yet).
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
                            IllegalStateException("HTTP \${response.code}: \${response.message}")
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
                    announcement = "Synced \${vip.servers.size} VIP server(s) from subscription",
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
                                    "Synced \${mapped.size} servers from subscription"
                                } ?: "Synced \${mapped.size} servers from subscription",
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
                            announcement = "Synced \${mapped.size} servers from JSON feed",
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
                announcement = "Synced \${nodes.size} servers from subscription feed",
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
        const val PAOVIP_PREFIX = "PAOVIP1:"
        private const val PAOVIP_URI_PREFIX = "paovip://"
        const val INVALID_VIP_KEY_ERROR =
            "Invalid VIP Key: Only official PAOVIP1 encrypted keys from Admin are allowed."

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
                                "\${country.orEmpty()} $resolvedName",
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
                    "\${country.orEmpty()} $resolvedName",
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
                val defaultSub = "SlowDNS • \${mode.uppercase()} • $resolver"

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
                        append(" via $cleanProxyHost:\${validProxyPort ?: validPort}")
                    }
                }
            } else {
                "\${proto.displayName} • :$validPort"
            }
            return ServerNode(
                id = id?.takeIf { it.isNotBlank() } ?: fallbackId,
                name = name.ifBlank { "\${proto.shortBadge} $host" },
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
            return "$PAOVIP_PREFIX\${Base64.encodeToString(combined, Base64.NO_WRAP)}"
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
                    params.add("encryption=\${urlEncodeComponent(node.encryption?.takeIf { it.isNotBlank() } ?: "none")}")
                    params.add("security=\${urlEncodeComponent(node.security?.takeIf { it.isNotBlank() } ?: "none")}")
                    params.add("type=\${urlEncodeComponent(node.transport?.takeIf { it.isNotBlank() } ?: "tcp")}")
                    node.wsHost?.takeIf { it.isNotBlank() }?.let { params.add("host=\${urlEncodeComponent(it)}") }
                    node.sni?.takeIf { it.isNotBlank() }?.let { params.add("sni=\${urlEncodeComponent(it)}") }
                    node.path?.takeIf { it.isNotBlank() }?.let { params.add("path=\${urlEncodeComponent(it)}") }
                    node.fingerprint?.takeIf { it.isNotBlank() }?.let { params.add("fp=\${urlEncodeComponent(it)}") }
                    node.publicKey?.takeIf { it.isNotBlank() }?.let { params.add("pbk=\${urlEncodeComponent(it)}") }
                    node.shortId?.takeIf { it.isNotBlank() }?.let { params.add("sid=\${urlEncodeComponent(it)}") }
                    node.flow?.takeIf { it.isNotBlank() }?.let { params.add("flow=\${urlEncodeComponent(it)}") }
                    node.alpn?.takeIf { it.isNotBlank() }?.let { params.add("alpn=\${urlEncodeComponent(it)}") }
                    if (node.allowInsecure) params.add("allowInsecure=1")
                    "vless://\${urlEncodeComponent(node.uuid.orEmpty())}@\${node.host}:\${node.port}?\${params.joinToString("&")}#\${urlEncodeComponent(node.name)}"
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
                    "ss://$encodedCred@\${node.host}:\${node.port}#\${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.SSH -> {
                    val user = urlEncodeComponent(node.username?.takeIf { it.isNotBlank() } ?: "root")
                    val pass = urlEncodeComponent(node.password.orEmpty())
                    val params = mutableListOf<String>()
                    node.proxyHost?.takeIf { it.isNotBlank() }?.let { pHost ->
                        val pPort = node.proxyPort ?: node.port
                        params.add("proxy=\${urlEncodeComponent("$pHost:$pPort")}")
                    }
                    node.sni?.takeIf { it.isNotBlank() }?.let { params.add("sni=\${urlEncodeComponent(it)}") }
                    node.security?.takeIf { it.isNotBlank() }?.let { params.add("security=\${urlEncodeComponent(it)}") }
                    node.transport?.takeIf { it.isNotBlank() }?.let { params.add("type=\${urlEncodeComponent(it)}") }
                    node.payload?.takeIf { it.isNotBlank() }?.let { params.add("payload=\${urlEncodeComponent(it)}") }
                    val query = if (params.isNotEmpty()) "?\${params.joinToString("&")}" else ""
                    "ssh://$user:$pass@\${node.host}:\${node.port}$query#\${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.SLOWDNS -> {
                    val ns = node.nameserver?.takeIf { it.isNotBlank() } ?: node.host
                    val resolver = node.dnsResolver?.takeIf { it.isNotBlank() } ?: "1.1.1.1:53"
                    val mode = node.dnsMode?.takeIf { it.isNotBlank() } ?: "udp"
                    val params = mutableListOf<String>()
                    params.add("dns=\${urlEncodeComponent(resolver)}")
                    params.add("mode=\${urlEncodeComponent(mode)}")
                    node.publicKey?.takeIf { it.isNotBlank() }?.let { params.add("pubkey=\${urlEncodeComponent(it)}") }
                    node.username?.takeIf { it.isNotBlank() }?.let { params.add("user=\${urlEncodeComponent(it)}") }
                    node.password?.takeIf { it.isNotEmpty() }?.let { params.add("pass=\${urlEncodeComponent(it)}") }
                    "slowdns://\${urlEncodeComponent(ns)}?\${params.joinToString("&")}#\${urlEncodeComponent(node.name)}"
                }
                VpnProtocol.ZIVPN -> {
                    val pass = urlEncodeComponent(node.password.orEmpty())
                    val portSpec = node.portRange?.takeIf { it.isNotBlank() } ?: node.port.toString()
                    val obfs = node.obfs?.trim()?.takeIf { it.isNotBlank() }
                    val params = mutableListOf<String>()
                    if (obfs != null) {
                        params.add("obfs=\${urlEncodeComponent(obfs)}")
                    }
                    if (portSpec.contains('-') || portSpec.contains(',')) {
                        params.add("ports=\${urlEncodeComponent(portSpec)}")
                    }
                    val query = if (params.isNotEmpty()) "?\${params.joinToString("&")}" else ""
                    "zivpn://$pass@\${node.host}:\${node.port}$query#\${urlEncodeComponent(node.name)}"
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
            if (trimmed.isBlank() || !trimmed.startsWith(PAOVIP_PREFIX)) {
                return Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))
            }

            return try {
                val encodedPayload = trimmed.substring(PAOVIP_PREFIX.length).trim()
                if (encodedPayload.isBlank()) {
                    return Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))
                }
                val rawBytes = decodeBase64BytesFlexible(encodedPayload)
                if (rawBytes.size <= 12) {
                    return Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))
                }
                val iv = rawBytes.copyOfRange(0, 12)
                val ciphertext = rawBytes.copyOfRange(12, rawBytes.size)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, lockKeySpec(), GCMParameterSpec(128, iv))
                val decryptedJson = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
                val envelope = staticGson.fromJson(decryptedJson, VipConfigEnvelope::class.java)
                    ?: return Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))

                val targetId = envelope.targetDeviceId?.trim()?.uppercase()?.ifBlank { null }
                if (targetId != null && !targetId.equals(currentDeviceId.trim(), ignoreCase = true)) {
                    return Result.failure(IllegalStateException(INVALID_VIP_KEY_ERROR))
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
                    return Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))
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
            } catch (_: Exception) {
                Result.failure(IllegalArgumentException(INVALID_VIP_KEY_ERROR))
            }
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
                text = "VIP Expires in: \${days}d \${hours}h \${minutes}m",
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
                        id = "custom-\${System.currentTimeMillis()}",
                        isProtected = true,
                        isCustom = true
                    )
                )
            } catch (e: Exception) {
                Result.failure(
                    IllegalArgumentException("Failed to decrypt paolock:// config: \${e.localizedMessage ?: "Invalid key"}")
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
                                    fallbackId = "$idPrefix-\${System.currentTimeMillis()}-$idx",
                                    isCustom = markAsCustom,
                                    currentDeviceId = currentDeviceId
                                ).onSuccess { imported.addAll(it) }
                                    .onFailure { lastJsonError = it }
                            }
                        } else if (obj.has("protocol") || obj.has("config")) {
                            val item = staticGson.fromJson(obj, RemoteServerItem::class.java)
                            item?.toServerNodes(
                                fallbackId = "$idPrefix-\${System.currentTimeMillis()}",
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
                                fallbackId = "$idPrefix-\${System.currentTimeMillis()}-$idx",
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
                    val decoded = decodeBase64Flexible(trimmed.replace("\\\\s+".toRegex(), ""))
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
                    id = "custom-\${System.currentTimeMillis()}",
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
                    subtitle = "VLESS • \${network.uppercase()} / \${security.uppercase()} • :$port",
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
                    id = "custom-\${System.currentTimeMillis()}",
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
                    subtitle = "VMess • \${network.uppercase()} / \${security.uppercase()} • :$port",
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
                    id = "custom-\${System.currentTimeMillis()}",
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
                    append(" via $proxyHost:\${proxyPort ?: port}")
                }
            }

            return Result.success(
                ServerNode(
                    id = "custom-\${System.currentTimeMillis()}",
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
                            id = "custom-\${System.currentTimeMillis()}",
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
                            subtitle = "SlowDNS • \${mode.uppercase()} • $resolver",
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
                    id = "custom-\${System.currentTimeMillis()}",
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
                    subtitle = "SlowDNS • \${mode.uppercase()} • $resolver",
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
                    id = "custom-\${System.currentTimeMillis()}",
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
`;

export const MAIN_ACTIVITY_KT = `package com.pao.v2raynet

import android.app.Activity
import android.app.DatePickerDialog
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SignalCellularAlt
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.gson.Gson
import com.pao.v2raynet.core.CrashReporter
import com.pao.v2raynet.core.DeviceIdManager
import com.pao.v2raynet.core.LogEntry
import com.pao.v2raynet.core.RealLatencyTester
import com.pao.v2raynet.core.SecurityAuditReport
import com.pao.v2raynet.core.SecurityGuard
import com.pao.v2raynet.core.SlowDnsTunnelManager
import com.pao.v2raynet.core.TunnelState
import com.pao.v2raynet.core.VpnRuntimeState
import com.pao.v2raynet.core.ZiVpnTunnelManager
import com.pao.v2raynet.data.ServerNode
import com.pao.v2raynet.data.ServerRepository
import com.pao.v2raynet.data.VipImportResult
import com.pao.v2raynet.data.VpnProtocol
import com.pao.v2raynet.service.PaoVpnService
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlin.math.ln
import kotlin.math.pow
import kotlin.system.exitProcess

private val BgDeep = Color(0xFF0B1015)
private val DrawerBg = Color(0xFF0D1520)
private val CardSurface = Color(0xFF131B24)
private val CardElevated = Color(0xFF18222D)
private val BorderSubtle = Color(0xFF1F2B38)
private val NeonGreen = Color(0xFF00E676)
private val AdminGold = Color(0xFFFFB300)
private val DisconnectedRed = Color(0xFFFF3B30)
private val ConnectingYellow = Color(0xFFFFD60A)
private val CyanBadge = Color(0xFF00B8D4)
private val LockBlue = Color(0xFF2979FF)
private val TextPrimary = Color(0xFFF8FAFC)
private val TextSecondary = Color(0xFF94A3B8)
private val TextMuted = Color(0xFF64748B)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        )
        setContent {
            PaoV2RayTheme {
                PaoV2RayApp()
            }
        }
    }
}

@Composable
fun PaoV2RayTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = NeonGreen,
            secondary = CyanBadge,
            background = BgDeep,
            surface = CardSurface,
            onPrimary = BgDeep,
            onSecondary = BgDeep,
            onBackground = TextPrimary,
            onSurface = TextPrimary
        ),
        content = content
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaoV2RayApp() {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val gson = remember { Gson() }
    val repository = remember { ServerRepository(context) }
    val initialBundle = remember { repository.loadCachedBundle() }

    val tunnelState by VpnRuntimeState.tunnelState.collectAsState()
    val traffic by VpnRuntimeState.traffic.collectAsState()
    val verifiedLatencyMs by VpnRuntimeState.verifiedLatencyMs.collectAsState()
    val isTestingLatency by VpnRuntimeState.isTestingLatency.collectAsState()
    val connectionError by VpnRuntimeState.connectionError.collectAsState()
    val diagnosticError by VpnRuntimeState.diagnosticError.collectAsState()
    var showDiagnosticDialog by remember { mutableStateOf(false) }
    val connectedSinceMs by VpnRuntimeState.connectedSinceMs.collectAsState()
    val activeServerId by VpnRuntimeState.activeServerId.collectAsState()
    val logs by VpnRuntimeState.logs.collectAsState()

    var servers by remember { mutableStateOf(initialBundle.servers) }
    var selectedServer by remember {
        val savedId = repository.getSelectedServerId()
        mutableStateOf<ServerNode?>(
            initialBundle.servers.firstOrNull { it.id == savedId }
                ?: initialBundle.servers.firstOrNull()
        )
    }
    var announcementVersion by remember {
        mutableStateOf(initialBundle.version.ifBlank { ServerRepository.DEFAULT_VERSION })
    }
    var announcementText by remember { mutableStateOf(initialBundle.announcement) }
    var lastSyncedLabel by remember {
        mutableStateOf(
            initialBundle.updatedAt.ifBlank { repository.getLastSyncedLabel() }
        )
    }

    var isUpdatingServers by remember { mutableStateOf(false) }
    var updateStatusMessage by remember { mutableStateOf<String?>(null) }
    var isDisconnecting by remember { mutableStateOf(false) }
    var measuredLatencyMs by remember { mutableStateOf(0) }
    var pingResults by remember { mutableStateOf<Map<String, Int>>(emptyMap()) }
    var isPingingAll by remember { mutableStateOf(false) }

    val restoredCrash = remember { CrashReporter.restorePendingCrashToLog(context) }

    val deviceId = remember { DeviceIdManager.getDeviceId(context) }
    var isAdminMode by remember { mutableStateOf(false) }
    val drawerState = rememberDrawerState(initialValue = DrawerValue.Closed)

    var isServerListExpanded by remember { mutableStateOf(false) }
    var showCustomServerDialog by remember { mutableStateOf(false) }
    var customDialogInitialTab by remember { mutableStateOf(0) } // 0 = Link/File, 1 = Manual Config
    var editingCustomServer by remember { mutableStateOf<ServerNode?>(null) }
    var showSplitTunnelDialog by remember { mutableStateOf(false) }
    var showSettingsDialog by remember { mutableStateOf(false) }
    var showUpdateDialog by remember { mutableStateOf(false) }
    var showAdminUnlockDialog by remember { mutableStateOf(false) }
    var showImportVipDialog by remember { mutableStateOf(false) }
    var showExportVipDialog by remember { mutableStateOf(false) }
    var exportTargetServer by remember { mutableStateOf<ServerNode?>(null) }
    var showDeveloperLogsDialog by remember { mutableStateOf(false) }
    var adminTapCount by remember { mutableStateOf(0) }
    var lastAdminTapMs by remember { mutableStateOf(0L) }

    var bypassLan by remember { mutableStateOf(true) }
    var muxEnabled by remember { mutableStateOf(false) }
    var wakeLockEnabled by remember { mutableStateOf(repository.isWakeLockEnabled()) }
    var autoReconnectEnabled by remember { mutableStateOf(repository.isAutoReconnectEnabled()) }
    var expiredVipDialogServer by remember { mutableStateOf<ServerNode?>(null) }

    var securityReport by remember { mutableStateOf(SecurityGuard.audit(context)) }
    var showSnifferWarningDialog by remember {
        mutableStateOf(securityReport.detectedSniffers.isNotEmpty())
    }

    LaunchedEffect(Unit) {
        val initialAudit = SecurityGuard.audit(context)
        securityReport = initialAudit
        if (initialAudit.isExecutionBlocked) {
            VpnRuntimeState.appendLog("WARN", "Security lockout: \${initialAudit.primaryReason()}")
            if (tunnelState != TunnelState.DISCONNECTED) {
                context.startService(
                    Intent(context, PaoVpnService::class.java).apply {
                        action = PaoVpnService.ACTION_STOP
                    }
                )
            }
            return@LaunchedEffect
        } else if (initialAudit.detectedSniffers.isNotEmpty()) {
            showSnifferWarningDialog = true
            VpnRuntimeState.appendLog(
                "WARN",
                "Sniffer detected on startup: \${initialAudit.detectedSniffers.joinToString { it.packageName }}"
            )
            if (tunnelState != TunnelState.DISCONNECTED) {
                context.startService(
                    Intent(context, PaoVpnService::class.java).apply {
                        action = PaoVpnService.ACTION_STOP
                    }
                )
            }
        }

        // Silently check remote servers.json on launch and auto-update only if remote version changed
        repository.autoSyncIfVersionChanged().onSuccess { syncRes ->
            if (syncRes.updated) {
                val bundle = syncRes.bundle
                servers = bundle.servers
                announcementVersion = bundle.version.ifBlank { ServerRepository.DEFAULT_VERSION }
                announcementText = bundle.announcement
                val syncedStamp = bundle.updatedAt.ifBlank { ServerRepository.formatSyncTimestamp() }
                lastSyncedLabel = syncedStamp
                val currentId = selectedServer?.id
                val nextSelected = bundle.servers.firstOrNull { it.id == currentId }
                    ?: bundle.servers.firstOrNull()
                selectedServer = nextSelected
                repository.setSelectedServerId(nextSelected?.id)
                updateStatusMessage = "Auto-synced $syncedStamp (\${bundle.servers.size} servers)"
                Toast.makeText(context, "New servers updated!", Toast.LENGTH_SHORT).show()
                VpnRuntimeState.appendLog(
                    "OK",
                    "Auto-synced servers (\${bundle.version}): \${bundle.servers.size} node(s)"
                )
            }
        }
    }

    LaunchedEffect(tunnelState) {
        if (tunnelState == TunnelState.DISCONNECTED) {
            isDisconnecting = false
        }
    }

    LaunchedEffect(diagnosticError) {
        if (diagnosticError != null) {
            showDiagnosticDialog = true
        }
    }

    LaunchedEffect(connectionError) {
        val err = connectionError
        if (!err.isNullOrBlank() && diagnosticError == null) {
            Toast.makeText(context, err, Toast.LENGTH_LONG).show()
        }
    }

    LaunchedEffect(selectedServer?.id, tunnelState) {
        val node = selectedServer
        if (node == null) {
            measuredLatencyMs = 0
        } else if (tunnelState == TunnelState.DISCONNECTED) {
            measuredLatencyMs = pingResults[node.id] ?: 0
        }
    }

    val effectiveActiveNodeId =
        if (tunnelState == TunnelState.CONNECTED) {
            activeServerId ?: selectedServer?.id
        } else {
            null
        }

    // Keep the selected server card and list row strictly synced when connected and verified
    LaunchedEffect(verifiedLatencyMs, tunnelState, effectiveActiveNodeId) {
        if (tunnelState == TunnelState.CONNECTED && verifiedLatencyMs > 0 && effectiveActiveNodeId != null) {
            pingResults = pingResults.toMutableMap().apply { put(effectiveActiveNodeId, verifiedLatencyMs) }
            if (selectedServer?.id == effectiveActiveNodeId) {
                measuredLatencyMs = verifiedLatencyMs
            }
        }
    }

    val displayedLatencyMs =
        if (tunnelState == TunnelState.CONNECTED &&
            verifiedLatencyMs > 0 &&
            selectedServer?.id != null &&
            selectedServer?.id == effectiveActiveNodeId
        ) {
            verifiedLatencyMs
        } else {
            selectedServer?.id?.let { pingResults[it] } ?: 0
        }

    LaunchedEffect(restoredCrash) {
        if (restoredCrash && isAdminMode) {
            showDeveloperLogsDialog = true
        }
    }

    fun registerSecretAdminTap() {
        val now = System.currentTimeMillis()
        val next = if (now - lastAdminTapMs <= 1600L) adminTapCount + 1 else 1
        lastAdminTapMs = now
        if (next >= 5) {
            adminTapCount = 0
            if (isAdminMode) {
                Toast.makeText(context, "Admin Mode already unlocked", Toast.LENGTH_SHORT).show()
            } else {
                showAdminUnlockDialog = true
            }
        } else {
            adminTapCount = next
        }
    }

    fun openExternalUrl(url: String) {
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }.onFailure {
            Toast.makeText(context, "No browser app found to open link", Toast.LENGTH_SHORT).show()
        }
    }

    fun startVpnService() {
        val currentAudit = SecurityGuard.audit(context)
        securityReport = currentAudit
        if (currentAudit.isExecutionBlocked) {
            VpnRuntimeState.appendLog("WARN", "Blocked VPN start: \${currentAudit.primaryReason()}")
            return
        }
        if (currentAudit.detectedSniffers.isNotEmpty()) {
            showSnifferWarningDialog = true
            VpnRuntimeState.appendLog(
                "WARN",
                "Blocked VPN start due to sniffer: \${currentAudit.detectedSniffers.joinToString { it.packageName }}"
            )
            return
        }
        val target = selectedServer
        if (target == null) {
            VpnRuntimeState.appendLog("WARN", "No server selected. Import a VIP Config or tap Update Servers.")
            isServerListExpanded = true
            return
        }
        val expiry = target.expiresAt?.trim()?.takeIf { it.isNotBlank() }
        if (expiry != null && ServerRepository.isDateExpired(expiry)) {
            VpnRuntimeState.appendLog("WARN", "VIP Config expired on $expiry — connection blocked")
            expiredVipDialogServer = target
            return
        }
        isDisconnecting = false
        VpnRuntimeState.clearConnectionError()
        try {
            val intent = Intent(context, PaoVpnService::class.java).apply {
                action = PaoVpnService.ACTION_START
                putExtra(PaoVpnService.EXTRA_SERVER_JSON, gson.toJson(target))
                putExtra(PaoVpnService.EXTRA_BYPASS_LAN, bypassLan)
                putExtra(PaoVpnService.EXTRA_MUX_ENABLED, muxEnabled)
                putExtra(PaoVpnService.EXTRA_WAKE_LOCK, wakeLockEnabled)
                putExtra(PaoVpnService.EXTRA_AUTO_RECONNECT, autoReconnectEnabled)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (t: Throwable) {
            VpnRuntimeState.appendLog(
                "WARN",
                "Failed to launch VPN service (\${t.javaClass.simpleName}): \${t.message}"
            )
        }
    }

    fun stopVpnService() {
        isDisconnecting = true
        try {
            val intent = Intent(context, PaoVpnService::class.java).apply {
                action = PaoVpnService.ACTION_STOP
            }
            context.startService(intent)
        } catch (t: Throwable) {
            isDisconnecting = false
            VpnRuntimeState.appendLog(
                "WARN",
                "Failed to stop VPN service (\${t.javaClass.simpleName}): \${t.message}"
            )
        }
    }

    fun retestLatency() {
        val target = selectedServer ?: return
        if (tunnelState == TunnelState.CONNECTED) {
            if (isTestingLatency) return
            try {
                val intent = Intent(context, PaoVpnService::class.java).apply {
                    action = PaoVpnService.ACTION_TEST_LATENCY
                }
                context.startService(intent)
                Toast.makeText(context, "Testing real HTTP 204 delay...", Toast.LENGTH_SHORT).show()
            } catch (t: Throwable) {
                VpnRuntimeState.appendLog("WARN", "Latency test error: \${t.message}")
            }
        } else if (tunnelState == TunnelState.DISCONNECTED) {
            scope.launch {
                VpnRuntimeState.setTestingLatency(true)
                try {
                    val measured = RealLatencyTester.measureRealLatencyMs(context, target)
                    pingResults = pingResults.toMutableMap().apply { put(target.id, measured) }
                    measuredLatencyMs = measured
                    Toast.makeText(
                        context,
                        if (measured > 0) "Real HTTP 204 delay: \${measured}ms" else "Offline — failed real check",
                        Toast.LENGTH_SHORT
                    ).show()
                } finally {
                    VpnRuntimeState.setTestingLatency(false)
                }
            }
        }
    }

    fun pingAllServers() {
        val list = servers
        if (list.isEmpty() || isPingingAll) return
        scope.launch {
            isPingingAll = true
            val liveConnectedId = effectiveActiveNodeId
            val liveConnectedMs = if (tunnelState == TunnelState.CONNECTED) verifiedLatencyMs else 0

            // Preserve the active connected server's live latency while clearing stale values
            val updated = java.util.concurrent.ConcurrentHashMap<String, Int>()
            if (liveConnectedId != null && liveConnectedMs > 0) {
                updated[liveConnectedId] = liveConnectedMs
            }
            pingResults = updated.toMap()
            if (selectedServer?.id != liveConnectedId) {
                measuredLatencyMs = 0
            } else if (liveConnectedMs > 0) {
                measuredLatencyMs = liveConnectedMs
            }

            try {
                val concurrencyGate = kotlinx.coroutines.sync.Semaphore(2)
                coroutineScope {
                    list.map { node ->
                        async {
                            val isActiveNode = liveConnectedId != null && node.id == liveConnectedId
                            val ms = if (isActiveNode) {
                                // Reuse the exact live SOCKS5 HTTP 204 probe powering the bottom LATENCY card
                                RealLatencyTester.measureRealLatencyMs(context, node)
                            } else {
                                concurrencyGate.acquire()
                                try {
                                    RealLatencyTester.measureRealLatencyMs(context, node)
                                } finally {
                                    concurrencyGate.release()
                                }
                            }
                            updated[node.id] = ms
                            val snapshot = updated.toMap()
                            pingResults = snapshot
                            val selId = selectedServer?.id
                            if (selId == node.id) {
                                measuredLatencyMs = ms
                            }
                            node.id to ms
                        }
                    }.awaitAll()
                }
                val finalMap = updated.toMap()
                pingResults = finalMap
                selectedServer?.id?.let { selId ->
                    measuredLatencyMs = if (selId == liveConnectedId && verifiedLatencyMs > 0) {
                        verifiedLatencyMs
                    } else {
                        finalMap[selId] ?: 0
                    }
                }
                val reachable = finalMap.values.count { it > 0 }
                val summary = "Real ping complete: $reachable/\${list.size} online"
                Toast.makeText(context, summary, Toast.LENGTH_SHORT).show()
                VpnRuntimeState.appendLog("INFO", summary)
            } finally {
                isPingingAll = false
            }
        }
    }

    val vpnPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            startVpnService()
        } else {
            VpnRuntimeState.appendLog("WARN", "Android VPN permission denied by user")
        }
    }

    fun performOnlineServerUpdate(silentOnFailure: Boolean = false) {
        val currentAudit = SecurityGuard.audit(context)
        securityReport = currentAudit
        if (currentAudit.isExecutionBlocked) {
            VpnRuntimeState.appendLog("WARN", "Server sync blocked: \${currentAudit.primaryReason()}")
            return
        }
        if (isUpdatingServers) return
        val urlToFetch = ServerRepository.resolveDefaultUpdateUrl()
        scope.launch {
            isUpdatingServers = true
            updateStatusMessage = "Fetching GitHub server list..."
            VpnRuntimeState.appendLog("INFO", "Fetching subscription update...")

            val result = repository.fetchOnlineServers(urlToFetch)
            result.onSuccess { bundle ->
                servers = bundle.servers
                announcementVersion = bundle.version.ifBlank { ServerRepository.DEFAULT_VERSION }
                announcementText = bundle.announcement
                val syncedStamp = bundle.updatedAt.ifBlank { ServerRepository.formatSyncTimestamp() }
                lastSyncedLabel = syncedStamp
                val currentId = selectedServer?.id
                val nextSelected = bundle.servers.firstOrNull { it.id == currentId }
                    ?: bundle.servers.firstOrNull()
                selectedServer = nextSelected
                repository.setSelectedServerId(nextSelected?.id)
                updateStatusMessage = "Synced $syncedStamp (\${bundle.servers.size} servers)"
                Toast.makeText(
                    context,
                    "Updated \${bundle.servers.size} server(s) • Synced $syncedStamp",
                    Toast.LENGTH_SHORT
                ).show()
                VpnRuntimeState.appendLog(
                    "OK",
                    "Subscription synced: \${bundle.servers.size} nodes (\${bundle.version}) at $syncedStamp"
                )
            }.onFailure { err ->
                val reason = err.localizedMessage ?: "Network unavailable"
                updateStatusMessage = "Update failed • $reason"
                Toast.makeText(context, "Update failed: $reason", Toast.LENGTH_SHORT).show()
                if (!silentOnFailure) {
                    VpnRuntimeState.appendLog("WARN", "Subscription update failed: $reason")
                }
            }
            isUpdatingServers = false
        }
    }

    fun toggleVpnConnection() {
        when (tunnelState) {
            TunnelState.DISCONNECTED -> {
                val currentAudit = SecurityGuard.audit(context)
                securityReport = currentAudit
                if (currentAudit.isExecutionBlocked) {
                    VpnRuntimeState.appendLog("WARN", "VPN blocked: \${currentAudit.primaryReason()}")
                    return
                }
                if (currentAudit.detectedSniffers.isNotEmpty()) {
                    showSnifferWarningDialog = true
                    VpnRuntimeState.appendLog(
                        "WARN",
                        "VPN blocked — packet sniffer detected: \${currentAudit.detectedSniffers.joinToString { it.packageName }}"
                    )
                    return
                }
                val target = selectedServer
                if (target == null) {
                    VpnRuntimeState.appendLog("WARN", "Server list is empty. Import a VIP Config or tap Update Servers.")
                    isServerListExpanded = true
                    return
                }
                val expiry = target.expiresAt?.trim()?.takeIf { it.isNotBlank() }
                if (expiry != null && ServerRepository.isDateExpired(expiry)) {
                    VpnRuntimeState.appendLog("WARN", "VIP Config expired on $expiry — connection blocked")
                    expiredVipDialogServer = target
                    return
                }
                val prepareIntent = VpnService.prepare(context)
                if (prepareIntent != null) {
                    vpnPermissionLauncher.launch(prepareIntent)
                } else {
                    startVpnService()
                }
            }
            TunnelState.CONNECTING, TunnelState.VERIFYING, TunnelState.CONNECTED -> {
                stopVpnService()
            }
        }
    }

    if (securityReport.isExecutionBlocked) {
        SecurityExecutionLockoutScreen(
            report = securityReport,
            onExitApp = {
                (context as? Activity)?.finishAffinity()
                exitProcess(0)
            }
        )
        return
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            PaoNavigationDrawerSheet(
                isAdminMode = isAdminMode,
                deviceId = deviceId,
                autoReconnectEnabled = autoReconnectEnabled,
                onAutoReconnectChange = { enabled ->
                    autoReconnectEnabled = enabled
                    repository.setAutoReconnectEnabled(enabled)
                    Toast.makeText(
                        context,
                        if (enabled) "Auto-Reconnect enabled" else "Auto-Reconnect disabled",
                        Toast.LENGTH_SHORT
                    ).show()
                },
                onSecretLogoTap = { registerSecretAdminTap() },
                onSecretVersionTap = { registerSecretAdminTap() },
                onImportVip = {
                    scope.launch { drawerState.close() }
                    showImportVipDialog = true
                },
                onAddCustomServer = {
                    scope.launch { drawerState.close() }
                    editingCustomServer = null
                    customDialogInitialTab = 1
                    showCustomServerDialog = true
                },
                onExportVip = {
                    scope.launch { drawerState.close() }
                    exportTargetServer = selectedServer ?: servers.firstOrNull()
                    showExportVipDialog = true
                },
                onCopyDeviceId = {
                    DeviceIdManager.copyDeviceId(context)
                },
                onDeveloperLogs = {
                    scope.launch { drawerState.close() }
                    showDeveloperLogsDialog = true
                },
                onLockAdminMode = {
                    isAdminMode = false
                    scope.launch { drawerState.close() }
                    Toast.makeText(context, "Admin Mode locked", Toast.LENGTH_SHORT).show()
                },
                onSettings = {
                    scope.launch { drawerState.close() }
                    showSettingsDialog = true
                },
                onSplitTunneling = {
                    scope.launch { drawerState.close() }
                    showSplitTunnelDialog = true
                },
                onCheckUpdates = {
                    scope.launch { drawerState.close() }
                    showUpdateDialog = true
                    performOnlineServerUpdate()
                },
                onOpenTelegram = {
                    scope.launch { drawerState.close() }
                    openExternalUrl("https://t.me/HiInternets")
                },
                onOpenFacebook = {
                    scope.launch { drawerState.close() }
                    openExternalUrl("https://www.facebook.com/HiInternets")
                }
            )
        }
    ) {
        Scaffold(
            containerColor = BgDeep,
            topBar = {
                TopHeaderBar(
                    isAdminMode = isAdminMode,
                    isUpdating = isUpdatingServers,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                    onUpdateServers = { performOnlineServerUpdate() }
                )
            },
            bottomBar = {
                BottomThreeColumnStatsRow(
                    speedUpBps = traffic.speedUpBps,
                    totalUpBytes = traffic.totalUpBytes,
                    speedDownBps = traffic.speedDownBps,
                    totalDownBytes = traffic.totalDownBytes,
                    latencyMs = displayedLatencyMs,
                    isOffline = tunnelState != TunnelState.CONNECTED &&
                        selectedServer?.id?.let { pingResults.containsKey(it) && (pingResults[it] ?: 0) == 0 } == true,
                    isTestingLatency = isTestingLatency,
                    protocolBadge = selectedServer?.protocol?.shortBadge ?: "--",
                    onLatencyClick = { retestLatency() }
                )
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                FallingStarsBackground(
                    modifier = Modifier.fillMaxSize()
                )
                BoxWithConstraints(
                    modifier = Modifier.fillMaxSize()
                ) {
                    val viewportHeight = maxHeight
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState())
                            .heightIn(min = viewportHeight)
                            .padding(horizontal = 16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Spacer(modifier = Modifier.height(6.dp))

                            AnnouncementBar(
                                versionBadge = announcementVersion,
                                text = announcementText,
                                isUpdating = isUpdatingServers
                            )

                            Spacer(modifier = Modifier.height(14.dp))

                            ServerNodeSelectorSection(
                                servers = servers,
                                selectedServer = selectedServer,
                                lastSyncedLabel = lastSyncedLabel,
                                latencyMs = displayedLatencyMs,
                                pingResults = pingResults,
                                activeConnectedId = effectiveActiveNodeId,
                                verifiedLatencyMs = verifiedLatencyMs,
                                isPingingAll = isPingingAll,
                                onPingAll = { pingAllServers() },
                                isAdminMode = isAdminMode,
                                isExpanded = isServerListExpanded,
                                onToggleExpand = { isServerListExpanded = !isServerListExpanded },
                                onAddServer = {
                                    editingCustomServer = null
                                    customDialogInitialTab = 0
                                    showCustomServerDialog = true
                                },
                                onExportServer = { node ->
                                    exportTargetServer = node
                                    showExportVipDialog = true
                                },
                                onEditServer = { node ->
                                    editingCustomServer = node
                                    customDialogInitialTab = 1
                                    showCustomServerDialog = true
                                },
                                onDeleteServer = { node ->
                                    repository.deleteCustomServer(node.id)
                                    val merged = repository.getMergedServers()
                                    servers = merged
                                    if (selectedServer?.id == node.id) {
                                        if (tunnelState != TunnelState.DISCONNECTED) {
                                            stopVpnService()
                                        }
                                        val nextNode = merged.firstOrNull()
                                        selectedServer = nextNode
                                        repository.setSelectedServerId(nextNode?.id)
                                    }
                                    VpnRuntimeState.appendLog("WARN", "Deleted custom server: \${node.name}")
                                },
                                onSelectServer = { node ->
                                    selectedServer = node
                                    repository.setSelectedServerId(node.id)
                                    isServerListExpanded = false
                                    VpnRuntimeState.appendLog(
                                        "INFO",
                                        if (!isAdminMode && node.isProtected) {
                                            "Selected protected VIP node: \${node.name}"
                                        } else {
                                            "Selected node: \${node.name} (\${node.protocol.displayName} :\${node.port})"
                                        }
                                    )
                                    if (tunnelState != TunnelState.DISCONNECTED) {
                                        stopVpnService()
                                    }
                                }
                            )

                            val activeExpiry = selectedServer?.expiresAt?.trim()?.takeIf { it.isNotBlank() }
                            if (activeExpiry != null) {
                                Spacer(modifier = Modifier.height(10.dp))
                                VipExpirationBanner(expiresAt = activeExpiry)
                            }
                        }

                        // Dead-center CONNECT button and status badge between server selector card and bottom stats bar
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            PowerButtonSection(
                                tunnelState = tunnelState,
                                isDisconnecting = isDisconnecting,
                                connectedSinceMs = connectedSinceMs,
                                selectedServerName = selectedServer?.name,
                                onClick = { toggleVpnConnection() }
                            )

                            val errorBanner = connectionError
                            if (!errorBanner.isNullOrBlank() && tunnelState == TunnelState.DISCONNECTED) {
                                Spacer(modifier = Modifier.height(14.dp))
                                Surface(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable {
                                            if (diagnosticError != null) {
                                                showDiagnosticDialog = true
                                            } else {
                                                VpnRuntimeState.clearConnectionError()
                                            }
                                        },
                                    shape = RoundedCornerShape(12.dp),
                                    color = Color(0xFF280D11),
                                    border = BorderStroke(1.dp, DisconnectedRed.copy(alpha = 0.75f))
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.Warning,
                                            contentDescription = null,
                                            tint = DisconnectedRed,
                                            modifier = Modifier.size(18.dp)
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text(
                                            text = errorBanner,
                                            color = Color(0xFFFFB4B4),
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Icon(
                                            imageVector = Icons.Rounded.Close,
                                            contentDescription = "Dismiss",
                                            tint = TextMuted,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }

                        // Zero-height anchor keeps the hero section vertically centered above the bottom stats bar
                        Spacer(modifier = Modifier.height(0.dp))
                    }
                }
            }
        }
    }

    if (showDiagnosticDialog && diagnosticError != null) {
        ZiVpnDiagnosticDialog(
            diagnostic = diagnosticError!!,
            onCopyAll = {
                val diag = diagnosticError!!
                val fullText = buildString {
                    appendLine(diag.title)
                    appendLine("Command: \${diag.command}")
                    appendLine("Status: \${diag.exitStatus}")
                    appendLine()
                    appendLine("=== PROCESS OUTPUT (STDERR / STDOUT) ===")
                    appendLine(diag.processOutput)
                    appendLine()
                    appendLine("=== libhysteria.so -h ===")
                    appendLine(diag.helpOutput)
                }
                clipboard.setText(AnnotatedString(fullText))
                Toast.makeText(context, "Diagnostic log copied", Toast.LENGTH_SHORT).show()
            },
            onDismiss = { showDiagnosticDialog = false }
        )
    }

    if (expiredVipDialogServer != null) {
        VipExpiredDialog(
            serverName = expiredVipDialogServer?.name.orEmpty(),
            expiredDate = expiredVipDialogServer?.expiresAt.orEmpty(),
            onOpenTelegram = {
                expiredVipDialogServer = null
                openExternalUrl("https://t.me/HiInternets")
            },
            onDismiss = { expiredVipDialogServer = null }
        )
    }

    if (showSnifferWarningDialog && securityReport.detectedSniffers.isNotEmpty()) {
        SnifferWarningDialog(
            report = securityReport,
            onRescan = {
                val refreshed = SecurityGuard.audit(context)
                securityReport = refreshed
                if (refreshed.detectedSniffers.isEmpty() && !refreshed.isExecutionBlocked) {
                    showSnifferWarningDialog = false
                    Toast.makeText(context, "Security scan passed", Toast.LENGTH_SHORT).show()
                } else if (refreshed.detectedSniffers.isNotEmpty()) {
                    Toast.makeText(
                        context,
                        "Sniffer still installed: \${refreshed.detectedSniffers.first().label}",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            },
            onExitApp = {
                (context as? Activity)?.finishAffinity()
                exitProcess(0)
            }
        )
    }

    if (showCustomServerDialog && isAdminMode) {
        AddImportServerBottomSheet(
            initialTab = customDialogInitialTab,
            editingNode = editingCustomServer,
            activeNodeForExport = selectedServer,
            onDismiss = {
                showCustomServerDialog = false
                editingCustomServer = null
            },
            onSaveServers = { nodesToSave ->
                if (nodesToSave.size == 1) {
                    repository.saveCustomServer(nodesToSave.first())
                } else {
                    repository.saveCustomServersBatch(nodesToSave)
                }
                val merged = repository.getMergedServers()
                servers = merged
                val newest = nodesToSave.first()
                val activeNode = merged.firstOrNull { it.id == newest.id } ?: newest
                selectedServer = activeNode
                repository.setSelectedServerId(activeNode.id)
                showCustomServerDialog = false
                editingCustomServer = null
                VpnRuntimeState.appendLog(
                    "OK",
                    if (nodesToSave.size == 1) {
                        "Saved custom \${activeNode.protocol.displayName} server: \${activeNode.name}"
                    } else {
                        "Imported \${nodesToSave.size} custom servers • Active: \${activeNode.name}"
                    }
                )
            }
        )
    }

    if (showAdminUnlockDialog) {
        AdminUnlockDialog(
            onDismiss = { showAdminUnlockDialog = false },
            onUnlocked = {
                isAdminMode = true
                showAdminUnlockDialog = false
                Toast.makeText(context, "Admin Mode unlocked", Toast.LENGTH_SHORT).show()
                VpnRuntimeState.appendLog("OK", "Admin Mode unlocked")
            }
        )
    }

    if (showImportVipDialog) {
        ImportVipConfigDialog(
            deviceId = deviceId,
            onCopyDeviceId = { DeviceIdManager.copyDeviceId(context) },
            onDismiss = { showImportVipDialog = false },
            onImported = { importResult ->
                repository.saveCustomServersBatch(importResult.servers)
                val merged = repository.getMergedServers()
                servers = merged
                val firstNode = merged.firstOrNull { it.id == importResult.servers.first().id }
                    ?: importResult.servers.first()
                selectedServer = firstNode
                repository.setSelectedServerId(firstNode.id)
                showImportVipDialog = false
                Toast.makeText(
                    context,
                    "Imported \${importResult.servers.size} VIP server(s)",
                    Toast.LENGTH_SHORT
                ).show()
                VpnRuntimeState.appendLog(
                    "OK",
                    "Imported \${importResult.servers.size} encrypted VIP config(s)"
                )
            }
        )
    }

    if (showExportVipDialog) {
        ExportVipConfigDialog(
            servers = servers,
            targetServer = exportTargetServer ?: selectedServer ?: servers.firstOrNull(),
            onDismiss = { showExportVipDialog = false }
        )
    }

    if (showDeveloperLogsDialog && isAdminMode) {
        DeveloperLogsDialog(
            logs = logs,
            onClear = { VpnRuntimeState.clearLogs() },
            onDismiss = { showDeveloperLogsDialog = false }
        )
    }

    if (showSplitTunnelDialog) {
        SplitTunnelingDialog(onDismiss = { showSplitTunnelDialog = false })
    }

    if (showSettingsDialog) {
        SettingsDialog(
            isAdminMode = isAdminMode,
            announcementText = announcementText,
            isUpdating = isUpdatingServers,
            updateStatusMessage = updateStatusMessage,
            bypassLan = bypassLan,
            muxEnabled = muxEnabled,
            wakeLockEnabled = wakeLockEnabled,
            onAnnouncementSave = { nextAnnouncement ->
                if (nextAnnouncement.isNotBlank()) {
                    announcementText = nextAnnouncement.trim()
                }
            },
            onUpdateNow = { performOnlineServerUpdate() },
            onBypassLanChange = { bypassLan = it },
            onMuxChange = { muxEnabled = it },
            onWakeLockChange = { enabled ->
                wakeLockEnabled = enabled
                repository.setWakeLockEnabled(enabled)
            },
            onDismiss = { showSettingsDialog = false }
        )
    }

    if (showUpdateDialog) {
        OnlineUpdateDialog(
            title = "Online Server Update",
            isUpdating = isUpdatingServers,
            statusMessage = updateStatusMessage,
            nodeCount = servers.size,
            onFetchNow = { performOnlineServerUpdate() },
            onDismiss = { showUpdateDialog = false }
        )
    }
}

@Composable
fun PaoNavigationDrawerSheet(
    isAdminMode: Boolean,
    deviceId: String,
    autoReconnectEnabled: Boolean,
    onAutoReconnectChange: (Boolean) -> Unit,
    onSecretLogoTap: () -> Unit,
    onSecretVersionTap: () -> Unit,
    onImportVip: () -> Unit,
    onAddCustomServer: () -> Unit,
    onExportVip: () -> Unit,
    onCopyDeviceId: () -> Unit,
    onDeveloperLogs: () -> Unit,
    onLockAdminMode: () -> Unit,
    onSettings: () -> Unit,
    onSplitTunneling: () -> Unit,
    onCheckUpdates: () -> Unit,
    onOpenTelegram: () -> Unit,
    onOpenFacebook: () -> Unit
) {
    val accent = if (isAdminMode) AdminGold else NeonGreen

    ModalDrawerSheet(
        drawerContainerColor = DrawerBg,
        drawerContentColor = TextPrimary,
        modifier = Modifier.width(304.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            // Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(accent.copy(alpha = 0.14f))
                        .border(1.2.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
                        .clickable(onClick = onSecretLogoTap),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Shield,
                        contentDescription = "PAO VPN Logo",
                        tint = accent,
                        modifier = Modifier.size(26.dp)
                    )
                }

                Spacer(modifier = Modifier.width(12.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = "PAO VPN",
                            color = TextPrimary,
                            fontSize = 19.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                        if (isAdminMode) {
                            Spacer(modifier = Modifier.width(8.dp))
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(AdminGold.copy(alpha = 0.18f))
                                    .border(1.dp, AdminGold.copy(alpha = 0.7f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 7.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = "ADMIN",
                                    color = AdminGold,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    letterSpacing = 0.7.sp
                                )
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "Virtual private network",
                        color = TextSecondary,
                        fontSize = 12.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            HorizontalDivider(color = BorderSubtle, thickness = 1.dp)

            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                DrawerSectionLabel("VIP CONFIG & TOOLS")

                DrawerActionRow(
                    icon = Icons.Rounded.Download,
                    title = "Import VIP Config",
                    iconTint = accent,
                    onClick = onImportVip
                )

                if (isAdminMode) {
                    DrawerActionRow(
                        icon = Icons.Rounded.Add,
                        title = "Add Custom Server",
                        iconTint = AdminGold,
                        onClick = onAddCustomServer
                    )
                    DrawerActionRow(
                        icon = Icons.Rounded.UploadFile,
                        title = "Export VIP Config",
                        iconTint = AdminGold,
                        onClick = onExportVip
                    )
                }

                DrawerActionRow(
                    icon = Icons.Rounded.Fingerprint,
                    title = "My Device ID",
                    iconTint = accent,
                    badgeText = deviceId,
                    badgeColor = accent,
                    onClick = onCopyDeviceId
                )

                if (isAdminMode) {
                    DrawerActionRow(
                        icon = Icons.Rounded.Terminal,
                        title = "Developer Logs",
                        iconTint = AdminGold,
                        onClick = onDeveloperLogs
                    )
                    DrawerActionRow(
                        icon = Icons.Rounded.LockOpen,
                        title = "Lock Admin Mode",
                        iconTint = AdminGold,
                        onClick = onLockAdminMode
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))
                DrawerSectionLabel("APP & UPDATES")

                DrawerActionRow(
                    icon = Icons.Rounded.Tune,
                    title = "Split Tunneling",
                    iconTint = accent,
                    onClick = onSplitTunneling
                )
                DrawerActionRow(
                    icon = Icons.Rounded.Settings,
                    title = "Settings",
                    iconTint = TextSecondary,
                    onClick = onSettings
                )
                DrawerActionRow(
                    icon = Icons.Rounded.SystemUpdate,
                    title = "Check Updates",
                    iconTint = CyanBadge,
                    onClick = onCheckUpdates
                )
                DrawerToggleRow(
                    icon = Icons.Rounded.Refresh,
                    title = "Auto-Reconnect",
                    iconTint = accent,
                    checked = autoReconnectEnabled,
                    onCheckedChange = onAutoReconnectChange
                )

                Spacer(modifier = Modifier.height(10.dp))
                DrawerSectionLabel("COMMUNITY & SUPPORT")

                DrawerActionRow(
                    icon = Icons.AutoMirrored.Rounded.Send,
                    title = "Join Telegram",
                    iconTint = Color(0xFF29B6F6),
                    badgeText = "@HiInternets",
                    badgeColor = TextSecondary,
                    onClick = onOpenTelegram
                )
                DrawerActionRow(
                    icon = Icons.Rounded.Public,
                    title = "Facebook",
                    iconTint = Color(0xFF448AFF),
                    badgeText = "HiInternets",
                    badgeColor = TextSecondary,
                    onClick = onOpenFacebook
                )
            }

            HorizontalDivider(color = BorderSubtle, thickness = 1.dp)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onSecretVersionTap)
                    .padding(vertical = 10.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Version 1.0",
                    color = if (isAdminMode) AdminGold else TextMuted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace
                )
            }
        }
    }
}

@Composable
private fun DrawerSectionLabel(title: String) {
    Text(
        text = title,
        color = TextMuted,
        fontSize = 10.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = 1.sp,
        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
    )
}

@Composable
private fun DrawerActionRow(
    icon: ImageVector,
    title: String,
    iconTint: Color,
    badgeText: String? = null,
    badgeColor: Color = TextSecondary,
    onClick: () -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(12.dp),
        color = Color.Transparent
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(iconTint.copy(alpha = 0.12f)),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = title,
                    tint = iconTint,
                    modifier = Modifier.size(18.dp)
                )
            }
            Spacer(modifier = Modifier.width(12.dp))
            Text(
                text = title,
                color = TextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!badgeText.isNullOrBlank()) {
                Spacer(modifier = Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(badgeColor.copy(alpha = 0.12f))
                        .border(1.dp, badgeColor.copy(alpha = 0.35f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 7.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = badgeText,
                        color = badgeColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}

@Composable
private fun DrawerToggleRow(
    icon: ImageVector,
    title: String,
    iconTint: Color,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable { onCheckedChange(!checked) },
        shape = RoundedCornerShape(12.dp),
        color = Color.Transparent
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(iconTint.copy(alpha = 0.12f)),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = title,
                    tint = iconTint,
                    modifier = Modifier.size(18.dp)
                )
            }
            Spacer(modifier = Modifier.width(12.dp))
            Text(
                text = title,
                color = TextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Switch(
                checked = checked,
                onCheckedChange = onCheckedChange,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = BgDeep,
                    checkedTrackColor = iconTint,
                    uncheckedThumbColor = TextSecondary,
                    uncheckedTrackColor = BgDeep
                )
            )
        }
    }
}

@Composable
fun TopHeaderBar(
    isAdminMode: Boolean,
    isUpdating: Boolean,
    onOpenDrawer: () -> Unit,
    onUpdateServers: () -> Unit
) {
    val accent = if (isAdminMode) AdminGold else NeonGreen

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(BgDeep)
            .statusBarsPadding()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f)
        ) {
            IconButton(
                onClick = onOpenDrawer,
                modifier = Modifier.size(40.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Menu,
                    contentDescription = "Open Navigation Drawer",
                    tint = if (isAdminMode) AdminGold else TextPrimary,
                    modifier = Modifier.size(24.dp)
                )
            }

            Spacer(modifier = Modifier.width(4.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "PAO READY NET",
                        color = TextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (isAdminMode) {
                        Spacer(modifier = Modifier.width(6.dp))
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(AdminGold.copy(alpha = 0.18f))
                                .border(1.dp, AdminGold.copy(alpha = 0.7f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 6.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = "ADMIN",
                                color = AdminGold,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.ExtraBold,
                                letterSpacing = 0.6.sp
                            )
                        }
                    }
                }
                Spacer(modifier = Modifier.height(1.dp))
                Text(
                    text = "Xray • SSH • SlowDNS • ZiVPN",
                    color = TextSecondary,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        Spacer(modifier = Modifier.width(8.dp))

        Surface(
            modifier = Modifier
                .clip(RoundedCornerShape(50))
                .clickable(enabled = !isUpdating, onClick = onUpdateServers),
            shape = RoundedCornerShape(50),
            color = accent.copy(alpha = 0.14f),
            border = BorderStroke(1.dp, accent.copy(alpha = 0.55f))
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                if (isUpdating) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(13.dp),
                        color = accent,
                        strokeWidth = 2.dp
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "Update Servers",
                        tint = accent,
                        modifier = Modifier.size(14.dp)
                    )
                }
                Text(
                    text = if (isUpdating) "Syncing..." else "Update Servers",
                    color = accent,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1
                )
            }
        }
    }
}

@Composable
fun AnnouncementBar(
    versionBadge: String,
    text: String,
    isUpdating: Boolean
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(50),
        color = CardSurface,
        border = BorderStroke(1.dp, BorderSubtle)
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(NeonGreen)
                        .padding(horizontal = 8.dp, vertical = 2.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = versionBadge.ifBlank { ServerRepository.DEFAULT_VERSION },
                        color = BgDeep,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                }

                Spacer(modifier = Modifier.width(8.dp))

                Icon(
                    imageVector = Icons.Rounded.Campaign,
                    contentDescription = "Announcement",
                    tint = NeonGreen,
                    modifier = Modifier.size(16.dp)
                )

                Spacer(modifier = Modifier.width(8.dp))

                Text(
                    text = text,
                    color = TextPrimary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    modifier = Modifier
                        .weight(1f)
                        .basicMarquee(iterations = Int.MAX_VALUE)
                )
            }
            if (isUpdating) {
                LinearProgressIndicator(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp),
                    color = NeonGreen,
                    trackColor = BorderSubtle
                )
            }
        }
    }
}

@Composable
private fun CountryFlagBadge(
    serverName: String,
    serverHost: String,
    explicitCode: String?,
    sizeDp: Int = 42
) {
    val resolvedCode = ServerRepository.detectCountryCode(serverName, serverHost, explicitCode)
    val flagEmoji = ServerRepository.countryCodeToFlagEmoji(resolvedCode)
    Box(
        modifier = Modifier
            .size(sizeDp.dp)
            .clip(CircleShape)
            .background(CardElevated)
            .border(1.dp, BorderSubtle, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = flagEmoji,
            fontSize = (sizeDp * 0.52f).sp,
            textAlign = TextAlign.Center
        )
    }
}

private fun latencyColor(ms: Int): Color = when {
    ms in 1..149 -> NeonGreen
    ms >= 150 -> ConnectingYellow
    else -> DisconnectedRed
}

private fun formatLatencyStatus(
    nodeId: String,
    pingResults: Map<String, Int>,
    isPingingAll: Boolean,
    activeConnectedId: String? = null,
    verifiedLatencyMs: Int = 0
): Pair<String, Color> {
    if (activeConnectedId != null && nodeId == activeConnectedId && verifiedLatencyMs > 0) {
        return "$verifiedLatencyMs ms" to latencyColor(verifiedLatencyMs)
    }
    if (!pingResults.containsKey(nodeId)) {
        return if (isPingingAll) "..." to CyanBadge else "--" to TextMuted
    }
    val ms = pingResults[nodeId] ?: 0
    return if (ms > 0) {
        "$ms ms" to latencyColor(ms)
    } else {
        "Offline" to DisconnectedRed
    }
}

private fun formatSessionDuration(totalSeconds: Long): String {
    val safe = totalSeconds.coerceAtLeast(0L)
    val hrs = safe / 3600L
    val mins = (safe % 3600L) / 60L
    val secs = safe % 60L
    return String.format(Locale.US, "%02d:%02d:%02d", hrs, mins, secs)
}

@Composable
fun VipExpirationBanner(expiresAt: String) {
    var nowMillis by remember(expiresAt) { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(expiresAt) {
        while (true) {
            nowMillis = System.currentTimeMillis()
            delay(15_000L)
        }
    }
    val status = ServerRepository.formatVipExpirationCountdown(expiresAt, nowMillis) ?: return
    val accentColor = if (status.isExpired) DisconnectedRed else NeonGreen
    val containerColor = if (status.isExpired) Color(0xFF280D11) else Color(0xFF0A2417)
    val bannerShape = RoundedCornerShape(14.dp)

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(
                elevation = 8.dp,
                shape = bannerShape,
                ambientColor = accentColor.copy(alpha = 0.65f),
                spotColor = accentColor.copy(alpha = 0.65f)
            ),
        shape = bannerShape,
        color = containerColor,
        border = BorderStroke(1.25.dp, accentColor.copy(alpha = 0.85f))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            Icon(
                imageVector = Icons.Rounded.Schedule,
                contentDescription = "VIP Expiration",
                tint = accentColor,
                modifier = Modifier.size(16.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = status.text,
                color = accentColor,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

private data class FallingStarSpec(
    val startXFraction: Float,
    val phaseOffset: Float,
    val speedMultiplier: Float,
    val radiusDp: Float,
    val trailLengthDp: Float,
    val maxAlpha: Float,
    val colorType: Int,
    val hasSparkle: Boolean
)

@Composable
fun FallingStarsBackground(modifier: Modifier = Modifier) {
    val stars = remember {
        List(20) { index ->
            val seed = (index * 37 + 13)
            FallingStarSpec(
                startXFraction = 0.08f + ((seed * 19) % 122) / 100f,
                phaseOffset = ((seed * 23) % 100) / 100f,
                speedMultiplier = if (index % 3 == 1) 2f else 1f,
                radiusDp = 1.0f + ((seed * 11) % 12) / 10f,
                trailLengthDp = 12f + ((seed * 17) % 18),
                maxAlpha = 0.14f + ((seed * 7) % 14) / 100f,
                colorType = when (index % 5) {
                    1, 4 -> 1 // Soft cyan
                    3 -> 2 // Soft neon green
                    else -> 0 // Soft white
                },
                hasSparkle = index % 3 == 0
            )
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "FallingStars")
    val phase by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 16000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "FallingStarsPhase"
    )

    Canvas(modifier = modifier) {
        val width = size.width
        val height = size.height
        if (width <= 0f || height <= 0f) return@Canvas

        val travelY = height * 1.18f
        val driftX = width * 0.42f

        for (i in stars.indices) {
            val star = stars[i]
            val progress = (star.phaseOffset + phase * star.speedMultiplier) % 1f

            val fadeIn = (progress * 6f).coerceIn(0f, 1f)
            val fadeOut = ((1f - progress) * 4f).coerceIn(0f, 1f)
            val alpha = star.maxAlpha * fadeIn * fadeOut
            if (alpha <= 0.01f) continue

            val cx = star.startXFraction * width - progress * driftX
            val cy = -height * 0.08f + progress * travelY
            if (cx < -40f || cx > width + 40f || cy < -40f || cy > height + 40f) continue

            val baseColor = when (star.colorType) {
                1 -> CyanBadge
                2 -> NeonGreen
                else -> Color.White
            }

            val radiusPx = star.radiusDp.dp.toPx()
            val trailPx = star.trailLengthDp.dp.toPx()
            val tailEndX = cx + trailPx * 0.34f
            val tailEndY = cy - trailPx * 0.94f

            drawLine(
                color = baseColor.copy(alpha = alpha * 0.42f),
                start = Offset(cx, cy),
                end = Offset(tailEndX, tailEndY),
                strokeWidth = radiusPx * 0.85f,
                cap = StrokeCap.Round
            )

            drawCircle(
                color = baseColor.copy(alpha = alpha * 0.24f),
                radius = radiusPx * 2.7f,
                center = Offset(cx, cy)
            )

            drawCircle(
                color = baseColor.copy(alpha = alpha),
                radius = radiusPx,
                center = Offset(cx, cy)
            )

            if (star.hasSparkle) {
                val cross = star.radiusDp.dp.toPx() * 2.8f
                val stroke = (radiusPx * 0.55f).coerceAtLeast(1f)
                drawLine(
                    color = baseColor.copy(alpha = alpha * 0.55f),
                    start = Offset(cx - cross, cy),
                    end = Offset(cx + cross, cy),
                    strokeWidth = stroke,
                    cap = StrokeCap.Round
                )
                drawLine(
                    color = baseColor.copy(alpha = alpha * 0.55f),
                    start = Offset(cx, cy - cross),
                    end = Offset(cx, cy + cross),
                    strokeWidth = stroke,
                    cap = StrokeCap.Round
                )
            }
        }
    }
}

@Composable
fun ServerNodeSelectorSection(
    servers: List<ServerNode>,
    selectedServer: ServerNode?,
    lastSyncedLabel: String,
    latencyMs: Int,
    pingResults: Map<String, Int>,
    activeConnectedId: String?,
    verifiedLatencyMs: Int,
    isPingingAll: Boolean,
    onPingAll: () -> Unit,
    isAdminMode: Boolean,
    isExpanded: Boolean,
    onToggleExpand: () -> Unit,
    onAddServer: () -> Unit,
    onExportServer: (ServerNode) -> Unit,
    onEditServer: (ServerNode) -> Unit,
    onDeleteServer: (ServerNode) -> Unit,
    onSelectServer: (ServerNode) -> Unit
) {
    var activeFilter by remember { mutableStateOf<VpnProtocol?>(null) }
    val filteredServers = remember(servers, activeFilter) {
        if (activeFilter == null) servers else servers.filter { it.protocol == activeFilter }
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        // Header row: SERVER NODE (count) + Ping All button + Synced <date>
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = "SERVER NODE (\${servers.size})",
                    color = CyanBadge,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 0.8.sp
                )
                Surface(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .clickable(enabled = !isPingingAll && servers.isNotEmpty(), onClick = onPingAll),
                    shape = RoundedCornerShape(50),
                    color = if (isPingingAll) CyanBadge.copy(alpha = 0.16f) else CardSurface,
                    border = BorderStroke(
                        1.dp,
                        if (isPingingAll) CyanBadge.copy(alpha = 0.7f) else BorderSubtle
                    )
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        if (isPingingAll) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(10.dp),
                                color = CyanBadge,
                                strokeWidth = 1.5.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Rounded.Speed,
                                contentDescription = "Ping All",
                                tint = NeonGreen,
                                modifier = Modifier.size(11.dp)
                            )
                        }
                        Text(
                            text = if (isPingingAll) "Pinging..." else "Ping All",
                            color = if (isPingingAll) CyanBadge else TextPrimary,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
            Text(
                text = if (lastSyncedLabel.equals("Not synced", ignoreCase = true)) {
                    "Not synced"
                } else {
                    "Synced $lastSyncedLabel"
                },
                color = TextSecondary,
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Spacer(modifier = Modifier.height(4.dp))

        // Main Selector Card
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .clickable(onClick = onToggleExpand),
            shape = RoundedCornerShape(16.dp),
            color = CardSurface,
            border = BorderStroke(
                width = if (isExpanded) 1.5.dp else 1.dp,
                color = if (isExpanded) NeonGreen.copy(alpha = 0.65f) else BorderSubtle
            )
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (selectedServer != null) {
                    CountryFlagBadge(
                        serverName = selectedServer.name,
                        serverHost = selectedServer.host,
                        explicitCode = selectedServer.countryCode,
                        sizeDp = 42
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(CardElevated)
                            .border(1.dp, BorderSubtle, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Public,
                            contentDescription = "No Server",
                            tint = CyanBadge,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.width(12.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = selectedServer?.name ?: "No Server Selected",
                        color = TextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (selectedServer == null) {
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Tap Update Servers or import VIP Config",
                            color = TextSecondary,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                if (selectedServer != null) {
                    val (selPingLabel, selPingColor) = formatLatencyStatus(
                        nodeId = selectedServer.id,
                        pingResults = pingResults,
                        isPingingAll = isPingingAll,
                        activeConnectedId = activeConnectedId,
                        verifiedLatencyMs = verifiedLatencyMs
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(50))
                            .background(CyanBadge.copy(alpha = 0.12f))
                            .border(1.dp, CyanBadge.copy(alpha = 0.6f), RoundedCornerShape(50))
                            .padding(horizontal = 8.dp, vertical = 3.dp)
                    ) {
                        Text(
                            text = selectedServer.protocol.shortBadge,
                            color = CyanBadge,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.ExtraBold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = selPingLabel,
                        color = selPingColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                    if (isAdminMode || !selectedServer.isProtected) {
                        Spacer(modifier = Modifier.width(6.dp))
                        IconButton(
                            onClick = { onExportServer(selectedServer) },
                            modifier = Modifier.size(28.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Share,
                                contentDescription = "Share Config",
                                tint = Color(0xFF22D3EE),
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(NeonGreen.copy(alpha = 0.12f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = if (isExpanded) {
                            Icons.Rounded.KeyboardArrowUp
                        } else {
                            Icons.Rounded.KeyboardArrowDown
                        },
                        contentDescription = "Expand Server List",
                        tint = NeonGreen,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }

        // Inline Expand/Collapse Dropdown List
        AnimatedVisibility(
            visible = isExpanded,
            enter = expandVertically(),
            exit = shrinkVertically()
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp),
                shape = RoundedCornerShape(16.dp),
                color = CardSurface,
                border = BorderStroke(1.dp, BorderSubtle)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(10.dp)
                ) {
                    // Admin Server Manager Controls (Visible only in Admin Mode)
                    if (isAdminMode) {
                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 8.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable(onClick = onAddServer),
                            shape = RoundedCornerShape(10.dp),
                            color = AdminGold.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, AdminGold.copy(alpha = 0.5f))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Add,
                                    contentDescription = "Add Server",
                                    tint = AdminGold,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = "Add / Import",
                                    color = AdminGold,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1
                                )
                            }
                        }
                    }

                    // Protocol Filters
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        FilterChipButton(
                            label = "All",
                            selected = activeFilter == null,
                            onClick = { activeFilter = null }
                        )
                        VpnProtocol.entries.forEach { protocol ->
                            FilterChipButton(
                                label = protocol.shortBadge,
                                selected = activeFilter == protocol,
                                onClick = { activeFilter = protocol }
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    if (filteredServers.isEmpty()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 18.dp, horizontal = 10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                text = if (servers.isEmpty()) "No Servers Loaded" else "No Matching Servers",
                                color = TextPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = if (servers.isEmpty()) {
                                    if (isAdminMode) {
                                        "Tap Add / Import above or Update Servers at top-right."
                                    } else {
                                        "Tap Update Servers at top-right or Import VIP Config from the menu."
                                    }
                                } else {
                                    "Switch protocol filter to All."
                                },
                                color = TextSecondary,
                                fontSize = 11.sp,
                                textAlign = TextAlign.Center
                            )
                        }
                    } else {
                        LazyColumn(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 250.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            items(filteredServers, key = { it.id }) { node ->
                                val isSelected = selectedServer != null && node.id == selectedServer.id
                                Surface(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable { onSelectServer(node) },
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (isSelected) CardElevated else BgDeep,
                                    border = BorderStroke(
                                        width = if (isSelected) 1.5.dp else 1.dp,
                                        color = if (isSelected) NeonGreen else BorderSubtle
                                    )
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 10.dp, vertical = 9.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        CountryFlagBadge(
                                            serverName = node.name,
                                            serverHost = node.host,
                                            explicitCode = node.countryCode,
                                            sizeDp = 36
                                        )

                                        Spacer(modifier = Modifier.width(10.dp))

                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = node.name,
                                                color = TextPrimary,
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }

                                        Spacer(modifier = Modifier.width(6.dp))

                                        val (nodePingText, nodePingColor) = formatLatencyStatus(
                                            nodeId = node.id,
                                            pingResults = pingResults,
                                            isPingingAll = isPingingAll,
                                            activeConnectedId = activeConnectedId,
                                            verifiedLatencyMs = verifiedLatencyMs
                                        )

                                        Column(horizontalAlignment = Alignment.End) {
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Box(
                                                    modifier = Modifier
                                                        .clip(RoundedCornerShape(50))
                                                        .background(CyanBadge.copy(alpha = 0.12f))
                                                        .border(1.dp, CyanBadge.copy(alpha = 0.6f), RoundedCornerShape(50))
                                                        .padding(horizontal = 7.dp, vertical = 2.dp)
                                                ) {
                                                    Text(
                                                        text = node.protocol.shortBadge,
                                                        color = CyanBadge,
                                                        fontSize = 9.sp,
                                                        fontWeight = FontWeight.ExtraBold,
                                                        fontFamily = FontFamily.Monospace
                                                    )
                                                }
                                                Spacer(modifier = Modifier.width(5.dp))
                                                Text(
                                                    text = nodePingText,
                                                    color = nodePingColor,
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    fontFamily = FontFamily.Monospace
                                                )
                                            }

                                            if (isAdminMode) {
                                                Spacer(modifier = Modifier.height(4.dp))
                                                Row(verticalAlignment = Alignment.CenterVertically) {
                                                    IconButton(
                                                        onClick = { onExportServer(node) },
                                                        modifier = Modifier.size(24.dp)
                                                    ) {
                                                        Icon(
                                                            imageVector = Icons.Default.Share,
                                                            contentDescription = "Export VIP Config",
                                                            tint = Color(0xFF22D3EE),
                                                            modifier = Modifier.size(13.dp)
                                                        )
                                                    }
                                                    IconButton(
                                                        onClick = { onEditServer(node) },
                                                        modifier = Modifier.size(24.dp)
                                                    ) {
                                                        Icon(
                                                            imageVector = Icons.Rounded.Edit,
                                                            contentDescription = "Edit Server",
                                                            tint = CyanBadge,
                                                            modifier = Modifier.size(14.dp)
                                                        )
                                                    }
                                                    if (node.isCustom) {
                                                        IconButton(
                                                            onClick = { onDeleteServer(node) },
                                                            modifier = Modifier.size(24.dp)
                                                        ) {
                                                            Icon(
                                                                imageVector = Icons.Rounded.DeleteOutline,
                                                                contentDescription = "Delete Server",
                                                                tint = DisconnectedRed,
                                                                modifier = Modifier.size(14.dp)
                                                            )
                                                        }
                                                    }
                                                }
                                            } else if (!node.isProtected || isSelected) {
                                                Spacer(modifier = Modifier.height(4.dp))
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                                ) {
                                                    if (!node.isProtected) {
                                                        IconButton(
                                                            onClick = { onExportServer(node) },
                                                            modifier = Modifier.size(24.dp)
                                                        ) {
                                                            Icon(
                                                                imageVector = Icons.Default.Share,
                                                                contentDescription = "Share Config",
                                                                tint = Color(0xFF22D3EE),
                                                                modifier = Modifier.size(13.dp)
                                                            )
                                                        }
                                                    }
                                                    if (isSelected) {
                                                        Icon(
                                                            imageVector = Icons.Rounded.CheckCircle,
                                                            contentDescription = "Selected",
                                                            tint = NeonGreen,
                                                            modifier = Modifier.size(14.dp)
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PowerButtonSection(
    tunnelState: TunnelState,
    isDisconnecting: Boolean,
    connectedSinceMs: Long = 0L,
    selectedServerName: String?,
    onClick: () -> Unit
) {
    val isSpinning = tunnelState == TunnelState.CONNECTING ||
        tunnelState == TunnelState.VERIFYING ||
        isDisconnecting
    val isConnected = tunnelState == TunnelState.CONNECTED && !isDisconnecting

    var elapsedSeconds by remember { mutableStateOf(0L) }
    LaunchedEffect(tunnelState, connectedSinceMs) {
        if (tunnelState == TunnelState.CONNECTED) {
            val anchorMs = if (connectedSinceMs > 0L) connectedSinceMs else System.currentTimeMillis()
            while (true) {
                elapsedSeconds = ((System.currentTimeMillis() - anchorMs) / 1000L).coerceAtLeast(0L)
                delay(1000L)
            }
        } else {
            elapsedSeconds = 0L
        }
    }

    val accentColor by animateColorAsState(
        targetValue = when {
            isDisconnecting -> ConnectingYellow
            tunnelState == TunnelState.CONNECTED -> NeonGreen
            tunnelState == TunnelState.VERIFYING -> CyanBadge
            tunnelState == TunnelState.CONNECTING -> ConnectingYellow
            else -> DisconnectedRed
        },
        animationSpec = tween(350),
        label = "PowerAccent"
    )

    val infiniteTransition = rememberInfiniteTransition(label = "RingPulse")
    val pulseScale by infiniteTransition.animateFloat(
        initialValue = 1.0f,
        targetValue = when {
            isSpinning -> 1.08f
            isConnected -> 1.11f
            else -> 1.03f
        },
        animationSpec = infiniteRepeatable(
            animation = tween(if (isConnected) 1800 else 1400, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "PulseScale"
    )
    val glowWaveScale by infiniteTransition.animateFloat(
        initialValue = 0.86f,
        targetValue = 1.18f,
        animationSpec = infiniteRepeatable(
            animation = tween(2200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "GlowWaveScale"
    )
    val glowWaveAlpha by infiniteTransition.animateFloat(
        initialValue = 0.42f,
        targetValue = 0f,
        animationSpec = infiniteRepeatable(
            animation = tween(2200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "GlowWaveAlpha"
    )
    val sweepRotation by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(animation = tween(1500)),
        label = "ConnectingSpin"
    )

    val buttonScale by animateFloatAsState(
        targetValue = if (isConnected) 1.03f else 1f,
        label = "ButtonScale"
    )

    val innerLabel = when {
        isDisconnecting -> "DISCONNECTING"
        tunnelState == TunnelState.CONNECTED -> "CONNECTED"
        tunnelState == TunnelState.VERIFYING -> "VERIFYING"
        tunnelState == TunnelState.CONNECTING -> "CONNECTING"
        else -> "CONNECT"
    }

    val statusPillText = when {
        isDisconnecting -> "• Disconnecting"
        tunnelState == TunnelState.CONNECTED -> "• Connected"
        tunnelState == TunnelState.VERIFYING -> "• Verifying..."
        tunnelState == TunnelState.CONNECTING -> "• Connecting..."
        else -> "• Not Connected"
    }

    val captionText = when {
        isDisconnecting -> "Closing tunnel • \${selectedServerName ?: "Active Server"}"
        tunnelState == TunnelState.CONNECTED -> "Connected • \${selectedServerName ?: "Active Server"}"
        tunnelState == TunnelState.VERIFYING -> "Checking HTTP 204 • \${selectedServerName ?: "Active Server"}"
        tunnelState == TunnelState.CONNECTING -> "Connecting • \${selectedServerName ?: "Active Server"}"
        else -> "Ready • \${selectedServerName ?: "Select a Server"}"
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Box(
            modifier = Modifier.size(182.dp),
            contentAlignment = Alignment.Center
        ) {
            if (isConnected) {
                Canvas(
                    modifier = Modifier
                        .size(164.dp)
                        .scale(glowWaveScale)
                ) {
                    drawCircle(
                        color = NeonGreen.copy(alpha = glowWaveAlpha),
                        style = Stroke(width = 2.5.dp.toPx())
                    )
                }
            }

            Canvas(
                modifier = Modifier
                    .size(172.dp)
                    .scale(pulseScale)
            ) {
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            accentColor.copy(alpha = if (isConnected) 0.36f else 0.24f),
                            accentColor.copy(alpha = if (isConnected) 0.13f else 0.07f),
                            Color.Transparent
                        ),
                        center = Offset(size.width / 2f, size.height / 2f),
                        radius = size.minDimension / 2f
                    )
                )
            }

            Canvas(
                modifier = Modifier
                    .size(146.dp)
                    .rotate(if (isSpinning) sweepRotation else 0f)
            ) {
                drawCircle(
                    color = accentColor.copy(alpha = 0.25f),
                    style = Stroke(width = 5.dp.toPx())
                )
                if (isSpinning) {
                    drawArc(
                        color = accentColor,
                        startAngle = -90f,
                        sweepAngle = 110f,
                        useCenter = false,
                        style = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round)
                    )
                } else {
                    drawCircle(
                        color = accentColor,
                        style = Stroke(width = 3.5.dp.toPx())
                    )
                }
            }

            Surface(
                modifier = Modifier
                    .size(122.dp)
                    .scale(buttonScale)
                    .clip(CircleShape)
                    .clickable(onClick = onClick),
                shape = CircleShape,
                color = CardSurface,
                border = BorderStroke(1.5.dp, accentColor.copy(alpha = 0.55f))
            ) {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.PowerSettingsNew,
                        contentDescription = "Power Toggle",
                        tint = accentColor,
                        modifier = Modifier.size(38.dp)
                    )
                    Spacer(modifier = Modifier.height(5.dp))
                    Text(
                        text = innerLabel,
                        color = TextPrimary,
                        fontSize = if (innerLabel.length > 10) 9.5.sp else 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 0.9.sp
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(50))
                    .background(accentColor.copy(alpha = 0.14f))
                    .border(1.dp, accentColor.copy(alpha = 0.45f), RoundedCornerShape(50))
                    .padding(horizontal = 14.dp, vertical = 4.dp)
            ) {
                Text(
                    text = statusPillText,
                    color = accentColor,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold
                )
            }
            if (isConnected) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(CardSurface)
                        .border(1.dp, NeonGreen.copy(alpha = 0.35f), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text(
                        text = formatSessionDuration(elapsedSeconds),
                        color = TextPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(5.dp))

        Text(
            text = captionText,
            color = TextSecondary,
            fontSize = 11.5.sp,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun BottomThreeColumnStatsRow(
    speedUpBps: Long,
    totalUpBytes: Long,
    speedDownBps: Long,
    totalDownBytes: Long,
    latencyMs: Int,
    isOffline: Boolean = false,
    isTestingLatency: Boolean = false,
    protocolBadge: String,
    onLatencyClick: () -> Unit = {}
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding(),
        color = CardSurface,
        border = BorderStroke(1.dp, BorderSubtle)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            StatColumnItem(
                accentTint = CyanBadge,
                label = "↑ UPLOAD",
                primaryValue = "\${formatByteCount(speedUpBps)}/s",
                secondaryValue = "Total \${formatByteCount(totalUpBytes)}",
                modifier = Modifier.weight(1f)
            )
            Box(
                modifier = Modifier
                    .width(1.dp)
                    .height(38.dp)
                    .background(BorderSubtle)
            )
            StatColumnItem(
                accentTint = NeonGreen,
                label = "↓ DOWNLOAD",
                primaryValue = "\${formatByteCount(speedDownBps)}/s",
                secondaryValue = "Total \${formatByteCount(totalDownBytes)}",
                modifier = Modifier.weight(1f)
            )
            Box(
                modifier = Modifier
                    .width(1.dp)
                    .height(38.dp)
                    .background(BorderSubtle)
            )
            StatColumnItem(
                accentTint = when {
                    isTestingLatency -> CyanBadge
                    isOffline -> DisconnectedRed
                    latencyMs > 0 -> latencyColor(latencyMs)
                    else -> TextMuted
                },
                label = if (isTestingLatency) "TESTING..." else "LATENCY",
                primaryValue = when {
                    isTestingLatency -> "..."
                    isOffline -> "Offline"
                    latencyMs > 0 -> "$latencyMs ms"
                    else -> "--"
                },
                secondaryValue = if (isTestingLatency) "HTTP 204" else protocolBadge,
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(onClick = onLatencyClick)
            )
        }
    }
}

@Composable
private fun StatColumnItem(
    accentTint: Color,
    label: String,
    primaryValue: String,
    secondaryValue: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier.padding(horizontal = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = label,
            color = TextMuted,
            fontSize = 9.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.7.sp
        )
        Spacer(modifier = Modifier.height(3.dp))
        Text(
            text = primaryValue,
            color = TextPrimary,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            maxLines = 1
        )
        Spacer(modifier = Modifier.height(1.dp))
        Text(
            text = secondaryValue,
            color = accentTint,
            fontSize = 10.sp,
            fontFamily = FontFamily.Monospace,
            maxLines = 1
        )
    }
}

@Composable
private fun FilterChipButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(50),
        color = if (selected) NeonGreen else CardSurface,
        border = BorderStroke(1.dp, if (selected) NeonGreen else BorderSubtle)
    ) {
        Text(
            text = label,
            color = if (selected) BgDeep else TextSecondary,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
fun OnlineUpdateDialog(
    title: String = "Online Server Update",
    isUpdating: Boolean,
    statusMessage: String?,
    nodeCount: Int,
    onFetchNow: () -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = { Text(title, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Syncs all servers from the official PAO READY NET GitHub feed while preserving your custom imported configs.",
                    fontSize = 12.sp
                )
                if (isUpdating) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            color = NeonGreen,
                            strokeWidth = 2.dp
                        )
                        Text("Downloading & parsing server list...", color = NeonGreen, fontSize = 12.sp)
                    }
                } else {
                    Text(
                        text = statusMessage ?: "Total available nodes: $nodeCount",
                        color = CyanBadge,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onFetchNow,
                enabled = !isUpdating,
                colors = ButtonDefaults.buttonColors(containerColor = NeonGreen, contentColor = BgDeep)
            ) {
                Text("Update Now", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary)
            }
        }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddImportServerBottomSheet(
    initialTab: Int = 0,
    editingNode: ServerNode? = null,
    activeNodeForExport: ServerNode? = null,
    onDismiss: () -> Unit,
    onSaveServers: (List<ServerNode>) -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var activeTab by remember(editingNode, initialTab) {
        mutableStateOf(if (editingNode != null) 1 else initialTab.coerceIn(0, 1))
    }

    var formError by remember { mutableStateOf<String?>(null) }
    var statusNotice by remember { mutableStateOf<String?>(null) }

    // Tab 0: Link / File state
    var linkInput by remember(editingNode) { mutableStateOf("") }

    // Tab 1: Manual VLESS / VMess / Shadowsocks Config state
    var selectedProtocol by remember(editingNode) {
        mutableStateOf(editingNode?.protocol ?: VpnProtocol.VLESS)
    }
    var serverName by remember(editingNode) { mutableStateOf(editingNode?.name ?: "") }
    var serverHost by remember(editingNode) { mutableStateOf(editingNode?.host ?: "") }
    var serverPortText by remember(editingNode) {
        mutableStateOf(editingNode?.port?.toString() ?: "443")
    }
    var uuidInput by remember(editingNode) { mutableStateOf(editingNode?.uuid ?: "") }
    var ssCipher by remember(editingNode) {
        val rawPass = editingNode?.password.orEmpty()
        val inferred = editingNode?.cipher?.takeIf { it.isNotBlank() }
            ?: if (rawPass.contains(":")) rawPass.substringBefore(":").trim() else "aes-256-gcm"
        mutableStateOf(inferred.ifBlank { "aes-256-gcm" })
    }
    var ssPassword by remember(editingNode) {
        val rawPass = editingNode?.password.orEmpty()
        val cipherPrefix = editingNode?.cipher?.takeIf { it.isNotBlank() }
        val secret = when {
            cipherPrefix != null && rawPass.startsWith("$cipherPrefix:") ->
                rawPass.removePrefix("$cipherPrefix:")
            rawPass.contains(":") -> rawPass.substringAfter(":")
            else -> rawPass
        }
        mutableStateOf(secret)
    }
    var showSsPassword by remember { mutableStateOf(false) }

    var transport by remember(editingNode) {
        mutableStateOf(editingNode?.transport ?: "ws")
    }
    var security by remember(editingNode) {
        mutableStateOf(editingNode?.security ?: "none")
    }
    var sniHost by remember(editingNode) {
        mutableStateOf(editingNode?.sni ?: editingNode?.wsHost ?: "")
    }
    var pathInput by remember(editingNode) { mutableStateOf(editingNode?.path ?: "/") }
    var publicKey by remember(editingNode) { mutableStateOf(editingNode?.publicKey ?: "") }
    var shortId by remember(editingNode) { mutableStateOf(editingNode?.shortId ?: "") }
    var alterIdText by remember(editingNode) {
        mutableStateOf((editingNode?.alterId ?: 0).toString())
    }
    var vmessSecurity by remember(editingNode) {
        mutableStateOf(editingNode?.vmessSecurity ?: "auto")
    }

    // SSH WS + HTTP Proxy + Custom Payload state
    var sshUsername by remember(editingNode) {
        mutableStateOf(editingNode?.username ?: "")
    }
    var sshPassword by remember(editingNode) {
        val initialPass = if (
            editingNode?.protocol == VpnProtocol.SSH ||
            editingNode?.protocol == VpnProtocol.SLOWDNS ||
            editingNode?.protocol == VpnProtocol.ZIVPN
        ) {
            editingNode.password.orEmpty()
        } else {
            ""
        }
        mutableStateOf(initialPass)
    }
    var showSshPassword by remember { mutableStateOf(false) }
    var sshProxyHost by remember(editingNode) {
        mutableStateOf(editingNode?.proxyHost ?: "")
    }
    var sshProxyPortText by remember(editingNode) {
        mutableStateOf(editingNode?.proxyPort?.toString() ?: "")
    }
    var sshUseTls by remember(editingNode) {
        mutableStateOf(editingNode?.protocol == VpnProtocol.SSH && editingNode.security == "tls")
    }
    var sshPayloadField by remember(editingNode) {
        val initialPayload = if (editingNode != null) {
            editingNode.payload.orEmpty()
        } else {
            "GET / HTTP/1.1[crlf]Host: [host][crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf][crlf]"
        }
        mutableStateOf(TextFieldValue(initialPayload, TextRange(initialPayload.length)))
    }

    // SlowDNS (DNSTT) state
    var slowDnsResolver by remember(editingNode) {
        mutableStateOf(editingNode?.dnsResolver ?: "1.1.1.1:53")
    }
    var slowDnsMode by remember(editingNode) {
        mutableStateOf(editingNode?.dnsMode ?: "udp")
    }
    var slowDnsNameserver by remember(editingNode) {
        mutableStateOf(
            editingNode?.nameserver
                ?: editingNode?.takeIf { it.protocol == VpnProtocol.SLOWDNS }?.host
                ?: ""
        )
    }
    var detectedSimDnsList by remember {
        mutableStateOf<List<String>>(emptyList())
    }

    // ZiVPN UDP (Hysteria) state
    var zivpnPortSpec by remember(editingNode) {
        mutableStateOf(
            if (editingNode?.protocol == VpnProtocol.ZIVPN) {
                editingNode.portRange?.takeIf { it.isNotBlank() } ?: ZiVpnTunnelManager.DEFAULT_PORT_RANGE
            } else {
                ZiVpnTunnelManager.DEFAULT_PORT_RANGE
            }
        )
    }
    var zivpnObfs by remember(editingNode) {
        mutableStateOf(
            if (editingNode?.protocol == VpnProtocol.ZIVPN) {
                editingNode.obfs?.trim()?.takeIf { it.isNotBlank() } ?: ZiVpnTunnelManager.DEFAULT_OBFS
            } else {
                ZiVpnTunnelManager.DEFAULT_OBFS
            }
        )
    }

    val openConfigFileLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            try {
                val content = context.contentResolver.openInputStream(uri)?.use { stream ->
                    stream.bufferedReader(Charsets.UTF_8).readText()
                }.orEmpty()
                val imported = ServerRepository.importConfigText(
                    content,
                    currentDeviceId = DeviceIdManager.getDeviceId(context)
                )
                imported.onSuccess { list ->
                    onSaveServers(list)
                }.onFailure { err ->
                    formError = err.localizedMessage ?: "Failed to parse selected config file"
                }
            } catch (e: Exception) {
                formError = "File read error: \${e.localizedMessage ?: "Permission denied"}"
            }
        }
    }

    val exportPaoFileLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/octet-stream")
    ) { uri ->
        if (uri != null) {
            val targetNode = editingNode ?: activeNodeForExport
            if (targetNode == null) {
                formError = "No active server selected to export"
                return@rememberLauncherForActivityResult
            }
            try {
                val locked = ServerRepository.exportLockedConfig(targetNode)
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(locked.toByteArray(Charsets.UTF_8))
                }
                statusNotice = "Exported locked config (.pao) for \${targetNode.name}"
                formError = null
            } catch (e: Exception) {
                formError = "Export failed: \${e.localizedMessage ?: "Cannot write file"}"
            }
        }
    }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = NeonGreen,
        unfocusedBorderColor = BorderSubtle,
        focusedTextColor = TextPrimary,
        unfocusedTextColor = TextPrimary,
        focusedContainerColor = CardSurface,
        unfocusedContainerColor = CardSurface
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = BgDeep,
        contentColor = TextPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            // Header
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (editingNode != null) "Edit Server Configuration" else "Add / Import Server",
                        color = TextPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "VLESS • VMess • Shadowsocks • SSH WS • SlowDNS • ZiVPN UDP • .pao/.vip",
                        color = TextSecondary,
                        fontSize = 11.sp
                    )
                }
                IconButton(onClick = onDismiss) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "Close",
                        tint = TextSecondary
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // 2-Tab Switcher
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = CardSurface,
                border = BorderStroke(1.dp, BorderSubtle),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    listOf(
                        "Link / File",
                        "Manual Config"
                    ).forEachIndexed { idx, label ->
                        val selected = activeTab == idx
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (selected) NeonGreen else Color.Transparent)
                                .clickable {
                                    activeTab = idx
                                    formError = null
                                    statusNotice = null
                                }
                                .padding(vertical = 9.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = label,
                                color = if (selected) BgDeep else TextSecondary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 470.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                when (activeTab) {
                    // ============================================================
                    // TAB 1: LINK / FILE
                    // ============================================================
                    0 -> {
                        Text(
                            text = "Paste vless://, vmess://, ss://, ssh://, slowdns://, or encrypted paolock:// links (multiple lines supported).",
                            color = TextSecondary,
                            fontSize = 12.sp
                        )
                        OutlinedTextField(
                            value = linkInput,
                            onValueChange = {
                                linkInput = it
                                formError = null
                            },
                            placeholder = {
                                Text(
                                    "vless://uuid@host:80?type=ws&security=none&host=cdn.host#VLESS-80\\nssh://user:pass@host:80?proxy=cdn.host:80#SSH-WS\\nslowdns://ns.example.com?dns=1.1.1.1:53&mode=udp&pubkey=KEY#SlowDNS\\nzivpn://pass@vps.ip:5667?obfs=zivpn#ZiVPN-UDP",
                                    color = TextMuted,
                                    fontSize = 11.sp
                                )
                            },
                            colors = fieldColors,
                            minLines = 4,
                            maxLines = 6,
                            modifier = Modifier.fillMaxWidth()
                        )

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = {
                                    val clip = clipboard.getText()?.text?.trim().orEmpty()
                                    if (clip.isBlank()) {
                                        formError = "Clipboard is empty"
                                    } else {
                                        linkInput = clip
                                        formError = null
                                    }
                                },
                                border = BorderStroke(1.dp, BorderSubtle),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.ContentPaste,
                                    contentDescription = null,
                                    tint = CyanBadge,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Paste", color = TextPrimary, fontSize = 12.sp)
                            }

                            Button(
                                onClick = {
                                    val imported = ServerRepository.importConfigText(
                                        linkInput,
                                        currentDeviceId = DeviceIdManager.getDeviceId(context)
                                    )
                                    imported.onSuccess { list ->
                                        onSaveServers(list)
                                    }.onFailure { err ->
                                        formError = err.localizedMessage ?: "Invalid config link"
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = NeonGreen, contentColor = BgDeep),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1.4f)
                            ) {
                                Text("Import & Save", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }

                        OutlinedButton(
                            onClick = {
                                formError = null
                                openConfigFileLauncher.launch(arrayOf("*/*"))
                            },
                            border = BorderStroke(1.dp, CyanBadge.copy(alpha = 0.6f)),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth().height(46.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.FolderOpen,
                                contentDescription = null,
                                tint = CyanBadge,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Import Config File (.pao / .vip / .txt)",
                                color = CyanBadge,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }

                        val exportNode = editingNode ?: activeNodeForExport
                        if (exportNode != null) {
                            HorizontalDivider(color = BorderSubtle, thickness = 1.dp)

                            Text(
                                text = "Lock / Export Active Node (\${exportNode.name})",
                                color = TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        val locked = ServerRepository.exportLockedConfig(exportNode)
                                        clipboard.setText(AnnotatedString(locked))
                                        statusNotice = "Copied encrypted paolock:// link to clipboard"
                                        formError = null
                                    },
                                    border = BorderStroke(1.dp, LockBlue.copy(alpha = 0.6f)),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Lock,
                                        contentDescription = null,
                                        tint = LockBlue,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Copy paolock://", color = TextPrimary, fontSize = 11.sp)
                                }

                                OutlinedButton(
                                    onClick = {
                                        val cleanFileName = exportNode.name
                                            .lowercase(Locale.US)
                                            .replace(Regex("[^a-z0-9]+"), "_")
                                            .trim('_')
                                            .ifBlank { "pao_config" }
                                        exportPaoFileLauncher.launch("$cleanFileName.pao")
                                    },
                                    border = BorderStroke(1.dp, BorderSubtle),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Save,
                                        contentDescription = null,
                                        tint = NeonGreen,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Export .pao", color = TextPrimary, fontSize = 11.sp)
                                }
                            }
                        }
                    }

                    // ============================================================
                    // TAB 2: MANUAL XRAY CONFIG (VLESS, VMess, Shadowsocks)
                    // ============================================================
                    1 -> {
                        Text(
                            text = "Protocol",
                            color = TextSecondary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            VpnProtocol.entries.forEach { proto ->
                                FilterChipButton(
                                    label = proto.filterLabel,
                                    selected = selectedProtocol == proto,
                                    onClick = {
                                        selectedProtocol = proto
                                        formError = null
                                        if (proto == VpnProtocol.VMESS && security == "reality") {
                                            security = "none"
                                        }
                                    }
                                )
                            }
                        }

                        OutlinedTextField(
                            value = serverName,
                            onValueChange = { serverName = it },
                            label = { Text("Server Name (Optional)", color = TextSecondary, fontSize = 11.sp) },
                            placeholder = { Text("SG \${selectedProtocol.displayName}", color = TextMuted, fontSize = 11.sp) },
                            colors = fieldColors,
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )

                        if (selectedProtocol != VpnProtocol.SLOWDNS && selectedProtocol != VpnProtocol.ZIVPN) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = serverHost,
                                    onValueChange = { serverHost = it },
                                    label = {
                                        Text(
                                            text = if (selectedProtocol == VpnProtocol.SSH) "SSH Host / IP" else "Host / IP",
                                            color = TextSecondary,
                                            fontSize = 11.sp
                                        )
                                    },
                                    placeholder = { Text("cdn.example.com", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.7f)
                                )
                                OutlinedTextField(
                                    value = serverPortText,
                                    onValueChange = { serverPortText = it.filter { ch -> ch.isDigit() }.take(5) },
                                    label = {
                                        Text(
                                            text = if (selectedProtocol == VpnProtocol.SSH) "SSH Port" else "Port (1-65535)",
                                            color = TextSecondary,
                                            fontSize = 11.sp
                                        )
                                    },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = if (selectedProtocol == VpnProtocol.SSH) "Quick SSH Port" else "Quick Port",
                                    color = TextSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    val quickPorts = if (selectedProtocol == VpnProtocol.SSH) {
                                        listOf("22", "80", "443", "8080", "8880", "2052", "2086")
                                    } else {
                                        listOf("80", "443", "2052", "2086", "8080", "8443", "8880")
                                    }
                                    quickPorts.forEach { qp ->
                                        FilterChipButton(
                                            label = qp,
                                            selected = serverPortText == qp,
                                            onClick = { serverPortText = qp }
                                        )
                                    }
                                }
                            }
                        }

                        if (selectedProtocol == VpnProtocol.ZIVPN) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = serverHost,
                                    onValueChange = { serverHost = it },
                                    label = { Text("Server IP / Host", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("vps.example.com or 1.2.3.4", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.5f)
                                )
                                OutlinedTextField(
                                    value = zivpnPortSpec,
                                    onValueChange = { zivpnPortSpec = it.filter { ch -> ch.isDigit() || ch == '-' }.take(11) },
                                    label = { Text("Port / Range", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("5667 or 6000-19999", color = TextMuted, fontSize = 10.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Quick ZiVPN Port",
                                    color = TextSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    listOf("5667", "6000-19999", "36712").forEach { qp ->
                                        FilterChipButton(
                                            label = qp,
                                            selected = zivpnPortSpec == qp,
                                            onClick = { zivpnPortSpec = qp }
                                        )
                                    }
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sshPassword,
                                    onValueChange = { sshPassword = it },
                                    label = { Text("Password (auth_str)", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("ZiVPN password", color = TextMuted, fontSize = 11.sp) },
                                    visualTransformation = if (showSshPassword) {
                                        VisualTransformation.None
                                    } else {
                                        PasswordVisualTransformation()
                                    },
                                    trailingIcon = {
                                        IconButton(onClick = { showSshPassword = !showSshPassword }) {
                                            Icon(
                                                imageVector = if (showSshPassword) {
                                                    Icons.Rounded.VisibilityOff
                                                } else {
                                                    Icons.Rounded.Visibility
                                                },
                                                contentDescription = "Toggle ZiVPN Password Visibility",
                                                tint = TextSecondary,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.3f)
                                )
                                OutlinedTextField(
                                    value = zivpnObfs,
                                    onValueChange = { zivpnObfs = it },
                                    label = { Text("Obfs (Default: zivpn)", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("zivpn", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(0.9f)
                                )
                            }

                            Text(
                                text = "Runs libhysteria.so -c zivpn_client.json client (server=<IP>:6000-19999, obfs=zivpn, auth+auth_str, insecure=true, 100 Mbps, SOCKS5 127.0.0.1:10808).",
                                color = TextMuted,
                                fontSize = 10.sp
                            )
                        }

                        if (selectedProtocol == VpnProtocol.SLOWDNS) {
                            Text(
                                text = "DNS Mode",
                                color = TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                listOf(
                                    "udp" to "UDP",
                                    "doh" to "DoH",
                                    "dot" to "DoT"
                                ).forEach { (modeKey, modeLabel) ->
                                    FilterChipButton(
                                        label = modeLabel,
                                        selected = slowDnsMode == modeKey,
                                        onClick = { slowDnsMode = modeKey }
                                    )
                                }
                            }

                            OutlinedTextField(
                                value = slowDnsResolver,
                                onValueChange = { slowDnsResolver = it },
                                label = {
                                    Text(
                                        text = when (slowDnsMode) {
                                            "doh" -> "Custom DoH Resolver URL"
                                            "dot" -> "Custom DoT Host / IP:Port"
                                            else -> "Custom DNS IP / Resolver (:Port)"
                                        },
                                        color = TextSecondary,
                                        fontSize = 11.sp
                                    )
                                },
                                placeholder = {
                                    Text(
                                        text = when (slowDnsMode) {
                                            "doh" -> "https://1.1.1.1/dns-query"
                                            "dot" -> "1.1.1.1:853"
                                            else -> "1.1.1.1:53 or Carrier SIM DNS IP"
                                        },
                                        color = TextMuted,
                                        fontSize = 11.sp
                                    )
                                },
                                colors = fieldColors,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        val detected = SlowDnsTunnelManager.detectActiveNetworkDns(context)
                                        detectedSimDnsList = detected
                                        if (detected.isNotEmpty()) {
                                            val firstDns = detected.first()
                                            slowDnsMode = "udp"
                                            slowDnsResolver = if (firstDns.contains(":")) firstDns else "$firstDns:53"
                                            statusNotice = "Detected SIM/Network DNS: \${detected.joinToString(", ")}"
                                            formError = null
                                        } else {
                                            formError = "No active network DNS detected — enter any custom DNS IP manually"
                                        }
                                    },
                                    border = BorderStroke(1.dp, CyanBadge.copy(alpha = 0.65f)),
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Refresh,
                                        contentDescription = null,
                                        tint = CyanBadge,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "Auto-Detect Sim DNS",
                                        color = CyanBadge,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }

                            if (detectedSimDnsList.isNotEmpty()) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    detectedSimDnsList.forEach { dnsIp ->
                                        val withPort = if (dnsIp.contains(":")) dnsIp else "$dnsIp:53"
                                        FilterChipButton(
                                            label = withPort,
                                            selected = slowDnsResolver == withPort || slowDnsResolver == dnsIp,
                                            onClick = {
                                                slowDnsMode = "udp"
                                                slowDnsResolver = withPort
                                            }
                                        )
                                    }
                                }
                            }

                            OutlinedTextField(
                                value = slowDnsNameserver,
                                onValueChange = { slowDnsNameserver = it },
                                label = { Text("Nameserver (NS Domain)", color = TextSecondary, fontSize = 11.sp) },
                                placeholder = { Text("ns.example.com", color = TextMuted, fontSize = 11.sp) },
                                colors = fieldColors,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )

                            OutlinedTextField(
                                value = publicKey,
                                onValueChange = { publicKey = it },
                                label = { Text("Public Key (DNSTT Pubkey)", color = TextSecondary, fontSize = 11.sp) },
                                placeholder = { Text("Hex public key from dnstt-server", color = TextMuted, fontSize = 11.sp) },
                                colors = fieldColors,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sshUsername,
                                    onValueChange = { sshUsername = it },
                                    label = { Text("SSH User (Opt)", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("Optional", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                OutlinedTextField(
                                    value = sshPassword,
                                    onValueChange = { sshPassword = it },
                                    label = { Text("SSH Pass (Opt)", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("Optional", color = TextMuted, fontSize = 11.sp) },
                                    visualTransformation = if (showSshPassword) {
                                        VisualTransformation.None
                                    } else {
                                        PasswordVisualTransformation()
                                    },
                                    trailingIcon = {
                                        IconButton(onClick = { showSshPassword = !showSshPassword }) {
                                            Icon(
                                                imageVector = if (showSshPassword) {
                                                    Icons.Rounded.VisibilityOff
                                                } else {
                                                    Icons.Rounded.Visibility
                                                },
                                                contentDescription = "Toggle SSH Password Visibility",
                                                tint = TextSecondary,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.2f)
                                )
                            }
                        } else if (selectedProtocol == VpnProtocol.ZIVPN) {
                            // Dedicated ZiVPN UDP inputs are rendered above
                        } else if (selectedProtocol == VpnProtocol.SSH) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sshUsername,
                                    onValueChange = { sshUsername = it },
                                    label = { Text("Username", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("root", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                OutlinedTextField(
                                    value = sshPassword,
                                    onValueChange = { sshPassword = it },
                                    label = { Text("Password", color = TextSecondary, fontSize = 11.sp) },
                                    visualTransformation = if (showSshPassword) {
                                        VisualTransformation.None
                                    } else {
                                        PasswordVisualTransformation()
                                    },
                                    trailingIcon = {
                                        IconButton(onClick = { showSshPassword = !showSshPassword }) {
                                            Icon(
                                                imageVector = if (showSshPassword) {
                                                    Icons.Rounded.VisibilityOff
                                                } else {
                                                    Icons.Rounded.Visibility
                                                },
                                                contentDescription = "Toggle SSH Password Visibility",
                                                tint = TextSecondary,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.2f)
                                )
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sshProxyHost,
                                    onValueChange = { sshProxyHost = it },
                                    label = { Text("HTTP Proxy Host (Opt)", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("Defaults to SSH Host", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.6f)
                                )
                                OutlinedTextField(
                                    value = sshProxyPortText,
                                    onValueChange = { sshProxyPortText = it.filter { ch -> ch.isDigit() }.take(5) },
                                    label = { Text("Proxy Port", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("80", color = TextMuted, fontSize = 11.sp) },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = "Quick Proxy Port",
                                    color = TextSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    listOf("22", "80", "443", "8080", "8880", "2052", "2086").forEach { qp ->
                                        FilterChipButton(
                                            label = qp,
                                            selected = sshProxyPortText == qp,
                                            onClick = { sshProxyPortText = qp }
                                        )
                                    }
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = sniHost,
                                    onValueChange = { sniHost = it },
                                    label = { Text("SNI / Bug Host", color = TextSecondary, fontSize = 11.sp) },
                                    placeholder = { Text("bug.example.com", color = TextMuted, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1.3f)
                                )
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        text = "Tunnel Mode",
                                        color = TextSecondary,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        FilterChipButton(
                                            label = "HTTP/WS",
                                            selected = !sshUseTls,
                                            onClick = { sshUseTls = false }
                                        )
                                        FilterChipButton(
                                            label = "TLS/SNI",
                                            selected = sshUseTls,
                                            onClick = { sshUseTls = true }
                                        )
                                    }
                                }
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    text = "Custom Payload (HTTP Injector / SocksHttp)",
                                    color = TextSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    listOf("[crlf]", "[split]", "[host]", "[port]", "[ua]").forEach { tag ->
                                        FilterChipButton(
                                            label = tag,
                                            selected = false,
                                            onClick = {
                                                val text = sshPayloadField.text
                                                val selStart = sshPayloadField.selection.start.coerceIn(0, text.length)
                                                val selEnd = sshPayloadField.selection.end.coerceIn(0, text.length)
                                                val start = minOf(selStart, selEnd)
                                                val end = maxOf(selStart, selEnd)
                                                val updated = buildString {
                                                    append(text.substring(0, start))
                                                    append(tag)
                                                    append(text.substring(end))
                                                }
                                                sshPayloadField = TextFieldValue(
                                                    text = updated,
                                                    selection = TextRange(start + tag.length)
                                                )
                                            }
                                        )
                                    }
                                }
                                OutlinedTextField(
                                    value = sshPayloadField,
                                    onValueChange = { sshPayloadField = it },
                                    placeholder = {
                                        Text(
                                            "GET / HTTP/1.1[crlf]Host: [host][crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf][crlf]",
                                            color = TextMuted,
                                            fontSize = 11.sp
                                        )
                                    },
                                    colors = fieldColors,
                                    minLines = 4,
                                    maxLines = 6,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        } else if (selectedProtocol == VpnProtocol.SHADOWSOCKS) {
                            Text(
                                text = "Cipher (AEAD & 2022)",
                                color = TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf(
                                    "aes-256-gcm",
                                    "chacha20-ietf-poly1305",
                                    "aes-128-gcm",
                                    "2022-blake3-aes-256-gcm",
                                    "2022-blake3-aes-128-gcm"
                                ).forEach { cipherOpt ->
                                    FilterChipButton(
                                        label = cipherOpt,
                                        selected = ssCipher == cipherOpt,
                                        onClick = { ssCipher = cipherOpt }
                                    )
                                }
                            }

                            OutlinedTextField(
                                value = ssPassword,
                                onValueChange = { ssPassword = it },
                                label = { Text("Shadowsocks Password / Key", color = TextSecondary, fontSize = 11.sp) },
                                visualTransformation = if (showSsPassword) {
                                    VisualTransformation.None
                                } else {
                                    PasswordVisualTransformation()
                                },
                                trailingIcon = {
                                    IconButton(onClick = { showSsPassword = !showSsPassword }) {
                                        Icon(
                                            imageVector = if (showSsPassword) {
                                                Icons.Rounded.VisibilityOff
                                            } else {
                                                Icons.Rounded.Visibility
                                            },
                                            contentDescription = "Toggle Password Visibility",
                                            tint = TextSecondary,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                },
                                colors = fieldColors,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                        } else {
                            OutlinedTextField(
                                value = uuidInput,
                                onValueChange = { uuidInput = it },
                                label = { Text("UUID", color = TextSecondary, fontSize = 11.sp) },
                                placeholder = { Text("xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", color = TextMuted, fontSize = 11.sp) },
                                colors = fieldColors,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )

                            if (selectedProtocol == VpnProtocol.VMESS) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = alterIdText,
                                        onValueChange = { alterIdText = it.filter { ch -> ch.isDigit() }.take(4) },
                                        label = { Text("AlterId", color = TextSecondary, fontSize = 11.sp) },
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        colors = fieldColors,
                                        singleLine = true,
                                        modifier = Modifier.weight(0.8f)
                                    )
                                    OutlinedTextField(
                                        value = vmessSecurity,
                                        onValueChange = { vmessSecurity = it },
                                        label = { Text("Cipher (auto/none)", color = TextSecondary, fontSize = 11.sp) },
                                        colors = fieldColors,
                                        singleLine = true,
                                        modifier = Modifier.weight(1.2f)
                                    )
                                }
                            }

                            Text(
                                text = "Transport",
                                color = TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf("ws", "tcp", "grpc", "httpupgrade").forEach { net ->
                                    FilterChipButton(
                                        label = net.uppercase(),
                                        selected = transport == net,
                                        onClick = { transport = net }
                                    )
                                }
                            }

                            Text(
                                text = "Security",
                                color = TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                val secOptions = if (selectedProtocol == VpnProtocol.VLESS) {
                                    listOf("none", "tls", "reality")
                                } else {
                                    listOf("none", "tls")
                                }
                                secOptions.forEach { sec ->
                                    FilterChipButton(
                                        label = sec.uppercase(),
                                        selected = security == sec,
                                        onClick = { security = sec }
                                    )
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = sniHost,
                                    onValueChange = { sniHost = it },
                                    label = { Text("SNI / WS Host", color = TextSecondary, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                OutlinedTextField(
                                    value = pathInput,
                                    onValueChange = { pathInput = it },
                                    label = { Text("WS Path / Service", color = TextSecondary, fontSize = 11.sp) },
                                    colors = fieldColors,
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                            }

                            if (selectedProtocol == VpnProtocol.VLESS && security == "reality") {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = publicKey,
                                        onValueChange = { publicKey = it },
                                        label = { Text("Reality Public Key (pbk)", color = TextSecondary, fontSize = 11.sp) },
                                        colors = fieldColors,
                                        singleLine = true,
                                        modifier = Modifier.weight(1.4f)
                                    )
                                    OutlinedTextField(
                                        value = shortId,
                                        onValueChange = { shortId = it },
                                        label = { Text("ShortId (sid)", color = TextSecondary, fontSize = 11.sp) },
                                        colors = fieldColors,
                                        singleLine = true,
                                        modifier = Modifier.weight(0.8f)
                                    )
                                }
                            }
                        }

                        Button(
                            onClick = {
                                if (selectedProtocol == VpnProtocol.ZIVPN) {
                                    val cleanPass = sshPassword.trim()
                                    val cleanObfs = zivpnObfs.trim().ifBlank { ZiVpnTunnelManager.DEFAULT_OBFS }
                                    val rawPortSpec = zivpnPortSpec.trim().ifBlank { ZiVpnTunnelManager.DEFAULT_PORT_RANGE }
                                    val endpoint = ZiVpnTunnelManager.parseEndpoint(serverHost, rawPortSpec)
                                    val cleanHost = endpoint.cleanHost
                                    if (cleanHost.isBlank()) {
                                        formError = "Please enter Server IP / Host"
                                        return@Button
                                    }
                                    if (!ZiVpnTunnelManager.isValidPortSpec(rawPortSpec)) {
                                        formError = "Port must be 1-65535 or a range like 6000-19999"
                                        return@Button
                                    }
                                    if (cleanPass.isBlank()) {
                                        formError = "Please enter ZiVPN Password (auth_str)"
                                        return@Button
                                    }
                                    val primaryPort = endpoint.primaryPort
                                    val normalizedSpec = ZiVpnTunnelManager.resolveEffectivePortSpec(endpoint.portSpec)
                                    val resolvedName = serverName.trim().ifBlank { "ZiVPN $cleanHost" }
                                    val resolvedCode = ServerRepository.detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode)
                                    val node = ServerNode(
                                        id = editingNode?.id ?: "custom-\${System.currentTimeMillis()}",
                                        name = resolvedName,
                                        countryCode = resolvedCode,
                                        countryName = resolvedCode.ifBlank { "UN" }.uppercase(),
                                        protocol = VpnProtocol.ZIVPN,
                                        host = cleanHost,
                                        port = primaryPort,
                                        portRange = normalizedSpec,
                                        password = cleanPass,
                                        obfs = cleanObfs,
                                        subtitle = "ZiVPN UDP • :$normalizedSpec • obfs=$cleanObfs",
                                        pingMs = editingNode?.pingMs ?: 0,
                                        isProtected = editingNode?.isProtected ?: false,
                                        isCustom = true
                                    )
                                    onSaveServers(listOf(node))
                                    return@Button
                                }
                                if (selectedProtocol == VpnProtocol.SLOWDNS) {
                                    val cleanResolver = slowDnsResolver.trim()
                                    val cleanNs = slowDnsNameserver.trim()
                                    val cleanPubKey = publicKey.trim()
                                    if (cleanResolver.isBlank()) {
                                        formError = "Please enter Custom DNS IP / Resolver"
                                        return@Button
                                    }
                                    if (cleanNs.isBlank()) {
                                        formError = "Please enter Nameserver (NS Domain)"
                                        return@Button
                                    }
                                    if (cleanPubKey.isBlank()) {
                                        formError = "Please enter DNSTT Public Key"
                                        return@Button
                                    }
                                    val normalizedMode = SlowDnsTunnelManager.normalizeDnsMode(slowDnsMode, cleanResolver)
                                    val resolvedPort = ServerRepository.extractPortFromResolver(cleanResolver, normalizedMode)
                                    val resolvedName = serverName.trim().ifBlank { "SlowDNS $cleanNs" }
                                    val resolvedCode = ServerRepository.detectCountryCode(resolvedName, cleanNs, editingNode?.countryCode)
                                    val node = ServerNode(
                                        id = editingNode?.id ?: "custom-\${System.currentTimeMillis()}",
                                        name = resolvedName,
                                        countryCode = resolvedCode,
                                        countryName = resolvedCode.ifBlank { "UN" }.uppercase(),
                                        protocol = VpnProtocol.SLOWDNS,
                                        host = cleanNs,
                                        port = resolvedPort,
                                        username = sshUsername.trim().ifBlank { null },
                                        password = sshPassword.ifBlank { null },
                                        dnsResolver = cleanResolver,
                                        dnsMode = normalizedMode,
                                        nameserver = cleanNs,
                                        publicKey = cleanPubKey,
                                        subtitle = "SlowDNS • \${normalizedMode.uppercase()} • $cleanResolver",
                                        pingMs = editingNode?.pingMs ?: 0,
                                        isProtected = editingNode?.isProtected ?: false,
                                        isCustom = true
                                    )
                                    onSaveServers(listOf(node))
                                    return@Button
                                }
                                val cleanHost = serverHost.trim()
                                val port = serverPortText.toIntOrNull()
                                if (cleanHost.isBlank()) {
                                    formError = "Please enter Host / IP"
                                    return@Button
                                }
                                if (port == null || port !in 1..65535) {
                                    formError = "Port must be between 1 and 65535"
                                    return@Button
                                }
                                if (selectedProtocol == VpnProtocol.SSH) {
                                    val cleanUser = sshUsername.trim()
                                    if (cleanUser.isBlank()) {
                                        formError = "Please enter SSH Username"
                                        return@Button
                                    }
                                    val cleanProxyHost = sshProxyHost.trim().ifBlank { null }
                                    val rawProxyPort = sshProxyPortText.trim()
                                    val parsedProxyPort = if (rawProxyPort.isNotBlank()) {
                                        rawProxyPort.toIntOrNull()?.takeIf { it in 1..65535 }
                                            ?: run {
                                                formError = "HTTP Proxy Port must be between 1 and 65535"
                                                return@Button
                                            }
                                    } else {
                                        null
                                    }
                                    val cleanSni = sniHost.trim().ifBlank { null }
                                    val cleanPayload = sshPayloadField.text.ifBlank { null }
                                    val sub = buildString {
                                        append("SSH WS • :$port")
                                        if (cleanProxyHost != null) {
                                            append(" via $cleanProxyHost:\${parsedProxyPort ?: port}")
                                        }
                                    }
                                    val resolvedName = serverName.trim().ifBlank { "SSH WS $cleanHost:$port" }
                                    val resolvedCode = ServerRepository.detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode)
                                    val node = ServerNode(
                                        id = editingNode?.id ?: "custom-\${System.currentTimeMillis()}",
                                        name = resolvedName,
                                        countryCode = resolvedCode,
                                        countryName = resolvedCode.ifBlank { "UN" }.uppercase(),
                                        protocol = VpnProtocol.SSH,
                                        host = cleanHost,
                                        port = port,
                                        username = cleanUser,
                                        password = sshPassword,
                                        proxyHost = cleanProxyHost,
                                        proxyPort = parsedProxyPort,
                                        payload = cleanPayload,
                                        sni = cleanSni,
                                        transport = if (sshUseTls) "ssl" else "ws",
                                        security = if (sshUseTls) "tls" else "none",
                                        subtitle = sub,
                                        pingMs = editingNode?.pingMs ?: 0,
                                        isProtected = editingNode?.isProtected ?: false,
                                        isCustom = true
                                    )
                                    onSaveServers(listOf(node))
                                } else if (selectedProtocol == VpnProtocol.SHADOWSOCKS) {
                                    if (ssPassword.isBlank()) {
                                        formError = "Please enter Shadowsocks password"
                                        return@Button
                                    }
                                    val cipherVal = ssCipher.trim().ifBlank { "aes-256-gcm" }
                                    val resolvedName = serverName.trim().ifBlank { "SS $cleanHost:$port" }
                                    val resolvedCode = ServerRepository.detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode)
                                    val node = ServerNode(
                                        id = editingNode?.id ?: "custom-\${System.currentTimeMillis()}",
                                        name = resolvedName,
                                        countryCode = resolvedCode,
                                        countryName = resolvedCode.ifBlank { "UN" }.uppercase(),
                                        protocol = VpnProtocol.SHADOWSOCKS,
                                        host = cleanHost,
                                        port = port,
                                        password = "$cipherVal:\${ssPassword.trim()}",
                                        cipher = cipherVal,
                                        subtitle = "Shadowsocks • $cipherVal • :$port",
                                        pingMs = editingNode?.pingMs ?: 0,
                                        isProtected = editingNode?.isProtected ?: false,
                                        isCustom = true
                                    )
                                    onSaveServers(listOf(node))
                                } else {
                                    val cleanUuid = uuidInput.trim()
                                    if (cleanUuid.isBlank()) {
                                        formError = "Please enter UUID"
                                        return@Button
                                    }
                                    val cleanSni = sniHost.trim().ifBlank { null }
                                    val cleanPath = pathInput.trim().ifBlank { null }
                                    val cleanPubKey = publicKey.trim().ifBlank { null }
                                    if (selectedProtocol == VpnProtocol.VLESS && security == "reality" && cleanPubKey == null) {
                                        formError = "Reality requires Public Key (pbk)"
                                        return@Button
                                    }
                                    val resolvedName = serverName.trim().ifBlank { "\${selectedProtocol.displayName} $cleanHost:$port" }
                                    val resolvedCode = ServerRepository.detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode)
                                    val node = ServerNode(
                                        id = editingNode?.id ?: "custom-\${System.currentTimeMillis()}",
                                        name = resolvedName,
                                        countryCode = resolvedCode,
                                        countryName = resolvedCode.ifBlank { "UN" }.uppercase(),
                                        protocol = selectedProtocol,
                                        host = cleanHost,
                                        port = port,
                                        uuid = cleanUuid,
                                        sni = cleanSni,
                                        wsHost = cleanSni,
                                        path = cleanPath,
                                        publicKey = cleanPubKey,
                                        shortId = shortId.trim().ifBlank { null },
                                        fingerprint = editingNode?.fingerprint,
                                        flow = editingNode?.flow,
                                        alpn = editingNode?.alpn,
                                        alterId = alterIdText.toIntOrNull() ?: 0,
                                        vmessSecurity = vmessSecurity.trim().ifBlank { "auto" },
                                        encryption = editingNode?.encryption ?: "none",
                                        allowInsecure = editingNode?.allowInsecure ?: false,
                                        transport = transport,
                                        security = security,
                                        subtitle = "\${selectedProtocol.displayName} • \${transport.uppercase()} / \${security.uppercase()} • :$port",
                                        pingMs = editingNode?.pingMs ?: 0,
                                        isProtected = editingNode?.isProtected ?: false,
                                        isCustom = true
                                    )
                                    onSaveServers(listOf(node))
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = NeonGreen, contentColor = BgDeep),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth().height(48.dp)
                        ) {
                            Text(
                                text = if (editingNode != null) "Update Server" else "Save Server",
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                        }
                    }
                }

                if (!statusNotice.isNullOrBlank()) {
                    Text(
                        text = statusNotice!!,
                        color = NeonGreen,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }

                if (!formError.isNullOrBlank()) {
                    Text(
                        text = formError!!,
                        color = DisconnectedRed,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}

@Composable
fun SplitTunnelingDialog(onDismiss: () -> Unit) {
    var bypassBanking by remember { mutableStateOf(true) }
    var bypassLanApps by remember { mutableStateOf(true) }
    var proxyBrowsers by remember { mutableStateOf(true) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = { Text("Split Tunneling", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SettingToggleRow("Bypass Banking Apps", bypassBanking) { bypassBanking = it }
                SettingToggleRow("Bypass Local Network", bypassLanApps) { bypassLanApps = it }
                SettingToggleRow("Proxy Browsers & Social", proxyBrowsers) { proxyBrowsers = it }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Done", color = NeonGreen, fontWeight = FontWeight.Bold)
            }
        }
    )
}

@Composable
fun SettingsDialog(
    isAdminMode: Boolean,
    announcementText: String,
    isUpdating: Boolean,
    updateStatusMessage: String?,
    bypassLan: Boolean,
    muxEnabled: Boolean,
    wakeLockEnabled: Boolean,
    onAnnouncementSave: (String) -> Unit,
    onUpdateNow: () -> Unit,
    onBypassLanChange: (Boolean) -> Unit,
    onMuxChange: (Boolean) -> Unit,
    onWakeLockChange: (Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    var announcementDraft by remember(announcementText) { mutableStateOf(announcementText) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = { Text("Xray Core & Feed Settings", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (isAdminMode) {
                    OutlinedTextField(
                        value = announcementDraft,
                        onValueChange = { announcementDraft = it },
                        label = { Text("Announcement Banner (Admin JSON)", color = AdminGold, fontSize = 11.sp) },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = AdminGold,
                            unfocusedBorderColor = BorderSubtle,
                            focusedTextColor = TextPrimary,
                            unfocusedTextColor = TextPrimary
                        ),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Button(
                    onClick = {
                        if (isAdminMode) onAnnouncementSave(announcementDraft)
                        onUpdateNow()
                    },
                    enabled = !isUpdating,
                    colors = ButtonDefaults.buttonColors(containerColor = CyanBadge, contentColor = BgDeep),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = if (isUpdating) "Syncing..." else "Sync Servers Now",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                if (!updateStatusMessage.isNullOrBlank()) {
                    Text(
                        text = updateStatusMessage,
                        color = CyanBadge,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
                HorizontalDivider(color = BorderSubtle, thickness = 1.dp)
                SettingToggleRow("Bypass LAN & Private IP", bypassLan, onBypassLanChange)
                SettingToggleRow("Enable Mux.Cool Concurrency", muxEnabled, onMuxChange)
                SettingToggleRow("CPU WakeLock in Tunnel", wakeLockEnabled, onWakeLockChange)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                if (isAdminMode) onAnnouncementSave(announcementDraft)
                onDismiss()
            }) {
                Text("Save", color = NeonGreen, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary)
            }
        }
    )
}

@Composable
fun AdminUnlockDialog(
    onDismiss: () -> Unit,
    onUnlocked: () -> Unit
) {
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = DrawerBg,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.Lock,
                    contentDescription = null,
                    tint = AdminGold,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Unlock Admin Mode", fontWeight = FontWeight.ExtraBold)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Enter administrator password to access Export VIP Config, custom server builder, and raw engine logs.",
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = {
                        password = it
                        errorMsg = null
                    },
                    label = { Text("Admin Password", color = TextSecondary, fontSize = 11.sp) },
                    visualTransformation = if (showPassword) {
                        VisualTransformation.None
                    } else {
                        PasswordVisualTransformation()
                    },
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                imageVector = if (showPassword) {
                                    Icons.Rounded.VisibilityOff
                                } else {
                                    Icons.Rounded.Visibility
                                },
                                contentDescription = "Toggle Password Visibility",
                                tint = TextSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = AdminGold,
                        unfocusedBorderColor = BorderSubtle,
                        focusedTextColor = TextPrimary,
                        unfocusedTextColor = TextPrimary
                    ),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                if (!errorMsg.isNullOrBlank()) {
                    Text(
                        text = errorMsg!!,
                        color = DisconnectedRed,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (DeviceIdManager.verifyAdminPassword(password.trim())) {
                        onUnlocked()
                    } else {
                        errorMsg = "Incorrect administrator password"
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AdminGold, contentColor = BgDeep)
            ) {
                Text("Unlock", fontWeight = FontWeight.ExtraBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = TextSecondary)
            }
        }
    )
}

@Composable
fun ImportVipConfigDialog(
    deviceId: String,
    onCopyDeviceId: () -> Unit,
    onDismiss: () -> Unit,
    onImported: (VipImportResult) -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var rawInput by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    val fileLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                    .orEmpty()
            }.onSuccess { text ->
                val trimmed = text.trim()
                rawInput = trimmed
                errorMsg = if (trimmed.startsWith(ServerRepository.PAOVIP_PREFIX)) {
                    null
                } else {
                    ServerRepository.INVALID_VIP_KEY_ERROR
                }
            }.onFailure {
                errorMsg = ServerRepository.INVALID_VIP_KEY_ERROR
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.Download,
                    contentDescription = null,
                    tint = NeonGreen,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Import VIP Config", fontWeight = FontWeight.Bold)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(onClick = onCopyDeviceId),
                    shape = RoundedCornerShape(10.dp),
                    color = BgDeep,
                    border = BorderStroke(1.dp, NeonGreen.copy(alpha = 0.35f))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text(
                                text = "YOUR DEVICE ID (TAP TO COPY)",
                                color = TextMuted,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = deviceId,
                                color = NeonGreen,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.ExtraBold,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Icon(
                            imageVector = Icons.Rounded.ContentCopy,
                            contentDescription = "Copy Device ID",
                            tint = NeonGreen,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = { fileLauncher.launch(arrayOf("*/*")) },
                        border = BorderStroke(1.dp, CyanBadge.copy(alpha = 0.6f)),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.FolderOpen,
                            contentDescription = null,
                            tint = CyanBadge,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Pick .pao / .vip", color = CyanBadge, fontSize = 11.sp)
                    }
                    OutlinedButton(
                        onClick = {
                            val clip = clipboard.getText()?.text?.trim().orEmpty()
                            if (clip.isNotBlank()) {
                                rawInput = clip
                                errorMsg = null
                            }
                        },
                        border = BorderStroke(1.dp, BorderSubtle),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ContentPaste,
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Paste", color = TextPrimary, fontSize = 11.sp)
                    }
                }

                OutlinedTextField(
                    value = rawInput,
                    onValueChange = {
                        rawInput = it
                        errorMsg = null
                    },
                    label = { Text("Encrypted VIP Key (PAOVIP1:...)", color = TextSecondary, fontSize = 11.sp) },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NeonGreen,
                        unfocusedBorderColor = BorderSubtle,
                        focusedTextColor = TextPrimary,
                        unfocusedTextColor = TextPrimary
                    ),
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth()
                )

                if (!errorMsg.isNullOrBlank()) {
                    Text(
                        text = errorMsg!!,
                        color = DisconnectedRed,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val result = ServerRepository.importVipConfig(rawInput, deviceId)
                    result.onSuccess { res ->
                        onImported(res)
                    }.onFailure { err ->
                        errorMsg = err.localizedMessage ?: ServerRepository.INVALID_VIP_KEY_ERROR
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = NeonGreen, contentColor = BgDeep)
            ) {
                Text("Import VIP", fontWeight = FontWeight.ExtraBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = TextSecondary)
            }
        }
    )
}

@Composable
fun ExportVipConfigDialog(
    servers: List<ServerNode>,
    targetServer: ServerNode?,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val nodeToExport = targetServer ?: servers.firstOrNull()

    val dialogBg = Color(0xFF0B121E)
    val cardBg = Color(0xFF131D2E)
    val shareCyan = Color(0xFF22D3EE)

    var isLockedConfig by remember(nodeToExport?.id) { mutableStateOf(false) }
    var expiryMode by remember(nodeToExport?.id) { mutableStateOf("never") }
    var expiresAt by remember(nodeToExport?.id) { mutableStateOf("") }
    var hardwareId by remember(nodeToExport?.id) { mutableStateOf("") }
    var pendingPayload by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun computeFutureDate(days: Int): String {
        val cal = Calendar.getInstance()
        cal.add(Calendar.DAY_OF_YEAR, days)
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.time)
    }

    fun openAndroidDatePicker() {
        val cal = Calendar.getInstance()
        if (expiresAt.isNotBlank()) {
            runCatching {
                val parsed = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(expiresAt)
                if (parsed != null) cal.time = parsed
            }
        }
        DatePickerDialog(
            context,
            { _, year, month, dayOfMonth ->
                val pickedCal = Calendar.getInstance().apply {
                    set(year, month, dayOfMonth)
                }
                expiresAt = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(pickedCal.time)
                expiryMode = "custom"
                errorMsg = null
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    fun buildExportPayload(): String? {
        val target = nodeToExport
        if (target == null) {
            errorMsg = "No server selected to export"
            return null
        }
        return runCatching {
            ServerRepository.exportConfigForDialog(
                node = target,
                locked = isLockedConfig,
                targetDeviceId = hardwareId.trim().ifBlank { null },
                expiresAt = expiresAt.trim().ifBlank { null }
            )
        }.onFailure { err ->
            errorMsg = err.localizedMessage ?: "Failed to export VIP config"
        }.getOrNull()
    }

    val saveFileLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/octet-stream")
    ) { uri ->
        val payload = pendingPayload
        if (uri != null && !payload.isNullOrBlank()) {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { os ->
                    os.write(payload.toByteArray(Charsets.UTF_8))
                }
            }.onSuccess {
                errorMsg = null
                Toast.makeText(context, "Saved .pao VIP config file", Toast.LENGTH_SHORT).show()
                VpnRuntimeState.appendLog("OK", "Exported \${nodeToExport?.name ?: "server"} to .pao file")
            }.onFailure {
                errorMsg = "Could not write .pao config file"
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = dialogBg,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Default.Share,
                    contentDescription = null,
                    tint = shareCyan,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Text(
                    text = "Export VIP Config",
                    color = TextPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.ExtraBold
                )
            }
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // Selected Server Info Card
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = cardBg,
                    border = BorderStroke(1.dp, BorderSubtle),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (nodeToExport != null) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CountryFlagBadge(
                                serverName = nodeToExport.name,
                                serverHost = nodeToExport.host,
                                explicitCode = nodeToExport.countryCode,
                                sizeDp = 38
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = nodeToExport.name,
                                    color = TextPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "\${nodeToExport.protocol.shortBadge} • \${if (isLockedConfig) "Locked Config" else "Standard Config"}",
                                    color = if (isLockedConfig) NeonGreen else TextSecondary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }
                    } else {
                        Text(
                            text = "No server available. Add or sync a server first.",
                            color = DisconnectedRed,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }

                // Lock Config Toggle Card
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = cardBg,
                    border = BorderStroke(
                        1.dp,
                        if (isLockedConfig) NeonGreen.copy(alpha = 0.55f) else BorderSubtle
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .clickable { isLockedConfig = !isLockedConfig }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        Checkbox(
                            checked = isLockedConfig,
                            onCheckedChange = { isLockedConfig = it },
                            colors = CheckboxDefaults.colors(
                                checkedColor = NeonGreen,
                                uncheckedColor = TextSecondary,
                                checkmarkColor = dialogBg
                            ),
                            modifier = Modifier.size(24.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    imageVector = Icons.Rounded.Lock,
                                    contentDescription = null,
                                    tint = if (isLockedConfig) NeonGreen else shareCyan,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "Lock Config (ဖိုင်လော့ခ်ချမည်)",
                                    color = TextPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = if (isLockedConfig) {
                                    "Exports a locked VIP config that hides server details and prevents copying."
                                } else {
                                    "Exports an unlocked share link or file that can be viewed and edited."
                                },
                                color = TextSecondary,
                                fontSize = 11.sp,
                                lineHeight = 15.sp
                            )
                        }
                    }
                }

                // Expiration Date Card
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = cardBg,
                    border = BorderStroke(1.dp, BorderSubtle),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    imageVector = Icons.Rounded.CalendarMonth,
                                    contentDescription = null,
                                    tint = shareCyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "Expiration Date",
                                    color = TextPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Text(
                                text = if (expiresAt.isBlank()) "No expiration" else expiresAt,
                                color = if (expiresAt.isBlank()) TextSecondary else NeonGreen,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            val chips = listOf(
                                Triple("never", "Never") {
                                    expiryMode = "never"
                                    expiresAt = ""
                                },
                                Triple("7d", "7 Days") {
                                    expiryMode = "7d"
                                    expiresAt = computeFutureDate(7)
                                },
                                Triple("15d", "15 Days") {
                                    expiryMode = "15d"
                                    expiresAt = computeFutureDate(15)
                                },
                                Triple("30d", "30 Days") {
                                    expiryMode = "30d"
                                    expiresAt = computeFutureDate(30)
                                },
                                Triple("custom", "Pick Date") {
                                    openAndroidDatePicker()
                                }
                            )
                            chips.forEach { (key, label, onSelect) ->
                                val selected = expiryMode == key
                                Surface(
                                    shape = RoundedCornerShape(50),
                                    color = if (selected) NeonGreen else dialogBg,
                                    border = BorderStroke(
                                        1.dp,
                                        if (selected) NeonGreen else BorderSubtle
                                    ),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(50))
                                        .clickable { onSelect() }
                                ) {
                                    Text(
                                        text = label,
                                        color = if (selected) dialogBg else TextSecondary,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                // Hardware ID Input Box
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    OutlinedTextField(
                        value = hardwareId,
                        onValueChange = { hardwareId = it.uppercase() },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Rounded.Fingerprint,
                                contentDescription = null,
                                tint = shareCyan,
                                modifier = Modifier.size(18.dp)
                            )
                        },
                        placeholder = {
                            Text(
                                text = "Lock to Hardware ID (Optional)",
                                color = TextMuted,
                                fontSize = 12.sp
                            )
                        },
                        shape = RoundedCornerShape(14.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = cardBg,
                            unfocusedContainerColor = cardBg,
                            focusedBorderColor = shareCyan,
                            unfocusedBorderColor = BorderSubtle,
                            focusedTextColor = TextPrimary,
                            unfocusedTextColor = TextPrimary
                        ),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        text = "Leave blank to allow any phone to import and connect.",
                        color = TextMuted,
                        fontSize = 11.sp,
                        modifier = Modifier.padding(horizontal = 4.dp)
                    )
                }

                // Action Row 1: Copy (outlined) + Share (solid #00E676)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            val payload = buildExportPayload() ?: return@OutlinedButton
                            clipboard.setText(AnnotatedString(payload))
                            errorMsg = null
                            Toast.makeText(
                                context,
                                if (isLockedConfig) "Copied locked VIP config" else "Copied share config",
                                Toast.LENGTH_SHORT
                            ).show()
                        },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, BorderSubtle),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = cardBg,
                            contentColor = TextPrimary
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(44.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ContentCopy,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Copy", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }

                    Button(
                        onClick = {
                            val payload = buildExportPayload() ?: return@Button
                            errorMsg = null
                            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(
                                    Intent.EXTRA_SUBJECT,
                                    "PAO VIP Config - \${nodeToExport?.name ?: "Server"}"
                                )
                                putExtra(Intent.EXTRA_TEXT, payload)
                            }
                            runCatching {
                                context.startActivity(
                                    Intent.createChooser(sendIntent, "Share VIP Config")
                                )
                            }.onFailure {
                                clipboard.setText(AnnotatedString(payload))
                                Toast.makeText(
                                    context,
                                    "Copied to clipboard (share unavailable)",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NeonGreen,
                            contentColor = dialogBg
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(44.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Share,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Share", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold)
                    }
                }

                // Action Row 2: Full-width Export File (.pao)
                OutlinedButton(
                    onClick = {
                        val payload = buildExportPayload() ?: return@OutlinedButton
                        pendingPayload = payload
                        val baseName = (nodeToExport?.name ?: "pao_vip_config")
                            .replace(Regex("[^a-zA-Z0-9._-]+"), "_")
                            .trim('_')
                            .ifBlank { "pao_vip_config" }
                        saveFileLauncher.launch("$baseName.pao")
                    },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, BorderSubtle),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = cardBg,
                        contentColor = TextPrimary
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Download,
                        contentDescription = null,
                        tint = shareCyan,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Export File (.pao)", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }

                if (!errorMsg.isNullOrBlank()) {
                    Text(
                        text = errorMsg!!,
                        color = DisconnectedRed,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary, fontWeight = FontWeight.SemiBold)
            }
        }
    )
}

@Composable
fun DeveloperLogsDialog(
    logs: List<LogEntry>,
    onClear: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = DrawerBg,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.Terminal,
                    contentDescription = null,
                    tint = AdminGold,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Developer Logs (\${logs.size})", fontWeight = FontWeight.ExtraBold)
            }
        },
        text = {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 200.dp, max = 360.dp),
                shape = RoundedCornerShape(12.dp),
                color = Color(0xFF070B10),
                border = BorderStroke(1.dp, BorderSubtle)
            ) {
                if (logs.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize().padding(16.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("No core logs captured yet.", color = TextMuted, fontSize = 12.sp)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        items(logs) { entry ->
                            val color = when (entry.level) {
                                "OK" -> NeonGreen
                                "WARN" -> DisconnectedRed
                                "CORE", "SLOWDNS", "ZIVPN" -> CyanBadge
                                else -> TextSecondary
                            }
                            Text(
                                text = "[\${entry.timestamp}] [\${entry.level}] \${entry.message}",
                                color = color,
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                lineHeight = 14.sp
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = onClear) {
                    Text("Clear", color = DisconnectedRed, fontWeight = FontWeight.Bold)
                }
                Button(
                    onClick = {
                        val fullText = logs.joinToString("\\n") {
                            "[\${it.timestamp}] [\${it.level}] \${it.message}"
                        }
                        clipboard.setText(AnnotatedString(fullText))
                        Toast.makeText(context, "Copied \${logs.size} log lines", Toast.LENGTH_SHORT).show()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = AdminGold, contentColor = BgDeep)
                ) {
                    Text("Copy All", fontWeight = FontWeight.ExtraBold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary)
            }
        }
    )
}

@Composable
private fun SettingToggleRow(
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(text = title, color = TextPrimary, fontSize = 13.sp)
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = BgDeep,
                checkedTrackColor = NeonGreen,
                uncheckedThumbColor = TextSecondary,
                uncheckedTrackColor = BgDeep
            )
        )
    }
}

private fun formatByteCount(bytes: Long): String {
    if (bytes <= 0L) return "0 B"
    val unit = 1024.0
    if (bytes < unit) return "$bytes B"
    val exp = (ln(bytes.toDouble()) / ln(unit)).toInt().coerceAtMost(3)
    val pre = "KMGT"[exp - 1]
    return String.format(Locale.US, "%.1f %sB", bytes / unit.pow(exp.toDouble()), pre)
}

@Composable
fun SecurityExecutionLockoutScreen(
    report: SecurityAuditReport,
    onExitApp: () -> Unit
) {
    val allReasons = (report.tamperReasons + report.rootReasons).distinct()
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = BgDeep
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(24.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                color = CardSurface,
                border = BorderStroke(1.5.dp, DisconnectedRed.copy(alpha = 0.75f))
            ) {
                Column(
                    modifier = Modifier.padding(22.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .clip(CircleShape)
                            .background(DisconnectedRed.copy(alpha = 0.16f))
                            .border(1.5.dp, DisconnectedRed, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Shield,
                            contentDescription = "Security Blocked",
                            tint = DisconnectedRed,
                            modifier = Modifier.size(34.dp)
                        )
                    }

                    Spacer(modifier = Modifier.height(14.dp))

                    Text(
                        text = "Security Alert • Access Blocked",
                        color = TextPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        textAlign = TextAlign.Center
                    )

                    Spacer(modifier = Modifier.height(8.dp))

                    Text(
                        text = "PAO READY NET cannot run in a rooted, instrumented, or tampered environment to protect server endpoints and encrypted VIP configs.",
                        color = TextSecondary,
                        fontSize = 12.5.sp,
                        lineHeight = 18.sp,
                        textAlign = TextAlign.Center
                    )

                    if (allReasons.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(14.dp))
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp),
                            color = BgDeep,
                            border = BorderStroke(1.dp, DisconnectedRed.copy(alpha = 0.35f))
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                allReasons.forEach { reason ->
                                    Text(
                                        text = "• $reason",
                                        color = DisconnectedRed,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(18.dp))

                    Button(
                        onClick = onExitApp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(46.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = DisconnectedRed,
                            contentColor = TextPrimary
                        )
                    ) {
                        Text("Exit App", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
                    }
                }
            }
        }
    }
}

@Composable
fun SnifferWarningDialog(
    report: SecurityAuditReport,
    onRescan: () -> Unit,
    onExitApp: () -> Unit
) {
    AlertDialog(
        onDismissRequest = {},
        containerColor = CardSurface,
        shape = RoundedCornerShape(20.dp),
        icon = {
            Box(
                modifier = Modifier
                    .size(52.dp)
                    .clip(CircleShape)
                    .background(DisconnectedRed.copy(alpha = 0.16f))
                    .border(1.2.dp, DisconnectedRed, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Shield,
                    contentDescription = "Security Warning",
                    tint = DisconnectedRed,
                    modifier = Modifier.size(28.dp)
                )
            }
        },
        title = {
            Text(
                text = "Packet Sniffer Detected",
                color = TextPrimary,
                fontSize = 17.sp,
                fontWeight = FontWeight.ExtraBold,
                textAlign = TextAlign.Center
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Network capture or traffic sniffing tools are installed on this device. VPN connection is blocked to protect server and VIP configs.",
                    color = TextSecondary,
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp
                )
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    color = BgDeep,
                    border = BorderStroke(1.dp, DisconnectedRed.copy(alpha = 0.4f))
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        report.detectedSniffers.forEach { tool ->
                            Text(
                                text = "• \${tool.label} (\${tool.packageName})",
                                color = DisconnectedRed,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }
                Text(
                    text = "Uninstall the detected tool(s) above and tap Re-scan to continue.",
                    color = TextSecondary,
                    fontSize = 11.5.sp
                )
            }
        },
        confirmButton = {
            Button(
                onClick = onRescan,
                colors = ButtonDefaults.buttonColors(
                    containerColor = NeonGreen,
                    contentColor = BgDeep
                )
            ) {
                Text("Re-scan", fontWeight = FontWeight.ExtraBold)
            }
        },
        dismissButton = {
            OutlinedButton(
                onClick = onExitApp,
                border = BorderStroke(1.dp, DisconnectedRed.copy(alpha = 0.6f))
            ) {
                Text("Exit App", color = DisconnectedRed, fontWeight = FontWeight.Bold)
            }
        }
    )
}

@Composable
fun VipExpiredDialog(
    serverName: String,
    expiredDate: String,
    onOpenTelegram: () -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        shape = RoundedCornerShape(20.dp),
        icon = {
            Box(
                modifier = Modifier
                    .size(52.dp)
                    .clip(CircleShape)
                    .background(DisconnectedRed.copy(alpha = 0.16f))
                    .border(1.2.dp, DisconnectedRed, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Schedule,
                    contentDescription = "VIP Config Expired",
                    tint = DisconnectedRed,
                    modifier = Modifier.size(28.dp)
                )
            }
        },
        title = {
            Text(
                text = "VIP Config Expired",
                color = TextPrimary,
                fontSize = 17.sp,
                fontWeight = FontWeight.ExtraBold,
                textAlign = TextAlign.Center
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = if (serverName.isNotBlank()) {
                        "Your VIP config ($serverName) has expired\${if (expiredDate.isNotBlank()) " on $expiredDate" else ""}."
                    } else {
                        "This VIP config has expired."
                    },
                    color = TextSecondary,
                    fontSize = 13.sp,
                    lineHeight = 18.sp
                )
                Text(
                    text = "Join our Telegram channel or message support to renew your VIP access.",
                    color = TextSecondary,
                    fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
        },
        confirmButton = {
            Button(
                onClick = onOpenTelegram,
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFF29B6F6),
                    contentColor = BgDeep
                )
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.Send,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text("Telegram Support", fontWeight = FontWeight.ExtraBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary)
            }
        }
    )
}

@Composable
fun ZiVpnDiagnosticDialog(
    diagnostic: com.pao.v2raynet.core.TunnelDiagnosticError,
    onCopyAll: () -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardSurface,
        titleContentColor = TextPrimary,
        textContentColor = TextSecondary,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.Warning,
                    contentDescription = null,
                    tint = DisconnectedRed,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = diagnostic.title,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = BgDeep,
                    border = BorderStroke(1.dp, DisconnectedRed.copy(alpha = 0.45f))
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = diagnostic.exitStatus,
                            color = DisconnectedRed,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = diagnostic.command,
                            color = TextSecondary,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }

                Text(
                    text = "STDERR / STDOUT",
                    color = NeonGreen,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = BgDeep,
                    border = BorderStroke(1.dp, BorderSubtle)
                ) {
                    SelectionContainer {
                        Text(
                            text = diagnostic.processOutput,
                            color = Color(0xFFFFC1C1),
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            lineHeight = 14.sp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(10.dp)
                        )
                    }
                }

                Text(
                    text = "libhysteria.so -h",
                    color = CyanBadge,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = BgDeep,
                    border = BorderStroke(1.dp, BorderSubtle)
                ) {
                    SelectionContainer {
                        Text(
                            text = diagnostic.helpOutput,
                            color = TextPrimary,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            lineHeight = 14.sp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(10.dp)
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onCopyAll,
                colors = ButtonDefaults.buttonColors(
                    containerColor = NeonGreen,
                    contentColor = BgDeep
                )
            ) {
                Icon(
                    imageVector = Icons.Rounded.ContentCopy,
                    contentDescription = null,
                    modifier = Modifier.size(15.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text("Copy Log", fontWeight = FontWeight.ExtraBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Close", color = TextSecondary)
            }
        }
    )
}

@Preview(showBackground = true, backgroundColor = 0xFF0B1015)
@Composable
fun PaoV2RayPreview() {
    PaoV2RayTheme {
        PaoV2RayApp()
    }
}
`;

export const ANDROID_MANIFEST_XML = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <!-- Required for Android 11+ (API 30+) anti-sniffing & security package detection -->
    <queries>
        <package android:name="com.guoshi.httpcanary" />
        <package android:name="com.guoshi.httpcanary.premium" />
        <package android:name="com.sniffer.httpcanary" />
        <package android:name="app.greyshirts.sslcapture" />
        <package android:name="com.minhui.networkcapture" />
        <package android:name="com.minhui.networkcapture.pro" />
        <package android:name="com.egorovandreyrm.pcapremote" />
        <package android:name="com.emanuelef.remote_capture" />
        <package android:name="org.proxydroid" />
        <package android:name="com.reqable.android" />
        <package android:name="jp.co.taosoftware.android.packetcapture" />
        <package android:name="com.xk72.charles" />
        <package android:name="com.telerik.fiddler" />
        <package android:name="com.packages.sniffer" />
        <package android:name="com.topjohnwu.magisk" />
        <package android:name="io.github.vvb2060.magisk" />
        <package android:name="eu.chainfire.supersu" />
        <package android:name="com.koushikdutta.superuser" />
        <package android:name="com.noshufou.android.su" />
        <package android:name="me.phh.superuser" />
        <package android:name="de.robv.android.xposed.installer" />
        <package android:name="org.lsposed.manager" />
    </queries>

    <application
        android:name=".PaoApplication"
        android:allowBackup="false"
        android:extractNativeLibs="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.PaoV2RayNet">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:theme="@style/Theme.PaoV2RayNet">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!-- Android VpnService declaration for Xray-core + hev-socks5-tunnel -->
        <service
            android:name=".service.PaoVpnService"
            android:exported="false"
            android:foregroundServiceType="specialUse"
            android:permission="android.permission.BIND_VPN_SERVICE">
            <intent-filter>
                <action android:name="android.net.VpnService" />
            </intent-filter>
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="vpn" />
        </service>
    </application>
</manifest>
`;

export const STRINGS_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">PAO READY NET</string>
</resources>
`;

export const THEMES_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.PaoV2RayNet" parent="android:Theme.Material.NoActionBar">
        <item name="android:windowBackground">@android:color/black</item>
    </style>
</resources>
`;

export const PROGUARD_RULES = `# Enable aggressive R8 obfuscation & shrinking for release builds
-repackageclasses 'o'
-allowaccessmodification
-overloadaggressively
-keepattributes Signature,*Annotation*,EnclosingMethod,InnerClasses

# Keep only Gson model classes & enums needed for JSON / VIP config serialization
-keep class com.pao.v2raynet.data.VpnProtocol { *; }
-keepclassmembers class com.pao.v2raynet.data.VpnProtocol { *; }
-keep class com.pao.v2raynet.data.RemoteServerItem { *; }
-keep class com.pao.v2raynet.data.RemoteServerResponse { *; }
-keep class com.pao.v2raynet.data.ServerNode { *; }
-keep class com.pao.v2raynet.data.VipConfigEnvelope { *; }
-keep class com.pao.v2raynet.data.VipImportResult { *; }
-keep class com.pao.v2raynet.data.VipCountdownStatus { *; }
-keep class com.pao.v2raynet.data.CachedServerBundle { *; }

# Keep Libv2ray & hev-socks5-tunnel JNI symbols intact
-keep class libv2ray.** { *; }
-keepclassmembers class libv2ray.** { *; }
-keep class hev.htproxy.** { *; }
-keepclassmembers class hev.htproxy.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**
-dontwarn org.ietf.jgss.**
-dontwarn okhttp3.**
-dontwarn okio.**

# Strip verbose debug logs in release builds
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
`;

export const PROJECT_BUILD_GRADLE = `// Top-level build file where you can add configuration options common to all sub-projects/modules.
plugins {
    id("com.android.application") version "8.6.1" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21" apply false
}
`;

export const SETTINGS_GRADLE = `pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\\\.android.*")
                includeGroupByRegex("com\\\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven { url = uri("https://jitpack.io") }
    }
}

rootProject.name = "PAO-V2Ray-NET"
include(":app")
`;

export const GRADLE_PROPERTIES = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;

export const GRADLE_WRAPPER_PROPERTIES = `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;

export const GITHUB_WORKFLOW_YML = `name: Build PAO READY NET Debug APK

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: 'temurin'

      - name: Accept Android SDK Licenses
        run: yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses || true

      - name: Fetch AndroidLibXrayLite (v24.11.30)
        run: |
          mkdir -p app/libs
          for TAG in "v24.11.30" "v26.6.1" "v25.10.15"; do
            if curl -fsSL -o app/libs/libv2ray.aar "https://github.com/2dust/AndroidLibXrayLite/releases/download/\${TAG}/libv2ray.aar"; then
              echo "Downloaded AndroidLibXrayLite \${TAG}"
              break
            fi
          done
          if [ ! -s app/libs/libv2ray.aar ]; then
            curl -fsSL -o app/libs/libv2ray.aar "https://github.com/2dust/AndroidLibXrayLite/releases/latest/download/libv2ray.aar"
          fi
          ls -lh app/libs/libv2ray.aar

      - name: Build libhev-socks5-tunnel.so via Android NDK
        run: |
          NDK_DIR=$(ls -d "$ANDROID_HOME/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)
          if [ -z "$NDK_DIR" ] || [ ! -x "$NDK_DIR/ndk-build" ]; then
            "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "ndk;26.3.11579264"
            NDK_DIR="$ANDROID_HOME/ndk/26.3.11579264"
          fi
          NDK_BUILD="$NDK_DIR/ndk-build"
          echo "Using ndk-build at: $NDK_BUILD"

          rm -rf /tmp/hev-socks5-tunnel
          git clone --depth 1 --recursive https://github.com/heiher/hev-socks5-tunnel.git /tmp/hev-socks5-tunnel
          cd /tmp/hev-socks5-tunnel

          # Ensure Android.mk / hev-jni.c match hev.htproxy.TProxyService
          sed -i 's|hev/sockstun|hev/htproxy|g' Android.mk src/hev-jni.c || true
          grep -n -C 2 "PKGNAME\\|CLSNAME\\|TProxyStartService\\|TProxyStopService\\|TProxyGetStats" Android.mk src/hev-jni.c || true

          "$NDK_BUILD" \\
            NDK_PROJECT_PATH=. \\
            APP_BUILD_SCRIPT=Android.mk \\
            NDK_APPLICATION_MK=Application.mk \\
            APP_ABI="arm64-v8a armeabi-v7a x86_64 x86" \\
            APP_PLATFORM=android-24 \\
            APP_CFLAGS="-O3 -DPKGNAME=hev/htproxy -DCLSNAME=TProxyService"

          for ABI in arm64-v8a armeabi-v7a x86_64 x86; do
            mkdir -p "$GITHUB_WORKSPACE/app/src/main/jniLibs/$ABI"
            cp -f "libs/$ABI/libhev-socks5-tunnel.so" "$GITHUB_WORKSPACE/app/src/main/jniLibs/$ABI/libhev-socks5-tunnel.so"
            ls -lh "$GITHUB_WORKSPACE/app/src/main/jniLibs/$ABI/libhev-socks5-tunnel.so"
          done
          strings "$GITHUB_WORKSPACE/app/src/main/jniLibs/arm64-v8a/libhev-socks5-tunnel.so" | grep -E "hev/htproxy|TProxyStartService|TProxyStopService|TProxyIsRunning" || true

      - name: Set up Go for DNSTT (SlowDNS)
        uses: actions/setup-go@v5
        with:
          go-version: '1.22'

      - name: Build libdnstt.so (DNSTT SlowDNS Client)
        run: |
          NDK_DIR=$(ls -d "$ANDROID_HOME/ndk/"* 2>/dev/null | sort -V | tail -n 1 || true)
          if [ -z "$NDK_DIR" ] || [ ! -d "$NDK_DIR/toolchains/llvm/prebuilt/linux-x86_64/bin" ]; then
            "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "ndk;26.3.11579264"
            NDK_DIR="$ANDROID_HOME/ndk/26.3.11579264"
          fi
          NDK_BIN="$NDK_DIR/toolchains/llvm/prebuilt/linux-x86_64/bin"
          echo "Using NDK LLVM bin at: $NDK_BIN"

          rm -rf /tmp/dnstt
          git clone https://www.bamsoftware.com/git/dnstt.git /tmp/dnstt
          cd /tmp/dnstt/dnstt-client

          build_dnstt() {
            local ABI="$1"
            local GOARCH="$2"
            local GOARM_ENV="$3"
            local CC_BIN="$4"
            local OUT_DIR="$GITHUB_WORKSPACE/app/src/main/jniLibs/$ABI"
            mkdir -p "$OUT_DIR"
            echo "Building libdnstt.so for $ABI (GOARCH=$GOARCH GOARM=$GOARM_ENV CC=$(basename "$CC_BIN"))..."
            CGO_ENABLED=1 CC="$CC_BIN" GOOS=android GOARCH="$GOARCH" GOARM="$GOARM_ENV" \\
              go build -trimpath -ldflags="-s -w" -o "$OUT_DIR/libdnstt.so" .
            chmod 755 "$OUT_DIR/libdnstt.so"
            ls -lh "$OUT_DIR/libdnstt.so"
            file "$OUT_DIR/libdnstt.so" || true
          }

          build_dnstt "arm64-v8a" "arm64" "" "$NDK_BIN/aarch64-linux-android24-clang"
          build_dnstt "armeabi-v7a" "arm" "7" "$NDK_BIN/armv7a-linux-androideabi24-clang"
          build_dnstt "x86_64" "amd64" "" "$NDK_BIN/x86_64-linux-android24-clang"
          build_dnstt "x86" "386" "" "$NDK_BIN/i686-linux-android24-clang"

      - name: Download ZiVPN-compatible libhysteria.so (zahidbd2/udp-zivpn)
        run: |
          set -euo pipefail
          FALLBACK_TAG="udp-zivpn_1.4.9"
          LATEST_TAG=$(curl -fsSL "https://api.github.com/repos/zahidbd2/udp-zivpn/releases/latest" \\
            | sed -n 's/.*"tag_name":[[:space:]]*"\\([^"]*\\)".*/\\1/p' | head -n 1 || true)
          RELEASE_TAG="\${LATEST_TAG:-$FALLBACK_TAG}"
          echo "Using zahidbd2/udp-zivpn release tag: \${RELEASE_TAG} (fallback: \${FALLBACK_TAG})"

          download_zivpn() {
            local ABI="$1"
            local ASSET="$2"
            local OUT_DIR="$GITHUB_WORKSPACE/app/src/main/jniLibs/$ABI"
            local OUT_FILE="$OUT_DIR/libhysteria.so"
            mkdir -p "$OUT_DIR"

            local URL_PRIMARY="https://github.com/zahidbd2/udp-zivpn/releases/download/\${RELEASE_TAG}/\${ASSET}"
            local URL_FALLBACK="https://github.com/zahidbd2/udp-zivpn/releases/download/\${FALLBACK_TAG}/\${ASSET}"

            echo "Downloading \${ASSET} -> jniLibs/\${ABI}/libhysteria.so"
            if ! curl -fsSL -L -o "$OUT_FILE" "$URL_PRIMARY"; then
              echo "Primary download failed (\${URL_PRIMARY}), trying fallback (\${URL_FALLBACK})..."
              curl -fsSL -L -o "$OUT_FILE" "$URL_FALLBACK"
            fi

            chmod 755 "$OUT_FILE"
            test -s "$OUT_FILE"
            ls -lh "$OUT_FILE"
            file "$OUT_FILE" || true
          }

          download_zivpn "arm64-v8a" "udp-zivpn-linux-arm64"
          download_zivpn "armeabi-v7a" "udp-zivpn-linux-arm"
          download_zivpn "x86_64" "udp-zivpn-linux-amd64"

          # Log supported CLI flags from the x86_64 binary for CI diagnostics
          timeout 2 "$GITHUB_WORKSPACE/app/src/main/jniLibs/x86_64/libhysteria.so" --help 2>&1 || true

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.9'

      - name: Generate Gradle Wrapper if missing
        run: |
          if [ ! -f "./gradlew" ] || [ ! -f "gradle/wrapper/gradle-wrapper.jar" ]; then
            gradle wrapper --gradle-version 8.9
          fi
          chmod +x gradlew

      - name: Build Debug APK
        run: ./gradlew assembleDebug --no-daemon --stacktrace

      - name: Upload app-debug.apk artifact
        uses: actions/upload-artifact@v4
        with:
          name: PAO-V2Ray-NET-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          if-no-files-found: error
`;

export const COLORS_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0B1220</color>
</resources>
`;

export const IC_LAUNCHER_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;

export const IC_LAUNCHER_ROUND_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;

export const IC_LAUNCHER_BACKGROUND_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">

    <!-- Base Deep Navy Background (#0B1220) -->
    <path
        android:fillColor="#0B1220"
        android:pathData="M0,0h108v108h-108z" />

    <!-- Soft Emerald & Cyan Ambient Radial Glow -->
    <path android:pathData="M54,54m-48,0a48,48 0,1 1,96 0a48,48 0,1 1,-96 0">
        <aapt:attr name="android:fillColor">
            <gradient
                android:centerX="54"
                android:centerY="52"
                android:gradientRadius="48"
                android:type="radial">
                <item
                    android:color="#3000E676"
                    android:offset="0.0" />
                <item
                    android:color="#1A00B8D4"
                    android:offset="0.48" />
                <item
                    android:color="#000B1220"
                    android:offset="1.0" />
            </gradient>
        </aapt:attr>
    </path>

    <!-- Subtle Cyber Perimeter Ring -->
    <path
        android:fillColor="@android:color/transparent"
        android:pathData="M54,14 A40,40 0 1,1 53.99,14 Z"
        android:strokeAlpha="0.16"
        android:strokeColor="#00B8D4"
        android:strokeWidth="0.9" />
</vector>
`;

export const IC_LAUNCHER_FOREGROUND_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">

    <!-- Outer Neon Aura Behind Shield -->
    <path
        android:fillAlpha="0.22"
        android:fillColor="#00E676"
        android:pathData="M54,23.5 L78.5,33.5 V52.5 C78.5,68.8 68.1,81.3 54,86.5 C39.9,81.3 29.5,68.8 29.5,52.5 V33.5 Z" />

    <!-- Outer Glowing Emerald-to-Cyan Shield Shell -->
    <path
        android:pathData="M54,26 L75.5,35 V52.2 C75.5,66.6 66.4,77.7 54,82.4 C41.6,77.7 32.5,66.6 32.5,52.2 V35 Z"
        android:strokeColor="#69F0AE"
        android:strokeLineJoin="round"
        android:strokeWidth="1.6">
        <aapt:attr name="android:fillColor">
            <gradient
                android:endX="75.5"
                android:endY="82.4"
                android:startX="32.5"
                android:startY="26"
                android:type="linear">
                <item
                    android:color="#00E676"
                    android:offset="0.0" />
                <item
                    android:color="#00D4A8"
                    android:offset="0.55" />
                <item
                    android:color="#00B8D4"
                    android:offset="1.0" />
            </gradient>
        </aapt:attr>
    </path>

    <!-- Inner Dark Navy Shield Core for High-Contrast Depth -->
    <path
        android:fillColor="#0B1220"
        android:pathData="M54,30.5 L71.2,37.8 V52.0 C71.2,63.9 63.8,73.1 54,77.2 C44.2,73.1 36.8,63.9 36.8,52.0 V37.8 Z"
        android:strokeAlpha="0.65"
        android:strokeColor="#00B8D4"
        android:strokeWidth="1.1" />

    <!-- Center Glowing Lightning Bolt -->
    <path
        android:pathData="M56.8,37.2 L44.2,54.8 H52.4 L49.6,69.8 L63.8,51.2 H55.1 Z"
        android:strokeColor="#FFFFFF"
        android:strokeLineJoin="round"
        android:strokeWidth="0.8">
        <aapt:attr name="android:fillColor">
            <gradient
                android:endX="56"
                android:endY="69.8"
                android:startX="52"
                android:startY="37.2"
                android:type="linear">
                <item
                    android:color="#E8FFF5"
                    android:offset="0.0" />
                <item
                    android:color="#00E676"
                    android:offset="0.55" />
                <item
                    android:color="#00B8D4"
                    android:offset="1.0" />
            </gradient>
        </aapt:attr>
    </path>
</vector>
`;

export const IC_LAUNCHER_MONOCHROME_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M54,26 L75.5,35 V52.2 C75.5,66.6 66.4,77.7 54,82.4 C41.6,77.7 32.5,66.6 32.5,52.2 V35 Z M56.8,37.2 L44.2,54.8 H52.4 L49.6,69.8 L63.8,51.2 H55.1 Z"
        android:fillType="evenOdd" />
</vector>
`;

export const IC_VPN_NOTIFICATION_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFF"
        android:fillType="evenOdd"
        android:pathData="M12,2 L4,5.4 V11.2 C4,16.4 7.4,20.9 12,22.4 C16.6,20.9 20,16.4 20,11.2 V5.4 Z M13.1,6.4 L8.6,12.7 H11.6 L10.6,18 L15.6,11.4 H12.5 Z" />
</vector>
`;

export const SAMPLE_SERVERS_JSON_STRING = JSON.stringify(EMPTY_SERVERS_PAYLOAD, null, 2) + '\n';

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/hev/htproxy/TProxyService.kt',
    name: 'TProxyService.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary: 'Throwable-safe lazy JNI wrapper for libhev-socks5-tunnel.so bridging TUN packets into local SOCKS5 :10808.',
    content: TPROXY_SERVICE_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/service/PaoVpnService.kt',
    name: 'PaoVpnService.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'Android 14+ specialUse VpnService with Throwable-safe Libv2ray SOCKS5 :10808, cacheDir YAML config, and hev-socks5-tunnel TUN routing.',
    content: PAO_VPN_SERVICE_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/ConfigGenerator.kt',
    name: 'ConfigGenerator.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'Dynamic Xray JSON builder for VLESS, VMess & Shadowsocks with SOCKS5 :10808 inbound, sniffing, stats/policy, and DNS routing.',
    content: CONFIG_GENERATOR_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/PayloadSocketFactory.kt',
    name: 'PayloadSocketFactory.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'HTTP Injector / SocksHttp payload parser and VpnService.protect SocketFactory supporting [crlf], [split]/[delay_split], TLS/SNI, and HTTP proxy routing.',
    content: PAYLOAD_SOCKET_FACTORY_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/SshWsTunnelManager.kt',
    name: 'SshWsTunnelManager.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'JSch SSH session manager with RFC 1928 dynamic SOCKS5 server on 127.0.0.1:10808, direct-tcpip forwarding, DNS relay, and live byte counters.',
    content: SSH_WS_TUNNEL_MANAGER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/SlowDnsTunnelManager.kt',
    name: 'SlowDnsTunnelManager.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'DNSTT SlowDNS engine launching libdnstt.so with custom UDP/DoH/DoT DNS resolvers, ConnectivityManager SIM DNS auto-detect, and JSch/direct SOCKS5 :10808 bridge.',
    content: SLOW_DNS_TUNNEL_MANAGER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/ZiVpnTunnelManager.kt',
    name: 'ZiVpnTunnelManager.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'ZiVPN UDP (Hysteria) tunnel manager writing cacheDir/zivpn_client.json, launching libhysteria.so, logging to Developer Logs, and excluding VPS IP from TUN.',
    content: ZIVPN_TUNNEL_MANAGER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/RealLatencyTester.kt',
    name: 'RealLatencyTester.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'Real end-to-end HTTP 204 latency tester for all 6 protocols (Xray VLESS/VMess/SS, JSch SSH, SlowDNS DNSTT, and ZiVPN UDP Hysteria) with 5s timeouts.',
    content: REAL_LATENCY_TESTER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/DeviceIdManager.kt',
    name: 'DeviceIdManager.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'Deterministic hardware-bound Device ID (PAO-XXXX-XXXX) generator, clipboard copy helper, and constant-time SHA-256 admin verification.',
    content: DEVICE_ID_MANAGER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/SecurityGuard.kt',
    name: 'SecurityGuard.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary: 'Anti-sniffing package scanner, anti-root/signature tamper protection, and obfuscated AES seed & update URL reconstruction.',
    content: SECURITY_GUARD_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/CrashReporter.kt',
    name: 'CrashReporter.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'Global UncaughtExceptionHandler saving fatal crash stacktraces to SharedPreferences and restoring them to Connection Log.',
    content: CRASH_REPORTER_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/core/VpnRuntimeState.kt',
    name: 'VpnRuntimeState.kt',
    group: 'VPN Engine Core',
    language: 'kotlin',
    summary:
      'StateFlow telemetry bus streaming tunnel status, Libv2ray outbound traffic stats, and live logs to Compose UI.',
    content: VPN_RUNTIME_STATE_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/PaoApplication.kt',
    name: 'PaoApplication.kt',
    group: 'Kotlin Source',
    language: 'kotlin',
    summary:
      'Application subclass installing global CrashReporter UncaughtExceptionHandler before services or activities start.',
    content: PAO_APPLICATION_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/MainActivity.kt',
    name: 'MainActivity.kt',
    group: 'Kotlin Source',
    language: 'kotlin',
    summary:
      'Jetpack Compose UI observing VpnRuntimeState, crash log recovery, VpnService permission launcher, and 2-tab Xray + SSH WS Add/Import sheet.',
    content: MAIN_ACTIVITY_KT,
  },
  {
    path: 'app/src/main/java/com/pao/v2raynet/data/ServerRepository.kt',
    name: 'ServerRepository.kt',
    group: 'Kotlin Source',
    language: 'kotlin',
    summary:
      'OkHttp + Gson remote servers.json & URI/Base64 parser (VLESS, VMess, Shadowsocks, SSH WS, paolock://) with SharedPreferences cache.',
    content: SERVER_REPOSITORY_KT,
  },
  {
    path: 'app/build.gradle.kts',
    name: 'app/build.gradle.kts',
    group: 'Gradle & Build',
    language: 'kotlin',
    summary:
      'Includes libs/libv2ray.aar, JSch 0.2.21, OkHttp, Gson, Coil, Material3, 4-ABI ndk filters, and jniLibs packaging.',
    content: BUILD_GRADLE_APP,
  },
  {
    path: 'build.gradle.kts',
    name: 'build.gradle.kts (Root)',
    group: 'Gradle & Build',
    language: 'kotlin',
    summary: 'Root project plugin configuration (AGP 8.6.1, Kotlin 2.0.21, Compose plugin).',
    content: PROJECT_BUILD_GRADLE,
  },
  {
    path: 'settings.gradle.kts',
    name: 'settings.gradle.kts',
    group: 'Gradle & Build',
    language: 'kotlin',
    summary: 'Gradle repositories (Google, Maven Central, JitPack) and :app module configuration.',
    content: SETTINGS_GRADLE,
  },
  {
    path: 'gradle.properties',
    name: 'gradle.properties',
    group: 'Gradle & Build',
    language: 'properties',
    summary: 'AndroidX, JVM heap args, and non-transitive R class configuration.',
    content: GRADLE_PROPERTIES,
  },
  {
    path: 'gradle/wrapper/gradle-wrapper.properties',
    name: 'gradle-wrapper.properties',
    group: 'Gradle & Build',
    language: 'properties',
    summary: 'Gradle 8.9 wrapper distribution URL.',
    content: GRADLE_WRAPPER_PROPERTIES,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    name: 'AndroidManifest.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary:
      'Registers PaoApplication, VPN permissions, extractNativeLibs=true, and PaoVpnService specialUse FGS subtype=vpn.',
    content: ANDROID_MANIFEST_XML,
  },
  {
    path: 'app/src/main/res/values/strings.xml',
    name: 'strings.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'App display name resource.',
    content: STRINGS_XML,
  },
  {
    path: 'app/src/main/res/values/themes.xml',
    name: 'themes.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Base dark window theme for Compose EdgeToEdge launch.',
    content: THEMES_XML,
  },
  {
    path: 'app/src/main/res/values/colors.xml',
    name: 'colors.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Dark navy (#0B1220) adaptive launcher background color.',
    content: COLORS_XML,
  },
  {
    path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    name: 'ic_launcher.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Adaptive launcher icon linking navy background, neon shield foreground, and monochrome layer.',
    content: IC_LAUNCHER_XML,
  },
  {
    path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml',
    name: 'ic_launcher_round.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Round adaptive launcher icon linking navy background, neon shield foreground, and monochrome layer.',
    content: IC_LAUNCHER_ROUND_XML,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_background.xml',
    name: 'ic_launcher_background.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Dark navy (#0B1220) vector background with emerald/cyan radial glow.',
    content: IC_LAUNCHER_BACKGROUND_XML,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
    name: 'ic_launcher_foreground.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Glowing emerald/cyan neon shield vector with center lightning bolt.',
    content: IC_LAUNCHER_FOREGROUND_XML,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_monochrome.xml',
    name: 'ic_launcher_monochrome.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Monochrome shield and lightning bolt layer for Android 13+ themed icons.',
    content: IC_LAUNCHER_MONOCHROME_XML,
  },
  {
    path: 'app/src/main/res/drawable/ic_vpn_notification.xml',
    name: 'ic_vpn_notification.xml',
    group: 'Manifest & Resources',
    language: 'xml',
    summary: 'Monochrome white VPN status bar notification icon.',
    content: IC_VPN_NOTIFICATION_XML,
  },
  {
    path: 'app/proguard-rules.pro',
    name: 'proguard-rules.pro',
    group: 'Manifest & Resources',
    language: 'proguard',
    summary: 'R8 keep rules for libv2ray, JSch, hev-socks5-tunnel, and Gson.',
    content: PROGUARD_RULES,
  },
  {
    path: '.github/workflows/build-apk.yml',
    name: 'build-apk.yml',
    group: 'GitHub Actions & Config',
    language: 'yaml',
    summary:
      'Downloads stable AndroidLibXrayLite (v24.11.30), builds libhev-socks5-tunnel.so for 4 ABIs via NDK, verifies JNI symbols, and compiles Debug APK.',
    content: GITHUB_WORKFLOW_YML,
  },
  {
    path: 'servers.json',
    name: 'servers.json',
    group: 'GitHub Actions & Config',
    language: 'json',
    summary:
      'Empty default remote servers.json template ready for subscription updates.',
    content: SAMPLE_SERVERS_JSON_STRING,
  },
];
