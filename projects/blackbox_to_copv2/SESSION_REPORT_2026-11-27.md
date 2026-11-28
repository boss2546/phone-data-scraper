# 📋 รายงานสรุปผลการทดสอบและติดตั้งระบบ `blackbox_to_copv2` & `mims_copv2_android` (ฉบับสมบูรณ์สิ้นสุดวันที่ 2)

**วันที่บันทึก:** 27 พฤศจิกายน 2026 (อัปเดตสรุปจบวันเวลา `18:45 น.` — ต่อจากรายงานวันแรก [`SESSION_REPORT.md`](./SESSION_REPORT.md) ของวันที่ 26 พ.ย. 2026)  
**Branch:** `feature/blackbox-to-copv2`  
**โฟลเดอร์โปรเจกต์:** `projects/blackbox_to_copv2/` และ `projects/mims_copv2_android/`

---

## 🎯 1. ภาพรวมความก้าวหน้าหลักตลอดวันที่ 2 (27 พ.ย. 2026: เช้า – 18:45 น.)

วันนี้ทีมสามารถปิดจ๊อบสำคัญครบทั้งฝั่ง **ฮาร์ดแวร์สาย LAN ORICO**, **ซอฟต์แวร์ Android Forwarder เฉพาะทาง (`v2.0.2`)**, และ **การวิเคราะห์สถาปัตยกรรมภายใน `Wayren / MIMS` + เอกสารวิทยุทหารครบชุด** ดังนี้:

| ด้าน | สรุปผลยืนยันจริง (`27 พ.ย. 2026`) | สถานะ |
|---|---|---|
| **1. ส่งพิกัดผ่าน "สาย LAN ล้วน" (ปิด Wi-Fi)** | ต่อ `SM-G766B` → `ORICO PW11-10P` (`1 GigE`) → สาย LAN → MacBook (`en10: 192.168.99.1`) ปิด Wi-Fi สนิท รับ **CoT XML (`43211`)** และ **ASPIS JSON (`43210`)** ได้จริง (`ping 192.168.99.2` 0% loss, `1.4–1.8 ms`) | **PASS (ยืนยันจริง)** |
| **2. สร้างแอป Android `MIMS-COPv2 Tactical Relay v2.0.2`** | พัฒนาตั้งแต่ `v1.0.0` จนถึง `v2.0.2-Standard` (UI มืดทางการทหาร ไร้ Emoji, ผ่าน Play Protect Android 16) อ่าน **`lastKnownPositions.xml`** + ดัก **UDP `43210/43211/14000/6969`** ยิง HTTP ผ่าน Wi-Fi (`192.168.1.118 → 192.168.1.157:8097`) เข้า Mac สำเร็จ (`Test01: 13.913863, 100.452102`, `200 OK`; ยอดรับบน Mac สะสม **`1,500 / 1,500` แพ็กเก็ต**) | **PASS (ยืนยันจริงบนเครื่อง `SM-G766B`)** |
| **3. เจาะลึก Wayren ภายใน `MIMS Ranger` (`17070` / `8083` / `8084`)** | ตรวจพบ `Wayren Singularity SDK` (`• Licensed`) ใน `⋮ > Plugin Wayren Network`; ส่องผ่าน USB ADB พบพอร์ตจริงในโปรเซส `com.scytalys.mimsranger.mil` (`uid=10338`): `17070` (Settings REST/WS), `8083` (`gRPC: ok` ช่องสื่อสารหลักกับ MIMS), `8084` (`REST: initializing`, HTTP 404 ทุก path) | **PASS (ค้นพบสถาปัตยกรรมจริง)** |
| **4. วิเคราะห์เอกสารวิทยุทหาร & กำหนดสเปกภาคสนาม** | อ่านครบ 5 เอกสาร (`Datasheet-HUB-v3_3`, `Blackbox Contract 11/2568`, `THEON`, `MIMS OPMAN V2` 172 หน้า, สไลด์ `ATAK_MIMS_COPv2`) + ยืนยันชนิดวิทยุหน้างานเป็น **วิทยุอนาล็อก / ICOM ช่อง `AD1/AD2` 12 เข็ม (`VoxWave`)** และเลือกแนวทางรับจาก **ประตูข้อมูล MIMS/Wayren โดยตรง (ไม่ใช้วิธีอ่านหน้าจอ)** | **PASS (ระบุแนวทางชัด 100%)** |
| **5. ต่อกล่องดำ + LAN ORICO พร้อมกันบนมือถือ** | เสียบช่อง `PD 100W` ของ ORICO ร่วมกับสาย LAN ยังขึ้น `--` ใน `Hubs` → ต้องใช้ **หัวแปลง `USB-A ↔ USB-C`** เสียบช่องสีฟ้า `USB-A 3.0` แทน | **PARTIAL (ทราบวิธีแก้ชัดเจน)** |
| **6. รับส่งวิทยุ `ICOM` จริง 2 ชุด & เชื่อม `COPv2` (`:8096`)** | ยังไม่มีสาย 12 เข็ม `AD1/AD2` + เอกสาร SDK/ICD จากคู่สัญญา (`168 ลักกี้ เทรด`); พอร์ต `:8096` ยังปิด (`forward_config: disabled`) | **NOT TESTED / PENDING** |

