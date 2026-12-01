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
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

class ForwarderService : Service() {

  companion object {
    const val ACTION_START = "com.copv2.mimsforwarder.START"
    const val ACTION_STOP = "com.copv2.mimsforwarder.STOP"
    private const val CHANNEL_ID = "mims_forwarder_channel"
    private const val NOTIFICATION_ID = 1001

    private val UDP_PORTS = listOf(43210, 43211, 14000, 6969)
    private val MULTICAST_GROUPS = listOf(
      "239.255.225.150", // MIMS ASPIS Network
      "239.255.225.160", // MIMS CoT Multicast
      "225.10.67.39",    // Wayren UDP group
      "239.2.3.1",       // Standard ATAK CoT SA
    )

    fun start(context: Context) {
      val intent = Intent(context, ForwarderService::class.java).apply { action = ACTION_START }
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
  }

  private val running = AtomicBoolean(false)
  private val sockets = CopyOnWriteArrayList<MulticastSocket>()
  private val workerThreads = CopyOnWriteArrayList<Thread>()
  private val storageWatcher = MimsStorageWatcher()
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
    val notification = buildNotification("กำลังปฏิบัติงานรับข้อมูล UDP, แฟ้ม MIMS และหน้าจอ...")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, notification)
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
    ForwarderRepository.loadConfig(applicationContext)
    acquireLocks()

    val localIps = Copv2HttpClient.discoverLocalIpv4List()
    val boundLabels = mutableListOf<String>()
    val multicastIfaces = discoverMulticastInterfaces()

    ForwarderRepository.appendLog(
      "INFO",
      "เริ่มระบบ v2.0.3 | IP: ${localIps.ifEmpty { listOf("none") }.joinToString(", ")}",
    )

    for (port in UDP_PORTS) {
      try {
        val sock = MulticastSocket(null).apply {
          reuseAddress = true
          soTimeout = 1000
          bind(InetSocketAddress(port))
        }
        val joinedGroups = mutableListOf<String>()
        for (groupIp in MULTICAST_GROUPS) {
          val groupAddr = InetAddress.getByName(groupIp)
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
        ForwarderRepository.appendLog("ERR", "เปิดพอร์ต UDP:$port ไม่สำเร็จ: ${e.message}")
      }
    }

    // Background File Watcher (MIMS Ranger/lastKnownPositions.xml) + Optional REST Poller loop
    val fileAndRestThread = Thread({ auxPollLoop() }, "MimsAuxWatcher").apply { isDaemon = true }
    workerThreads.add(fileAndRestThread)
    fileAndRestThread.start()

    ForwarderRepository.setRunningState(true, localIps, boundLabels)
    ForwarderRepository.appendLog("OK", "สถานะพร้อมปฏิบัติงาน: UDP Listener, MIMS File Watcher, Screen Reader")
  }

  private fun stopForwarding() {
    if (!running.getAndSet(false)) {
      releaseLocks()
      ForwarderRepository.setRunningState(false, Copv2HttpClient.discoverLocalIpv4List(), emptyList())
      return
    }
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
      val rawBytes = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
      val senderIp = packet.address?.hostAddress ?: "unknown"
      val cfg = ForwarderRepository.config.value
      val parsed = TelemetryParser.parsePayload(
        rawBytes = rawBytes,
        sourceHint = "${cfg.fallbackDeviceId}-$senderIp",
        sourcePort = port,
        channel = "UDP",
      )
      if (parsed.tracks.isEmpty()) {
        ForwarderRepository.submitCapturedTracks(emptyList(), countPacket = true)
        ForwarderRepository.appendLog("WARN", "UDP:$port [$senderIp] (${parsed.format}) ไม่พบพิกัด")
      } else {
        val summary = parsed.tracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
        ForwarderRepository.appendLog("RX", "[UDP:$port][$senderIp] -> $summary")
        ForwarderRepository.submitCapturedTracks(parsed.tracks, countPacket = true)
        updateNotifQuiet()
      }
    }
  }

  private fun auxPollLoop() {
    var cycle = 0
    while (running.get()) {
      val cfg = ForwarderRepository.config.value
      if (cfg.enableFileWatcher) {
        val fileTracks = runCatching {
          storageWatcher.scanForUpdates(applicationContext, cfg.fallbackDeviceId)
        }.getOrDefault(emptyList())
        if (fileTracks.isNotEmpty()) {
          val summary = fileTracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
          ForwarderRepository.appendLog("RX", "[FILE MIMS] -> $summary")
          ForwarderRepository.submitCapturedTracks(fileTracks, countPacket = false)
          updateNotifQuiet()
        }
      }

      if (cycle % 2 == 0 && cfg.wayrenPollUrl.isNotBlank()) {
        val restTracks = runCatching {
          LocalWayrenInspector.pollRestTracks(cfg.wayrenPollUrl, cfg.fallbackDeviceId)
        }.getOrDefault(emptyList())
        if (restTracks.isNotEmpty()) {
          val summary = restTracks.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
          ForwarderRepository.appendLog("RX", "[REST API] -> $summary")
          ForwarderRepository.submitCapturedTracks(restTracks, countPacket = false)
          updateNotifQuiet()
        }
      }

      cycle++
      try {
        Thread.sleep(3000)
      } catch (_: InterruptedException) {
        break
      }
    }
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
      .setContentTitle("MIMS-COPv2 Tactical Relay v2.0")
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
        buildNotification("รับพิกัดแล้ว ${snap.parsedTracksTotal} รายการ | ส่งสำเร็จ ${snap.httpSuccessCount} ครั้ง"),
      )
    }
  }
}
