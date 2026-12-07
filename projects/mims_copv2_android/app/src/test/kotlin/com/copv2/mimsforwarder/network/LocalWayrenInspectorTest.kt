package com.copv2.mimsforwarder.network

import org.junit.Assert.assertTrue
import org.junit.Test

class LocalWayrenInspectorTest {

  @Test
  fun summarizeChannels_handlesEmptyAndNonEmptyArrays() {
    val emptySummary = LocalWayrenInspector.summarizeChannels("[]", 201)
    assertTrue(emptySummary.contains("ว่าง []"))

    val nonEmptySummary = LocalWayrenInspector.summarizeChannels(
      """[{"id":"123","name":"blueforce"}]""",
      200,
    )
    assertTrue(nonEmptySummary.contains("พบ 1 ช่อง"))
    assertTrue(nonEmptySummary.contains("blueforce(123)"))
  }

  @Test
  fun summarizeConfigKeys_extractsModemMulticastAndHub() {
    val payload = """
      [
        {"key":"devices.android_companion.usb_F82BE6600115.__enabled","value":""},
        {"key":"modules.icp_sync.default.groups.mims_voxwave1.__enabled","value":"false"},
        {"key":"modules.icp_sync.default.groups.mims_voxwave1.transport.x.device","value":"None"},
        {"key":"modules.icp_sync.default.groups.mims_mcast1.__enabled","value":"true"}
      ]
    """.trimIndent()
    val summary = LocalWayrenInspector.summarizeConfigKeys(payload)
    assertTrue(summary.contains("W-FDC(voxwave)=false(dev=None)"))
    assertTrue(summary.contains("FO-FDC=true"))
    assertTrue(summary.contains("HUB=F82BE6600115"))
  }

  @Test
  fun parseWayren8084MessageArray_extractsAndSortsNewMessages() {
    val payload = """
      [
        {"data":[10,11,84,114,97,99,107,68,111,109,97,105,110],"metadata":{"receive_num":"12"}},
        {"data":[10,15,66,108,117,101,102,111,114,99,101,68,111,109,97,105,110],"metadata":{"receive_num":"10"}},
        {"data":[1,2,3],"metadata":{"receive_num":"9"}}
      ]
    """.trimIndent()
    val res = LocalWayrenInspector.parseWayren8084MessageArray(
      jsonText = payload,
      channelId = "3883177442805791130",
      afterReceiveNum = 9L,
    )
    assertTrue(res.size == 2)
    assertTrue(res[0].receiveNum == 10L && res[0].domainHint == "BlueforceDomain")
    assertTrue(res[1].receiveNum == 12L && res[1].domainHint == "TrackDomain")
  }
}
