package com.copv2.mimsforwarder.service

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.copv2.mimsforwarder.data.ForwarderRepository
import com.copv2.mimsforwarder.parser.TelemetryParser
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

class MimsAccessibilityService : AccessibilityService() {

  private val lastScreenEmitMs = ConcurrentHashMap<String, Long>()

  override fun onServiceConnected() {
    super.onServiceConnected()
    ForwarderRepository.refreshPermissionsStatus(applicationContext)
    ForwarderRepository.appendLog("OK", "เปิดใช้งานโมดูลอ่านพิกัดหน้าจอ MIMS (Accessibility) แล้ว")
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    val cfg = ForwarderRepository.config.value
    if (!cfg.enableScreenReader) return

    val root = rootInActiveWindow ?: return
    val pkg = root.packageName?.toString()?.lowercase(Locale.US).orEmpty()
    // Read ONLY MIMS / Scytalys / Wayren apps — never inspect user chats, browsers, or system apps.
    val isTargetApp = pkg.contains("mims") ||
      pkg.contains("scytalys") ||
      pkg.contains("ranger") ||
      pkg.contains("wayren")
    if (!isTargetApp) return

    val strings = mutableListOf<String>()
    collectTexts(root, strings, depth = 0)
    if (strings.isEmpty()) return

    val screenTracks = TelemetryParser.extractTracksFromScreenStrings(strings)
    if (screenTracks.isEmpty()) return

    val now = System.currentTimeMillis()
    val fresh = screenTracks.filter { t ->
      val key = "${t.serialNumber}:${t.latitude}:${t.longitude}"
      val prev = lastScreenEmitMs[key] ?: 0L
      if (now - prev >= 8_000L) {
        lastScreenEmitMs[key] = now
        true
      } else {
        false
      }
    }

    if (fresh.isNotEmpty()) {
      val summary = fresh.joinToString(", ") { "${it.callsign}(${it.latitude},${it.longitude})" }
      ForwarderRepository.appendLog("RX", "[SCREEN MIMS] -> $summary")
      ForwarderRepository.submitCapturedTracks(fresh, countPacket = false)
    }
  }

  override fun onInterrupt() {
    // Nothing required on interrupt
  }

  private fun collectTexts(node: AccessibilityNodeInfo?, out: MutableList<String>, depth: Int) {
    if (node == null || depth > 25 || out.size > 300) return
    node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { out.add(it) }
    node.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { out.add(it) }
    for (i in 0 until node.childCount) {
      collectTexts(node.getChild(i), out, depth + 1)
    }
  }
}
