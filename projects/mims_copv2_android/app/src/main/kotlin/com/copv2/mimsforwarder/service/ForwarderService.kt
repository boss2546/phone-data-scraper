package com.copv2.mimsforwarder.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.copv2.mimsforwarder.MainActivity
import com.copv2.mimsforwarder.data.ForwarderRepository
import com.copv2.mimsforwarder.data.MimsStorageWatcher
import com.copv2.mimsforwarder.network.Copv2HttpClient
import com.copv2.mimsforwarder.network.LocalWayrenInspector
import com.copv2.mimsforwarder.parser.TelemetryParser
import java.io.BufferedInputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

class ForwarderService : Service() {

  companion object {
    const val ACTION_START = "com.copv2.mimsforwarder.START"
    const val ACTION_STOP = "com.copv2.mimsforwarder.STOP"
    const val ACTION_RESTART = "com.copv2.mimsforwarder.RESTART"
    private const val CHANNEL_ID = "mims_forwarder_channel"
    private const val NOTIFICATION_ID = 1001
    private val DEFAULT_WAYREN_CHANNELS = listOf("3883177442805791130", "16140341465198178175")

    fun start(context: Context) {
      val intent = Intent(context, ForwarderService::class.java).apply { action = ACTION_START }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun restartIfRunning(context: Context) {
      if (!ForwarderRepository.snapshot.value.isRunning) return
      val intent = Intent(context, ForwarderService::class.java).apply { action = ACTION_RESTART }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun stop(context: Context) {
      val intent = Intent(context, ForwarderService::class.java).apply { action = ACTION_STOP }
      context.startService(intent)
    }

    internal fun parsePortList(csv: String): List<Int> =
      csv.split(',', ' ', ';')
        .mapNotNull { it.trim().toIntOrNull() }
        .filter { it in 1..65535 }
        .distinct()

    internal fun parseStringList(csv: String): List<String> =
      csv.split(',', ' ', ';')
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .distinct()
  }

  private val running = AtomicBoolean(false)
  private val sockets = CopyOnWriteArrayList<MulticastSocket>()
  private val workerThreads = CopyOnWriteArrayList<Thread>()
  private val storageWatcher = MimsStorageWatcher()
  private var udpOutSocket: DatagramSocket? = null
  private var httpServerSocket: ServerSocket? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForwarding()
      stopSelf()
      return START_NOT_STICKY
    }

    ensureNotificationChannel()
    val notification = buildNotification("Universal Raw/JSON Relay v3.0.0")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    if (intent?.action == ACTION_RESTART) {
      stopForwarding()
    }
    if (running.compareAndSet(false, true)) {
      startForwarding()
    }
    return START_STICKY
  }

  override fun onDestroy() {
    stopForwarding()
    super.onDestroy()
  }

