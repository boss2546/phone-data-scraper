package com.copv2.mimsforwarder.parser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TelemetryParserTest {

  @Test
  fun parseCotXml_realMimsPacketAndSentinelMetrics() {
    val xml = """
      <event version="2.0" type="a-f-G-U-C-I" access="public" qos="1-r-c" uid="b" time="2026-11-27T06:12:29.974446Z" start="2026-11-27T06:12:29.974446Z" stale="2026-11-27T06:13:29.974446Z" how="m-g">
        <point lat="13.91395124" lon="100.4518947" hae="10.255904478185315" ce="44.5" le="0.0"/>
      </event>
    """.trimIndent()

    val res = TelemetryParser.parsePayload(xml.toByteArray(), sourceHint = "SM-G766B", sourcePort = 43211)
    assertEquals("cot_xml", res.format)
    assertEquals(1, res.tracks.size)
    val t = res.tracks[0]
    assertEquals("b", t.serialNumber)
    assertEquals("b", t.callsign)
    assertEquals(13.913951, t.latitude, 1e-6)
    assertEquals(100.451895, t.longitude, 1e-6)
    assertEquals(10.26, t.altitudeM!!, 1e-2)
    assertEquals(44.5, t.accuracyM!!, 1e-2)
    assertEquals("GROUND", t.assetDomain)
    assertEquals("RTA", t.serviceBranch)
    assertEquals("2026-11-27T06:12:29.974446Z", t.recordedAt)
  }

  @Test
  fun parseCotXml_airTypeWithSentinelHaeAndSpeedConversion() {
    val xml = """
      <event version="2.0" type="a-f-A-M-F" uid="AIR-01" time="2026-11-27T07:00:00Z">
        <point lat="13.7563" lon="100.5018" hae="9999999.0" ce="9999999.0"/>
        <detail><contact callsign="FALCON-1"/><track speed="10.0" course="450.5"/><remarks>Patrol</remarks></detail>
      </event>
    """.trimIndent()

    val res = TelemetryParser.parsePayload(xml.toByteArray(), sourcePort = 43211)
    assertEquals(1, res.tracks.size)
    val t = res.tracks[0]
    assertEquals("AIR-01", t.serialNumber)
    assertEquals("FALCON-1", t.callsign)
    assertEquals("FALCON-1 (AIR-01)", t.displayName)
    assertNull(t.altitudeM)
    assertNull(t.accuracyM)
    assertEquals(36.0, t.speedKph!!, 1e-2)
    assertEquals(90.5, t.headingDeg!!, 1e-2)
    assertEquals("AIR", t.assetDomain)
    assertEquals("RTAF", t.serviceBranch)
  }

  @Test
  fun parseAspisJson_blueForceAndTrackData() {
    val json = """
      {"action":"BLUE_FRC","missionGuid":"c003dba8-a6fb-4b8e-b650-56039012e9aa","missionName":"mission","trackName":"b","trackUpdatedAt":1795759949779,"trackLatitude":13.91395124,"trackLongitude":100.4518947,"trackAltitude":10.25,"trackBearing":211.0,"trackSIDC":"SFGPUCI--------"}
    """.trimIndent()

    val res = TelemetryParser.parsePayload(json.toByteArray(), sourcePort = 43210)
    assertEquals("json", res.format)
    assertEquals(1, res.tracks.size)
    val t = res.tracks[0]
    assertEquals("b", t.serialNumber)
    assertEquals("b", t.callsign)
    assertEquals(13.913951, t.latitude, 1e-6)
    assertEquals(100.451895, t.longitude, 1e-6)
    assertEquals("GROUND", t.assetDomain)
    assertTrue(t.rawType.startsWith("MIMS:BLUE_FRC:"))
    assertTrue(t.recordedAt.endsWith("Z"))
  }

  @Test
  fun parseNmea_rmcAndBadChecksum() {
    val rmc = "\$GPRMC,081836,A,1345.3780,N,10030.1080,E,010.0,090.0,271126,000.0,W*6D"
    val res = TelemetryParser.parsePayload(rmc.toByteArray(), sourceHint = "GPS-1", sourcePort = 14000)
    assertEquals("nmea", res.format)
    assertEquals(1, res.tracks.size)
    assertEquals(13.7563, res.tracks[0].latitude, 1e-4)
    assertEquals(100.5018, res.tracks[0].longitude, 1e-4)
    assertEquals(18.52, res.tracks[0].speedKph!!, 1e-2)

    val bad = "\$GPRMC,081836,A,1345.3780,N,10030.1080,E,010.0,090.0,271126,000.0,W*FF"
    val badRes = TelemetryParser.parsePayload(bad.toByteArray(), sourceHint = "GPS-1", sourcePort = 14000)
    assertEquals("nmea", badRes.format)
    assertEquals(0, badRes.tracks.size)
  }

  @Test
  fun parseLastKnownPositionsXml_manualFigure18Schema() {
    val xml = """
      <LastKnownPositions>
        <BlueForce>
          <name>alpha</name>
          <alias/>
          <guid>12D3KooWaqa7kHKALV6x1BX2cRTZa59xJ5JGvcVzBHK1FNRVbe9o</guid>
          <latitude>25.293653997992987</latitude>
          <longitude>51.51930701086038</longitude>
          <elevation>0.0</elevation>
          <elevation-units>KILOMETERS</elevation-units>
          <altitude>0.125</altitude>
          <altitude-units>KILOMETERS</altitude-units>
          <speed>2.0000000953674317</speed>
          <speed-units>KILOMETERS_PER_HOUR</speed-units>
          <bearing>207.31459045410156</bearing>
          <timestamp>1711963153285</timestamp>
          <date>1 Apr 2024, 12:19:13 GMT+03:00</date>
        </BlueForce>
      </LastKnownPositions>
    """.trimIndent()

    val res = TelemetryParser.parsePayload(xml.toByteArray(), channel = "FILE")
    assertEquals("mims_lkp_xml", res.format)
    assertEquals(1, res.tracks.size)
    val t = res.tracks[0]
    assertEquals("12D3KooWaqa7kHKALV6x1BX2cRTZa59xJ5JGvcVzBHK1FNRVbe9o", t.serialNumber)
    assertEquals("alpha", t.callsign)
    assertEquals(25.293654, t.latitude, 1e-6)
    assertEquals(51.519307, t.longitude, 1e-6)
    assertEquals(125.0, t.altitudeM!!, 1e-2)
    assertEquals(2.0, t.speedKph!!, 1e-2)
    assertEquals(207.31, t.headingDeg!!, 1e-2)
    assertEquals("FILE", t.captureChannel)
  }

  @Test
  fun mgrsConverter_matchesObservedRealMimsCoordinates() {
    val coords = MgrsConverter.toLatLon("47P PR 56891 38664")
    assertNotNull(coords)
    assertEquals(13.913735, coords!!.first, 0.0001)
    assertEquals(100.45214, coords.second, 0.0001)
  }

  @Test
  fun extractTracksFromScreenStrings_readsMgrsAndCallsignAndIgnoresNoise() {
    val lines = listOf(
      "Settings",
      "NO GPS INFO AVAILABLE",
      "Bravo",
      "47P PR 56881 38681",
      "51ft MSL 0.0Km/h 211°H",
      "Radio Alpha: 13.913777, 100.452184",
    )

    val tracks = TelemetryParser.extractTracksFromScreenStrings(lines)
    assertEquals(2, tracks.size)
    assertEquals("Bravo", tracks[0].callsign)
    assertEquals("SCREEN", tracks[0].captureChannel)
    assertEquals(13.913889, tracks[0].latitude, 0.0001)
    assertEquals(100.452048, tracks[0].longitude, 0.0001)
    assertEquals(15.54, tracks[0].altitudeM!!, 0.1)
    assertEquals(211.0, tracks[0].headingDeg!!, 0.1)

    assertEquals("Radio Alpha", tracks[1].callsign)
    assertEquals(13.913777, tracks[1].latitude, 1e-6)
    assertEquals(100.452184, tracks[1].longitude, 1e-6)
  }

  @Test
  fun buildIngestArray_matchesCopv2Schema() {
    val json = """{"action":"BLUE_FRC","trackName":"b","trackLatitude":13.913951,"trackLongitude":100.451895,"trackAltitude":19.4,"trackBearing":211.2,"trackSIDC":"SFGPUCI--------"}"""
    val tracks = TelemetryParser.parsePayload(json.toByteArray(), sourcePort = 43210).tracks
    val arr = Copv2PayloadBuilder.buildIngestArray(tracks, missionId = "M-001")
    assertEquals(1, arr.length())
    val item = arr.getJSONObject(0)
    assertEquals("b", item.getString("deviceId"))
    assertEquals("GPS_WHITE_BOX", item.getString("chanel"))
    assertEquals("BLACKBOX", item.getString("sourceSystem"))
    assertEquals("RTA", item.getString("serviceBranch"))
    assertEquals(19, item.getInt("altitude"))
    assertEquals(211, item.getInt("heading"))
    assertEquals("M-001", item.getString("missionId"))
  }
}
