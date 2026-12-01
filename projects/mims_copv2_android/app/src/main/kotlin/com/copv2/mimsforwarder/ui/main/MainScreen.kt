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
import com.copv2.mimsforwarder.model.ParsedTrack
import com.copv2.mimsforwarder.network.Copv2HttpClient
import com.copv2.mimsforwarder.network.LocalWayrenInspector
import com.copv2.mimsforwarder.parser.Copv2PayloadBuilder
import com.copv2.mimsforwarder.parser.TelemetryParser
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

  var ingestUrl by remember(savedConfig.ingestUrl) { mutableStateOf(savedConfig.ingestUrl) }
  var apiKey by remember(savedConfig.apiKey) { mutableStateOf(savedConfig.apiKey) }
  var missionId by remember(savedConfig.missionId) { mutableStateOf(savedConfig.missionId) }
  var deviceLabel by remember(savedConfig.fallbackDeviceId) { mutableStateOf(savedConfig.fallbackDeviceId) }
  var wayrenPollUrl by remember(savedConfig.wayrenPollUrl) { mutableStateOf(savedConfig.wayrenPollUrl) }
  var enableScreenReader by remember(savedConfig.enableScreenReader) { mutableStateOf(savedConfig.enableScreenReader) }
  var enableFileWatcher by remember(savedConfig.enableFileWatcher) { mutableStateOf(savedConfig.enableFileWatcher) }
  var testSending by remember { mutableStateOf(false) }
  var scanning by remember { mutableStateOf(false) }

  LaunchedEffect(Unit) {
    ForwarderRepository.loadConfig(context)
    val ips = withContext(Dispatchers.IO) { Copv2HttpClient.discoverLocalIpv4List() }
    ForwarderRepository.updateLocalIps(ips)
  }

  val saveCurrentConfig = {
    ForwarderRepository.saveConfig(
      context,
      ForwarderConfig(
        ingestUrl = ingestUrl,
        apiKey = apiKey,
        missionId = missionId,
        fallbackDeviceId = deviceLabel,
        wayrenPollUrl = wayrenPollUrl,
        enableScreenReader = enableScreenReader,
        enableFileWatcher = enableFileWatcher,
      ),
    )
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

  Scaffold(
    containerColor = TacticalBg,
    topBar = {
      Column {
        TopAppBar(
          title = {
            Column {
              Text(
                "MIMS-COPv2 TACTICAL RELAY",
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                letterSpacing = 0.8.sp,
                color = TacticalTextPrimary,
              )
              Text(
                "ระบบเชื่อมโยงข้อมูลพิกัดยุทธวิธี  |  VER 2.0.3",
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
      // 1. Network Status & Command Control Card
      TacticalCard(title = "สถานะเครือข่ายและการปฏิบัติการ (RELAY CONTROL)") {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            if (snapshot.localIps.isEmpty()) "IP ADDRESS: ไม่พบสัญญาณ IPv4 (ตรวจสอบ Wi-Fi / LAN / 5G)"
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
              saveCurrentConfig()
              if (snapshot.isRunning) {
                ForwarderService.stop(context)
              } else {
                onRequestStartService()
              }
            },
          ) {
            Text(
              if (snapshot.isRunning) "ยุติการปฏิบัติงาน" else "เริ่มการเชื่อมโยงและส่งข้อมูล",
              fontWeight = FontWeight.Bold,
              fontSize = 13.sp,
            )
          }

          OutlinedButton(
            enabled = !testSending,
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalOlive),
            onClick = {
              saveCurrentConfig()
              testSending = true
              scope.launch {
                val outcome = withContext(Dispatchers.IO) {
                  val sampleTrack = ParsedTrack(
                    serialNumber = "${deviceLabel.ifBlank { "SM-G766B" }}-TEST",
                    callsign = "${deviceLabel.ifBlank { "SM-G766B" }}-TEST",
                    displayName = "MIMS Tactical Relay v2.0 Test",
                    latitude = 13.91395,
                    longitude = 100.45189,
                    altitudeM = 12.0,
                    speedKph = 0.0,
                    headingDeg = 0.0,
                    recordedAt = TelemetryParser.utcNowIso(),
                    rawType = "ANDROID_V2_TEST",
                    remarks = "Tactical relay connectivity verification v2.0",
                  )
                  val payload = Copv2PayloadBuilder.buildIngestArray(listOf(sampleTrack), missionId).toString()
                  Copv2HttpClient.postJsonArray(ingestUrl, payload, apiKey)
                }
                ForwarderRepository.recordHttpResult(outcome.ok, outcome.summary)
                ForwarderRepository.appendLog(
                  if (outcome.ok) "OK" else "ERR",
                  "TEST SIGNAL -> $ingestUrl : ${outcome.summary}",
                )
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

      // 2. KPI Metrics Row
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        KpiMiniCard("UDP RX", snapshot.rxPackets.toString(), TacticalCyan, Modifier.weight(1f))
        KpiMiniCard("FILE", snapshot.fileTracksTotal.toString(), Color(0xFFC084FC), Modifier.weight(1f))
        KpiMiniCard("SCREEN", snapshot.screenTracksTotal.toString(), Color(0xFF60A5FA), Modifier.weight(1f))
        KpiMiniCard("TX OK", snapshot.httpSuccessCount.toString(), TacticalGreen, Modifier.weight(1f))
        KpiMiniCard("TX ERR", snapshot.httpErrorCount.toString(), TacticalRed, Modifier.weight(1f))
      }

      // 3. Radio & MIMS Peer Extraction Channels Card
      TacticalCard(title = "ช่องทางรับข้อมูลยุทธวิธี (TACTICAL ACQUISITION)") {
        // File Watcher row
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
              "อ่านแฟ้มข้อมูล MIMS Ranger (lastKnownPositions.xml)",
              fontSize = 12.5.sp,
              fontWeight = FontWeight.SemiBold,
              color = TacticalTextPrimary,
            )
            Text(
              if (snapshot.hasStorageAccess) "สถานะสิทธิ์: อนุญาตเข้าถึงแฟ้มข้อมูลแล้ว"
              else "สถานะสิทธิ์: ยังไม่ได้รับอนุญาตเข้าถึงโฟลเดอร์ MIMS Ranger",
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
              saveCurrentConfig()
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
            Text(
              "กำหนดสิทธิ์เข้าถึงโฟลเดอร์ MIMS Ranger",
              fontSize = 11.5.sp,
              color = TacticalAmber,
            )
          }
        }

        HorizontalDivider(thickness = 1.dp, color = TacticalDivider)

        // Screen Accessibility Reader row
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
              "อ่านพิกัดจากหน้าจอ MIMS อัตโนมัติ (MGRS / Lat-Lon)",
              fontSize = 12.5.sp,
              fontWeight = FontWeight.SemiBold,
              color = TacticalTextPrimary,
            )
            Text(
              when {
                !snapshot.accessibilitySupported ->
                  "สถานะโมดูล: ปิดใช้งานในรุ่น Standard (รองรับ Play Protect อัตโนมัติ)"
                snapshot.hasAccessibilityAccess ->
                  "สถานะสิทธิ์: เปิดใช้งาน MIMS Screen Position Reader แล้ว"
                else ->
                  "สถานะสิทธิ์: กรุณาเปิดสิทธิ์ Accessibility เพื่ออ่านหน้าจอ"
              },
              fontSize = 11.sp,
              color = when {
                !snapshot.accessibilitySupported -> TacticalTextSecondary
                snapshot.hasAccessibilityAccess -> TacticalGreen
                else -> TacticalAmber
              },
            )
          }
          if (snapshot.accessibilitySupported) {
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
                saveCurrentConfig()
              },
            )
          }
        }

        if (snapshot.accessibilitySupported) {
          OutlinedButton(
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(
              1.dp,
              if (snapshot.hasAccessibilityAccess) TacticalBorder else TacticalAmber,
            ),
            onClick = {
              context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            },
          ) {
            Text(
              if (snapshot.hasAccessibilityAccess) "ตั้งค่าสิทธิ์ Accessibility (เปิดใช้งานแล้ว)"
              else "เปิดสิทธิ์ Accessibility เพื่ออ่านหน้าจอ MIMS",
              fontSize = 11.5.sp,
              color = if (snapshot.hasAccessibilityAccess) TacticalTextPrimary else TacticalAmber,
            )
          }
        }

        HorizontalDivider(thickness = 1.dp, color = TacticalDivider)

        // Local 8084 / Wayren REST Poller + Diagnostic Scanner
        OutlinedTextField(
          value = wayrenPollUrl,
          onValueChange = { wayrenPollUrl = it },
          label = { Text("Wayren Local API Endpoint (HTTP JSON Port 8084)") },
          placeholder = { Text("http://127.0.0.1:8084/api/v1/channel", color = TacticalTextSecondary) },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )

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
            if (scanning) "กำลังตรวจสอบ Wayren API..." else "ตรวจสอบ Wayren API (8084/17070) และแฟ้ม MIMS",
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

      // 4. Target Server Config Card
      TacticalCard(title = "กำหนดค่าระบบปลายทาง (TARGET UPLINK CONFIG)") {
        val chipColors = FilterChipDefaults.filterChipColors(
          containerColor = TacticalPanelAlt,
          labelColor = TacticalTextSecondary,
          selectedContainerColor = TacticalGreenContainer,
          selectedLabelColor = Color.White,
        )
        Row(
          modifier = Modifier.horizontalScroll(rememberScrollState()),
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          FilterChip(
            selected = ingestUrl == ForwarderConfig.DEFAULT_INGEST_URL,
            shape = RoundedCornerShape(4.dp),
            colors = chipColors,
            onClick = {
              ingestUrl = ForwarderConfig.DEFAULT_INGEST_URL
              saveCurrentConfig()
            },
            label = { Text("MAC LAN (99.1)", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
          )
          FilterChip(
            selected = ingestUrl == ForwarderConfig.USB_ADB_URL,
            shape = RoundedCornerShape(4.dp),
            colors = chipColors,
            onClick = {
              ingestUrl = ForwarderConfig.USB_ADB_URL
              saveCurrentConfig()
            },
            label = { Text("USB ADB (127.0.0.1)", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
          )
          FilterChip(
            selected = ingestUrl == ForwarderConfig.MAC_WIFI_URL,
            shape = RoundedCornerShape(4.dp),
            colors = chipColors,
            onClick = {
              ingestUrl = ForwarderConfig.MAC_WIFI_URL
              saveCurrentConfig()
            },
            label = { Text("MAC WI-FI (1.157)", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
          )
          FilterChip(
            selected = ingestUrl == ForwarderConfig.MAC_HOTSPOT_URL,
            shape = RoundedCornerShape(4.dp),
            colors = chipColors,
            onClick = {
              ingestUrl = ForwarderConfig.MAC_HOTSPOT_URL
              saveCurrentConfig()
            },
            label = { Text("MAC WI-FI (168.74)", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
          )
          FilterChip(
            selected = ingestUrl == ForwarderConfig.COPV2_LOCAL_URL,
            shape = RoundedCornerShape(4.dp),
            colors = chipColors,
            onClick = {
              ingestUrl = ForwarderConfig.COPV2_LOCAL_URL
              saveCurrentConfig()
            },
            label = { Text("COPv2 CORE (:8096)", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
          )
        }

        OutlinedTextField(
          value = ingestUrl,
          onValueChange = { ingestUrl = it },
          label = { Text("URL ปลายทาง (Ingest Endpoint)") },
          singleLine = true,
          colors = fieldColors,
          shape = RoundedCornerShape(4.dp),
          modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
          OutlinedTextField(
            value = deviceLabel,
            onValueChange = { deviceLabel = it },
            label = { Text("รหัสหน่วย / Device ID") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.weight(1f),
          )
          OutlinedTextField(
            value = missionId,
            onValueChange = { missionId = it },
            label = { Text("รหัสภารกิจ (Mission ID)") },
            singleLine = true,
            colors = fieldColors,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.weight(1f),
          )
        }
        OutlinedTextField(
          value = apiKey,
          onValueChange = { apiKey = it },
          label = { Text("รหัสยืนยันตัวตน (x-api-key)") },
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
            "สถานะ HTTP ล่าสุด: ${snapshot.lastHttpStatus}",
            fontFamily = FontFamily.Monospace,
            fontSize = 11.sp,
            color = TacticalTextSecondary,
            modifier = Modifier.weight(1f).padding(end = 8.dp),
          )
          OutlinedButton(
            shape = RoundedCornerShape(4.dp),
            border = BorderStroke(1.dp, TacticalOlive),
            onClick = { saveCurrentConfig() },
          ) {
            Text("บันทึกค่ากำหนด", fontSize = 11.5.sp, color = TacticalTextPrimary)
          }
        }
      }

      // 5. Active Tracks Card
      TacticalCard(title = "บัญชีหน่วยและพิกัดที่ตรวจจับได้ (${snapshot.activeTracks.size} รายการ)") {
        if (snapshot.activeTracks.isEmpty()) {
          Text(
            "ยังไม่มีข้อมูลพิกัดหน่วย — กรุณาเปิดระบบ MIMS Ranger แล้วกดปุ่มเริ่มการเชื่อมโยงด้านบน",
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

      // 6. System Event Log Card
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
            snapshot.logs.take(25).forEach { log ->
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
