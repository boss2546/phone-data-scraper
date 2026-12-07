package com.copv2.mimsforwarder.network

import com.copv2.mimsforwarder.model.OutboundProtocol
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

class Copv2HttpClientTest {

  @Test
  fun parseHostPort_supportsBareAndSchemeTargets() {
    assertEquals("58.8.217.249" to 8003, Copv2HttpClient.parseHostPort("58.8.217.249:8003"))
    assertEquals("58.8.217.249" to 8003, Copv2HttpClient.parseHostPort("udp://58.8.217.249:8003"))
    assertEquals("58.8.217.249" to 8003, Copv2HttpClient.parseHostPort("tcp://58.8.217.249:8003"))
    assertEquals("58.8.217.249" to 8003, Copv2HttpClient.parseHostPort("http://58.8.217.249:8003/api/blackbox/ingest"))
    assertEquals("api.example.com" to 443, Copv2HttpClient.parseHostPort("https://api.example.com/ingest"))
  }

  @Test
  fun resolveEffectiveProtocol_respectsSchemeAndConfiguredMode() {
    assertEquals(OutboundProtocol.HTTP, Copv2HttpClient.resolveEffectiveProtocol("http://58.8.217.249:8003", OutboundProtocol.UDP))
    assertEquals(OutboundProtocol.TCP, Copv2HttpClient.resolveEffectiveProtocol("tcp://58.8.217.249:8003", OutboundProtocol.HTTP))
    assertEquals(OutboundProtocol.UDP, Copv2HttpClient.resolveEffectiveProtocol("58.8.217.249:8003", OutboundProtocol.UDP))
    assertEquals(OutboundProtocol.HTTP, Copv2HttpClient.resolveEffectiveProtocol("58.8.217.249:8003", OutboundProtocol.HTTP))
    assertEquals("http://58.8.217.249:8003", Copv2HttpClient.normalizeHttpUrl("58.8.217.249:8003"))
  }

  @Test
  fun sendUdpBytes_deliversRawBytesAndCanReceiveReply() {
    val receiver = DatagramSocket(0, InetAddress.getByName("127.0.0.1")).apply { soTimeout = 2000 }
    val sender = DatagramSocket(0, InetAddress.getByName("127.0.0.1")).apply { soTimeout = 2000 }
    try {
      val sample = byteArrayOf(0x0A, 0x04, 0x54, 0x45, 0x53, 0x54, 0x12, 0x00)
      val out = Copv2HttpClient.sendUdpBytes(sender, "127.0.0.1", receiver.localPort, sample)
      assertTrue(out.ok)

      val buf = ByteArray(1024)
      val rxPkt = DatagramPacket(buf, buf.size)
      receiver.receive(rxPkt)
      val received = rxPkt.data.copyOfRange(0, rxPkt.length)
      assertArrayEquals(sample, received)

      // Reply back from receiver to sender on the same NAT/ephemeral port
      val replyBytes = "ACK-CMD".toByteArray(Charsets.UTF_8)
      receiver.send(DatagramPacket(replyBytes, replyBytes.size, rxPkt.address, rxPkt.port))
      val replyBuf = ByteArray(1024)
      val replyPkt = DatagramPacket(replyBuf, replyBuf.size)
      sender.receive(replyPkt)
      val gotReply = replyPkt.data.copyOfRange(0, replyPkt.length)
      assertNotNull(gotReply)
      assertArrayEquals(replyBytes, gotReply)
    } finally {
      receiver.close()
      sender.close()
    }
  }
}
