package com.copv2.mimsforwarder.network

import android.os.Environment
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.parser.TelemetryParser
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL

object LocalWayrenInspector {

  private val PROBE_PORTS = listOf(7070, 8080, 8081, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089, 8090, 9000, 14000, 14001, 50051)

  private val HTTP_PATHS_8084 = listOf(
    "/", "/api", "/api/v1", "/api/v1/status", "/api/v1/overview", "/api/v1/devices",
    "/api/v1/hubs", "/api/v1/networks", "/api/v1/units", "/api/v1/blueforce",
    "/api/v1/tracks", "/api/v1/positions", "/v1", "/v1/status", "/v1/devices",
    "/v1/hubs", "/v1/units", "/v1/tracks", "/status", "/health", "/config",
    "/overview", "/devices", "/hubs", "/router", "/monitor", "/units",
    "/blueforce", "/tracks", "/docs", "/swagger", "/swagger.json", "/openapi.json", "/api-docs",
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

    // 2. Probe HTTP routes on open web ports (focus 8084 + any 808x/7070)
    val webPorts = openPorts.filter { it in listOf(7070, 8080, 8081, 8082, 8083, 8084, 8085, 8088, 8089, 9000) }
    for (wp in webPorts) {
      val non404 = mutableListOf<String>()
      var serverHeader = ""
      for (path in HTTP_PATHS_8084) {
        val hit = fetchHttpBrief("http://127.0.0.1:$wp$path", 400)
        if (serverHeader.isEmpty() && hit.server.isNotEmpty()) serverHeader = hit.server
        if (hit.code > 0 && hit.code != 404) {
          non404.add("$path -> ${hit.code} ${hit.bodyPreview}")
        }
      }
      sb.append("HTTP 127.0.0.1:$wp")
      if (serverHeader.isNotEmpty()) sb.append(" [Server: $serverHeader]")
      sb.append(": ")
      if (non404.isEmpty()) {
        sb.append("ทุก path ตอบ 404 (อาจเป็น gRPC/REST route เฉพาะ)")
      } else {
        sb.append(non404.take(5).joinToString(" | "))
      }
      sb.append('\n')
    }

    // 3. Check MIMS Ranger folder on Internal storage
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
