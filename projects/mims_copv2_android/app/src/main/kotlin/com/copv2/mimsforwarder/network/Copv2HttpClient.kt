package com.copv2.mimsforwarder.network

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL

data class HttpSendOutcome(
  val ok: Boolean,
  val statusCode: Int,
  val latencyMs: Long,
  val summary: String,
)

object Copv2HttpClient {

  fun discoverLocalIpv4List(): List<String> {
    val found = mutableListOf<String>()
    runCatching {
      val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
      while (interfaces.hasMoreElements()) {
        val iface = interfaces.nextElement()
        if (!iface.isUp || iface.isLoopback) continue
        val addrs = iface.inetAddresses
        while (addrs.hasMoreElements()) {
          val addr = addrs.nextElement()
          if (addr is Inet4Address && !addr.isLoopbackAddress) {
            val hostAddr = addr.hostAddress ?: continue
            found.add("${iface.name}: $hostAddr")
          }
        }
      }
    }
    return found.sorted()
  }

  fun postJsonArray(
    urlString: String,
    jsonPayload: String,
    apiKey: String = "",
    timeoutMs: Int = 5000,
  ): HttpSendOutcome {
    val startMs = System.currentTimeMillis()
    var conn: HttpURLConnection? = null
    return try {
      val url = URL(urlString.trim())
      conn = (url.openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = timeoutMs
        readTimeout = timeoutMs
        doOutput = true
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
        if (apiKey.isNotBlank()) {
          setRequestProperty("x-api-key", apiKey.trim())
        }
      }
      val bytes = jsonPayload.toByteArray(Charsets.UTF_8)
      conn.outputStream.use { os ->
        os.write(bytes)
        os.flush()
      }
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val bodyPreview = stream?.let {
        BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { br ->
          br.readText().take(120)
        }
      }.orEmpty()
      val elapsed = System.currentTimeMillis() - startMs
      val ok = code in 200..299
      HttpSendOutcome(
        ok = ok,
        statusCode = code,
        latencyMs = elapsed,
        summary = if (ok) "HTTP $code OK (${elapsed}ms)" else "HTTP $code: $bodyPreview",
      )
    } catch (e: Exception) {
      val elapsed = System.currentTimeMillis() - startMs
      HttpSendOutcome(
        ok = false,
        statusCode = -1,
        latencyMs = elapsed,
        summary = "${e.javaClass.simpleName}: ${e.message ?: "connection failed"}",
      )
    } finally {
      conn?.disconnect()
    }
  }
}
