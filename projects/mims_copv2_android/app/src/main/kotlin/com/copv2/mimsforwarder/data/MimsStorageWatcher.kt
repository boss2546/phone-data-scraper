package com.copv2.mimsforwarder.data

import android.content.Context
import android.os.Build
import android.os.Environment
import androidx.core.content.ContextCompat
import android.Manifest
import android.content.pm.PackageManager
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.parser.TelemetryParser
import java.io.File
import java.util.concurrent.ConcurrentHashMap

class MimsStorageWatcher {

  private val lastFileStamp = ConcurrentHashMap<String, String>()
  private val lastTrackFingerprints = ConcurrentHashMap<String, String>()

  companion object {
    fun hasStorageAccess(context: Context): Boolean {
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        ContextCompat.checkSelfPermission(
          context,
          Manifest.permission.READ_EXTERNAL_STORAGE,
        ) == PackageManager.PERMISSION_GRANTED
      }
    }
  }

  /**
   * Scan `/storage/emulated/0/MIMS Ranger` for XML/JSON tracking files (`lastKnownPositions.xml`, etc.)
   * and return only newly added or updated tracks since the previous poll.
   */
  fun scanForUpdates(context: Context, fallbackSerial: String): List<ParsedTrack> {
    if (!hasStorageAccess(context)) return emptyList()
    val mimsDir = File(Environment.getExternalStorageDirectory(), "MIMS Ranger")
    if (!mimsDir.exists() || !mimsDir.isDirectory) return emptyList()

    val updatedTracks = mutableListOf<ParsedTrack>()
    val candidates = runCatching {
      mimsDir.walkTopDown()
        .maxDepth(4)
        .filter { f ->
          f.isFile && f.length() in 1L..(5L * 1024L * 1024L) &&
            (f.name.endsWith(".xml", ignoreCase = true) || f.name.endsWith(".json", ignoreCase = true))
        }
        .toList()
    }.getOrDefault(emptyList())

    for (file in candidates) {
      val stamp = "${file.lastModified()}:${file.length()}"
      val path = file.absolutePath
      if (lastFileStamp[path] == stamp) continue
      lastFileStamp[path] = stamp

      val bytes = runCatching { file.readBytes() }.getOrNull() ?: continue
      val parsed = TelemetryParser.parsePayload(
        rawBytes = bytes,
        sourceHint = fallbackSerial,
        sourcePort = 0,
        channel = "FILE",
      )
      for (t in parsed.tracks) {
        val fp = "${t.recordedAt}|${t.latitude}|${t.longitude}"
        if (lastTrackFingerprints[t.serialNumber] != fp) {
          lastTrackFingerprints[t.serialNumber] = fp
          updatedTracks.add(t)
        }
      }
    }
    return updatedTracks
  }
}
