package com.copv2.mimsforwarder.data

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import com.copv2.mimsforwarder.model.ForwardLogEntry
import com.copv2.mimsforwarder.model.ForwarderConfig
import com.copv2.mimsforwarder.model.ForwarderUiSnapshot
import com.copv2.mimsforwarder.model.OutboundProtocol
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.model.PayloadMode
import com.copv2.mimsforwarder.model.defaultNodeIdentifier
import com.copv2.mimsforwarder.network.Copv2HttpClient
import com.copv2.mimsforwarder.network.HttpSendOutcome
import com.copv2.mimsforwarder.parser.Copv2PayloadBuilder
import com.copv2.mimsforwarder.parser.TelemetryParser
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.net.DatagramSocket
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

object ForwarderRepository {

  private const val PREFS_NAME = "mims_forwarder_prefs"
  private const val KEY_INGEST_URL = "ingest_url"
  private const val KEY_OUTBOUND_TARGET = "outbound_target"
  private const val KEY_OUTBOUND_PROTOCOL = "outbound_protocol"
  private const val KEY_PAYLOAD_MODE = "payload_mode"
  private const val KEY_API_KEY = "api_key"
  private const val KEY_MISSION_ID = "mission_id"
  private const val KEY_FALLBACK_ID = "fallback_device_id"
  private const val KEY_INBOUND_UDP_PORTS = "inbound_udp_ports"
  private const val KEY_INBOUND_MCAST_GROUPS = "inbound_mcast_groups"
  private const val KEY_INBOUND_HTTP_PORT = "inbound_http_port"
  private const val KEY_ENABLE_WAYREN_8084 = "enable_local_wayren_8084"
  private const val KEY_WAYREN_BASE_URL = "local_wayren_base_url"
  private const val KEY_WAYREN_CHANNEL_IDS = "wayren_channel_ids"
  private const val KEY_WAYREN_POLL_URL = "wayren_poll_url"
  private const val KEY_DOWNLINK_POLL_URL = "downlink_poll_url"
  private const val KEY_LOCAL_RELAY_TARGET = "local_relay_target"
  private const val KEY_ENABLE_LOCAL_RELAY = "enable_local_relay"
  private const val KEY_ENABLE_SCREEN = "enable_screen_reader"
  private const val KEY_ENABLE_FILE = "enable_file_watcher"

  private val LEGACY_HARDCODED_URLS = setOf(
    "http://192.168.99.1:8097/api/blackbox/ingest",
    "http://127.0.0.1:8097/api/blackbox/ingest",
    "http://192.168.1.157:8097/api/blackbox/ingest",
    "http://192.168.168.74:8097/api/blackbox/ingest",
    "http://192.168.1.157:8096/api/v1/tracking/positions",
  )

