package com.pao.v2raynet.core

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
