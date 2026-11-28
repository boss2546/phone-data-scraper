# 📡 Blackbox (Wayren HUB / MIMS Ranger) → COPv2 Bridge

โมดูลดักรับและแปลงข้อมูลพิกัด/สถานการณ์จาก **Blackbox (Wayren HUB / Wayren Companion / MIMS Ranger)** บนเครื่อง MacBook เครื่องนี้ เพื่อส่งต่อเข้าสู่ระบบ **COPv2 (`jdsp-web`)**

---

## 🎯 ช่องทางรับข้อมูล (Inbound Hooks)

| ช่องทาง | ค่าเริ่มต้น | รองรับข้อมูล |
|---|---|---|
| **UDP Unicast + Multicast** | Port `43211`, `43210`, `14000`, `6969`<br/>Multicast `239.255.225.160`, `239.255.225.150`, `225.10.67.39`, `239.2.3.1` | **MIMS `CoT` (`43211`)**, **MIMS `ASPIS` JSON (`43210` — `BLUE_FRC` / `TRK_DATA`)**, Wayren UDP Network Group (`14000`), ATAK CoT (`6969`) |
| **TCP Stream** | Port `14001`, `8088` | CoT XML stream, NMEA-0183, Line-delimited JSON, Raw Bytes |
| **HTTP Ingest** | `POST /api/blackbox/ingest` (Port `8097`) | CoT XML, NMEA, JSON |
| **รายงาน & คลังรูปอุปกรณ์จริง** | [`SESSION_REPORT.md`](./SESSION_REPORT.md) & [`HARDWARE_INVENTORY.md`](./HARDWARE_INVENTORY.md) | สรุปผลทดสอบฮาร์ดแวร์/ซอฟต์แวร์จริง (`assets/hardware/01_`–`35_`) |

> ทุกแพ็กเก็ตที่เข้ามา (รวมถึงแพ็กเก็ตที่ยัง parse ไม่ได้) จะถูกบันทึกดิบพร้อม **Hex Dump** ลงใน `data/captures/packets_YYYYMMDD.jsonl` และแสดงสดบน Web Inspector ที่ `http://localhost:8097/` ทันที

---

## 📤 ช่องทางส่งเข้า COPv2 (Outbound)

1. **COPv2 Live SSE Stream (`GET /api/v1/tracking/events`)**
   * รูปแบบเดียวกับที่ `jdsp-web/src/features/planning/map-planning-v2/hooks/useGlobalTracking.ts` อ่านผ่าน `VITE_TRACKING_SSE_URL`
   * ส่ง `sourceSystem: "BLACKBOX"`, `identityType: "SERIAL_NUMBER"`, `assetDomain: "GROUND"` (หรือ `AIR`/`SEA` ตาม CoT Type)
2. **COPv2 Backend HTTP Ingest (`POST /api/v1/tracking/positions`)** *(ทางเลือก เปิด/ปิดได้ที่หน้า UI หรือ Env)*
   * รองรับการ Forward อัตโนมัติไปยัง `http://localhost:8096/api/v1/tracking/positions` หรือ Server COPv2 จริง

---

## 🚀 วิธีรันใช้งาน

```bash
# รันผ่าน Root Master CLI
python3 run.py blackbox --server

# หรือรันตรงจากโมดูล
cd projects/blackbox_to_copv2
python3 run.py --server          # เปิด Bridge Server + Web Inspector (http://localhost:8097)
python3 run.py --probe           # ดู IP ของ MacBook และพอร์ต USB/Serial ที่ต่ออยู่
python3 run.py --simulate cot_xml # ทดสอบยิง CoT XML เข้า UDP:6969
```

### เชื่อม `jdsp-web` (COPv2) บนเครื่องเดียวกัน
ตั้งค่าใน `/Users/meuu/dev/copv2/jdsp-web/.env.local`:
```env
VITE_TRACKING_SSE_URL=http://localhost:8097/api/v1/tracking/events
```