  private fun startForwarding() {
    val cfg = ForwarderRepository.loadConfig(applicationContext)
    acquireLocks()

    val localIps = Copv2HttpClient.discoverLocalIpv4List()
    val boundLabels = mutableListOf<String>()
    val multicastIfaces = discoverMulticastInterfaces()

    ForwarderRepository.appendLog(
      "INFO",
      "เริ่มระบบ v3.0.0 | IP: ${localIps.ifEmpty { listOf("none") }.joinToString(", ")}",
    )

    // Shared UDP outbound + reply listener socket (allows bidirectional UDP over NAT)
    runCatching {
      val outSock = DatagramSocket().apply {
        reuseAddress = true
        soTimeout = 1000
      }
      udpOutSocket = outSock
      ForwarderRepository.setUdpOutSocket(outSock)
      boundLabels.add("UDP-OUT:${outSock.localPort}")
      val replyTh = Thread({ udpReplyLoop(outSock) }, "RelayUdpReply").apply { isDaemon = true }
      workerThreads.add(replyTh)
      replyTh.start()
    }.onFailure { e ->
      ForwarderRepository.appendLog("ERR", "เปิด UDP Reply socket ไม่สำเร็จ: ${e.message}")
    }

    // Inbound UDP Unicast + Multicast listeners
    val udpPorts = parsePortList(cfg.inboundUdpPorts)
    val mcastGroups = parseStringList(cfg.inboundMulticastGroups)
    for (port in udpPorts) {
      try {
        val sock = MulticastSocket(null).apply {
          reuseAddress = true
          soTimeout = 1000
          bind(InetSocketAddress(port))
        }
        val joinedGroups = mutableListOf<String>()
        for (groupIp in mcastGroups) {
          val groupAddr = runCatching { InetAddress.getByName(groupIp) }.getOrNull() ?: continue
          var joinedAny = false
          for (iface in multicastIfaces) {
            runCatching {
              sock.joinGroup(InetSocketAddress(groupAddr, port), iface)
              joinedAny = true
            }
          }
          if (!joinedAny) {
            @Suppress("DEPRECATION")
            runCatching {
              sock.joinGroup(groupAddr)
              joinedAny = true
            }
          }
          if (joinedAny) joinedGroups.add(groupIp)
        }
        sockets.add(sock)
        boundLabels.add("UDP:$port (${joinedGroups.size} mcast)")

        val th = Thread({ udpListenLoop(sock, port) }, "MimsUdp-$port").apply { isDaemon = true }
        workerThreads.add(th)
        th.start()
      } catch (e: Exception) {
        boundLabels.add("UDP:$port ERR")
        ForwarderRepository.appendLog("WARN", "เปิดพอร์ต UDP:$port ไม่สำเร็จ (${e.message}) — พอร์ตอาจถูกแอปอื่นใช้อยู่")
      }
    }

    // Inbound HTTP Server (accepts external POST / or POST /ingest into phone)
    if (cfg.inboundHttpPort in 1..65535) {
      try {
        val srv = ServerSocket().apply {
          reuseAddress = true
          soTimeout = 1000
          bind(InetSocketAddress("0.0.0.0", cfg.inboundHttpPort))
        }
        httpServerSocket = srv
        boundLabels.add("HTTP-IN:${cfg.inboundHttpPort}")
        val httpTh = Thread({ httpInboundLoop(srv) }, "RelayHttpIn-${cfg.inboundHttpPort}").apply { isDaemon = true }
        workerThreads.add(httpTh)
        httpTh.start()
      } catch (e: Exception) {
        boundLabels.add("HTTP-IN:${cfg.inboundHttpPort} ERR")
        ForwarderRepository.appendLog("WARN", "เปิด HTTP Inbound :${cfg.inboundHttpPort} ไม่สำเร็จ: ${e.message}")
      }
    }

    // Background poller: Wayren Local API (:8084) + MIMS File Watcher + Optional Remote REST / Downlink Pollers
    val fileAndRestThread = Thread({ auxPollLoop() }, "MimsAuxWatcher").apply { isDaemon = true }
    workerThreads.add(fileAndRestThread)
    fileAndRestThread.start()

    ForwarderRepository.setRunningState(true, localIps, boundListeners = boundLabels)
    ForwarderRepository.appendLog(
      "OK",
      "พร้อมปฏิบัติงาน: Target=${cfg.outboundTarget.ifBlank { "(ยังไม่กำหนด)" }} [${cfg.outboundProtocol}/${cfg.payloadMode}]",
    )
  }

  private fun stopForwarding() {
    if (!running.getAndSet(false)) {
      releaseLocks()
      ForwarderRepository.setUdpOutSocket(null)
      ForwarderRepository.setRunningState(false, Copv2HttpClient.discoverLocalIpv4List(), emptyList())
      return
    }
    ForwarderRepository.setUdpOutSocket(null)
    runCatching { udpOutSocket?.close() }
    udpOutSocket = null
    runCatching { httpServerSocket?.close() }
    httpServerSocket = null

    for (s in sockets) {
      runCatching { s.close() }
    }
    sockets.clear()
    for (th in workerThreads) {
      runCatching { th.interrupt(); th.join(800) }
    }
    workerThreads.clear()
    releaseLocks()

    ForwarderRepository.setRunningState(false, Copv2HttpClient.discoverLocalIpv4List(), emptyList())
    ForwarderRepository.appendLog("INFO", "ยุติการเชื่อมโยงและส่งต่อข้อมูลแล้ว")
  }

