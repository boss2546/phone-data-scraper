package com.copv2.mimsforwarder.network

import android.os.Environment
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.parser.TelemetryParser
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL

object LocalWayrenInspector {

  private val PROBE_PORTS = listOf(
    7070, 8080, 8081, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089, 8090,
    9000, 14000, 14001, 17070, 50051,
  )

  fun runLocalDiagnostic(): String {
    val sb = StringBuilder()

    // 1. Check open loopback TCP ports
    val openPorts = mutableListOf<Int>()
    for (port in PROBE_PORTS) {
      val s = Socket()
      val ok = runCatching {
        s.connect(InetSocketAddress("127.0.0.1", port), 150)
        true
      }.getOrDefault(false)
      runCatching { s.close() }
      if (ok) openPorts.add(port)
    }
    sb.append("TCP Loopback เปิดอยู่: ")
    sb.append(if (openPorts.isEmpty()) "ไม่พบพอร์ตเปิด" else openPorts.joinToString(", "))
    sb.append('\n')

    // 2. Inspect Wayren Router REST API on 8084 (verified paths)
    if (8084 in openPorts) {
      sb.append(inspectRouter8084(8084)).append('\n')
    }

    // 3. Note gRPC endpoint on 8083
    if (8083 in openPorts) {
      sb.append("gRPC 127.0.0.1:8083: เปิดรอรับ Wayren MessageService (gRPC)\n")
    }

    // 4. Inspect Wayren Framework Management API on 17070 (if open)
    if (17070 in openPorts) {
      sb.append(inspectFramework17070(17070)).append('\n')
    }

    // 5. Probe any additional custom HTTP endpoints (e.g. user-added + Endpoint on 7070/8085...)
    val customPorts = openPorts.filter { it !in setOf(8083, 8084, 17070, 14000, 14001, 50051) }
    for (port in customPorts) {
      val ping = fetchHttpBrief("http://127.0.0.1:$port/api/v1/ping", 500)
      if (ping.code in 200..299) {
        sb.append(inspectRouter8084(port)).append('\n')
      } else {
        val root = fetchHttpBrief("http://127.0.0.1:$port/", 400)
        sb.append("Port $port: / -> HTTP ${root.code} ${root.bodyPreview}\n")
      }
    }

    // 6. Check MIMS Ranger folder on Internal storage
    val extRoot = Environment.getExternalStorageDirectory()
    val mimsDir = File(extRoot, "MIMS Ranger")
    if (mimsDir.exists() && mimsDir.isDirectory) {
      val entries = mimsDir.walkTopDown().maxDepth(3).filter { it != mimsDir }.take(15).toList()
      sb.append("โฟลเดอร์ MIMS Ranger (${entries.size}+ รายการ): ")
      if (entries.isEmpty()) {
        sb.append("(ว่าง หรือยังไม่ได้เปิดสิทธิ์อ่านไฟล์ทั้งหมด)")
      } else {
        sb.append(entries.joinToString(", ") { f ->
          val rel = f.relativeTo(mimsDir).path
          if (f.isDirectory) "[$rel/]" else "$rel(${f.length()}B)"
        })
      }
    } else {
      sb.append("โฟลเดอร์ MIMS Ranger: ยังไม่พบที่ ${mimsDir.absolutePath}")
    }
    return sb.toString().trim()
  }

  private fun inspectRouter8084(port: Int): String {
    val lines = mutableListOf<String>()
    val ping = fetchHttpBrief("http://127.0.0.1:$port/api/v1/ping", 600)
    val pingText = if (ping.code in 200..299) "${ping.code} (${ping.bodyPreview})" else "HTTP ${ping.code}"

    val storageHit = fetchHttpBrief("http://127.0.0.1:$port/api/v1/storage_uuid", 600)
    val storageUuid = runCatching { JSONObject(storageHit.fullBody).optString("uuid", "") }.getOrDefault("")

    val channelHit = fetchHttpBrief("http://127.0.0.1:$port/api/v1/channel", 800)
    val channelSummary = summarizeChannels(channelHit.fullBody, channelHit.code)

    lines.add("Wayren REST :$port -> ping: $pingText")
    if (storageUuid.isNotEmpty()) {
      lines.add("  storage_uuid: $storageUuid")
    }
    lines.add("  /api/v1/channel: $channelSummary")
    return lines.joinToString("\n")
  }

