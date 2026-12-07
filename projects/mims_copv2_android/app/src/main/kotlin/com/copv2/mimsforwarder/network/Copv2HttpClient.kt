package com.copv2.mimsforwarder.network

import com.copv2.mimsforwarder.model.OutboundProtocol
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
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

  fun parseHostPort(target: String, defaultPort: Int = 8003): Pair<String, Int>? {
    val trimmed = target.trim()
    if (trimmed.isEmpty()) return null
    val lower = trimmed.lowercase()
    val schemeDefaultPort = when {
      lower.startsWith("https://") -> 443
      lower.startsWith("http://") -> 80
      else -> defaultPort
    }
    val withoutScheme = trimmed
      .replace(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://"), "")
      .substringBefore('/')
      .substringBefore('?')
      .trim()
    if (withoutScheme.isEmpty()) return null

    // Support IPv6 [::1]:8003 or IPv4/host host:port
    if (withoutScheme.startsWith("[")) {
      val endBracket = withoutScheme.indexOf(']')
      if (endBracket <= 1) return null
      val host = withoutScheme.substring(1, endBracket)
      val rest = withoutScheme.substring(endBracket + 1)
      val port = if (rest.startsWith(":")) rest.drop(1).toIntOrNull() ?: schemeDefaultPort else schemeDefaultPort
      return if (port in 1..65535) host to port else null
    }

    val lastColon = withoutScheme.lastIndexOf(':')
    return if (lastColon > 0) {
      val host = withoutScheme.substring(0, lastColon).trim()
      val port = withoutScheme.substring(lastColon + 1).trim().toIntOrNull() ?: return null
      if (host.isEmpty() || port !in 1..65535) null else host to port
    } else {
      withoutScheme to schemeDefaultPort
    }
  }

  fun resolveEffectiveProtocol(target: String, configuredProtocol: String): String {
    val lower = target.trim().lowercase()
    return when {
      lower.startsWith("http://") || lower.startsWith("https://") -> OutboundProtocol.HTTP
      lower.startsWith("tcp://") -> OutboundProtocol.TCP
      lower.startsWith("udp://") -> OutboundProtocol.UDP
      configuredProtocol == OutboundProtocol.AUTO -> {
        if ('/' in target.trim()) OutboundProtocol.HTTP else OutboundProtocol.UDP
      }
      configuredProtocol in setOf(OutboundProtocol.UDP, OutboundProtocol.HTTP, OutboundProtocol.TCP) -> configuredProtocol
      else -> OutboundProtocol.UDP
    }
  }

  fun normalizeHttpUrl(target: String): String {
    val trimmed = target.trim()
    val lower = trimmed.lowercase()
    return if (lower.startsWith("http://") || lower.startsWith("https://")) {
      trimmed
    } else {
      val stripped = trimmed.replace(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://"), "")
      "http://$stripped"
    }
  }

  fun sendUdpBytes(
    socket: DatagramSocket?,
    host: String,
    port: Int,
    bytes: ByteArray,
  ): HttpSendOutcome {
    val startMs = System.currentTimeMillis()
    var ownedSocket: DatagramSocket? = null
    return try {
      val s = socket?.takeIf { !it.isClosed } ?: DatagramSocket().also { ownedSocket = it }
      val addr = InetAddress.getByName(host)
      val pkt = DatagramPacket(bytes, bytes.size, addr, port)
      s.send(pkt)
      val elapsed = System.currentTimeMillis() - startMs
      HttpSendOutcome(
        ok = true,
        statusCode = 0,
        latencyMs = elapsed,
        summary = "UDP TX ${bytes.size}B -> $host:$port (${elapsed}ms)",
      )
    } catch (e: Exception) {
      val elapsed = System.currentTimeMillis() - startMs
      HttpSendOutcome(
        ok = false,
        statusCode = -1,
        latencyMs = elapsed,
        summary = "UDP ${e.javaClass.simpleName}: ${e.message ?: "send failed"}",
      )
    } finally {
      ownedSocket?.close()
    }
  }

  fun sendTcpBytes(
    host: String,
    port: Int,
    bytes: ByteArray,
    timeoutMs: Int = 4000,
  ): HttpSendOutcome {
    val startMs = System.currentTimeMillis()
    val sock = Socket()
    return try {
      sock.connect(InetSocketAddress(host, port), timeoutMs)
      sock.soTimeout = timeoutMs
      sock.getOutputStream().use { os ->
        os.write(bytes)
        os.flush()
      }
      val elapsed = System.currentTimeMillis() - startMs
      HttpSendOutcome(
        ok = true,
        statusCode = 0,
        latencyMs = elapsed,
        summary = "TCP TX ${bytes.size}B -> $host:$port (${elapsed}ms)",
      )
    } catch (e: Exception) {
      val elapsed = System.currentTimeMillis() - startMs
      HttpSendOutcome(
        ok = false,
        statusCode = -1,
        latencyMs = elapsed,
        summary = "TCP ${e.javaClass.simpleName}: ${e.message ?: "connect failed"}",
      )
    } finally {
      runCatching { sock.close() }
    }
  }

  fun fetchRawGet(
    urlString: String,
    apiKey: String = "",
    timeoutMs: Int = 4000,
  ): ByteArray? {
    val normalized = normalizeHttpUrl(urlString)
    var conn: HttpURLConnection? = null
    return try {
      conn = (URL(normalized).openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = timeoutMs
        readTimeout = timeoutMs
        if (apiKey.isNotBlank()) {
          setRequestProperty("x-api-key", apiKey.trim())
        }
      }
      if (conn.responseCode !in 200..299) return null
      conn.inputStream.use { it.readBytes() }
    } catch (_: Exception) {
      null
    } finally {
      conn?.disconnect()
    }
  }

  fun postJsonArray(
    urlString: String,
    jsonPayload: String,
    apiKey: String = "",
    timeoutMs: Int = 5000,
  ): HttpSendOutcome {
    return postBytes(
      urlString = normalizeHttpUrl(urlString),
      bytes = jsonPayload.toByteArray(Charsets.UTF_8),
      contentType = "application/json; charset=utf-8",
      apiKey = apiKey,
      timeoutMs = timeoutMs,
    )
  }

  fun postRawBytes(
    urlString: String,
    rawBytes: ByteArray,
    apiKey: String = "",
    timeoutMs: Int = 5000,
  ): HttpSendOutcome {
    return postBytes(
      urlString = normalizeHttpUrl(urlString),
      bytes = rawBytes,
      contentType = "application/octet-stream",
      apiKey = apiKey,
      timeoutMs = timeoutMs,
    )
  }

  private fun postBytes(
    urlString: String,
    bytes: ByteArray,
    contentType: String,
    apiKey: String,
    timeoutMs: Int,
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
        setRequestProperty("Content-Type", contentType)
        if (apiKey.isNotBlank()) {
          setRequestProperty("x-api-key", apiKey.trim())
        }
      }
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