---

## 🔍 2. หลักฐานและตัวเลขที่ตรวจวัดจริงตลอดวัน (Fact-Only Log)

### ก. ช่วงเช้า (`10:37 – 11:30`): ตรวจสอบพอร์ต LAN กล่องดำ (`ETH`), คู่มือ & Datasheet v3.3
1. **วิเคราะห์ `tcpdump` & พอร์ต LAN กล่องดำ (`en6: 192.168.99.1`):** พบเฉพาะแพ็กเก็ตฝั่ง MacBook `64` บรรทัด (`Ipkts = 0` จากกล่องดำ เพราะยังไม่ได้เปิด `FO-FDC MC` เลือก `HUB Ethernet Port`)
2. **ตรวจวัด USB-PD บน `Wayren Hub [rev3.3 0.1.10]` (`F82BE6600123`) เวลา `11:08–11:13`:** แบตเตอรี่ `36% → 32%` (`1621 → 1483 mAh`, `17636 → 17418 mV`, `Input mV: 20160`)
3. **`Datasheet-HUB-v3_3.pdf` (`NSN 7025-38-001-5855`):**
   * `Ethernet` (`Lumberg 0306 4`): 4 เข็ม (`RX±/TX±`) → ลิงก์ `100baseTX <full-duplex>`
   * `USB` (`Lumberg 0306 6`): 6 เข็ม (`CC1, VBUS, D-, GND, D+, CC2`) → USB 2.0 + PD
   * `AD1 / AD2` (`Lumberg 0306 12`): 12 เข็มครบ Analog Audio (`AFI`/`AFO`), `PTT1`/`PTT2`, `RS-232 UART` พร้อมผังต่อ `Wildtalk QX`, `ICOM F101`, `BAOFENG UV5RA`

### ข. ช่วงเที่ยง–บ่าย (`12:00 – 14:03`): สาย LAN ORICO & ค้นพบ `Plugin Wayren Network`
1. **ตั้ง Static IP ตรง `SM-G766B (192.168.99.2)` ↔ `ORICO PW11-10P` ↔ `MacBook (192.168.99.1)` สำเร็จ:**
   * ทริกแก้ปุ่ม Save เทาบน Samsung: ปิดสวิตช์ Ethernet (หรือถอดสาย LAN ออกชั่วคราว) ก่อนกด `Save`
   * ปิด Wi-Fi สนิทบนมือถือ: `ping 192.168.99.2` ได้ `0.0% loss (1.403–1.793 ms)`, จับทั้ง **CoT XML (`43211`, `bo`, `b`)** และ **ASPIS JSON (`43210`, `BLUE_FRC`)** เข้า MacBook สำเร็จจริง
   * มือถือ `SM-G766B` ไม่รองรับ DisplayPort Alt Mode ออก `HDMI/VGA` ของ ORICO
2. **พี่อั๋น (`Aun____`) ยืนยันผ่าน LINE (`#40–#41`):** ไม่มีแอป `Wayren Companion` แยก — พบ `Wayren Singularity SDK` (`• Licensed`) ฝังอยู่ใน `MIMS Ranger > ⋮ > Plugin Wayren Network` (`#47–#53`)

