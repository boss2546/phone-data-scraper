## Facebook Scraper Studio - 50-Post Deep Stability & Production Verification (2026-11-28 08:33)
- **สถานะ**: ผ่านการทดสอบ Stress Test ต่อเนื่อง **50 โพสต์เต็มรูปแบบ** บนกลุ่ม Facebook จริง (`25423279427344018`) ในโหมดปลอดภัย (Safe Mode) สำเร็จสมบูรณ์ 100%!
- **แก้ไขปัญหาค้างที่โพสต์ #89 (Fix Post #89 Freeze & Watchdog)**:
  1. **Post Watchdog Timeout**: ครอบ `Promise.race` จำกัดเวลาสูงสุด 40 วินาที/โพสต์ หากโพสต์ใดเกิด Network Delay หรือ Modal ติดขัด ระบบจะตัดข้ามไปโพสต์ถัดไปทันที ไม่ทำให้ค้างคา
  2. **Modal Backdrop & Escape Fallback**: เพิ่มการส่ง `Escape` ทั้งบน Modal, Document และ Window พร้อมปลดล็อก `document.body.style.overflow = ""` ป้องกันฟีดล็อก
  3. **Engagement Button Filter**: คัดกรองปุ่มสถิติโพสต์ (เช่น `13 ความคิดเห็น`) ออกจากปุ่มขยายคอมเมนต์ เพื่อไม่ให้กดซ้ำจนเบราว์เซอร์หน่วง
  4. **DOM Layout Thrashing Fix**: ปรับ `scrollInsideModalContainer` จากเดิมที่ลูป query `div` หลายพันตัว ให้ส่องเฉพาะแท็ก Scroll Container หลัก ไม่กิน RAM ไม่ค้างเธรด
  5. **Permalink Trap Fix**: จดจำ `initialIsPermalink` ตั้งแต่เริ่มรันฟีด ป้องกันไม่ให้การเปลี่ยน URL ของ Facebook Single-Page App เผลอสั่งหยุดลูปกลางคัน
- **สถิติความเสถียรจริง (Real Facebook Production Run)**:
  - **โพสต์ที่เก็บได้**: **50 / 50 โพสต์ครบถ้วน** (ไม่มีตกหล่น, เรียงตามลำดับ DOM, 0 skipped, 0 duplicate)
  - **คอมเมนต์ที่ดึงได้**: **448 คอมเมนต์** (รวมคอมเมนต์ระดับลึก, การตอบกลับ, และสลับโหมด "ความคิดเห็นทั้งหมด" ครบถ้วน)
  - **รูปภาพที่ดาวน์โหลดจริง**: **201 รูปภาพ** (ทั้งรูปโพสต์หลักและรูปในคอมเมนต์ `cmt_*_img_*.jpg`, ล้มเหลว 0)
  - **วิดีโอที่เก็บได้**: 0 (กลุ่มนี้โพสต์ทั้ง 50 โพสต์เป็นข้อความและรูปภาพทั้งหมด)
  - **เวลาที่ใช้ทั้งหมด**: 590 วินาที (~9.8 นาที หรือเฉลี่ย ~11 วินาที/โพสต์รวมเปิดอ่านคอมเมนต์และโหลดภาพ)
  - **ความเสถียรของเบราว์เซอร์**: 0 Crash, 0 Memory Leak, 0 Freeze, ปิด Modal โพสต์เรียบร้อยทุกครั้ง ไม่โดนกล่องแชทแย่ง
- **หลักฐานและไฟล์ที่ส่งออกให้ผู้ใช้**:
  - โฟลเดอร์แตกไฟล์พร้อมใช้งาน: `/Users/meuu/Downloads/facebook_group_50posts_verified/` (`data.json`, `workbook.xlsx`, `media/images/` 201 ไฟล์)
  - แพ็กเกจ ZIP สมบูรณ์: `/Users/meuu/Downloads/facebook_group_50posts_verified.zip` (14MB)
  - คลิปวิดีโอบันทึกหน้าจอจริงต่อเนื่อง 50 โพสต์: `real_group_50posts_test.mp4` (8m 43s, 45MB)
  - ภาพหน้าจอ Sidepanel: `real_group_50posts_summary.png`
  - **คลิปวิดีโอพรีเซนเทชัน 20 วินาที (1080p HD)**: `facebook_scraper_v2_showcase_20s.mp4` (20.0s, 30 FPS, ภาพถ่ายจริง + เสียงพากย์ไทยระดับสตูดิโอ + Glassmorphism UI)



