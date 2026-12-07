package com.copv2.mimsforwarder.ui.main

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.copv2.mimsforwarder.data.ForwarderRepository
import com.copv2.mimsforwarder.model.ForwarderConfig
import com.copv2.mimsforwarder.model.OutboundProtocol
import com.copv2.mimsforwarder.model.PayloadMode
import com.copv2.mimsforwarder.network.Copv2HttpClient
import com.copv2.mimsforwarder.network.LocalWayrenInspector
import com.copv2.mimsforwarder.service.ForwarderService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val TacticalBg = Color(0xFF0A0E12)
private val TacticalHeader = Color(0xFF0F161D)
private val TacticalPanel = Color(0xFF121820)
private val TacticalPanelAlt = Color(0xFF17202B)
private val TacticalBorder = Color(0xFF283545)
private val TacticalDivider = Color(0xFF1F2B38)
private val TacticalTextPrimary = Color(0xFFE2E8F0)
private val TacticalTextSecondary = Color(0xFF94A3B8)
private val TacticalOlive = Color(0xFF4D6B43)
private val TacticalGreen = Color(0xFF22C55E)
private val TacticalGreenContainer = Color(0xFF14532D)
private val TacticalAmber = Color(0xFFF59E0B)
private val TacticalRed = Color(0xFFEF4444)
private val TacticalRedContainer = Color(0xFF7F1D1D)
private val TacticalCyan = Color(0xFF38BDF8)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(
  onRequestStartService: () -> Unit,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val snapshot by ForwarderRepository.snapshot.collectAsStateWithLifecycle()
  val savedConfig by ForwarderRepository.config.collectAsStateWithLifecycle()

  var outboundTarget by remember(savedConfig.outboundTarget) { mutableStateOf(savedConfig.outboundTarget) }
  var outboundProtocol by remember(savedConfig.outboundProtocol) { mutableStateOf(savedConfig.outboundProtocol) }
  var payloadMode by remember(savedConfig.payloadMode) { mutableStateOf(savedConfig.payloadMode) }
  var apiKey by remember(savedConfig.apiKey) { mutableStateOf(savedConfig.apiKey) }
  var missionId by remember(savedConfig.missionId) { mutableStateOf(savedConfig.missionId) }
  var deviceLabel by remember(savedConfig.fallbackDeviceId) { mutableStateOf(savedConfig.fallbackDeviceId) }
  var inboundUdpPorts by remember(savedConfig.inboundUdpPorts) { mutableStateOf(savedConfig.inboundUdpPorts) }
  var inboundMulticastGroups by remember(savedConfig.inboundMulticastGroups) { mutableStateOf(savedConfig.inboundMulticastGroups) }
  var inboundHttpPortText by remember(savedConfig.inboundHttpPort) { mutableStateOf(savedConfig.inboundHttpPort.toString()) }
  var enableLocalWayren8084 by remember(savedConfig.enableLocalWayren8084) { mutableStateOf(savedConfig.enableLocalWayren8084) }
  var localWayrenBaseUrl by remember(savedConfig.localWayrenBaseUrl) { mutableStateOf(savedConfig.localWayrenBaseUrl) }
  var wayrenChannelIds by remember(savedConfig.wayrenChannelIds) { mutableStateOf(savedConfig.wayrenChannelIds) }
  var wayrenPollUrl by remember(savedConfig.wayrenPollUrl) { mutableStateOf(savedConfig.wayrenPollUrl) }
  var downlinkPollUrl by remember(savedConfig.downlinkPollUrl) { mutableStateOf(savedConfig.downlinkPollUrl) }
  var localRelayTarget by remember(savedConfig.localRelayTarget) { mutableStateOf(savedConfig.localRelayTarget) }
  var enableLocalRelay by remember(savedConfig.enableLocalRelay) { mutableStateOf(savedConfig.enableLocalRelay) }
  var enableScreenReader by remember(savedConfig.enableScreenReader) { mutableStateOf(savedConfig.enableScreenReader) }
  var enableFileWatcher by remember(savedConfig.enableFileWatcher) { mutableStateOf(savedConfig.enableFileWatcher) }

  var testSending by remember { mutableStateOf(false) }
  var scanning by remember { mutableStateOf(false) }

  LaunchedEffect(Unit) {
    ForwarderRepository.loadConfig(context)
    val ips = withContext(Dispatchers.IO) { Copv2HttpClient.discoverLocalIpv4List() }
    ForwarderRepository.updateLocalIps(ips)
  }

  val buildConfigFromUi = {
    ForwarderConfig(
      outboundTarget = outboundTarget,
      outboundProtocol = outboundProtocol,
      payloadMode = payloadMode,
      apiKey = apiKey,
      missionId = missionId,
      fallbackDeviceId = deviceLabel,
      inboundUdpPorts = inboundUdpPorts,
      inboundMulticastGroups = inboundMulticastGroups,
      inboundHttpPort = inboundHttpPortText.trim().toIntOrNull()?.coerceIn(0, 65535) ?: 0,
      enableLocalWayren8084 = enableLocalWayren8084,
      localWayrenBaseUrl = localWayrenBaseUrl,
      wayrenChannelIds = wayrenChannelIds,
      wayrenPollUrl = wayrenPollUrl,
      downlinkPollUrl = downlinkPollUrl,
      localRelayTarget = localRelayTarget,
      enableLocalRelay = enableLocalRelay,
      enableScreenReader = enableScreenReader,
      enableFileWatcher = enableFileWatcher,
    )
  }

  val saveCurrentConfig = { restartIfActive: Boolean ->
    ForwarderRepository.saveConfig(context, buildConfigFromUi())
    if (restartIfActive) {
      ForwarderService.restartIfRunning(context)
    }
  }

  val fieldColors = OutlinedTextFieldDefaults.colors(
    focusedTextColor = TacticalTextPrimary,
    unfocusedTextColor = TacticalTextPrimary,
    focusedBorderColor = TacticalOlive,
    unfocusedBorderColor = TacticalBorder,
    focusedLabelColor = Color(0xFFA3E635),
    unfocusedLabelColor = TacticalTextSecondary,
    cursorColor = TacticalGreen,
  )

  val chipColors = FilterChipDefaults.filterChipColors(
    containerColor = TacticalPanelAlt,
    labelColor = TacticalTextSecondary,
    selectedContainerColor = TacticalGreenContainer,
    selectedLabelColor = Color.White,
  )

  val primaryIp = snapshot.localIps.firstOrNull()
    ?.substringAfter(':')
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "<PHONE_IP>"

  Scaffold(
    containerColor = TacticalBg,
    topBar = {
      Column {
        TopAppBar(
          title = {
            Column {
              Text(
                "UNIVERSAL TACTICAL RELAY",
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                letterSpacing = 0.8.sp,
                color = TacticalTextPrimary,
              )
              Text(
                "ระบบรับ-ส่งข้อมูลกลางทุกหน่วย | VER 3.0.0",
                fontSize = 11.sp,
                color = TacticalTextSecondary,
              )
            }
          },
          actions = {
            Surface(
              color = if (snapshot.isRunning) Color(0xFF0D2818) else TacticalPanelAlt,
              border = BorderStroke(
                1.dp,
                if (snapshot.isRunning) TacticalGreen else TacticalBorder,
              ),
              shape = RoundedCornerShape(4.dp),
              modifier = Modifier.padding(end = 12.dp),
            ) {
              Text(
                text = if (snapshot.isRunning) "ONLINE" else "STANDBY",
                color = if (snapshot.isRunning) TacticalGreen else TacticalTextSecondary,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                fontSize = 11.sp,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
              )
            }
          },
          colors = TopAppBarDefaults.topAppBarColors(
            containerColor = TacticalHeader,
            titleContentColor = TacticalTextPrimary,
          ),
        )
        HorizontalDivider(thickness = 1.dp, color = TacticalOlive)
      }
    },
  ) { innerPadding ->
    Column(
      modifier = Modifier
        .fillMaxSize()
        .background(TacticalBg)
        .padding(innerPadding)
        .verticalScroll(rememberScrollState())
        .padding(10.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      // 1. Control & Live Metrics
      TacticalCard(title = "สถานะเครือข่ายและการปฏิบัติการ (RELAY CONTROL)") {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            if (snapshot.localIps.isEmpty()) "IP ADDRESS: ไม่พบ IPv4 (ตรวจสอบ Wi-Fi / LAN / 4G-5G)"
            else "IP ADDRESS: ${snapshot.localIps.joinToString("  |  ")}",
            fontFamily = FontFamily.Monospace,
            fontSize = 11.5.sp,
            color = if (snapshot.localIps.isEmpty()) TacticalAmber else TacticalCyan,
            modifier = Modifier.weight(1f).padding(end = 8.dp),
          )
          OutlinedButton(
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalBorder),
            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
            onClick = {
              scope.launch {
                val ips = withContext(Dispatchers.IO) { Copv2HttpClient.discoverLocalIpv4List() }
                ForwarderRepository.updateLocalIps(ips)
                ForwarderRepository.refreshPermissionsStatus(context)
              }
            },
          ) {
            Text("รีเฟรช", fontSize = 11.5.sp, color = TacticalTextPrimary)
          }
        }

        if (snapshot.boundListeners.isNotEmpty()) {
          Text(
            "SOCKETS ACTIVE: ${snapshot.boundListeners.joinToString(", ")}",
            fontFamily = FontFamily.Monospace,
            fontSize = 10.5.sp,
            color = TacticalTextSecondary,
          )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
          Button(
            modifier = Modifier.weight(1f),
            shape = RoundedCornerShape(4.dp),
            colors = ButtonDefaults.buttonColors(
              containerColor = if (snapshot.isRunning) TacticalRedContainer else TacticalGreenContainer,
              contentColor = Color.White,
            ),
            border = BorderStroke(
              1.dp,
              if (snapshot.isRunning) TacticalRed else TacticalGreen,
            ),
            onClick = {
              saveCurrentConfig(false)
              if (snapshot.isRunning) {
                ForwarderService.stop(context)
              } else {
                onRequestStartService()
              }
            },
          ) {
            Text(
              if (snapshot.isRunning) "ยุติการปฏิบัติงาน" else "เริ่มรับ-ส่งข้อมูล",
              fontWeight = FontWeight.Bold,
              fontSize = 13.sp,
            )
          }

          OutlinedButton(
            enabled = !testSending,
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalOlive),
            onClick = {
              saveCurrentConfig(false)
              testSending = true
              val cfgSnapshot = buildConfigFromUi()
              ForwarderRepository.sendTestSignalNow(cfgSnapshot) {
                testSending = false
              }
            },
          ) {
            Text(
              if (testSending) "กำลังส่ง..." else "ส่งสัญญาณทดสอบ",
              fontSize = 12.sp,
              color = TacticalTextPrimary,
            )
          }
        }
      }

      // KPI Metrics Row
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        KpiMiniCard("RX", snapshot.rxPackets.toString(), TacticalCyan, Modifier.weight(1f))
        KpiMiniCard("TX OK", snapshot.httpSuccessCount.toString(), TacticalGreen, Modifier.weight(1f))
        KpiMiniCard("TX ERR", snapshot.httpErrorCount.toString(), TacticalRed, Modifier.weight(1f))
        KpiMiniCard("INBOUND", snapshot.downlinkRxCount.toString(), Color(0xFF60A5FA), Modifier.weight(1f))
        KpiMiniCard("FILE", snapshot.fileTracksTotal.toString(), Color(0xFFC084FC), Modifier.weight(1f))
      }

      // 2. Outbound Channel (Send everything received to any IP:Port / URL)
      TacticalCard(title = "ช่องทางส่งข้อมูลออก (OUTBOUND — ส่งออกทุกอย่างที่รับมา)") {
        Text("โปรโตคอลส่งออก (Transport Protocol)", fontSize = 11.5.sp, color = TacticalTextSecondary)
        Row(
          modifier = Modifier.horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          listOf(
            OutboundProtocol.UDP to "UDP (ดิบ/เร็ว)",
            OutboundProtocol.HTTP to "HTTP POST",
            OutboundProtocol.TCP to "TCP",
            OutboundProtocol.AUTO to "AUTO",
          ).forEach { (proto, label) ->
            FilterChip(
              selected = outboundProtocol == proto,
              shape = RoundedCornerShape(4.dp),
              colors = chipColors,
              onClick = {
                outboundProtocol = proto
                saveCurrentConfig(false)
              },
              label = { Text(label, fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
            )
          }
        }

        Text("รูปแบบข้อมูลส่งออก (Payload Mode)", fontSize = 11.5.sp, color = TacticalTextSecondary)
        Row(
          modifier = Modifier.horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          listOf(
            PayloadMode.RAW to "RAW (ส่งดิบทั้งหมด)",
            PayloadMode.JSON to "JSON (เฉพาะพิกัด)",
            PayloadMode.BOTH to "BOTH (ดิบ + JSON)",
          ).forEach { (mode, label) ->
            FilterChip(
              selected = payloadMode == mode,
              shape = RoundedCornerShape(4.dp),
              colors = chipColors,
              onClick = {
                payloadMode = mode
                saveCurrentConfig(false)
              },
              label = { Text(label, fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
            )
          }
        }

        OutlinedTextField(
          value = outboundTarget,
          onValueChange = { outboundTarget = it },
          label = { Text("ปลายทางส่งออก (IP:Port หรือ URL)") },
          placeholder = { Text("เช่น 58.8.217.249:8003 หรือ https://...", color = TacticalTextSecondary) },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
          OutlinedTextField(
            value = deviceLabel,
            onValueChange = { deviceLabel = it },
            label = { Text("รหัสหน่วย / Node ID") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.weight(1f),
          )
          OutlinedTextField(
            value = missionId,
            onValueChange = { missionId = it },
            label = { Text("รหัสกลุ่ม / Mission ID") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.weight(1f),
          )
        }

        OutlinedTextField(
          value = apiKey,
          onValueChange = { apiKey = it },
          label = { Text("รหัสยืนยันตัวตน x-api-key (ถ้ามี)") },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            "สถานะส่งออกล่าสุด: ${snapshot.lastHttpStatus}",
            fontFamily = FontFamily.Monospace,
            fontSize = 11.sp,
            color = TacticalTextSecondary,
            modifier = Modifier.weight(1f).padding(end = 8.dp),
          )
          OutlinedButton(
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalOlive),
            onClick = { saveCurrentConfig(true) },
          ) {
            Text(
              if (snapshot.isRunning) "บันทึก & รีสตาร์ต" else "บันทึกค่ากำหนด",
              fontSize = 11.5.sp,
              color = TacticalTextPrimary,
            )
          }
        }
      }

      // 3. Inbound & Local Relay Channel
      TacticalCard(title = "ช่องทางรับข้อมูลเข้าและส่งต่อในเครื่อง (INBOUND & DOWNLINK)") {
        OutlinedTextField(
          value = inboundUdpPorts,
          onValueChange = { inboundUdpPorts = it },
          label = { Text("พอร์ต UDP รับข้อมูลเข้า (คั่นด้วย ,)") },
          placeholder = { Text(ForwarderConfig.DEFAULT_UDP_PORTS, color = TacticalTextSecondary) },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        OutlinedTextField(
          value = inboundMulticastGroups,
          onValueChange = { inboundMulticastGroups = it },
          label = { Text("Multicast Groups ที่เข้าร่วมรับ (คั่นด้วย ,)") },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        OutlinedTextField(
          value = inboundHttpPortText,
          onValueChange = { inboundHttpPortText = it.filter { ch -> ch.isDigit() } },
          label = { Text("พอร์ต HTTP รับข้อมูลเข้าจากภายนอก (0 = ปิด)") },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )
        val parsedHttpIn = inboundHttpPortText.toIntOrNull() ?: 0
        if (parsedHttpIn > 0) {
          Text(
            "ช่องทางยิงเข้ามือถือทาง HTTP POST: http://$primaryIp:$parsedHttpIn/ingest",
            fontFamily = FontFamily.Monospace,
            fontSize = 10.5.sp,
            color = TacticalCyan,
          )
        }

        HorizontalDivider(thickness = 1.dp, color = TacticalDivider)

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
              "ดึงข้อมูลดิบอัตโนมัติจาก Local Router API",
              fontSize = 12.5.sp,
              fontWeight = FontWeight.SemiBold,
              color = TacticalTextPrimary,
            )
            Text(
              "ดึงทุกแพ็กเก็ตจากเครื่องนี้โดยไม่ต้องมีกล่องดำ",
              fontSize = 11.sp,
              color = TacticalTextSecondary,
            )
          }
          Switch(
            checked = enableLocalWayren8084,
            colors = SwitchDefaults.colors(
              checkedThumbColor = Color.White,
              checkedTrackColor = TacticalGreenContainer,
              uncheckedThumbColor = TacticalTextSecondary,
              uncheckedTrackColor = TacticalPanelAlt,
            ),
            onCheckedChange = {
              enableLocalWayren8084 = it
              saveCurrentConfig(false)
            },
          )
        }

        if (enableLocalWayren8084) {
          OutlinedTextField(
            value = localWayrenBaseUrl,
            onValueChange = { localWayrenBaseUrl = it },
            label = { Text("Local Router Base URL (เช่น http://127.0.0.1:8084)") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(),
          )
          OutlinedTextField(
            value = wayrenChannelIds,
            onValueChange = { wayrenChannelIds = it },
            label = { Text("Channel IDs เพิ่มเติม (ถ้าว่าง = ค้นหาอัตโนมัติ)") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(),
          )
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
              "ฉีดข้อมูลที่รับเข้า (Downlink) ลงพอร์ตในเครื่อง",
              fontSize = 12.5.sp,
              fontWeight = FontWeight.SemiBold,
              color = TacticalTextPrimary,
            )
            Text(
              "รับคำสั่งจาก HTTP-IN / UDP Reply / URL ดึงกลับ",
              fontSize = 11.sp,
              color = TacticalTextSecondary,
            )
          }
          Switch(
            checked = enableLocalRelay,
            colors = SwitchDefaults.colors(
              checkedThumbColor = Color.White,
              checkedTrackColor = TacticalGreenContainer,
              uncheckedThumbColor = TacticalTextSecondary,
              uncheckedTrackColor = TacticalPanelAlt,
            ),
            onCheckedChange = {
              enableLocalRelay = it
              saveCurrentConfig(false)
            },
          )
        }

        if (enableLocalRelay) {
          OutlinedTextField(
            value = localRelayTarget,
            onValueChange = { localRelayTarget = it },
            label = { Text("ส่งต่อคำสั่งเข้าในเครื่องไปที่ UDP (IP:Port)") },
            placeholder = { Text(ForwarderConfig.DEFAULT_LOCAL_RELAY_TARGET, color = TacticalTextSecondary) },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(),
          )
        }

        OutlinedTextField(
          value = downlinkPollUrl,
          onValueChange = { downlinkPollUrl = it },
          label = { Text("URL ดึงข้อมูล/คำสั่งจากปลายทาง (HTTP GET ไม่บังคับ)") },
          placeholder = { Text("เช่น http://58.8.217.249:8003/commands", color = TacticalTextSecondary) },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        OutlinedTextField(
          value = wayrenPollUrl,
          onValueChange = { wayrenPollUrl = it },
          label = { Text("URL ดึงพิกัด REST ภายนอกเพิ่มเติม (ไม่บังคับ)") },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

        HorizontalDivider(thickness = 1.dp, color = TacticalDivider)

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
              "อ่านแฟ้มข้อมูล MIMS (lastKnownPositions.xml)",
              fontSize = 12.5.sp,
              fontWeight = FontWeight.SemiBold,
              color = TacticalTextPrimary,
            )
            Text(
              if (snapshot.hasStorageAccess) "สถานะสิทธิ์: อนุญาตเข้าถึงแฟ้มข้อมูลแล้ว"
              else "สถานะสิทธิ์: ยังไม่ได้รับอนุญาตเข้าถึงแฟ้มข้อมูล",
              fontSize = 11.sp,
              color = if (snapshot.hasStorageAccess) TacticalGreen else TacticalAmber,
            )
          }
          Switch(
            checked = enableFileWatcher,
            colors = SwitchDefaults.colors(
              checkedThumbColor = Color.White,
              checkedTrackColor = TacticalGreenContainer,
              uncheckedThumbColor = TacticalTextSecondary,
              uncheckedTrackColor = TacticalPanelAlt,
            ),
            onCheckedChange = {
              enableFileWatcher = it
              saveCurrentConfig(false)
            },
          )
        }

        if (!snapshot.hasStorageAccess && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          OutlinedButton(
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalAmber),
            onClick = {
              runCatching {
                val intent = Intent(
                  Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                  Uri.parse("package:${context.packageName}"),
                )
                context.startActivity(intent)
              }.onFailure {
                context.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
              }
            },
          ) {
            Text("กำหนดสิทธิ์เข้าถึงโฟลเดอร์", fontSize = 11.5.sp, color = TacticalAmber)
          }
        }

        if (snapshot.accessibilitySupported) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
              Text(
                "อ่านพิกัดหน้าจอ (Accessibility)",
                fontSize = 12.sp,
                color = TacticalTextPrimary,
              )
              Text(
                if (snapshot.hasAccessibilityAccess) "เปิดใช้งานแล้ว" else "ยังไม่ได้เปิดสิทธิ์",
                fontSize = 11.sp,
                color = if (snapshot.hasAccessibilityAccess) TacticalGreen else TacticalAmber,
              )
            }
            Switch(
              checked = enableScreenReader,
              colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = TacticalGreenContainer,
                uncheckedThumbColor = TacticalTextSecondary,
                uncheckedTrackColor = TacticalPanelAlt,
              ),
              onCheckedChange = {
                enableScreenReader = it
                saveCurrentConfig(false)
              },
            )
          }
        }

        OutlinedButton(
          enabled = !scanning,
          shape = RoundedCornerShape(4.dp),
          border = BorderStroke(1.dp, TacticalBorder),
          modifier = Modifier.fillMaxWidth(),
          onClick = {
            scanning = true
            scope.launch {
              val summary = withContext(Dispatchers.IO) { LocalWayrenInspector.runLocalDiagnostic() }
              ForwarderRepository.setDiagnosticSummary(summary)
              ForwarderRepository.appendLog("INFO", "DIAGNOSTIC REPORT:\n$summary")
              scanning = false
            }
          },
        ) {
          Text(
            if (scanning) "กำลังตรวจสอบพอร์ตและแฟ้มข้อมูล..." else "ตรวจสอบพอร์ตภายในเครื่อง (8084/17070) และแฟ้ม",
            fontSize = 12.sp,
            color = TacticalCyan,
          )
        }

        if (snapshot.diagnosticSummary.isNotEmpty()) {
          Surface(
            color = TacticalPanelAlt,
            border = BorderStroke(1.dp, TacticalBorder),
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(),
          ) {
            Text(
              snapshot.diagnosticSummary,
              fontFamily = FontFamily.Monospace,
              fontSize = 11.sp,
              color = TacticalTextPrimary,
              modifier = Modifier.padding(8.dp),
            )
          }
        }
      }

      // 4. Last Raw Packet + Decoded Tracks
      TacticalCard(title = "ข้อมูลล่าสุดที่รับได้ (${snapshot.activeTracks.size} รายการที่ถอดรหัสแล้ว)") {
        if (snapshot.lastRawPreview.isNotEmpty()) {
          Surface(
            color = TacticalPanelAlt,
            border = BorderStroke(1.dp, TacticalOlive),
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(),
          ) {
            Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
              Text("LAST RAW FRAME:", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color(0xFFA3E635))
              Text(
                snapshot.lastRawPreview,
                fontFamily = FontFamily.Monospace,
                fontSize = 10.5.sp,
                color = TacticalTextPrimary,
              )
            }
          }
        }

        if (snapshot.activeTracks.isEmpty()) {
          Text(
            "ยังไม่มีข้อมูลพิกัด — ระบบจะส่งต่อข้อมูลดิบทั้งหมดให้อัตโนมัติทันทีที่มีแพ็กเก็ตเข้า",
            fontSize = 11.5.sp,
            color = TacticalTextSecondary,
          )
        } else {
          snapshot.activeTracks.forEach { t ->
            Surface(
              color = TacticalPanelAlt,
              border = BorderStroke(1.dp, TacticalBorder),
              shape = RoundedCornerShape(4.dp),
              modifier = Modifier.fillMaxWidth(),
            ) {
              Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                  "[${t.captureChannel}] ${t.callsign}  |  ${t.rawType}",
                  fontWeight = FontWeight.Bold,
                  fontFamily = FontFamily.Monospace,
                  fontSize = 12.sp,
                  color = TacticalTextPrimary,
                )
                Text(
                  "LAT: ${t.latitude}  LON: ${t.longitude}  ALT: ${t.altitudeM ?: "-"}m  |  ${t.recordedAt}",
                  fontFamily = FontFamily.Monospace,
                  fontSize = 10.5.sp,
                  color = TacticalCyan,
                )
              }
            }
          }
        }
      }

      // 5. System Event Log
      Card(
        colors = CardDefaults.cardColors(containerColor = TacticalHeader),
        border = BorderStroke(1.dp, TacticalBorder),
        shape = RoundedCornerShape(4.dp),
        modifier = Modifier.fillMaxWidth(),
      ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Text(
              "บันทึกเหตุการณ์ระบบ (SYSTEM LOG)",
              fontWeight = FontWeight.Bold,
              fontSize = 12.sp,
              letterSpacing = 0.5.sp,
              color = TacticalTextPrimary,
            )
            OutlinedButton(
              shape = RoundedCornerShape(4.dp),
              border = BorderStroke(1.dp, TacticalBorder),
              contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
              onClick = { ForwarderRepository.clearStats() },
            ) {
              Text("ล้างบันทึก", color = TacticalTextSecondary, fontSize = 11.sp)
            }
          }
          HorizontalDivider(thickness = 1.dp, color = TacticalDivider)
          if (snapshot.logs.isEmpty()) {
            Text("ยังไม่มีรายการบันทึก", color = TacticalTextSecondary, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
          } else {
            snapshot.logs.take(30).forEach { log ->
              val color = when (log.level) {
                "OK" -> TacticalGreen
                "RX" -> TacticalCyan
                "ERR" -> TacticalRed
                "WARN" -> TacticalAmber
                else -> TacticalTextSecondary
              }
              Text(
                "[${log.timeText}][${log.level}] ${log.message}",
                fontFamily = FontFamily.Monospace,
                fontSize = 10.5.sp,
                lineHeight = 14.sp,
                color = color,
              )
            }
          }
        }
      }

      Spacer(modifier = Modifier.height(10.dp))
    }
  }
}

