# 📋 รายงานสรุปผลการทดสอบและติดตั้งระบบ `blackbox_to_copv2`

**วันที่บันทึก:** 26 พฤศจิกายน 2026  
**Branch:** `feature/blackbox-to-copv2`  
**โฟลเดอร์โปรเจกต์:** `projects/blackbox_to_copv2/`

---

## ✅ 1. สรุปผลความสำเร็จหลัก (อัปเดตล่าสุดก่อนพัก)

### 🟢 โหมด `ASPIS Network (Multicast DNS)` + `CoT (Multicast XML)` (ผ่าน Wi-Fi / LAN ตรงจากมือถือ): **สำเร็จครบ 100%!**
* **ดักรับข้อมูลจริงจากมือถือเข้า MacBook (`localhost:8097`) ได้ครบทุกประเภท:**
  1. **ตัวเราเอง (`Own-unit`)**: `Test01` (`192.168.168.93`) → ส่งทั้งแบบ **CoT XML (`UDP:43211`)** และ **JSON `BLUE_FRC` (`UDP:43210`)**
  2. **เครื่องเพื่อนร่วมทีม (`Blue Forces`)**: `Test02` (`192.168.168.53`) → ส่งทั้งแบบ **CoT XML (`UDP:43211`)** และ **JSON `BLUE_FRC` (`UDP:43210`)**
  3. **หมุด/จุดยุทธวิธีที่ปักและเปิด Broadcast (`Tactical Objects`)**: `Test01-Trk6`, `Test01-Trk7`, `Test01-Trk8`, `Test01-Trk9` และ `Test02-Trk1` → ส่งแบบ **JSON `TRK_DATA` (`UDP:43210`)**
* **การทดสอบระบบจริง (`http://localhost:8097/`):**
  * ล่าสุดรับและแปลงข้อมูลสำเร็จ **`670 / 670` แพ็กเก็ต** (`active_devices_count: 7`, `sse_clients: 2`) ไม่พบแพ็กเก็ตตกหล่น
  * แปลงเป็นรูปแบบมาตรฐาน **COPv2 (`sourceSystem: "BLACKBOX"`, `identityType: "SERIAL_NUMBER"`)** พร้อมส่งออกทางท่อ **SSE (`GET /api/v1/tracking/events`)** และ **HTTP Ingest (`POST /api/v1/tracking/positions`)** ได้ทันที
* **การทดสอบโค้ด (`Unit Tests`):**
  * `python3 -m unittest discover -s projects/blackbox_to_copv2/tests -p "test_*.py" -v` → ผ่าน **`6/6 OK`** (รวมเทสแพ็กเก็ต `BLUE_FRC` และ `TRK_DATA` จริง)

### ⏳ ส่วนที่ยังไม่เสร็จ / รอทำต่อในรอบหน้า (`PARTIAL`)
1. **การยิงขึ้นหน้าจอแผนที่ `COPv2` จริง (`jdsp-web` หรือ Server ปลายทาง):**
   * ตัวรับและตัวแปลงข้อมูลบนพอร์ต `8097` พร้อมแล้ว 100% แต่ตอนนี้สวิตช์ส่งต่ออัตโนมัติ (`forward_config`) ยังเป็น **`disabled`** และยังไม่ได้เปิดหน้าเว็บ `COPv2` ชี้มาเชื่อมต่อ
2. **โหมด `Wayren Network Plugin` + กล่องดำ Wayren HUB + สาย LAN (`en6`):**
   * การดึงข้อมูลผ่านพอร์ต **LAN ของกล่องดำ (`en6: 192.168.99.1`)** ยังได้ **`0` แพ็กเก็ต** (`Ipkts = 0`) เนื่องจาก:
     * แอป `MIMS Ranger` เปิดปลั๊กอินเครือข่ายหลัก (`ASPIS Network` กับ `Wayren Network Plugin`) ได้ **ทีละ 1 ตัวเท่านั้น**
     * เครื่องมือถือไม่มีแอป `Wayren Companion` แยก สำหรับเข้าไปตั้งค่า IP ช่อง LAN (`192.168.99.2`) ของกล่องดำ
     * ยังไม่มีวิทยุสนามมาเสียบต่อเชื่อมระหว่างกล่องดำ 2 กล่อง

---

## 🧰 2. อุปกรณ์และซอฟต์แวร์จริงที่ตรวจพบ (ดูรูปครบชุดใน `HARDWARE_INVENTORY.md`)

| รายการ | รายละเอียดจริงที่ตรวจพบ | สถานะ |
|---|---|---|
| **กล่องดำ #1 (`Wayren HUB`)** | `Wayren Hub [rev3.3 0.1.10]` Serial **`F82BE6600115`** (`/dev/cu.usbmodemF82BE66001151`) | เปิดติด ทำงานได้ แบตเหลือ **`6%`** (`298 mAh`, `15.46V`, 5 เซลล์); ไม่ชาร์จจากพอร์ต Mac 5V (`Input mA: 0`) |
| **กล่องดำ #2 (`Wayren HUB`)** | `Wayren Hub [rev3.3 0.1.10]` Serial **`F82BE6600123`** (`/dev/cu.usbmodemF82BE66001231`) | เปิดติด ฮาร์ดแวร์บูตครบ แบต **`0%`** (`202→204 mAh`); ชาร์จจากพอร์ต Mac เข้าได้ (`Input mA: 500`, `Charging mA: +126`) |
| **เสา Bluetooth + สาย USB-C + สาย LAN** | เสา SMA จิ๋ว, สาย `841-00004-002` (6-Pin ↔ USB-C), สาย LAN (4-Pin ↔ RJ45) | ใช้งานเชื่อมมือถือและพอร์ต Mac (`en6`: `100baseTX`) ได้จริง |
| **มือถือ (EUD)** | Samsung Galaxy XCover7 Pro (`SM-G766B`) | แบต ~81–98%, มี GPS และ Wi-Fi ใช้งานได้ (`192.168.168.93`) |
| **แอปในมือถือ** | `Companion` `v2.0.0` (License `PJ.TH.001-RTAF` ถึง `26 Dec 2080`), **`MIMS Ranger v2.11.0`** | **ไม่มีแอป `Wayren Companion` แยก** — `Wayren Network Plugin v4.0.2` ฝังอยู่ใน `MIMS Ranger` เลย |