  private fun udpReplyLoop(sock: DatagramSocket) {
    val buffer = ByteArray(65535)
    while (running.get() && !sock.isClosed) {
      val packet = DatagramPacket(buffer, buffer.size)
      try {
        sock.receive(packet)
      } catch (_: SocketTimeoutException) {
        continue
      } catch (_: Exception) {
        break
      }
      if (packet.length <= 0) continue
      val rawBytes = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
      val senderIp = packet.address?.hostAddress ?: "remote"
      ForwarderRepository.handleDownlinkPacket(rawBytes, "$senderIp:${packet.port}")
      updateNotifQuiet()
    }
  }

  private fun udpListenLoop(sock: MulticastSocket, port: Int) {
    val buffer = ByteArray(65535)
    while (running.get() && !sock.isClosed) {
      val packet = DatagramPacket(buffer, buffer.size)
      try {
        sock.receive(packet)
      } catch (_: SocketTimeoutException) {
        continue
      } catch (_: Exception) {
        break
      }
      if (packet.length <= 0) continue
      // Avoid infinite relay loop from our own downlink injection socket
      val selfOutPort = ForwarderRepository.getUdpOutLocalPort()
      if (selfOutPort > 0 && packet.port == selfOutPort) {
        continue
      }
      val rawBytes = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
      val senderIp = packet.address?.hostAddress ?: "unknown"
      val cfg = ForwarderRepository.config.value
      val parsed = TelemetryParser.parsePayload(
        rawBytes = rawBytes,
        sourceHint = "${cfg.fallbackDeviceId}-$senderIp",
        sourcePort = port,
        channel = "UDP",
      )
      val infoSuffix = if (parsed.tracks.isNotEmpty()) {
        parsed.tracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
      } else {
        "${parsed.format} (${rawBytes.size}B raw)"
      }
      ForwarderRepository.appendLog("RX", "[UDP:$port][$senderIp] -> $infoSuffix")
      ForwarderRepository.dispatchOutbound(
        rawBytes = rawBytes,
        parsedTracks = parsed.tracks,
        sourceLabel = "UDP:$port[$senderIp]",
        countPacket = true,
      )
      updateNotifQuiet()
    }
  }

  private fun httpInboundLoop(srv: ServerSocket) {
    while (running.get() && !srv.isClosed) {
      val client: Socket = try {
        srv.accept()
      } catch (_: SocketTimeoutException) {
        continue
      } catch (_: Exception) {
        break
      }
      Thread({ handleHttpClient(client) }, "RelayHttpClient").apply { isDaemon = true }.start()
    }
  }

  private fun handleHttpClient(client: Socket) {
    try {
      client.soTimeout = 3000
      val input = BufferedInputStream(client.getInputStream())
      val headerBytes = readUntilHeaderEnd(input) ?: return
      val headerText = String(headerBytes, Charsets.ISO_8859_1)
      val lines = headerText.split("\r\n")
      val reqLine = lines.firstOrNull().orEmpty()
      val parts = reqLine.split(' ')
      val method = parts.getOrNull(0)?.uppercase() ?: "GET"
      val path = parts.getOrNull(1) ?: "/"

      var contentLength = 0
      for (line in lines.drop(1)) {
        val idx = line.indexOf(':')
        if (idx > 0 && line.substring(0, idx).trim().equals("Content-Length", ignoreCase = true)) {
          contentLength = line.substring(idx + 1).trim().toIntOrNull()?.coerceIn(0, 2_097_152) ?: 0
        }
      }

      val bodyBytes = if (contentLength > 0) {
        val buf = ByteArray(contentLength)
        var readTotal = 0
        while (readTotal < contentLength) {
          val n = input.read(buf, readTotal, contentLength - readTotal)
          if (n <= 0) break
          readTotal += n
        }
        if (readTotal == contentLength) buf else buf.copyOf(readTotal)
      } else {
        ByteArray(0)
      }

      val remoteIp = client.inetAddress?.hostAddress ?: "http-client"
      val out = client.getOutputStream()
      if (method == "GET" && path.startsWith("/health")) {
        val body = """{"status":"ok","version":"3.0.0"}""".toByteArray(Charsets.UTF_8)
        writeHttpResponse(out, 200, "application/json", body)
      } else if (method == "POST" && bodyBytes.isNotEmpty()) {
        ForwarderRepository.handleDownlinkPacket(bodyBytes, "HTTP-IN:$remoteIp")
        updateNotifQuiet()
        val body = """{"status":"accepted","receivedBytes":${bodyBytes.size}}""".toByteArray(Charsets.UTF_8)
        writeHttpResponse(out, 200, "application/json", body)
      } else if (method == "GET") {
        val snap = ForwarderRepository.snapshot.value
        val body = """{"status":"listening","rxPackets":${snap.rxPackets},"txOk":${snap.httpSuccessCount},"downlinkRx":${snap.downlinkRxCount}}""".toByteArray(Charsets.UTF_8)
        writeHttpResponse(out, 200, "application/json", body)
      } else {
        writeHttpResponse(out, 400, "application/json", """{"error":"empty body"}""".toByteArray(Charsets.UTF_8))
      }
    } catch (_: Exception) {
    } finally {
      runCatching { client.close() }
    }
  }