@Composable
private fun TacticalCard(
  title: String,
  content: @Composable () -> Unit,
) {
  Card(
    colors = CardDefaults.cardColors(containerColor = TacticalPanel),
    border = BorderStroke(1.dp, TacticalBorder),
    shape = RoundedCornerShape(4.dp),
    modifier = Modifier.fillMaxWidth(),
  ) {
    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(
        text = title,
        fontWeight = FontWeight.Bold,
        fontSize = 12.sp,
        letterSpacing = 0.5.sp,
        color = Color(0xFFCBD5E1),
      )
      HorizontalDivider(thickness = 1.dp, color = TacticalDivider)
      content()
    }
  }
}

@Composable
private fun KpiMiniCard(label: String, value: String, valueColor: Color, modifier: Modifier = Modifier) {
  Card(
    colors = CardDefaults.cardColors(containerColor = TacticalPanel),
    border = BorderStroke(1.dp, TacticalBorder),
    shape = RoundedCornerShape(4.dp),
    modifier = modifier,
  ) {
    Column(
      modifier = Modifier.padding(vertical = 8.dp, horizontal = 3.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Text(
        label,
        fontSize = 9.sp,
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.SemiBold,
        color = TacticalTextSecondary,
        maxLines = 1,
      )
      Box(contentAlignment = Alignment.Center) {
        Text(
          value,
          fontSize = 15.sp,
          fontFamily = FontFamily.Monospace,
          fontWeight = FontWeight.Bold,
          color = valueColor,
        )
      }
    }
  }
}