---

## 🔌 3. พอร์ตและเส้นทางข้อมูลสำคัญที่ใช้งานจริง

* **ขาเข้าบน MacBook (`192.168.168.74` Wi-Fi / `192.168.99.1` USB LAN):**
  * **`UDP 43210`** (`Multicast 239.255.225.150`): ช่องหลักของ **`ASPIS Network`** รับ JSON **`BLUE_FRC`** (เพื่อนทุกคน) และ **`TRK_DATA`** (หมุดที่ปักและเปิด `Broadcast`)
  * **`UDP 43211`** (`Multicast 239.255.225.160`): ช่อง **`CoT (Multicast XML)`** ของ `MIMS Ranger v2.11.0` (ส่ง `Own-unit` ทุก 5 วินาที; *หมายเหตุ: ค่าในคู่มือเขียน 43210 แต่เครื่องจริงใช้ `43211`*)
  * **`UDP 14000`** (`225.10.67.39`) & **`UDP 6969`** (`239.2.3.1`) & **`TCP 14001, 8088`**: เปิดดักรอสำรองไว้ตามมาตรฐาน Wayren / CoT
  * **`USB Serial` (`/dev/cu.usbmodem...`)**: อ่านข้อมูลสุขภาพแบตเตอรี่, กระแสชาร์จ, และสถานะชิป (`bq25730`, `bq76922`, `fusb302`, `btmodule`) ของกล่องดำได้โดยตรง
* **ขาออกบน MacBook (`Port 8097`):**
  * **`http://localhost:8097/`**: หน้า **Web Inspector** สำหรับดูพิกัดและ Raw Packet แบบเรียลไทม์ (รองรับทั้งเปิดผ่าน `localhost` และ `file://` จาก Finder)
  * **`GET http://localhost:8097/api/v1/tracking/events`**: ท่อ **SSE** สำหรับต่อเข้าเว็บ **COPv2 (`jdsp-web`)** ผ่าน `VITE_TRACKING_SSE_URL`
  * **`POST /api/blackbox/ingest`**: จุดรับข้อมูลทาง HTTP
  * **Forward ปลายทาง (`POST /api/v1/tracking/positions`)**: ตั้งค่า URL/Mission ในกล่องหมายเลข 3 บนหน้าเว็บได้เลย

---

## 🧭 4. ขั้นตอนกลับมาเริ่มต่อในรอบหน้า (Quick Resume Checklist)

1. **เปิดระบบดักรับข้อมูลบน MacBook:**
   ```bash
   python3 run.py blackbox --server
   ```
   จากนั้นเปิด Chrome ไปที่ `http://localhost:8097/`
2. **บนมือถือ `MIMS Ranger` (กรณีทดสอบผ่าน Wi-Fi / USB-LAN มือถือ):**
   * เปิด **`⋮ -> Plugins Management`** → เปิด **`ASPIS Network (Multicast DNS)`** และ **`CoT (Multicast XML)`**
   * ปักหมุดแล้วต้องเลื่อนเปิด **`Broadcast`** เป็นสีเขียว + กด **`✓`** ถึงจะส่งออก `TRK_DATA`
3. **เชื่อมขึ้นหน้าจอแผนที่ COPv2 จริง (เป้าหมายถัดไป):**
   * **แบบ Local (`jdsp-web` บน MacBook นี้):** ตั้ง `VITE_TRACKING_SSE_URL=http://localhost:8097/api/v1/tracking/events` ใน `/Users/meuu/dev/copv2/jdsp-web/.env.local` แล้วสตาร์ทเว็บ COPv2
   * **แบบยิงเข้าเซิร์ฟเวอร์ (เช่น `10.108.255.67`):** กรอก `Ingest API URL` ในการ์ดที่ 3 ของหน้า Web Inspector แล้วติ๊ก **`เปิดส่งอัตโนมัติ`** → **`บันทึก`**
4. **กรณีเตรียมทดสอบภาคสนามจริงผ่านวิทยุ + กล่องดำ (`Wayren Network Plugin`):**
   * ชาร์จกล่องดำทั้ง 2 ตัวด้วยหัวชาร์จ **Type-C PD (เช่น หัวชาร์จ MacBook)** ให้เต็มก่อน
   * สลับเปิด **`Wayren Network Plugin`** แล้วทดสอบต่อ **วิทยุจริง 2 ชุด** เข้ากล่องดำ หรือขอซอฟต์แวร์/สิทธิ์ **`Wayren Companion` / SDK / API** จากผู้ดูแลระบบเพื่อเปิดใช้งานพอร์ต LAN (`ETH`) ของกล่องดำโดยตรง