  private fun readUntilHeaderEnd(input: BufferedInputStream): ByteArray? {
    val out = ArrayList<Byte>(512)
    while (out.size < 16384) {
      val b = input.read()
      if (b < 0) break
      out.add(b.toByte())
      val n = out.size
      if (n >= 4 &&
        out[n - 4] == '\r'.code.toByte() &&
        out[n - 3] == '\n'.code.toByte() &&
        out[n - 2] == '\r'.code.toByte() &&
        out[n - 1] == '\n'.code.toByte()
      ) {
        return out.toByteArray()
      }
    }
    return null
  }

  private fun writeHttpResponse(out: java.io.OutputStream, code: Int, contentType: String, body: ByteArray) {
    val status = if (code == 200) "200 OK" else "400 Bad Request"
    val hdr = "HTTP/1.1 $status\r\nContent-Type: $contentType\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
    out.write(hdr.toByteArray(Charsets.ISO_8859_1))
    out.write(body)
    out.flush()
  }

  private fun auxPollLoop() {
    var cycle = 0
    val lastReceiveByChannel = mutableMapOf<String, Long>()
    var discoveredChannels: List<String> = emptyList()
    var lastDownlinkHash = ""

    while (running.get()) {
      val cfg = ForwarderRepository.config.value

      // 1. Local Wayren Router REST API (:8084) dynamic + user channels -> passes full rawBytes
      if (cfg.enableLocalWayren8084 && cfg.localWayrenBaseUrl.isNotBlank()) {
        if (cycle % 5 == 0 || discoveredChannels.isEmpty()) {
          discoveredChannels = runCatching {
            LocalWayrenInspector.discoverWayrenChannels(cfg.localWayrenBaseUrl)
          }.getOrDefault(emptyList())
        }
        val channels = (discoveredChannels + parseStringList(cfg.wayrenChannelIds) + DEFAULT_WAYREN_CHANNELS).distinct()
        for (chId in channels) {
          val afterNum = lastReceiveByChannel[chId] ?: -1L
          val msgs = runCatching {
            LocalWayrenInspector.pollWayren8084Messages(
              baseUrl = cfg.localWayrenBaseUrl,
              channelId = chId,
              afterReceiveNum = afterNum,
            )
          }.getOrDefault(emptyList())
          if (msgs.isNotEmpty()) {
            for (msg in msgs) {
              if (msg.receiveNum > (lastReceiveByChannel[chId] ?: -1L)) {
                lastReceiveByChannel[chId] = msg.receiveNum
              }
              ForwarderRepository.submitRawWayrenDomain(
                rawBytes = msg.payloadBytes,
                domainHint = msg.domainHint,
                receiveNum = msg.receiveNum,
              )
            }
            updateNotifQuiet()
          }
        }
      }

      // 2. Local MIMS XML File Watcher
      if (cfg.enableFileWatcher) {
        val fileTracks = runCatching {
          storageWatcher.scanForUpdates(applicationContext, cfg.fallbackDeviceId)
        }.getOrDefault(emptyList())
        if (fileTracks.isNotEmpty()) {
          val summary = fileTracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
          ForwarderRepository.appendLog("RX", "[FILE MIMS] -> $summary")
          ForwarderRepository.dispatchOutbound(
            rawBytes = null,
            parsedTracks = fileTracks,
            sourceLabel = "FILE",
            countPacket = false,
          )
          updateNotifQuiet()
        }
      }

      // 3. Optional External REST Pull Endpoint
      if (cycle % 2 == 0 && cfg.wayrenPollUrl.isNotBlank()) {
        val restTracks = runCatching {
          LocalWayrenInspector.pollRestTracks(cfg.wayrenPollUrl, cfg.fallbackDeviceId)
        }.getOrDefault(emptyList())
        if (restTracks.isNotEmpty()) {
          val summary = restTracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
          ForwarderRepository.appendLog("RX", "[REST IN] -> $summary")
          ForwarderRepository.dispatchOutbound(
            rawBytes = null,
            parsedTracks = restTracks,
            sourceLabel = "REST",
            countPacket = false,
          )
          updateNotifQuiet()
        }
      }

      // 4. Optional Remote Downlink Poll URL (HTTP GET inbound command/data from server)
      if (cfg.downlinkPollUrl.isNotBlank()) {
        val body = Copv2HttpClient.fetchRawGet(cfg.downlinkPollUrl, cfg.apiKey)
        if (body != null && body.isNotEmpty()) {
          val digest = sha256Hex(body)
          if (digest != lastDownlinkHash) {
            lastDownlinkHash = digest
            ForwarderRepository.handleDownlinkPacket(body, "HTTP-POLL")
            updateNotifQuiet()
          }
        }
      }

      cycle++
      try {
        Thread.sleep(2500)
      } catch (_: InterruptedException) {
        break
      }
    }
  }

