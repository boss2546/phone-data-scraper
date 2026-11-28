package com.copv2.mimsforwarder.data

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import com.copv2.mimsforwarder.model.ForwardLogEntry
import com.copv2.mimsforwarder.model.ForwarderConfig
import com.copv2.mimsforwarder.model.ForwarderUiSnapshot
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.network.Copv2HttpClient
import com.copv2.mimsforwarder.parser.Copv2PayloadBuilder
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

object ForwarderRepository {

  private const val PREFS_NAME = "mims_forwarder_prefs"
  private const val KEY_INGEST_URL = "ingest_url"
  private const val KEY_API_KEY = "api_key"
  private const val KEY_MISSION_ID = "mission_id"
  private const val KEY_FALLBACK_ID = "fallback_device_id"
  private const val KEY_WAYREN_POLL_URL = "wayren_poll_url"
  private const val KEY_ENABLE_SCREEN = "enable_screen_reader"
  private const val KEY_ENABLE_FILE = "enable_file_watcher"

  private val logCounter = AtomicLong(0)
  private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)
  private val sharedForwardExecutor: ExecutorService = Executors.newSingleThreadExecutor()

  private val _config = MutableStateFlow(ForwarderConfig())
  val config: StateFlow<ForwarderConfig> = _config.asStateFlow()

  private val _snapshot = MutableStateFlow(ForwarderUiSnapshot())
  val snapshot: StateFlow<ForwarderUiSnapshot> = _snapshot.asStateFlow()

  private val tracksBySerial = linkedMapOf<String, ParsedTrack>()
  private val lock = Any()

  fun loadConfig(context: Context): ForwarderConfig {
    val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val loaded = ForwarderConfig(
      ingestUrl = prefs.getString(KEY_INGEST_URL, ForwarderConfig.DEFAULT_INGEST_URL).orEmpty()
        .ifBlank { ForwarderConfig.DEFAULT_INGEST_URL },
      apiKey = prefs.getString(KEY_API_KEY, "").orEmpty(),
      missionId = prefs.getString(KEY_MISSION_ID, "").orEmpty(),
      fallbackDeviceId = prefs.getString(KEY_FALLBACK_ID, "SM-G766B").orEmpty()
        .ifBlank { "SM-G766B" },
      wayrenPollUrl = prefs.getString(KEY_WAYREN_POLL_URL, "").orEmpty(),
      enableScreenReader = prefs.getBoolean(KEY_ENABLE_SCREEN, true),
      enableFileWatcher = prefs.getBoolean(KEY_ENABLE_FILE, true),
    )
    _config.value = loaded
    refreshPermissionsStatus(context)
    return loaded
  }

  fun saveConfig(context: Context, updated: ForwarderConfig) {
    val clean = updated.copy(
      ingestUrl = updated.ingestUrl.trim().ifEmpty { ForwarderConfig.DEFAULT_INGEST_URL },
      apiKey = updated.apiKey.trim(),
      missionId = updated.missionId.trim(),
      fallbackDeviceId = updated.fallbackDeviceId.trim().ifEmpty { "SM-G766B" },
      wayrenPollUrl = updated.wayrenPollUrl.trim(),
    )
    _config.value = clean
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_INGEST_URL, clean.ingestUrl)
      .putString(KEY_API_KEY, clean.apiKey)
      .putString(KEY_MISSION_ID, clean.missionId)
      .putString(KEY_FALLBACK_ID, clean.fallbackDeviceId)
      .putString(KEY_WAYREN_POLL_URL, clean.wayrenPollUrl)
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
    if (parsedTracks.isEmpty()) {
      if (countPacket) {
        _snapshot.update { it.copy(rxPackets = it.rxPackets + 1) }
      }
      return
    }
    recordPacket(parsedTracks, countPacket)
    sharedForwardExecutor.execute {
      val cfg = _config.value
      val payload = Copv2PayloadBuilder.buildIngestArray(parsedTracks, missionId = cfg.missionId).toString()
      val outcome = Copv2HttpClient.postJsonArray(
        urlString = cfg.ingestUrl,
        jsonPayload = payload,
        apiKey = cfg.apiKey,
      )
      recordHttpResult(outcome.ok, outcome.summary)
      if (!outcome.ok) {
        appendLog("ERR", "ส่งไป ${cfg.ingestUrl} ไม่สำเร็จ: ${outcome.summary}")
      }
    }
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

  fun recordHttpResult(ok: Boolean, statusLabel: String) {
    val nowStr = synchronized(timeFormat) { timeFormat.format(Date()) }
    _snapshot.update { cur ->
      cur.copy(
        httpSuccessCount = if (ok) cur.httpSuccessCount + 1 else cur.httpSuccessCount,
        httpErrorCount = if (!ok) cur.httpErrorCount + 1 else cur.httpErrorCount,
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
      cur.copy(logs = (listOf(entry) + cur.logs).take(60))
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
        lastHttpStatus = "รีเซ็ตสถิติแล้ว",
        lastForwardedAt = "-",
        activeTracks = emptyList(),
        logs = emptyList(),
      )
    }
  }
}
