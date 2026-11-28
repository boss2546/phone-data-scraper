package com.copv2.mimsforwarder.parser

import com.copv2.mimsforwarder.model.ParseResult
import com.copv2.mimsforwarder.model.ParsedTrack
import org.json.JSONArray
import org.json.JSONObject
import org.w3c.dom.Element
import org.xml.sax.InputSource
import java.io.StringReader
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.roundToLong

object TelemetryParser {

  private const val COT_SENTINEL = 9_999_990.0
  private val COT_EVENT_REGEX = Regex("<event\\b[^>]*>.*?</event>", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
  private val NMEA_REGEX = Regex("\\$[A-Z]{2}(?:GGA|RMC)[^\\r\\n]*")
  private val MGRS_REGEX = Regex("\\b([0-9]{1,2}[C-HJ-NP-X]\\s*[A-HJ-NP-Z]{2}\\s*[0-9]{2,5}\\s+[0-9]{2,5})\\b", RegexOption.IGNORE_CASE)
  private val LATLON_REGEX = Regex("(-?(?:[0-8]?\\d)\\.\\d{4,})\\s*[,;\\s]+\\s*(-?(?:1[0-7]\\d|\\d{1,2})\\.\\d{4,})")
  private val ALT_FT_REGEX = Regex("(-?\\d+(?:\\.\\d+)?)\\s*ft\\b", RegexOption.IGNORE_CASE)
  private val SPD_KMH_REGEX = Regex("(\\d+(?:\\.\\d+)?)\\s*km/h\\b", RegexOption.IGNORE_CASE)
  private val HDG_REGEX = Regex("(\\d+(?:\\.\\d+)?)°H?", RegexOption.IGNORE_CASE)
  private val ISO_FORMATTER = DateTimeFormatter.ISO_INSTANT.withZone(ZoneOffset.UTC)

  private val NON_CALLSIGN_WORDS = listOf(
    "MSL", "KM/H", "NO GPS", "AVAILABLE", "SETTINGS", "SEARCH", "UNIT", "COORDINATES",
    "BEARING", "SPEED", "ALTITUDE", "LAT", "LON", "LATITUDE", "LONGITUDE", "MGRS",
    "MAP", "CANCEL", "SAVE", "CLOSE", "ALLOW", "MIMS RANGER", "WAYREN",
  )

  fun utcNowIso(): String = ISO_FORMATTER.format(Instant.now())

  fun parsePayload(
    rawBytes: ByteArray,
    sourceHint: String = "SM-G766B",
    sourcePort: Int = 0,
    channel: String = "UDP",
  ): ParseResult {
    val text = rawBytes.toString(Charsets.UTF_8).trim()
    val preview = text.take(280)
    val lower = text.lowercase(Locale.US)

    if (lower.contains("<lastknownpositions") || lower.contains("<blueforce>")) {
      val tracks = parseLastKnownPositionsXml(text, channel)
      return ParseResult(format = "mims_lkp_xml", tracks = tracks, textPreview = preview)
    }

    if (lower.contains("<event") && lower.contains("<point")) {
      val tracks = parseCotXml(text, sourceHint, sourcePort, channel)
      return ParseResult(format = "cot_xml", tracks = tracks, textPreview = preview)
    }

    if (NMEA_REGEX.containsMatchIn(text)) {
      val tracks = parseNmea(text, sourceHint, sourcePort, channel)
      return ParseResult(format = "nmea", tracks = tracks, textPreview = preview)
    }

    if (text.startsWith("{") || text.startswith("[")) {
      return try {
        val tracks = parseJson(text, sourceHint, sourcePort, channel)
        ParseResult(format = "json", tracks = tracks, textPreview = preview)
      } catch (e: Exception) {
        ParseResult(format = "json", tracks = emptyList(), textPreview = preview, error = e.message)
      }
    }

    return ParseResult(format = "raw_unknown", tracks = emptyList(), textPreview = preview)
  }

  /**
   * Parse MIMS Ranger `lastKnownPositions.xml` (`<LastKnownPositions><BlueForce>...`).
   */
  fun parseLastKnownPositionsXml(text: String, channel: String = "FILE"): List<ParsedTrack> {
    val result = mutableListOf<ParsedTrack>()
    val dbf = safeDocumentBuilderFactory()
    val doc = runCatching {
      dbf.newDocumentBuilder().parse(InputSource(StringReader(text)))
    }.getOrNull() ?: return emptyList()

    val nodes = doc.getElementsByTagName("BlueForce")
    for (i in 0 until nodes.length) {
      val el = nodes.item(i) as? Element ?: continue
      val lat = childText(el, "latitude")?.toDoubleOrNull()
      val lon = childText(el, "longitude")?.toDoubleOrNull()
      if (!validCoords(lat, lon)) continue

      val name = childText(el, "name").orEmpty().trim()
      val alias = childText(el, "alias").orEmpty().trim()
      val guid = childText(el, "guid").orEmpty().trim()
      val callsign = alias.ifEmpty { name }.ifEmpty { guid.take(12) }.ifEmpty { "MIMS-LKP-$i" }
      val serial = guid.ifEmpty { callsign }
      val display = if (name.isNotEmpty() && guid.isNotEmpty() && name != guid) "$callsign (${guid.take(8)})" else callsign

      val altRaw = childText(el, "altitude")?.toDoubleOrNull() ?: childText(el, "elevation")?.toDoubleOrNull()
      val altUnits = (childText(el, "altitude-units") ?: childText(el, "elevation-units") ?: "").uppercase(Locale.US)
      val altM = altRaw?.let {
        when {
          altUnits.contains("KILOMETER") -> roundTo(it * 1000.0, 2)
          altUnits.contains("FEET") || altUnits.contains("FT") -> roundTo(it * 0.3048, 2)
          else -> roundTo(it, 2)
        }
      }

      val spdRaw = childText(el, "speed")?.toDoubleOrNull()
      val spdUnits = (childText(el, "speed-units") ?: "").uppercase(Locale.US)
      val spdKph = spdRaw?.let {
        when {
          spdUnits.contains("KILOMETER") || spdUnits == "KM/H" -> roundTo(it, 2)
          spdUnits.contains("METER") || spdUnits == "M/S" -> roundTo(it * 3.6, 2)
          spdUnits.contains("KNOT") -> roundTo(it * 1.852, 2)
          else -> roundTo(it, 2)
        }
      }

      val bearing = childText(el, "bearing")?.toDoubleOrNull()
        ?.let { roundTo(((it % 360.0) + 360.0) % 360.0, 2) }
      val tsRaw = childText(el, "timestamp")?.toLongOrNull()
      val recordedAt = if (tsRaw != null && tsRaw > 0) {
        val ms = if (tsRaw > 100_000_000_000L) tsRaw else tsRaw * 1000L
        ISO_FORMATTER.format(Instant.ofEpochMilli(ms))
      } else {
        utcNowIso()
      }
      val dateStr = childText(el, "date").orEmpty().trim()

      result.add(
        ParsedTrack(
          serialNumber = serial,
          callsign = callsign,
          displayName = display,
          latitude = roundTo(lat!!, 6),
          longitude = roundTo(lon!!, 6),
          altitudeM = altM,
          speedKph = spdKph,
          headingDeg = bearing,
          recordedAt = recordedAt,
          rawType = "MIMS:LAST_KNOWN_BLUEFORCE",
          remarks = buildString {
            append("MIMS lastKnownPositions.xml")
            if (dateStr.isNotEmpty()) append(" | ").append(dateStr)
          },
          sourcePort = 0,
          captureChannel = channel,
        ),
      )
    }
    return result
  }

  /**
   * Extract tracks shown on MIMS Ranger UI screen lines (supporting MGRS e.g. `47P PR 56891 38664`
   * and decimal `lat, lon` pairs), attributing nearby unit labels carefully.
   */
  fun extractTracksFromScreenStrings(rawStrings: List<String>): List<ParsedTrack> {
    val lines = rawStrings
      .flatMap { it.split('\n', '\r') }
      .map { it.trim() }
      .filter { it.isNotEmpty() }

    val tracks = mutableListOf<ParsedTrack>()
    val seenKeys = hashSetOf<String>()

    for (idx in lines.indices) {
      val line = lines[idx]

      val mgrsMatch = MGRS_REGEX.find(line)
      if (mgrsMatch != null) {
        val mgrsStr = mgrsMatch.groupValues[1]
        val coords = MgrsConverter.toLatLon(mgrsStr)
        if (coords != null) {
          val prefix = line.substring(0, mgrsMatch.range.first).trim()
          val callsign = findNearbyCallsign(prefix, lines, idx)
          val contextText = listOfNotNull(
            line,
            lines.getOrNull(idx + 1),
          ).joinToString(" ")
          val altM = ALT_FT_REGEX.find(contextText)?.groupValues?.get(1)?.toDoubleOrNull()?.let { roundTo(it * 0.3048, 2) }
          val spdKph = SPD_KMH_REGEX.find(contextText)?.groupValues?.get(1)?.toDoubleOrNull()?.let { roundTo(it, 2) }
          val hdg = HDG_REGEX.find(contextText)?.groupValues?.get(1)?.toDoubleOrNull()?.let { roundTo(((it % 360.0) + 360.0) % 360.0, 2) }

          val id = callsign ?: "MGRS-${mgrsStr.replace(" ", "")}"
          val dedup = "$id:${coords.first}:${coords.second}"
          if (seenKeys.add(dedup)) {
            tracks.add(
              ParsedTrack(
                serialNumber = id,
                callsign = id,
                displayName = id,
                latitude = coords.first,
                longitude = coords.second,
                altitudeM = altM,
                speedKph = spdKph,
                headingDeg = hdg,
                recordedAt = utcNowIso(),
                rawType = "MIMS_SCREEN:MGRS",
                remarks = "MIMS UI Screen ($mgrsStr)",
                captureChannel = "SCREEN",
              ),
            )
          }
          continue
        }
      }

      val llMatch = LATLON_REGEX.find(line)
      if (llMatch != null) {
        val lat = llMatch.groupValues[1].toDoubleOrNull()
        val lon = llMatch.groupValues[2].toDoubleOrNull()
        if (validCoords(lat, lon) && lat != 0.0 && lon != 0.0) {
          val latR = roundTo(lat!!, 6)
          val lonR = roundTo(lon!!, 6)
          val prefix = line.substring(0, llMatch.range.first).trim()
          val callsign = findNearbyCallsign(prefix, lines, idx)
          val id = callsign ?: "MIMS-SCR-$latR,$lonR"
          val dedup = "$id:$latR:$lonR"
          if (seenKeys.add(dedup)) {
            tracks.add(
              ParsedTrack(
                serialNumber = id,
                callsign = id,
                displayName = id,
                latitude = latR,
                longitude = lonR,
                recordedAt = utcNowIso(),
                rawType = "MIMS_SCREEN:LATLON",
                remarks = "MIMS UI Screen ($latR, $lonR)",
                captureChannel = "SCREEN",
              ),
            )
          }
        }
      }
    }
    return tracks
  }

  private fun findNearbyCallsign(prefix: String, lines: List<String>, idx: Int): String? {
    val candidates = mutableListOf<String>()
    if (prefix.isNotEmpty()) candidates.add(prefix)
    for (back in 1..2) {
      if (idx - back >= 0) candidates.add(lines[idx - back])
    }
    for (cand in candidates) {
      val clean = cand.trim().trimEnd(':', '|', '-', '•')
      if (clean.length !in 1..32) continue
      if (clean.all { it.isDigit() || it == '.' || it == '-' || it == ' ' }) continue
      val upper = clean.uppercase(Locale.US)
      if (NON_CALLSIGN_WORDS.any { upper.contains(it) }) continue
      if (MGRS_REGEX.containsMatchIn(clean) || LATLON_REGEX.containsMatchIn(clean)) continue
      return clean
    }
    return null
  }

  private fun parseCotXml(text: String, defaultSerial: String, sourcePort: Int, channel: String): List<ParsedTrack> {
    val result = mutableListOf<ParsedTrack>()
    val dbf = safeDocumentBuilderFactory()

    for (match in COT_EVENT_REGEX.findAll(text)) {
      val doc = runCatching {
        dbf.newDocumentBuilder().parse(InputSource(StringReader(match.value)))
      }.getOrNull() ?: continue

      val root = doc.documentElement ?: continue
      val pointEl = firstChildElement(root, "point") ?: continue
      val lat = pointEl.getAttribute("lat").toDoubleOrNull()
      val lon = pointEl.getAttribute("lon").toDoubleOrNull()
      if (!validCoords(lat, lon)) continue

      val uid = root.getAttribute("uid").trim().ifEmpty { defaultSerial }
      val cotType = root.getAttribute("type").trim().ifEmpty { "a-f-G" }
      val recordedAt = root.getAttribute("time").trim()
        .ifEmpty { root.getAttribute("start").trim() }
        .ifEmpty { utcNowIso() }

      val detailEl = firstChildElement(root, "detail")
      val contactEl = detailEl?.let { firstChildElement(it, "contact") }
      val trackEl = detailEl?.let { firstChildElement(it, "track") }
      val remarksEl = detailEl?.let { firstChildElement(it, "remarks") }

      val callsign = contactEl?.getAttribute("callsign")?.trim()?.ifEmpty { uid } ?: uid
      val speedMps = trackEl?.getAttribute("speed")?.toDoubleOrNull()
      val course = trackEl?.getAttribute("course")?.toDoubleOrNull()
      val remarks = remarksEl?.textContent?.trim().orEmpty()

      val (domain, eqType, branch) = cotDomainFromType(cotType)
      result.add(
        ParsedTrack(
          serialNumber = uid,
          callsign = callsign,
          displayName = if (callsign != uid) "$callsign ($uid)" else uid,
          latitude = roundTo(lat!!, 6),
          longitude = roundTo(lon!!, 6),
          altitudeM = cleanCotMetric(pointEl.getAttribute("hae")),
          speedKph = speedMps?.let { roundTo(it * 3.6, 2) },
          headingDeg = course?.let { roundTo(((it % 360.0) + 360.0) % 360.0, 2) },
          accuracyM = cleanCotMetric(pointEl.getAttribute("ce")),
          assetDomain = domain,
          equipmentType = eqType,
          serviceBranch = branch,
          recordedAt = recordedAt,
          rawType = cotType,
          remarks = remarks,
          sourcePort = sourcePort,
          captureChannel = channel,
        ),
      )
    }
    return result
  }

  private fun parseNmea(text: String, defaultSerial: String, sourcePort: Int, channel: String): List<ParsedTrack> {
    val result = mutableListOf<ParsedTrack>()
    for (m in NMEA_REGEX.findAll(text)) {
      val line = m.value.trim()
      if (!verifyNmeaChecksum(line)) continue
      val fields = line.substringBefore("*").split(",")
      val sentenceType = if (fields[0].length >= 6) fields[0].substring(3) else ""

      var lat: Double? = null
      var lon: Double? = null
      var alt: Double? = null
      var spdKph: Double? = null
      var hdg: Double? = null

      if (sentenceType == "GGA" && fields.size >= 10) {
        lat = nmeaDeg(fields[2], fields[3])
        lon = nmeaDeg(fields[4], fields[5])
        alt = fields[9].toDoubleOrNull()
      } else if (sentenceType == "RMC" && fields.size >= 9) {
        if (fields[2] !in listOf("A", "")) continue
        lat = nmeaDeg(fields[3], fields[4])
        lon = nmeaDeg(fields[5], fields[6])
        spdKph = fields[7].toDoubleOrNull()?.let { roundTo(it * 1.852, 2) }
        hdg = fields[8].toDoubleOrNull()
      }

      if (!validCoords(lat, lon)) continue
      result.add(
        ParsedTrack(
          serialNumber = defaultSerial,
          callsign = defaultSerial,
          displayName = "NMEA $defaultSerial",
          latitude = roundTo(lat!!, 6),
          longitude = roundTo(lon!!, 6),
          altitudeM = alt?.let { roundTo(it, 2) },
          speedKph = spdKph,
          headingDeg = hdg?.let { roundTo(((it % 360.0) + 360.0) % 360.0, 2) },
          recordedAt = utcNowIso(),
          rawType = "NMEA:$sentenceType",
          sourcePort = sourcePort,
          captureChannel = channel,
        ),
      )
    }
    return result
  }

  private fun parseJson(text: String, defaultSerial: String, sourcePort: Int, channel: String): List<ParsedTrack> {
    val items = mutableListOf<JSONObject>()
    if (text.startsWith("[")) {
      val arr = JSONArray(text)
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i)
        if (obj != null) items.add(obj)
      }
    } else {
      val root = JSONObject(text)
      val arrKeys = listOf("positions", "tracks", "blueforces", "blueForce", "units", "items", "devices", "data")
      var picked: JSONArray? = null
      for (k in arrKeys) {
        val candidate = root.optJSONArray(k)
        if (candidate != null) {
          picked = candidate
          break
        }
      }
      if (picked != null) {
        for (i in 0 until picked.length()) {
          val obj = picked.optJSONObject(i)
          if (obj != null) items.add(obj)
        }
      } else {
        items.add(root)
      }
    }
    return items.mapNotNull { parseJsonObj(it, defaultSerial, sourcePort, channel) }
  }

  private fun parseJsonObj(obj: JSONObject, defaultSerial: String, sourcePort: Int, channel: String): ParsedTrack? {
    val lat = optDouble(obj, listOf("latitude", "lat", "trackLatitude"))
    val lon = optDouble(obj, listOf("longitude", "lng", "lon", "trackLongitude"))
    if (!validCoords(lat, lon)) return null

    val action = firstString(obj, listOf("action")).uppercase(Locale.US)
    val originator = firstString(obj, listOf("trackOriginator"))
    val trackName = firstString(obj, listOf("trackName", "trackAlias"))

    val serial = firstString(
      obj,
      listOf("serialNumber", "serial_number", "deviceId", "device_id", "uid", "hub_serial", "guid", "trackName", "trackGuid", "id"),
    ).ifEmpty { defaultSerial }

    val callsign = firstString(
      obj,
      listOf("callsign", "name", "trackAlias", "trackName", "displayName", "label"),
    ).ifEmpty { serial }

    var displayName = firstString(obj, listOf("displayName", "name")).ifEmpty { callsign }
    if (action == "TRK_DATA" && originator.isNotEmpty() && originator != callsign && trackName.isNotEmpty()) {
      displayName = "$callsign (by $originator)"
    }

    val sidc = firstString(obj, listOf("trackSIDC"))
    val explicitDomain = firstString(obj, listOf("assetDomain", "asset_domain")).uppercase(Locale.US)
    val (domain, eqDefault, branchDefault) = if (explicitDomain.isNotEmpty()) {
      when (explicitDomain) {
        "AIR" -> Triple("AIR", "AIRCRAFT", "RTAF")
        "SEA" -> Triple("SEA", "SEA_SURFACE", "RTN")
        else -> Triple("GROUND", "GROUND_VEHICLE", "RTA")
      }
    } else {
      val battleDim = if (obj.has("trackBattleDimension") && !obj.isNull("trackBattleDimension")) {
        obj.optInt("trackBattleDimension", -1)
      } else -1
      sidcDomain(sidc, battleDim)
    }

    val rawType = when {
      action.isNotEmpty() && sidc.isNotEmpty() -> "MIMS:$action:$sidc"
      action.isNotEmpty() -> "MIMS:$action"
      else -> "JSON"
    }

    var remarks = firstString(obj, listOf("remark", "remarks", "trackDescription"))
    if (remarks.isEmpty() && action.isNotEmpty()) {
      val guid = firstString(obj, listOf("trackGuid"))
      remarks = buildString {
        append("MIMS ").append(action)
        if (originator.isNotEmpty()) append(" by ").append(originator)
        if (guid.isNotEmpty()) append(" [").append(guid.take(8)).append("]")
      }
    }

    val alt = optDouble(obj, listOf("altitudeM", "altitude_m", "altitude", "alt", "hae", "trackAltitude"))
    val spd = optDouble(obj, listOf("speedKph", "speed_kph", "speed", "spd", "trackSpeed"))
    val hdg = optDouble(obj, listOf("headingDeg", "heading_deg", "heading", "course", "hdg", "trackBearing"))
    val acc = optDouble(obj, listOf("accuracyM", "accuracy_m", "accuracy", "ce"))

    val recordedAt = formatRecordedAt(obj, listOf("recordedAt", "timestamp", "time", "trackUpdatedAt"))
    val eqType = firstString(obj, listOf("equipmentType", "equipment_type")).ifEmpty { eqDefault }.uppercase(Locale.US)
    val branch = firstString(obj, listOf("serviceBranch", "service_branch")).ifEmpty { branchDefault }.uppercase(Locale.US)

    return ParsedTrack(
      serialNumber = serial,
      callsign = callsign,
      displayName = displayName,
      latitude = roundTo(lat!!, 6),
      longitude = roundTo(lon!!, 6),
      altitudeM = alt?.let { roundTo(it, 2) },
      speedKph = spd?.let { roundTo(it, 2) },
      headingDeg = hdg?.let { roundTo(((it % 360.0) + 360.0) % 360.0, 2) },
      accuracyM = acc?.let { roundTo(it, 2) },
      assetDomain = domain,
      equipmentType = eqType,
      serviceBranch = branch,
      recordedAt = recordedAt,
      rawType = rawType,
      remarks = remarks,
      sourcePort = sourcePort,
      captureChannel = channel,
    )
  }

  private fun safeDocumentBuilderFactory(): DocumentBuilderFactory =
    DocumentBuilderFactory.newInstance().apply {
      runCatching { setFeature("http://xml.org/sax/features/external-general-entities", false) }
      runCatching { setFeature("http://xml.org/sax/features/external-parameter-entities", false) }
      isExpandEntityReferences = false
    }

  private fun firstChildElement(parent: Element, tagName: String): Element? {
    val nodes = parent.childNodes
    for (i in 0 until nodes.length) {
      val node = nodes.item(i)
      if (node is Element && node.tagName.equals(tagName, ignoreCase = true)) {
        return node
      }
    }
    return null
  }

  private fun childText(parent: Element, tagName: String): String? =
    firstChildElement(parent, tagName)?.textContent

  private fun validCoords(lat: Double?, lon: Double?): Boolean =
    lat != null && lon != null && !lat.isNaN() && !lon.isNaN() &&
      lat in -90.0..90.0 && lon in -180.0..180.0

  private fun cleanCotMetric(raw: String?): Double? {
    val num = raw?.toDoubleOrNull() ?: return null
    if (num.isNaN() || abs(num) >= COT_SENTINEL) return null
    return roundTo(num, 2)
  }

  private fun cotDomainFromType(cotType: String): Triple<String, String, String> {
    val parts = cotType.split("-")
    val dim = parts.getOrNull(2)?.uppercase(Locale.US).orEmpty()
    return when (dim) {
      "A" -> Triple("AIR", "AIRCRAFT", "RTAF")
      "S" -> Triple("SEA", "SEA_SURFACE", "RTN")
      else -> Triple("GROUND", "GROUND_VEHICLE", "RTA")
    }
  }

  private fun sidcDomain(sidc: String, battleDim: Int): Triple<String, String, String> {
    val dim = sidc.trim().uppercase(Locale.US).getOrNull(2)
    return when {
      dim == 'A' || battleDim == 1 -> Triple("AIR", "AIRCRAFT", "RTAF")
      dim == 'S' || battleDim == 4 -> Triple("SEA", "SEA_SURFACE", "RTN")
      else -> Triple("GROUND", "GROUND_VEHICLE", "RTA")
    }
  }

  private fun nmeaDeg(coord: String, hemi: String): Double? {
    if (coord.isEmpty() || !coord.contains(".") || hemi !in listOf("N", "S", "E", "W")) return null
    val dotIdx = coord.indexOf('.')
    val degLen = dotIdx - 2
    if (degLen <= 0) return null
    val deg = coord.substring(0, degLen).toIntOrNull() ?: return null
    val mins = coord.substring(degLen).toDoubleOrNull() ?: return null
    val v = deg + mins / 60.0
    return if (hemi == "S" || hemi == "W") -v else v
  }

  private fun verifyNmeaChecksum(sentence: String): Boolean {
    if (!sentence.contains("*")) return true
    val body = sentence.substringBefore("*").trimStart('$')
    val cksumStr = sentence.substringAfter("*")
    if (cksumStr.length < 2) return false
    var calc = 0
    for (ch in body) {
      calc = calc xor ch.code
    }
    val expected = cksumStr.take(2).toIntOrNull(16) ?: return false
    return calc == expected
  }

  private fun firstString(obj: JSONObject, keys: List<String>): String {
    for (k in keys) {
      if (obj.has(k) && !obj.isNull(k)) {
        val v = obj.opt(k)?.toString()?.trim().orEmpty()
        if (v.isNotEmpty() && v != "null") return v
      }
    }
    return ""
  }

  private fun optDouble(obj: JSONObject, keys: List<String>): Double? {
    for (k in keys) {
      if (obj.has(k) && !obj.isNull(k)) {
        val v = obj.opt(k)
        val num = when (v) {
          is Number -> v.toDouble()
          is String -> v.trim().toDoubleOrNull()
          else -> null
        }
        if (num != null && !num.isNaN()) return num
      }
    }
    return null
  }

  private fun formatRecordedAt(obj: JSONObject, keys: List<String>): String {
    for (k in keys) {
      if (!obj.has(k) || obj.isNull(k)) continue
      val raw = obj.opt(k)
      if (raw is Number) {
        val v = raw.toDouble()
        if (v > 0) {
          val millis = if (v > 1e11) v.toLong() else (v * 1000.0).toLong()
          if (millis in 1_000_000_000_000L..4_102_444_800_000L) {
            return ISO_FORMATTER.format(Instant.ofEpochMilli(millis))
          }
        }
      } else if (raw is String && raw.trim().isNotEmpty()) {
        return raw.trim()
      }
    }
    return utcNowIso()
  }

  fun roundTo(value: Double, decimals: Int): Double {
    val factor = 10.0.pow(decimals)
    return (value * factor).roundToLong() / factor
  }
}

private fun String.startswith(prefix: String): Boolean = this.startsWith(prefix)