- **Active Goal**: เชื่อมข้อมูลพิกัดกำลังพลจากระบบ `MIMS Ranger` + กล่องดำ `Wayren HUB` (+ วิทยุอนาล็อก/ICOM ช่อง `AD1/AD2` `VoxWave`) เข้าสู่ระบบ `COPv2` (`jdsp-web` / `:8096`) โดยใช้วิธีรับจากประตูข้อมูลของ MIMS/Wayren โดยตรง (ไม่ใช้วิธีอ่านหน้าจอ)
- **Completed Today (2026-11-27)**:
  1. **LAN ตรง ORICO `PW11-10P` (ปิด Wi-Fi)**: `SM-G766B (eth0: 192.168.99.2)` <-> `MacBook (en10: 192.168.99.1)` รับ `CoT (43211)` + `ASPIS (43210)` จริง (`0% loss`, `1.4-1.8 ms`).
  2. **ค้นพบ Console Wayren & สเปกฮาร์ดแวร์**: พบ `Wayren Singularity SDK` (`Licensed`) ใน `MIMS > Plugin Wayren Network`, ส่องพอร์ตจริง `17070` (Settings REST/WS), `8083` (`gRPC: ok`), `8084` (`REST: initializing` / 404), `14555`, และอ่านเอกสารครบ 5 ฉบับ (`Datasheet-HUB-v3_3`, `Eng/TH คู่มือ Blackbox`, `THEON`, `MIMS OPMAN V2` 172 หน้า, สไลด์ `ATAK_MIMS_COPv2`).
  3. **พัฒนา `projects/mims_copv2_android` (`v1.0.0 -> v2.0.2`)**: UI มืดทางการทหาร (ไร้ Emoji), JUnit `8/8 PASS (0.047s)`, แยกรุ่น `Standard` (ผ่าน Play Protect Android 16 บน `SM-G766B` สำเร็จ, รัน `PID 16036`) และ `FullScreen` (สำรอง). อ่าน `/sdcard/MIMS Ranger/lastKnownPositions/lastKnownPositions.xml` (`Test01`) ส่ง HTTP ผ่าน Wi-Fi `192.168.1.118 -> 192.168.1.157:8097` สำเร็จจริง (`1,500 / 1,500` packets on Mac `:8097`).
  4. **Verification Snapshot (`18:43`)**: `blackbox_to_copv2` unit tests `6/6 OK (1.071s)`; Mac ingest daemon `task-1302` running healthy on `:8097`.
- **Pending / Blockers (Next Session)**:
  1. รอสายวิทยุ `AD1/AD2` 12 เข็มสำหรับวิทยุ `ICOM` ของหน่วยจำนวน 2 เส้น + หัวแปลง `USB-A <-> USB-C` (จากพี่อั๋น / 168 ลักกี้ เทรด).
  2. รอเอกสาร `Wayren Singularity SDK` (`.proto` `:8083` / REST `:8084`) และวิธีเปิดให้ `MIMS/ULS` Forward พิกัด `Blue Force` ของเพื่อนออก `CoT/ASPIS/Export` โดยตรง (ไม่ใช้วิธีอ่านหน้าจอ).
  3. เปิดเซิร์ฟเวอร์ `COPv2 (:8096)` เพื่อทดสอบส่งข้อมูลจาก `:8097 -> :8096` ขึ้นแผนที่จริง (`jdsp-web`).
- **Updated Deliverables**:
  - `projects/blackbox_to_copv2/SESSION_REPORT_2026-11-27.md`
  - `/Users/meuu/Desktop/Blackbox_MIMS_COPv2_Handover_2026-11-27.pdf`
  - `/Users/meuu/Desktop/MIMS-COPv2-Forwarder-v2.0.2-Standard.apk` & `...-FullScreen.apk`

