package com.copv2.mimsforwarder.parser

import com.copv2.mimsforwarder.model.ParsedTrack
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.roundToInt

object Copv2PayloadBuilder {

  fun buildIngestArray(tracks: List<ParsedTrack>, missionId: String = ""): JSONArray {
    val arr = JSONArray()
    val nowMs = System.currentTimeMillis()
    val mission = missionId.trim()

    for (track in tracks) {
      val chanel = when (track.assetDomain) {
        "AIR" -> "AIR"
        "SEA" -> "GPS_WHITE_BOX_BOAT"
        else -> "GPS_WHITE_BOX"
      }
      val txSuffix = UUID.randomUUID().toString().replace("-", "").take(4)
      val rec = JSONObject().apply {
        put("deviceId", track.serialNumber)
        put("transactionId", "bb-${track.serialNumber}-$nowMs-$txSuffix")
        put("chanel", chanel)
        put("sourceSystem", "BLACKBOX")
        put("serviceBranch", track.serviceBranch)
        put("callsign", track.callsign)
        put("name", track.displayName)
        put("timestamp", track.recordedAt.ifEmpty { TelemetryParser.utcNowIso() })
        put("remark", track.remarks.ifEmpty { "MIMS Forwarder (${track.rawType.ifEmpty { "stream" }})" })
        put("latitude", track.latitude)
        put("longitude", track.longitude)
        put("altitude", (track.altitudeM ?: 0.0).roundToInt())
        put("speed", TelemetryParser.roundTo(track.speedKph ?: 0.0, 2))
        put("heading", (track.headingDeg ?: 0.0).roundToInt())
        if (mission.isNotEmpty()) {
          put("missionId", mission)
        }
      }
      arr.put(rec)
    }
    return arr
  }
}