  private fun inspectFramework17070(port: Int): String {
    val lines = mutableListOf<String>()
    val chHit = fetchHttpBrief("http://127.0.0.1:$port/api/v1/router_channels?router_id=default", 800)
    val chSummary = summarizeChannels(chHit.fullBody, chHit.code)
    lines.add("Wayren Mgmt :$port -> router_channels: $chSummary")

    val cfgHit = fetchHttpBrief("http://127.0.0.1:$port/api/v1/config", 1000)
    if (cfgHit.code in 200..299 && cfgHit.fullBody.isNotBlank()) {
      lines.add(summarizeConfigKeys(cfgHit.fullBody))
    }

    val statusHit = fetchHttpBrief("http://127.0.0.1:$port/api/v1/status", 800)
    if (statusHit.code in 200..299 && statusHit.fullBody.isNotBlank()) {
      val faults = summarizeStatusFaults(statusHit.fullBody)
      if (faults.isNotEmpty()) {
        lines.add("  status: $faults")
      }
    }
    return lines.joinToString("\n")
  }

  internal fun summarizeChannels(rawJson: String, httpCode: Int): String {
    if (httpCode !in 200..299) return "HTTP $httpCode"
    val trimmed = rawJson.trim()
    if (trimmed.isEmpty()) return "HTTP $httpCode (ว่าง)"
    return runCatching {
      val arr = JSONArray(trimmed)
      if (arr.length() == 0) {
        "ว่าง [] (ยังไม่มี Channel ข้อความวิ่งผ่าน Router)"
      } else {
        val items = (0 until minOf(arr.length(), 8)).map { idx ->
          val obj = arr.optJSONObject(idx)
          if (obj != null) {
            val name = obj.optString("name", obj.optString("channel", "?"))
            val id = obj.optString("id", obj.optString("oid", ""))
            if (id.isNotEmpty()) "$name($id)" else name
          } else {
            arr.opt(idx)?.toString() ?: "?"
          }
        }
        "พบ ${arr.length()} ช่อง: ${items.joinToString(", ")}"
      }
    }.getOrElse {
      "HTTP $httpCode -> ${trimmed.take(80)}"
    }
  }

  internal fun summarizeConfigKeys(rawJson: String): String {
    return runCatching {
      val arr = JSONArray(rawJson)
      val values = mutableMapOf<String, String>()
      val usbHubs = linkedSetOf<String>()
      for (i in 0 until arr.length()) {
        val item = arr.optJSONObject(i) ?: continue
        val key = item.optString("key", "")
        val value = item.optString("value", "")
        if (key.isNotEmpty()) values[key] = value
        if (key.startsWith("devices.android_companion.usb_")) {
          val hub = key.removePrefix("devices.android_companion.usb_").substringBefore('.')
          if (hub.isNotEmpty()) usbHubs.add(hub)
        }
      }
      val voxEn = values["modules.icp_sync.default.groups.mims_voxwave1.__enabled"] ?: "?"
      val voxDev = values["modules.icp_sync.default.groups.mims_voxwave1.transport.x.device"] ?: "None"
      val mcEn = values["modules.icp_sync.default.groups.mims_mcast1.__enabled"] ?: "?"
      val hubStr = if (usbHubs.isEmpty()) "ยังไม่พบ" else usbHubs.joinToString(",")
      "  config: W-FDC(voxwave)=$voxEn(dev=$voxDev) | FO-FDC=$mcEn | HUB=$hubStr"
    }.getOrElse {
      "  config: อ่านไม่สำเร็จ"
    }
  }

  private fun summarizeStatusFaults(rawJson: String): String {
    return runCatching {
      val arr = JSONArray(rawJson)
      val parts = mutableListOf<String>()
      for (i in 0 until arr.length()) {
        val item = arr.optJSONObject(i) ?: continue
        val key = item.optString("key", "").removePrefix("modules.")
        val code = item.optJSONObject("status")?.optString("code", "") ?: ""
        if (key in setOf("icp_router", "icp_sync", "icp_whmux")) {
          parts.add("$key=$code")
        }
      }
      parts.joinToString(", ")
    }.getOrDefault("")
  }

  fun pollRestTracks(urlString: String, fallbackId: String): List<ParsedTrack> {
    if (urlString.isBlank()) return emptyList()
    val hit = fetchHttpBrief(urlString.trim(), 2500)
    if (hit.code !in 200..299 || hit.fullBody.isBlank()) return emptyList()
    return TelemetryParser.parsePayload(
      rawBytes = hit.fullBody.toByteArray(Charsets.UTF_8),
      sourceHint = fallbackId,
      sourcePort = 8084,
      channel = "REST",
    ).tracks
  }