## Blackbox -> COPv2 Bridge (`:8097`) Full ICD 2026-07-08 + WebC4I v2.1.0 + UX/UI Overhaul (Completed 2026-12-04)
- **สถานะล่าสุด (COMPLETED)**:
  1. **MIMS ASPIS JSON & Protocol Decoders (`src/parsers/packet_parser.py`)**:
     - แก้หน่วย `trackAltitude` จาก **ฟุต → เมตร** (`* 0.3048` พร้อมเก็บ `trackAltitudeFt`), เพิ่ม `unitIpList`, `tactMode`, `trackIU`, `assoc_tns`, `trackRelatedImageGuids`, `trackLiveStreamUri`.
     - อัปเกรด `AREA_RX`, `ROUTE_RX` (`VehicleType`), `FREE_TXT` (`messageMediaPathsFilesNames` + Broadcast GUID `30703FF4-F1F5-4697-B9D6-97807D97DC8E`), `JM` (`id/name/userBft/jo/jt HALO/HAHO/jp`), `TN_ASSOC` (`source/track_name/assoc_tns`).
     - เพิ่มตัวถอดรหัส **Distributed `.proto` (`proto3`)** (`BaseMessageApiInfo`, `RadioUnitMessageApi` พร้อม `SNR/RSSI/SINR/MPU5/CREO` & Link Quality `GOOD/FAIR/POOR`, `RouteMessageApi`), ตัวจำแนก **Virtual PTT RTP** (`PT=112`, `SSRC=0x6d696d73`, OPUS 8kHz), และรองรับทั้ง Big/Little-Endian ใน `TCP:43594` (`1003`).
  2. **Entity Aging, Biometrics 20s TTL & Network Diagnostics (`src/services/capture_store.py`, `src/listeners/network_probe.py`, `src/api.py`)**:
     - Implement Entity Aging ตาม Scytalys ICD Section 4.1 / 5.3 / 3.3.6: BFT IU ที่เงียบเกินกำหนดเปลี่ยนเป็นสถานะ `LOST` (สีเทา + คง `Last Known Position`) และ `EXITED` เมื่อได้รับ `BFT_RX_EXIT`, Track หมดอายุตาม `track_aging_sec`, และ Biometrics หมดอายุตายตัว `20s`.
     - Bypass proxy อัตโนมัติสำหรับเป้าหมาย LAN/localhost ใน `WayrenRestPoller` และ `Copv2Bridge` (ไม่ติด env `HTTP_PROXY`), เพิ่ม `/api/v1/tracking/snapshot`, `/api/aging/config`, `/api/network/diagnostics` (ตรวจจับ Subnet Overlap อัตโนมัติ), และคง `/api/v1/tracking/events` ตรงสเปก `jdsp-webc4i-v2.1.0`.
  3. **UX/UI Overhaul (`web/inspector.html`)**: ยกเครื่องหน้าเว็บใหม่หมดด้วย Dark-Ops & Light Theme tokens, KPI Cards, E2EE 2-Device Split View, Accessible Tabs (`role="tablist"`), Responsive `@container` Tables, Native `<dialog>` Modals (`Packet Detail` + `Wayren & Router No-VPN Setup Guide`), Live Biometrics 20s TTL Bar, Radio RLQ Cards, Virtual PTT/Events Feed, File Gallery, และ 17-item ICD Checklist.
  4. **Verification Snapshot (`2026-12-04`)**:
     - `unittest`: **15/15 PASS (`2.035s`)**.
     - `node --check` on inline JS of `web/inspector.html`: **PASS**.
     - Live daemon running on `0.0.0.0:8097` (`task-4439`): `/`, `/health`, `/api/status`, `/api/aging/config`, `/api/network/diagnostics`, `/api/v1/tracking/snapshot`, และ `/api/v1/tracking/events` SSE (`tracking.position.batch`) **PASS**.
     - Note: Chrome DevTools UI click-through verification was `BLOCKED` by Chrome's "Allow remote debugging?" timeout prompt.
- **Pending สำหรับต่อภาคสนาม**:
  - ต่อจริงผ่าน **Switch → Router 1 → Internet (No VPN) → Router 2 (Port Forward) → `:8097` / `jdsp-webc4i`**, และกด "Allow" บน Chrome ถ้าต้องการให้ AI เปิดดูหน้าเว็บให้อีกครั้ง
  - รอคำอนุมัติจากบอสก่อนเขียน `learning_proposal.md` ลง `.agents/skills/wayren-mims-ops/SKILL.md`