  private fun sha256Hex(bytes: ByteArray): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
    return digest.joinToString("") { "%02x".format(it) }
  }

  private fun discoverMulticastInterfaces(): List<NetworkInterface> {
    val result = mutableListOf<NetworkInterface>()
    runCatching {
      val all = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
      while (all.hasMoreElements()) {
        val iface = all.nextElement()
        if (iface.isUp && iface.supportsMulticast() && iface.inetAddresses.hasMoreElements()) {
          result.add(iface)
        }
      }
    }
    return result
  }

  private fun acquireLocks() {
    runCatching {
      val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      multicastLock = wm.createMulticastLock("MIMSForwarderMulticast").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
    runCatching {
      val pm = applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MIMSForwarder::BgWake").apply {
        setReferenceCounted(false)
        acquire(6 * 60 * 60 * 1000L)
      }
    }
  }

  private fun releaseLocks() {
    runCatching { if (multicastLock?.isHeld == true) multicastLock?.release() }
    multicastLock = null
    runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
    wakeLock = null
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
        val ch = NotificationChannel(
          CHANNEL_ID,
          "MIMS Forwarder Background Service",
          NotificationManager.IMPORTANCE_LOW,
        )
        mgr.createNotificationChannel(ch)
      }
    }
  }

  private fun buildNotification(text: String): Notification {
    val openIntent = Intent(this, MainActivity::class.java)
    val pi = PendingIntent.getActivity(
      this,
      0,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_upload_done)
      .setContentTitle("Universal Relay Bridge v3.0.0")
      .setContentText(text)
      .setOngoing(true)
      .setContentIntent(pi)
      .build()
  }

  private fun updateNotifQuiet() {
    val snap = ForwarderRepository.snapshot.value
    runCatching {
      val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      mgr.notify(
        NOTIFICATION_ID,
        buildNotification("รับ ${snap.rxPackets} | ส่งออก ${snap.httpSuccessCount} | รับเข้า ${snap.downlinkRxCount}"),
      )
    }
  }
}
