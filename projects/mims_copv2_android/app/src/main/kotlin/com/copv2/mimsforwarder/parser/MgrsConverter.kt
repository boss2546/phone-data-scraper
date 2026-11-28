package com.copv2.mimsforwarder.parser

import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

object MgrsConverter {

  private const val COL_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"
  private const val ROW_LETTERS = "ABCDEFGHJKLMNPQRSTUV"
  private const val BAND_LETTERS = "CDEFGHJKLMNPQRSTUVWX"

  private const val WGS84_A = 6378137.0
  private const val WGS84_F = 1.0 / 298.257223563
  private const val K0 = 0.9996

  /**
   * Convert an MGRS coordinate string (e.g. "47P PR 56891 38664") into WGS-84 (lat, lon).
   * Returns null if invalid or outside WGS-84 UTM bounds (-80..84 deg).
   */
  fun toLatLon(mgrsRaw: String): Pair<Double, Double>? {
    val clean = mgrsRaw.uppercase().replace(Regex("\\s+"), "")
    var i = 0
    while (i < clean.length && clean[i].isDigit()) i++
    if (i == 0 || i + 3 > clean.length) return null

    val zone = clean.substring(0, i).toIntOrNull() ?: return null
    if (zone !in 1..60) return null

    val band = clean[i]
    val bandIdx = BAND_LETTERS.indexOf(band)
    if (bandIdx < 0) return null

    val e100k = clean[i + 1]
    val n100k = clean[i + 2]
    val eIdx = COL_LETTERS.indexOf(e100k)
    val nIdx = ROW_LETTERS.indexOf(n100k)
    if (eIdx < 0 || nIdx < 0) return null

    val digits = clean.substring(i + 3)
    if (digits.length % 2 != 0 || digits.length > 10 || !digits.all { it.isDigit() }) return null

    val half = digits.length / 2
    val scale = 10.0.pow(5 - half)
    val eRem = if (half > 0) digits.substring(0, half).toDouble() * scale else 0.0
    val nRem = if (half > 0) digits.substring(half).toDouble() * scale else 0.0

    val setIdx = (zone - 1) % 3
    val colPos = eIdx - setIdx * 8
    if (colPos !in 0..7) return null
    val easting = (colPos + 1) * 100_000.0 + eRem

    val rowOrigin = if (zone % 2 == 1) 0 else 5
    val rowPos = ((nIdx - rowOrigin) % 20 + 20) % 20

    val bandLatSouth = -80.0 + bandIdx * 8.0
    val minNorthing = approxMinNorthing(bandLatSouth)
    var northing = rowPos * 100_000.0 + nRem
    var guard = 0
    while (northing < minNorthing - 50_000.0 && guard < 10) {
      northing += 2_000_000.0
      guard++
    }

    val southHemisphere = band < 'N'
    val y = if (southHemisphere) northing - 10_000_000.0 else northing
    val x = easting - 500_000.0

    val e2 = WGS84_F * (2.0 - WGS84_F)
    val e4 = e2 * e2
    val e6 = e4 * e2
    val m = y / K0
    val mu = m / (WGS84_A * (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0))
    val sqrt1MinusE2 = sqrt(1.0 - e2)
    val e1 = (1.0 - sqrt1MinusE2) / (1.0 + sqrt1MinusE2)
    val phi1 = (mu
      + (3.0 * e1 / 2.0 - 27.0 * e1.pow(3) / 32.0) * sin(2.0 * mu)
      + (21.0 * e1.pow(2) / 16.0 - 55.0 * e1.pow(4) / 32.0) * sin(4.0 * mu)
      + (151.0 * e1.pow(3) / 96.0) * sin(6.0 * mu)
      + (1097.0 * e1.pow(4) / 512.0) * sin(8.0 * mu))

    val ep2 = e2 / (1.0 - e2)
    val sinPhi1 = sin(phi1)
    val cosPhi1 = cos(phi1)
    val tanPhi1 = tan(phi1)
    val n1 = WGS84_A / sqrt(1.0 - e2 * sinPhi1 * sinPhi1)
    val t1 = tanPhi1 * tanPhi1
    val c1 = ep2 * cosPhi1 * cosPhi1
    val r1 = WGS84_A * (1.0 - e2) / (1.0 - e2 * sinPhi1 * sinPhi1).pow(1.5)
    val d = x / (n1 * K0)

    val latRad = phi1 - (n1 * tanPhi1 / r1) * (
      d * d / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * ep2) * d.pow(4) / 24.0
        + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * ep2 - 3.0 * c1 * c1) * d.pow(6) / 720.0
      )
    val lon0 = Math.toRadians((zone - 1) * 6.0 - 180.0 + 3.0)
    val lonRad = lon0 + (
      d - (1.0 + 2.0 * t1 + c1) * d.pow(3) / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * ep2 + 24.0 * t1 * t1) * d.pow(5) / 120.0
      ) / cosPhi1

    val latDeg = TelemetryParser.roundTo(Math.toDegrees(latRad), 6)
    val lonDeg = TelemetryParser.roundTo(Math.toDegrees(lonRad), 6)
    if (latDeg !in -80.0..84.0 || lonDeg !in -180.0..180.0) return null
    return Pair(latDeg, lonDeg)
  }

  private fun approxMinNorthing(bandLatSouth: Double): Double {
    val e2 = WGS84_F * (2.0 - WGS84_F)
    val e4 = e2 * e2
    val e6 = e4 * e2
    val phi = Math.toRadians(bandLatSouth)
    val m = WGS84_A * (
      (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * phi
        - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * sin(2.0 * phi)
        + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * sin(4.0 * phi)
        - (35.0 * e6 / 3072.0) * sin(6.0 * phi)
      )
    val northing = K0 * m
    return if (bandLatSouth < 0.0) northing + 10_000_000.0 else northing
  }
}