  private val logCounter = AtomicLong(0)
  private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)
  private val sharedForwardExecutor: ExecutorService = Executors.newSingleThreadExecutor()
  private val downlinkExecutor: ExecutorService = Executors.newSingleThreadExecutor()
  private val warnedEmptyTarget = AtomicBoolean(false)

  @Volatile
  private var sharedUdpOutSocket: DatagramSocket? = null

  private val _config = MutableStateFlow(ForwarderConfig())
  val config: StateFlow<ForwarderConfig> = _config.asStateFlow()

  private val _snapshot = MutableStateFlow(ForwarderUiSnapshot())
  val snapshot: StateFlow<ForwarderUiSnapshot> = _snapshot.asStateFlow()

  private val tracksBySerial = linkedMapOf<String, ParsedTrack>()
  private val lock = Any()

  fun setUdpOutSocket(socket: DatagramSocket?) {
    sharedUdpOutSocket = socket
  }

  fun getUdpOutLocalPort(): Int = sharedUdpOutSocket?.takeIf { !it.isClosed }?.localPort ?: -1

  fun loadConfig(context: Context): ForwarderConfig {
    val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val storedTarget = prefs.getString(KEY_OUTBOUND_TARGET, null)
    val migratedTarget = if (storedTarget != null) {
      storedTarget
    } else {
      val legacy = prefs.getString(KEY_INGEST_URL, "").orEmpty().trim()
      if (legacy.isNotEmpty() && legacy !in LEGACY_HARDCODED_URLS) legacy else ""
    }
    val legacyFallback = prefs.getString(KEY_FALLBACK_ID, "").orEmpty().trim()
    val resolvedFallback = if (legacyFallback.isNotEmpty() && legacyFallback != "SM-G766B") {
      legacyFallback
    } else {
      defaultNodeIdentifier()
    }

    val loaded = ForwarderConfig(
      outboundTarget = migratedTarget,
      outboundProtocol = prefs.getString(KEY_OUTBOUND_PROTOCOL, OutboundProtocol.UDP).orEmpty()
        .ifBlank { OutboundProtocol.UDP },
      payloadMode = prefs.getString(KEY_PAYLOAD_MODE, PayloadMode.RAW).orEmpty()
        .ifBlank { PayloadMode.RAW },
      apiKey = prefs.getString(KEY_API_KEY, "").orEmpty(),
      missionId = prefs.getString(KEY_MISSION_ID, "").orEmpty(),
      fallbackDeviceId = resolvedFallback,
      inboundUdpPorts = prefs.getString(KEY_INBOUND_UDP_PORTS, ForwarderConfig.DEFAULT_UDP_PORTS).orEmpty()
        .ifBlank { ForwarderConfig.DEFAULT_UDP_PORTS },
      inboundMulticastGroups = prefs.getString(KEY_INBOUND_MCAST_GROUPS, ForwarderConfig.DEFAULT_MULTICAST_GROUPS).orEmpty(),
      inboundHttpPort = prefs.getInt(KEY_INBOUND_HTTP_PORT, ForwarderConfig.DEFAULT_HTTP_INBOUND_PORT),
      enableLocalWayren8084 = prefs.getBoolean(KEY_ENABLE_WAYREN_8084, true),
      localWayrenBaseUrl = prefs.getString(KEY_WAYREN_BASE_URL, ForwarderConfig.DEFAULT_WAYREN_BASE_URL).orEmpty()
        .ifBlank { ForwarderConfig.DEFAULT_WAYREN_BASE_URL },
      wayrenChannelIds = prefs.getString(KEY_WAYREN_CHANNEL_IDS, "").orEmpty(),
      wayrenPollUrl = prefs.getString(KEY_WAYREN_POLL_URL, "").orEmpty(),
      downlinkPollUrl = prefs.getString(KEY_DOWNLINK_POLL_URL, "").orEmpty(),
      localRelayTarget = prefs.getString(KEY_LOCAL_RELAY_TARGET, ForwarderConfig.DEFAULT_LOCAL_RELAY_TARGET).orEmpty(),
      enableLocalRelay = prefs.getBoolean(KEY_ENABLE_LOCAL_RELAY, true),
      enableScreenReader = prefs.getBoolean(KEY_ENABLE_SCREEN, false),
      enableFileWatcher = prefs.getBoolean(KEY_ENABLE_FILE, true),
    )
    _config.value = loaded
    refreshPermissionsStatus(context)
    return loaded
  }

  fun saveConfig(context: Context, updated: ForwarderConfig) {
    val clean = updated.copy(
      outboundTarget = updated.outboundTarget.trim(),
      outboundProtocol = updated.outboundProtocol.trim().ifBlank { OutboundProtocol.UDP },
      payloadMode = updated.payloadMode.trim().ifBlank { PayloadMode.RAW },
      apiKey = updated.apiKey.trim(),
      missionId = updated.missionId.trim(),
      fallbackDeviceId = updated.fallbackDeviceId.trim().ifEmpty { defaultNodeIdentifier() },
      inboundUdpPorts = updated.inboundUdpPorts.trim().ifBlank { ForwarderConfig.DEFAULT_UDP_PORTS },
      inboundMulticastGroups = updated.inboundMulticastGroups.trim(),
      inboundHttpPort = updated.inboundHttpPort.coerceIn(0, 65535),
      localWayrenBaseUrl = updated.localWayrenBaseUrl.trim().ifBlank { ForwarderConfig.DEFAULT_WAYREN_BASE_URL },
      wayrenChannelIds = updated.wayrenChannelIds.trim(),
      wayrenPollUrl = updated.wayrenPollUrl.trim(),
      downlinkPollUrl = updated.downlinkPollUrl.trim(),
      localRelayTarget = updated.localRelayTarget.trim(),
    )
    if (clean.outboundTarget.isNotEmpty()) {
      warnedEmptyTarget.set(false)
    }
    _config.value = clean
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_OUTBOUND_TARGET, clean.outboundTarget)
      .putString(KEY_OUTBOUND_PROTOCOL, clean.outboundProtocol)
      .putString(KEY_PAYLOAD_MODE, clean.payloadMode)
      .putString(KEY_API_KEY, clean.apiKey)
      .putString(KEY_MISSION_ID, clean.missionId)
      .putString(KEY_FALLBACK_ID, clean.fallbackDeviceId)
      .putString(KEY_INBOUND_UDP_PORTS, clean.inboundUdpPorts)
      .putString(KEY_INBOUND_MCAST_GROUPS, clean.inboundMulticastGroups)
      .putInt(KEY_INBOUND_HTTP_PORT, clean.inboundHttpPort)
      .putBoolean(KEY_ENABLE_WAYREN_8084, clean.enableLocalWayren8084)
      .putString(KEY_WAYREN_BASE_URL, clean.localWayrenBaseUrl)
      .putString(KEY_WAYREN_CHANNEL_IDS, clean.wayrenChannelIds)
      .putString(KEY_WAYREN_POLL_URL, clean.wayrenPollUrl)
      .putString(KEY_DOWNLINK_POLL_URL, clean.downlinkPollUrl)
      .putString(KEY_LOCAL_RELAY_TARGET, clean.localRelayTarget)
      .putBoolean(KEY_ENABLE_LOCAL_RELAY, clean.enableLocalRelay)
      .putBoolean(KEY_ENABLE_SCREEN, clean.enableScreenReader)
      .putBoolean(KEY_ENABLE_FILE, clean.enableFileWatcher)
      .apply()
  }

  fun refreshPermissionsStatus(context: Context) {
    val storageOk = MimsStorageWatcher.hasStorageAccess(context)
    val a11ySupported = isAccessibilityServiceDeclared(context)
    val a11yOk = a11ySupported && isAccessibilityEnabled(context)
    _snapshot.update {
      it.copy(
        hasStorageAccess = storageOk,
        accessibilitySupported = a11ySupported,
        hasAccessibilityAccess = a11yOk,
      )
    }
  }

  private fun isAccessibilityServiceDeclared(context: Context): Boolean {
    val intent = Intent("android.accessibilityservice.AccessibilityService").setPackage(context.packageName)
    val matches = context.packageManager.queryIntentServices(intent, PackageManager.MATCH_DISABLED_COMPONENTS)
    return matches.isNotEmpty()
  }

  private fun isAccessibilityEnabled(context: Context): Boolean {
    val expected = ComponentName(
      context.packageName,
      "com.copv2.mimsforwarder.service.MimsAccessibilityService",
    ).flattenToString()
    val enabledServices = Settings.Secure.getString(
      context.contentResolver,
      Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
    ).orEmpty()
    return enabledServices.split(':').any { it.equals(expected, ignoreCase = true) }
  }

  fun setRunningState(running: Boolean, localIps: List<String>, boundListeners: List<String>) {
    _snapshot.update {
      it.copy(
        isRunning = running,
        localIps = localIps,
        boundListeners = boundListeners,
      )
    }
  }

  fun updateLocalIps(localIps: List<String>) {
    _snapshot.update { it.copy(localIps = localIps) }
  }

  fun setDiagnosticSummary(summary: String) {
    _snapshot.update { it.copy(diagnosticSummary = summary) }
  }

  fun submitCapturedTracks(parsedTracks: List<ParsedTrack>, countPacket: Boolean = true) {
    dispatchOutbound(
      rawBytes = null,
      parsedTracks = parsedTracks,
      sourceLabel = parsedTracks.firstOrNull()?.captureChannel ?: "TRACK",
      countPacket = countPacket,
    )
  }

  fun submitRawWayrenDomain(rawBytes: ByteArray, domainHint: String, receiveNum: Long) {
    if (rawBytes.isEmpty()) return
    val parsed = runCatching {
      TelemetryParser.parsePayload(
        rawBytes = rawBytes,
        sourceHint = _config.value.fallbackDeviceId,
        sourcePort = 8084,
        channel = "REST",
      )
    }.getOrNull()
    appendLog("RX", "[WAYREN 8084 #$receiveNum] $domainHint (${rawBytes.size}B)")
    dispatchOutbound(
      rawBytes = rawBytes,
      parsedTracks = parsed?.tracks.orEmpty(),
      sourceLabel = "WAYREN:$domainHint",
      countPacket = true,
      incrementRestCount = true,
    )
  }

  fun dispatchOutbound(
    rawBytes: ByteArray?,
    parsedTracks: List<ParsedTrack>,
    sourceLabel: String,
    countPacket: Boolean = true,
    incrementRestCount: Boolean = false,
  ) {
    val hasRaw = rawBytes != null && rawBytes.isNotEmpty()
    if (!hasRaw && parsedTracks.isEmpty()) {
      if (countPacket) {
        _snapshot.update { it.copy(rxPackets = it.rxPackets + 1) }
      }
      return
    }

    if (hasRaw) {
      val preview = formatRawPreview(sourceLabel, rawBytes!!)
      _snapshot.update { cur ->
        cur.copy(
          rxPackets = if (countPacket) cur.rxPackets + 1 else cur.rxPackets,
          restTracksTotal = if (incrementRestCount) cur.restTracksTotal + 1 else cur.restTracksTotal,
          lastRawPreview = preview,
        )
      }
    }
    if (parsedTracks.isNotEmpty()) {
      recordPacket(parsedTracks, countPacket = if (hasRaw) false else countPacket)
    }

    sharedForwardExecutor.execute {
      val cfg = _config.value
      val target = cfg.outboundTarget.trim()
      if (target.isEmpty()) {
        if (warnedEmptyTarget.compareAndSet(false, true)) {
          appendLog("WARN", "ยังไม่ได้กรอก IP:Port หรือ URL ปลายทาง — รับข้อมูลไว้ในเครื่องเรียบร้อยแล้ว")
        }
        recordHttpResult(ok = false, statusLabel = "รอตั้งค่าปลายทางส่งออก")
        return@execute
      }

      val proto = Copv2HttpClient.resolveEffectiveProtocol(target, cfg.outboundProtocol)
      val wantRaw = cfg.payloadMode == PayloadMode.RAW || cfg.payloadMode == PayloadMode.BOTH
      val wantJson = cfg.payloadMode == PayloadMode.JSON || cfg.payloadMode == PayloadMode.BOTH

      if (wantRaw) {
        val bytesToSend = rawBytes?.takeIf { it.isNotEmpty() }
          ?: if (parsedTracks.isNotEmpty()) {
            Copv2PayloadBuilder.buildIngestArray(parsedTracks, missionId = cfg.missionId)
              .toString()
              .toByteArray(Charsets.UTF_8)
          } else null

        if (bytesToSend != null) {
          val outcome = sendPayloadByProtocol(cfg, proto, target, bytesToSend, isJson = false)
          recordHttpResult(outcome.ok, outcome.summary, isRaw = outcome.ok)
          if (!outcome.ok) {
            appendLog("ERR", "ส่ง RAW ($proto -> $target) ไม่สำเร็จ: ${outcome.summary}")
          }
        }
      }

      if (wantJson && parsedTracks.isNotEmpty()) {
        val jsonText = Copv2PayloadBuilder.buildIngestArray(parsedTracks, missionId = cfg.missionId).toString()
        val outcome = sendPayloadByProtocol(cfg, proto, target, jsonText.toByteArray(Charsets.UTF_8), isJson = true, jsonString = jsonText)
        recordHttpResult(outcome.ok, outcome.summary, isJson = outcome.ok)
        if (!outcome.ok) {
          appendLog("ERR", "ส่ง JSON ($proto -> $target) ไม่สำเร็จ: ${outcome.summary}")
        }
      }
    }
  }

  fun sendTestSignalNow(cfg: ForwarderConfig, onDone: (HttpSendOutcome) -> Unit) {
    sharedForwardExecutor.execute {
      val target = cfg.outboundTarget.trim()
      if (target.isEmpty()) {
        val res = HttpSendOutcome(false, -1, 0, "กรุณากรอกปลายทาง IP:Port หรือ URL ก่อนทดสอบ")
        recordHttpResult(false, res.summary)
        appendLog("ERR", res.summary)
        onDone(res)
        return@execute
      }

      val proto = Copv2HttpClient.resolveEffectiveProtocol(target, cfg.outboundProtocol)
      val nodeId = cfg.fallbackDeviceId.ifBlank { defaultNodeIdentifier() }
      val sampleTrack = ParsedTrack(
        serialNumber = "$nodeId-TEST",
        callsign = "$nodeId-TEST",
        displayName = "Universal Relay v3.0 Test",
        latitude = 13.91395,
        longitude = 100.45189,
        altitudeM = 12.0,
        speedKph = 0.0,
        headingDeg = 0.0,
        recordedAt = TelemetryParser.utcNowIso(),
        rawType = "RELAY_V3_TEST",
        remarks = "Bidirectional relay connectivity verification v3.0",
      )
      val jsonText = Copv2PayloadBuilder.buildIngestArray(listOf(sampleTrack), cfg.missionId).toString()
      val outcome = if (cfg.payloadMode == PayloadMode.JSON) {
        sendPayloadByProtocol(cfg, proto, target, jsonText.toByteArray(Charsets.UTF_8), isJson = true, jsonString = jsonText)
      } else {
        sendPayloadByProtocol(cfg, proto, target, jsonText.toByteArray(Charsets.UTF_8), isJson = false)
      }
      recordHttpResult(
        ok = outcome.ok,
        statusLabel = outcome.summary,
        isRaw = outcome.ok && cfg.payloadMode != PayloadMode.JSON,
        isJson = outcome.ok && cfg.payloadMode == PayloadMode.JSON,
      )
      appendLog(
        if (outcome.ok) "OK" else "ERR",
        "TEST [$proto/${cfg.payloadMode}] -> $target : ${outcome.summary}",
      )
      onDone(outcome)
    }
  }

  fun handleDownlinkPacket(rawBytes: ByteArray, origin: String) {
    if (rawBytes.isEmpty()) return
    val preview = formatRawPreview("DOWNLINK<-$origin", rawBytes)
    val parsed = runCatching {
      TelemetryParser.parsePayload(rawBytes = rawBytes, sourceHint = origin, channel = "DOWNLINK")
    }.getOrNull()

    _snapshot.update { cur ->
      cur.copy(
        downlinkRxCount = cur.downlinkRxCount + 1,
        lastRawPreview = preview,
      )
    }
    if (parsed != null && parsed.tracks.isNotEmpty()) {
      recordPacket(parsed.tracks, countPacket = false)
    }
    appendLog("RX", "[INBOUND <- $origin] (${rawBytes.size}B) ${parsed?.textPreview?.take(60).orEmpty()}")

    val cfg = _config.value
    if (cfg.enableLocalRelay && cfg.localRelayTarget.isNotBlank()) {
      val hp = Copv2HttpClient.parseHostPort(cfg.localRelayTarget, 14000) ?: return
      downlinkExecutor.execute {
        val out = Copv2HttpClient.sendUdpBytes(sharedUdpOutSocket, hp.first, hp.second, rawBytes)
        if (out.ok) {
          appendLog("OK", "[LOCAL RELAY -> ${hp.first}:${hp.second}] (${rawBytes.size}B)")
        } else {
          appendLog("ERR", "[LOCAL RELAY] ${out.summary}")
        }
      }
    }
  }

  private fun sendPayloadByProtocol(
    cfg: ForwarderConfig,
    proto: String,
    target: String,
    bytes: ByteArray,
    isJson: Boolean,
    jsonString: String = "",
  ): HttpSendOutcome {
    return when (proto) {
      OutboundProtocol.UDP -> {
        val hp = Copv2HttpClient.parseHostPort(target, 8003)
          ?: return HttpSendOutcome(false, -1, 0, "รูปแบบ IP:Port ไม่ถูกต้อง: $target")
        Copv2HttpClient.sendUdpBytes(sharedUdpOutSocket, hp.first, hp.second, bytes)
      }
      OutboundProtocol.TCP -> {
        val hp = Copv2HttpClient.parseHostPort(target, 8003)
          ?: return HttpSendOutcome(false, -1, 0, "รูปแบบ IP:Port ไม่ถูกต้อง: $target")
        Copv2HttpClient.sendTcpBytes(hp.first, hp.second, bytes)
      }
      else -> {
        if (isJson) {
          Copv2HttpClient.postJsonArray(target, jsonString, cfg.apiKey)
        } else {
          Copv2HttpClient.postRawBytes(target, bytes, cfg.apiKey)
        }
      }
    }
  }

  private fun formatRawPreview(sourceLabel: String, bytes: ByteArray): String {
    val head = bytes.take(24).joinToString(" ") { b -> "%02X".format(b.toInt() and 0xFF) }
    val suffix = if (bytes.size > 24) " ..." else ""
    return "[$sourceLabel] ${bytes.size}B | $head$suffix"
  }

  private fun recordPacket(parsedTracks: List<ParsedTrack>, countPacket: Boolean) {
    val fileCount = parsedTracks.count { it.captureChannel == "FILE" }.toLong()
    val screenCount = parsedTracks.count { it.captureChannel == "SCREEN" }.toLong()
    val restCount = parsedTracks.count { it.captureChannel == "REST" }.toLong()

    synchronized(lock) {
      for (t in parsedTracks) {
        tracksBySerial[t.serialNumber] = t
      }
      val snapshotTracks = tracksBySerial.values.toList().reversed().take(60)
      _snapshot.update { cur ->
        cur.copy(
          rxPackets = if (countPacket) cur.rxPackets + 1 else cur.rxPackets,
          parsedTracksTotal = cur.parsedTracksTotal + parsedTracks.size,
          fileTracksTotal = cur.fileTracksTotal + fileCount,
          screenTracksTotal = cur.screenTracksTotal + screenCount,
          restTracksTotal = cur.restTracksTotal + restCount,
          activeTracks = snapshotTracks,
        )
      }
    }
  }

  fun recordHttpResult(
    ok: Boolean,
    statusLabel: String,
    isRaw: Boolean = false,
    isJson: Boolean = false,
  ) {
    val nowStr = synchronized(timeFormat) { timeFormat.format(Date()) }
    _snapshot.update { cur ->
      cur.copy(
        httpSuccessCount = if (ok) cur.httpSuccessCount + 1 else cur.httpSuccessCount,
        httpErrorCount = if (!ok) cur.httpErrorCount + 1 else cur.httpErrorCount,
        txRawCount = if (ok && isRaw) cur.txRawCount + 1 else cur.txRawCount,
        txJsonCount = if (ok && isJson) cur.txJsonCount + 1 else cur.txJsonCount,
        lastHttpStatus = statusLabel,
        lastForwardedAt = if (ok) nowStr else cur.lastForwardedAt,
      )
    }
  }

  fun appendLog(level: String, message: String) {
    val nowStr = synchronized(timeFormat) { timeFormat.format(Date()) }
    val entry = ForwardLogEntry(
      id = logCounter.incrementAndGet(),
      timeText = nowStr,
      level = level,
      message = message,
    )
    _snapshot.update { cur ->
      cur.copy(logs = (listOf(entry) + cur.logs).take(80))
    }
  }

  fun clearStats() {
    synchronized(lock) {
      tracksBySerial.clear()
    }
    _snapshot.update { cur ->
      cur.copy(
        rxPackets = 0,
        parsedTracksTotal = 0,
        fileTracksTotal = 0,
        screenTracksTotal = 0,
        restTracksTotal = 0,
        httpSuccessCount = 0,
        httpErrorCount = 0,
        txRawCount = 0,
        txJsonCount = 0,
        downlinkRxCount = 0,
        lastRawPreview = "",
        lastHttpStatus = "รีเซ็ตสถิติแล้ว",
        lastForwardedAt = "-",
        activeTracks = emptyList(),
        logs = emptyList(),
      )
    }
  }
}