### ค. ช่วงบ่าย–เย็น (`14:30 – 18:45`): พัฒนา Android Relay `v2.0.2`, ADB Port Probe & เอกสารวิทยุทหาร
1. **พัฒนาและประกอบแอป [`projects/mims_copv2_android/`](../mims_copv2_android/):**
   * ติดตั้ง Android CLI, OpenJDK 17, SDK `36`, Build-Tools `36.0.0`, ADB `1.0.41 (37.0.3)` และแก้ปัญหา macOS Thai Buddhist year `2569` ใน `apkzlib` ด้วย `-Duser.language=en -Duser.country=US`
   * ออกแบบและทดสอบตั้งแต่ `v1.0.0` (รับ `UDP:43211` ส่งเข้า Mac 138/138 แพ็กเก็ต) → `v2.0.0` → `v2.0.1` (พบและแก้ `exported="true"` + ตัวแปลง MGRS WGS-84 + แก้บั๊กหน่วยความเร็ว `KILOMETERS_PER_HOUR` ใน `lastKnownPositions.xml`) → **`v2.0.2`** UI โทนมืดทางการทหาร (ไร้ Emoji 100%) พร้อม **`JUnit` ผ่านครบ `8 / 8` เคส (`0.047s`)** และ `apksigner` ยืนยันลายเซ็นผ่าน (`SHA-256 ec66d9ce...ebf548`)
   * **แก้ปัญหา Android 16 Play Protect:** พบหลักฐานจาก `adb install` ว่า Android 16 (SDK 36) บน `SM-G766B` ปฏิเสธแอปนอก Play Store ที่มี `BIND_ACCESSIBILITY_SERVICE` ด้วย error `INSTALL_FAILED_VERIFICATION_FAILURE` → จึงแยกประกอบเป็น **2 รุ่น:**
     1. **[`MIMS-COPv2-Forwarder-v2.0.2-Standard.apk`](file:///Users/meuu/Desktop/MIMS-COPv2-Forwarder-v2.0.2-Standard.apk)** (`11 MB`, `versionCode = 4`): **ตัด AccessibilityService ออก (`tools:node="remove"`), ผ่าน Play Protect ติดตั้งเข้า `SM-G766B` สำเร็จ (`Success`) และรันจริงแล้ว (`PID 16036`)** รองรับ **UDP (`43210/43211/14000/6969`) + อ่านไฟล์ `lastKnownPositions.xml` (`MANAGE_EXTERNAL_STORAGE: allow`) + ตัวสแกน `:8084` / Poller**
     2. **[`MIMS-COPv2-Forwarder-v2.0.2-FullScreen.apk`](file:///Users/meuu/Desktop/MIMS-COPv2-Forwarder-v2.0.2-FullScreen.apk)** (`11 MB`): รุ่นเสริมตัวอ่านหน้าจอ Accessibility เก็บไว้เป็นตัวสำรอง
2. **พิสูจน์การอ่านไฟล์ & ส่งเข้า Mac Wi-Fi จริง (`17:58 – 18:07`):**
   * พบไฟล์จริงบนมือถือที่ `/sdcard/MIMS Ranger/lastKnownPositions/lastKnownPositions.xml` (`578 bytes`, หน่วย `Test01: 13.91386297, 100.4521022, ALT 19.6m, KILOMETERS_PER_HOUR, bearing 255.07°`)
   * แอป `v2.0.2-Standard` บนมือถือ (`192.168.1.118`) อ่านไฟล์นี้และยิง `HTTP POST /api/blackbox/ingest` ข้าม Wi-Fi เข้า Mac `192.168.1.157:8097` สำเร็จเวลา **`18:06:58`** พร้อมแพ็กเก็ต `boss` ทาง `UDP:43211` ต่อเนื่อง (ยอดรวมบน Mac: **`1,500 / 1,500` packets**, **`4` active track records**)
3. **เจาะลึกโครงสร้าง Wayren ผ่าน USB ADB (`17:59 – 18:04`):**
   * พบว่าพอร์ตภายในทั้งหมดเปิดโดยโปรเซส `com.scytalys.mimsranger.mil` (`uid=10338`) หลังล็อกอิน:
     * `127.0.0.1:17070` (`APP SETTINGS`): ดึง `/api/v1/status`, `/api/v1/config`, และ WebSocket `/api/v1/monitor` สำเร็จ — เห็นค่าจริงครบ (`icp_router`, `icp_sync`, `icp_whmux`)
     * **`127.0.0.1:8083`** (`modules.icp_router.default.endpoints.grpc`, status `ok`): **ช่อง gRPC หลักที่ Wayren เชื่อมกับ MIMS Ranger**
     * **`127.0.0.1:8084`** (`modules.icp_router.default.endpoints.rest`, status `initializing`): คืน `HTTP 404` ทุก path มาตรฐาน และปุ่มตั้งค่า Address ภายในแอปถูก Lock เป็นสีเทา (เป็น Server Bind Address ในเครื่อง ไม่ใช่ Webhook ยิงออกหา COPv2)
     * กลุ่มวิทยุใน `icp_sync`: **`FO-FDC MC`** (`ee.wayren.udp`, `225.10.67.39:14000`) และ **`W-FDC Modem`** (`ee.wayren.voxwave`, CSMA `predelay 500ms / postdelay 400ms`, `1 kbps` + `ChaCha20 256-bit`) — ขณะส่องปิดอยู่ทั้งคู่
4. **ข้อสรุปทางยุทธวิธี & การตรวจสอบซอฟต์แวร์ท้ายวัน (`18:10 – 18:44`):**
   * บอสยืนยันชนิดวิทยุหน้างาน: **วิทยุอนาล็อก / `ICOM` เสียบช่อง `AD1 / AD2` (12 เข็ม) ใช้โมเด็ม `VoxWave`** และเลือกแนวทาง **แบบที่ 1 (รับจากประตูที่ MIMS/Wayren เปิดส่งออกมานอกตัวแอปโดยตรง ไม่ใช้ท่าอ่านหน้าจอ)**
   * ชุดทดสอบ Backend (`python3 -m unittest discover -s projects/blackbox_to_copv2/tests -p "test_*.py" -v`) รันซ้ำเวลา `18:43` **ผ่าน `6 / 6` tests (`1.071s`)** และ Android (`testStandardDebugUnitTest`) **ผ่าน `8 / 8` tests (`0.047s`)**

---

## 🧭 3. แผนเดินงานต่อรอบหน้า (Next Action Playbook)

```text
[1. วิทยุ ICOM + สาย 12 เข็ม AD1/AD2] ──(เสียง VoxWave 1kbps)──▶ [2. กล่องดำ Wayren HUB]
                                                                            │
                                                      (สาย USB 6-pin + หัวแปลง USB-A/C)
                                                                            ▼
[4. เซิร์ฟเวอร์ COPv2 :8096] ◀──(Wi-Fi 1.157 หรือ LAN ORICO)── [3. มือถือฐาน MIMS + Forwarder v2.0.2]
```

1. **ประสานงานคู่สัญญา (`พี่อั๋น / บริษัท 168 ลักกี้ เทรด จำกัด` — สัญญา `11/2568`):**
   * ขอ **สายต่อวิทยุ `ICOM` ช่อง `AD1/AD2` (Lumberg 0332 12 เข็ม)** จำนวน **2 เส้น** (หรือยืนยันรุ่น ICOM ที่ใช้เพื่อทำสายตาม Pinout `Datasheet-HUB-v3_3.pdf` หน้า 3) + **หัวแปลง `USB-A ↔ USB-C`** 1 ตัว
   * ขอ **เอกสาร `Wayren Singularity SDK` (gRPC `.proto` `:8083` / REST `:8084`)** และ **เอกสาร API/ICD หรือวิธีเปิดให้ `MIMS Ranger / ULS` ส่งต่อตำแหน่ง `Blue Force` ของเพื่อนออก CoT Multicast / ASPIS / Export**
2. **ต่อเชื่อมบนโต๊ะจนครบถึงแผนที่ `COPv2` จริง (`:8096`):**
   * เปิดระบบ `COPv2` (`:8096` / `jdsp-web`) แล้วเปิดสวิตช์ Forwarding บน `:8097` ทดสอบยิง `boss` + `Test01` ขึ้นหน้าแผนที่ COPv2 ของจริงพร้อมตรวจสอบ `missionId` / `bindingId`
3. **ทดสอบจริงกับวิทยุ `ICOM` 2 เครื่อง:**
   * เปิด **`Wayren Network Plugin` (`W-FDC Modem`) + `CoT (43211)` + `ASPIS (43210)`** พร้อมกัน แล้วทดสอบส่งพิกัดเพื่อนผ่านวิทยุเข้ามา เพื่อดูว่า `MIMS Ranger` กระจายพิกัดเพื่อนออก `43210`/`43211` ทันที หรือต้องต่อเชื่อมผ่าน `Wayren SDK` / `lastKnownPositions.xml`