  data class WayrenMessageRecord(
    val receiveNum: Long,
    val channel: String,
    val payloadBytes: ByteArray,
    val domainHint: String,
  )

  fun discoverWayrenChannels(baseUrl: String = "http://127.0.0.1:8084"): List<String> {
    val cleanBase = baseUrl.trim().trimEnd('/').ifEmpty { "http://127.0.0.1:8084" }
    val discovered = linkedSetOf<String>()
    for (url in listOf(
      "$cleanBase/api/v1/channel",
      "http://127.0.0.1:17070/api/v1/router_channels?router_id=default",
    )) {
      val hit = fetchHttpBrief(url, 800)
      if (hit.code !in 200..299 || hit.fullBody.isBlank()) continue
      runCatching {
        val arr = JSONArray(hit.fullBody.trim())
        for (i in 0 until arr.length()) {
          val item = arr.opt(i)
          when (item) {
            is JSONObject -> {
              val id = item.optString("id", item.optString("oid", item.optString("channel", ""))).trim()
              if (id.isNotEmpty()) discovered.add(id)
            }
            is String -> if (item.trim().isNotEmpty()) discovered.add(item.trim())
            is Number -> discovered.add(item.toString())
          }
        }
      }
    }
    return discovered.toList()
  }

  fun pollWayren8084Messages(
    baseUrl: String = "http://127.0.0.1:8084",
    channelId: String = "3883177442805791130",
    afterReceiveNum: Long = -1L,
  ): List<WayrenMessageRecord> {
    val cleanBase = baseUrl.trim().trimEnd('/').ifEmpty { "http://127.0.0.1:8084" }
    val query = if (afterReceiveNum >= 0L) {
      "$cleanBase/api/v1/message?channel=$channelId&min_receive_num=${afterReceiveNum + 1}&limit=40"
    } else {
      "$cleanBase/api/v1/message?channel=$channelId&limit=25&mode=new"
    }
    val hit = fetchHttpBrief(query, 2000)
    if (hit.code !in 200..299 || hit.fullBody.isBlank()) return emptyList()
    return parseWayren8084MessageArray(hit.fullBody, channelId, afterReceiveNum)
  }

  internal fun parseWayren8084MessageArray(
    jsonText: String,
    channelId: String,
    afterReceiveNum: Long = -1L,
  ): List<WayrenMessageRecord> {
    val arr = runCatching { JSONArray(jsonText.trim()) }.getOrNull() ?: return emptyList()
    val items = mutableListOf<WayrenMessageRecord>()
    for (i in 0 until arr.length()) {
      val obj = arr.optJSONObject(i) ?: continue
      val meta = obj.optJSONObject("metadata")
      val rnum = meta?.optString("receive_num", "")?.toLongOrNull() ?: continue
      if (rnum <= afterReceiveNum) continue
      val dataArr = obj.optJSONArray("data") ?: continue
      if (dataArr.length() == 0) continue
      val raw = ByteArray(dataArr.length()) { idx -> (dataArr.optInt(idx) and 0xFF).toByte() }
      val hint = extractDomainHint(raw)
      items.add(WayrenMessageRecord(receiveNum = rnum, channel = channelId, payloadBytes = raw, domainHint = hint))
    }
    items.sortBy { it.receiveNum }
    return items
  }

  private fun extractDomainHint(raw: ByteArray): String {
    if (raw.size >= 3 && raw[0].toInt() == 0x0A) {
      val len = raw[1].toInt() and 0xFF
      if (len in 3..40 && 2 + len <= raw.size) {
        return String(raw, 2, len, Charsets.UTF_8)
      }
    }
    return "WayrenDomain"
  }

  private data class HttpBrief(
    val code: Int,
    val server: String,
    val bodyPreview: String,
    val fullBody: String,
  )

  private fun fetchHttpBrief(urlString: String, timeoutMs: Int): HttpBrief {
    var conn: HttpURLConnection? = null
    return try {
      conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = timeoutMs
        readTimeout = timeoutMs
      }
      val code = conn.responseCode
      val server = conn.getHeaderField("Server").orEmpty()
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val text = stream?.let {
        BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { br -> br.readText() }
      }.orEmpty()
      HttpBrief(code, server, text.replace('\n', ' ').take(70), text)
    } catch (_: Exception) {
      HttpBrief(-1, "", "", "")
    } finally {
      conn?.disconnect()
    }
  }
}
