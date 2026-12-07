package com.copv2.mimsforwarder.model

data class ParsedTrack(
  val serialNumber: String,
  val callsign: String,
  val displayName: String,
  val latitude: Double,
  val longitude: Double,
  val altitudeM: Double? = null,
  val speedKph: Double? = null,
  val headingDeg: Double? = null,
  val accuracyM: Double? = null,
  val assetDomain: String = "GROUND",
  val equipmentType: String = "GROUND_VEHICLE",
  val serviceBranch: String = "RTA",
  val recordedAt: String = "",
  val rawType: String = "",
  val remarks: String = "",
  val sourcePort: Int = 0,
  val captureChannel: String = "UDP",
)

data class ParseResult(
  val format: String,
  val tracks: List<ParsedTrack>,
  val textPreview: String,
  val error: String? = null,
)

object OutboundProtocol {
  const val AUTO = "AUTO"
  const val UDP = "UDP"
  const val HTTP = "HTTP"
  const val TCP = "TCP"
}

object PayloadMode {
  const val RAW = "RAW"
  const val JSON = "JSON"
  const val BOTH = "BOTH"
}

fun defaultNodeIdentifier(): String {
  val model = runCatching { android.os.Build.MODEL }.getOrNull().orEmpty().trim()
  return if (model.isNotEmpty()) model.replace(' ', '-') else "ANDROID-NODE"
}

data class ForwarderConfig(
  val outboundTarget: String = "",
  val outboundProtocol: String = OutboundProtocol.UDP,
  val payloadMode: String = PayloadMode.RAW,
  val apiKey: String = "",
  val missionId: String = "",
  val fallbackDeviceId: String = defaultNodeIdentifier(),
  val inboundUdpPorts: String = DEFAULT_UDP_PORTS,
  val inboundMulticastGroups: String = DEFAULT_MULTICAST_GROUPS,
  val inboundHttpPort: Int = DEFAULT_HTTP_INBOUND_PORT,
  val enableLocalWayren8084: Boolean = true,
  val localWayrenBaseUrl: String = DEFAULT_WAYREN_BASE_URL,
  val wayrenChannelIds: String = "",
  val wayrenPollUrl: String = "",
  val downlinkPollUrl: String = "",
  val localRelayTarget: String = DEFAULT_LOCAL_RELAY_TARGET,
  val enableLocalRelay: Boolean = true,
  val enableScreenReader: Boolean = false,
  val enableFileWatcher: Boolean = true,
) {
  companion object {
    const val DEFAULT_UDP_PORTS = "14005,14000,43210,43211,6969"
    const val DEFAULT_MULTICAST_GROUPS = "225.10.67.39,239.255.225.150,239.255.225.160,239.2.3.1"
    const val DEFAULT_HTTP_INBOUND_PORT = 8099
    const val DEFAULT_WAYREN_BASE_URL = "http://127.0.0.1:8084"
    const val DEFAULT_LOCAL_RELAY_TARGET = "127.0.0.1:14000"
  }
}

data class ForwardLogEntry(
  val id: Long,
  val timeText: String,
  val level: String,
  val message: String,
)

data class ForwarderUiSnapshot(
  val isRunning: Boolean = false,
  val hasStorageAccess: Boolean = false,
  val accessibilitySupported: Boolean = false,
  val hasAccessibilityAccess: Boolean = false,
  val localIps: List<String> = emptyList(),
  val boundListeners: List<String> = emptyList(),
  val rxPackets: Long = 0,
  val parsedTracksTotal: Long = 0,
  val fileTracksTotal: Long = 0,
  val screenTracksTotal: Long = 0,
  val restTracksTotal: Long = 0,
  val httpSuccessCount: Long = 0,
  val httpErrorCount: Long = 0,
  val txRawCount: Long = 0,
  val txJsonCount: Long = 0,
  val downlinkRxCount: Long = 0,
  val lastRawPreview: String = "",
  val lastHttpStatus: String = "รอคำสั่งปฏิบัติงาน",
  val lastForwardedAt: String = "-",
  val diagnosticSummary: String = "",
  val activeTracks: List<ParsedTrack> = emptyList(),
  val logs: List<ForwardLogEntry> = emptyList(),
)
