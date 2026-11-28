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

data class ForwarderConfig(
  val ingestUrl: String = DEFAULT_INGEST_URL,
  val apiKey: String = "",
  val missionId: String = "",
  val fallbackDeviceId: String = "SM-G766B",
  val wayrenPollUrl: String = "",
  val enableScreenReader: Boolean = true,
  val enableFileWatcher: Boolean = true,
) {
  companion object {
    const val DEFAULT_INGEST_URL = "http://192.168.99.1:8097/api/blackbox/ingest"
    const val USB_ADB_URL = "http://127.0.0.1:8097/api/blackbox/ingest"
    const val MAC_WIFI_URL = "http://192.168.1.157:8097/api/blackbox/ingest"
    const val MAC_HOTSPOT_URL = "http://192.168.168.74:8097/api/blackbox/ingest"
    const val COPV2_LOCAL_URL = "http://192.168.1.157:8096/api/v1/tracking/positions"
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
  val lastHttpStatus: String = "รอคำสั่งปฏิบัติงาน",
  val lastForwardedAt: String = "-",
  val diagnosticSummary: String = "",
  val activeTracks: List<ParsedTrack> = emptyList(),
  val logs: List<ForwardLogEntry> = emptyList(),
)
