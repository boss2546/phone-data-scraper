# 🧰 คลังอุปกรณ์จริงที่บอสส่งเข้ามา (Hardware Inventory)

## ชิ้นที่ 1: กล่องดำ Wayren HUB (Blackbox Data Gateway)
* **รูปถ่ายจริง:** [`assets/hardware/01_wayren_hub_front.jpg`](assets/hardware/01_wayren_hub_front.jpg)
* **ชื่อในระบบ:** Wayren HUB (Data Gateway Hardware)
* **สเปกจากคู่มือ:** กล่องอลูมิเนียมกันน้ำ IP67 (13 × 10 × 5 ซม., 900 กรัม, แบตเตอรี่ในตัว 83Wh)
* **ช่องเสียบด้านหน้า (เรียงจากซ้ายไปขวา):**
  1. **รูปสัญลักษณ์ USB (ซ้ายล่าง)** → สายต่อไปเข้าคอมพ์ / แท็บเล็ต (เพื่อให้แอป Wayren Companion มองเห็นกล่อง)
  2. **AD1 (ซ้ายบน)** → รูต่ออุปกรณ์เสริม / กล้องวัดระยะเลเซอร์ (`D0`) หรือวิทยุอนาล็อก (`A0`)
  3. **ปุ่มเปิด-ปิดตรงกลาง** → ปุ่ม Power เปิดกล่อง
  4. **AD2 (ขวาบน)** → รูต่ออุปกรณ์เสริม / กล้องวัดระยะเลเซอร์ (`D1`) หรือวิทยุอนาล็อก (`A1`)
  5. **ขั้วทองเหลือง SMA (ขวาล่างข้างปุ่ม)** → ขั้วเสาอากาศ Bluetooth
  6. **รูปสัญลักษณ์เครือข่าย (ขวาล่างสุด)** → ช่อง Ethernet (`ETH`) สำหรับต่อสาย LAN / วิทยุ IP Radio

## ชิ้นที่ 2: เสาอากาศ Bluetooth ขนาดเล็ก (Stubby Antenna)
* **รูปถ่ายจริง:** [`assets/hardware/02_bluetooth_antenna_pin.jpg`](assets/hardware/02_bluetooth_antenna_pin.jpg), [`assets/hardware/03_bluetooth_antenna_side.jpg`](assets/hardware/03_bluetooth_antenna_side.jpg)
* **หน้าที่:** เสาอากาศจิ๋วสำหรับสัญญาณ **Bluetooth** ของกล่องดำ Wayren HUB
* **ตำแหน่งติดตั้ง:** หมุนเกลียวสีทองเข้ากับ **ขั้วทองเหลือง** ที่อยู่ด้านขวาล่างข้างปุ่ม Power (ใต้ช่อง `AD2`) เพื่อช่วยให้กล่องดำเชื่อมต่อ Bluetooth กับแท็บเล็ต/มือถือหรืออุปกรณ์รอบข้างได้ไกลและเสถียรขึ้น

## ชิ้นที่ 3: สายดาต้า USB-C ประจำกล่องดำ (Circular 6-Pin ↔ USB-C)
* **รูปถ่ายจริง:** [`assets/hardware/04_usb_cable_full.jpg`](assets/hardware/04_usb_cable_full.jpg), [`assets/hardware/05_usb_cable_pins.jpg`](assets/hardware/05_usb_cable_pins.jpg)
* **รหัสสายบนป้าย:** `841-00004-002` (Ningbo Fulman / Vention USB 2.0)
* **หน้าที่:** สายเชื่อมสมองระหว่าง **กล่องดำ Wayren HUB** กับ **มือถือ / แท็บเล็ต / โน้ตบุ๊ก**
* **วิธีเสียบ:**
  * ฝั่ง **หัวเหล็กกลม 6 เข็ม** → หมุนถอดฝาเกลียวตรงช่อง **สัญลักษณ์ USB (ซ้ายล่าง)** บนกล่องดำ แล้วเล็งเขี้ยวล็อกให้ตรงก่อนดันเบาๆ แล้วหมุนล็อก
  * ฝั่ง **หัว USB-C** → เสียบเข้าที่ **มือถือ Samsung Galaxy XCover (`SM-G766B`)** (หรือเสียบเข้า MacBook เพื่อตรวจเช็กอุปกรณ์ได้เช่นกัน)

## ชิ้นที่ 4: สายแปลงพอร์ต LAN (Circular 4-Pin ↔ ช่องเสียบสาย LAN RJ45)
* **รูปถ่ายจริง:** [`assets/hardware/06_ethernet_adapter_cable.jpg`](assets/hardware/06_ethernet_adapter_cable.jpg)
* **หน้าที่:** ตัวแปลงช่อง **LAN (`ETH`)** ของกล่องดำ ให้กลายเป็นช่องเสียบสายอินเทอร์เน็ต/สาย LAN แบบเดียวกับคอมพิวเตอร์และเราเตอร์ทั่วไป
* **วิธีเสียบ:**
  * ฝั่ง **หัวเหล็กกลม 4 เข็ม** → เสียบที่ช่อง **สัญลักษณ์เครือข่าย LAN (ขวาล่างสุด)** บนตัวกล่องดำ
  * ฝั่ง **เต้ารับ LAN สี่เหลี่ยม (RJ45)** → เสียบสาย LAN ทั่วไปต่อไปเข้า **วิทยุ IP Radio**, **สวิตช์/เราเตอร์ Wi-Fi**, หรือ **ตัวแปลง LAN เข้า MacBook** เพื่อดักจับข้อมูลที่วิ่งออกจากพอร์ตนี้ได้โดยตรง

## ชิ้นที่ 5: มือถือสมรรถนะทนทาน Samsung Galaxy XCover7 Pro (EUD)
* **รูปถ่ายจริง:** [`assets/hardware/07_galaxy_xcover7_pro.jpg`](assets/hardware/07_galaxy_xcover7_pro.jpg)
* **รุ่น:** Samsung Galaxy XCover7 Pro (Enterprise Edition `SM-G766B`, 6GB / 128GB)
* **หน้าที่:** เป็น **"สมองและหน้าจอหลัก"** ของชุดอุปกรณ์ภาคสนาม (EUD = End User Device) ใช้รันแอป **Wayren Companion**, **MIMS Ranger**, หรือ **ATAK** และมี **GPS ในตัว + Wi-Fi + 5G + USB-C** สำหรับต่อกับกล่องดำ

---

## ซอฟต์แวร์/แอปบนเครื่อง `SM-G766B` (อัปเดตจากรูปถ่ายหน้าจอจริง)
* **ภาพรวมหน้าโฮม:** [`assets/hardware/10_app_phone_home.jpg`](assets/hardware/10_app_phone_home.jpg) (หน้า 2 ของหน้าจอโฮม) พบไอคอน 3 ตัว ได้แก่ `Carrier matching`, `MIMS Ranger D...`, และ `MIMS Ranger`

### แอปที่ 1: `MIMS Ranger D...` (`Companion` Version `2.0.0`)
* **รูปถ่ายจริง:** [`assets/hardware/08_app_companion_status.jpg`](assets/hardware/08_app_companion_status.jpg)
* **ไอคอน:** ตัว `M` สีแดงมีเครื่องหมายตกใจ (`!`)
* **หน้าที่:** แอปตัวช่วยติดตั้ง อัปเดต และตรวจสิทธิ์การใช้งาน (License / Device Registration Manager) สำหรับ `MIMS Ranger`
* **สถานะที่เห็นในรูป:**
  * บัญชีที่ล็อกอินอยู่: `PJ.TH.001-RTAF` (`Signed in`)
  * รุ่นมือถือ: `SM-G766B · not registered`
  * วันหมดอายุ License: `Valid until 26 Dec 2080`
  * แอปหลักที่ผูกไว้: `MIMS Ranger v2.11.0`
  * ข้อความแจ้งเตือนปัจจุบัน: `Could not reach the server.` / `Device not registered` (สังเกตมุมบนขวายังไม่มีไอคอน Wi-Fi / อินเทอร์เน็ตเปิดใช้งานอยู่)

### แอปที่ 2: `MIMS Ranger` (`v2.11.0`)
* **รูปถ่ายจริง:** [`assets/hardware/09_app_mims_ranger_login.jpg`](assets/hardware/09_app_mims_ranger_login.jpg)
* **ไอคอน:** ตัว `M` สีแดง (ไม่มีเครื่องหมายตกใจ)
* **หน้าที่:** ตัวแอปหลัก `MIMS RANGER Mission System` สำหรับแสดงแผนที่ยุทธวิธี ตำแหน่งกำลังฝ่ายเดียวกัน (Blue Forces) รับ-ส่งข้อมูลภารกิจ และส่งต่อข้อมูล CoT / Multicast
* **สถานะที่เห็นในรูป:** เปิดขึ้นมาที่หน้าจอแนวนอน `Login / Join with your Callsign` มีช่องกรอก `Callsign` และปุ่ม `Submit` (ยังไม่ได้ใส่ Callsign เข้าระบบ)

### หมายเหตุไอคอน `Carrier matching` (ไอคอนซิมการ์ดสีส้ม)
* เป็นแอปตั้งค่าซิม/เครือข่ายมาตรฐานของมือถือ Samsung Enterprise ไม่ใช่แอปแผนที่หรือแอปเชื่อมกล่องดำโดยตรง

### สรุปสถานะหลังเช็กครบทุกอุปกรณ์และแอป (ยืนยันโดยบอสแล้ว)
* ✅ **ครบทุกชิ้นแล้ว** ทั้งตัวกล่องดำ, เสา Bluetooth, สาย USB-C, สาย LAN, มือถือ `SM-G766B`, และแอปทั้ง 2 ตัว (`Companion` v2.0.0 + `MIMS Ranger` v2.11.0)
* ❌ **ยืนยันว่าไม่มีแอป `Wayren Companion` แยกบนเครื่องนี้**
* 🎉 **ผลทดสอบเสียบสายจริง (อัปเดตสด 26 พ.ย.):**
  * **กล่องตัวที่ 1 — Serial `F82BE6600115` (`Wayren Hub [rev3.3 0.1.10]`):**
    * **รูปป๊อปอัปบน Mac:** [`assets/hardware/11_mac_wayren_usb_popup.jpg`](assets/hardware/11_mac_wayren_usb_popup.jpg)
    * **พอร์ตบน macOS:** `/dev/cu.usbmodemF82BE66001151`
    * **ระดับแบตเตอรี่จริง:** `Est. battery %: 6` (`298 mAh`, `15453–15463 mV`, 5 เซลล์ `~3.12V/เซลล์`)
    * **สถานะชาร์จตอนเสียบ Mac:** `Input mV: 5088`, `Input mA: 0`, `Charging mA: -13` ถึง `-20` (ยังไม่ได้ชาร์จเข้าแบต)
    * **ป๊อปอัปบนมือถือ `SM-G766B`:** [`assets/hardware/12_phone_allow_wayren_hub.jpg`](assets/hardware/12_phone_allow_wayren_hub.jpg) → ขึ้น **`Allow MIMS Ranger to access Wayren Hub [rev3.3 0.1.10]?`** (ยืนยันชัดเจนว่าแอป `MIMS Ranger` มีตัวคุยกับ Wayren Hub อยู่ในตัวเลย โดยไม่ต้องลง Wayren Companion แยก!)
    * **สาย LAN ต่อตรงเข้า Mac (`USB 10/100/1000 LAN`, `en6`):**
      * [`assets/hardware/13_mac_usb_lan_dhcp.jpg`](assets/hardware/13_mac_usb_lan_dhcp.jpg) → พอร์ต `en6` ลิงก์ติด `100baseTX <full-duplex>`
      * [`assets/hardware/14_mac_usb_lan_manual_ip.jpg`](assets/hardware/14_mac_usb_lan_manual_ip.jpg) → ตั้ง Static IP `192.168.99.1 / 255.255.255.0` สำเร็จ (`• เชื่อมต่อแล้ว` ไฟเขียว)
    * **หน้าแผนที่ `MIMS Ranger` หลังล็อกอิน (`Test01`):**
      * [`assets/hardware/15_phone_mims_ranger_map_test01.jpg`](assets/hardware/15_phone_mims_ranger_map_test01.jpg) → เข้าหน้าแผนที่ได้สำเร็จ (Callsign `Test01`, สถานะ `NO GPS INFO AVAILABLE` เพราะอยู่ในอาคาร)
      * **ค่าจริงในหน้า Settings ของ `MIMS Ranger v2.11.0` เครื่องจริง** ([`16`](assets/hardware/16_mims_settings_cot_network.jpg)–[`23`](assets/hardware/23_mims_settings_usb_camera.jpg)):
        * **`CoT Network Settings`:** IP **`239.255.225.160`** พอร์ต **`43211`** (ต่างจากคู่มือที่เขียน `43210`!), `Transmit CoT` ตอนนี้เป็น **`Not transmitting`** (ปิดอยู่), รอบส่ง `CoT Own-unit broadcast`: `5` วินาที
        * **`Serial Configuration`:** มองเห็น **`Wayren Hub [rev3.3 0.1.10] (/dev/bus/usb/001/002)`** แล้ว! ขึ้นข้อความให้แตะเลือกหน้าที่ (`Select the functionality to use this serial USB device`)
        * **`Plugin Wayren Network`:** มีปลั๊กอิน Wayren Network ติดตั้งในเครื่องจริงแล้ว (`Own unit transmit rate: Every 24 seconds`, `Send full own unit updates`)
        * **`Virtual PTT`:** `239.192.60.1` พอร์ต `60001` / Unicast `60002`, **`USB camera`:** RTSP `8554`
      * **🎉 วินาทีประวัติศาสตร์ — เปิด `Transmit CoT` และรับพิกัดสดเข้า MacBook สำเร็จ!:**
        * [`assets/hardware/24_mims_serial_armed_popup.jpg`](assets/hardware/24_mims_serial_armed_popup.jpg) → หน้าเลือกอุปกรณ์ `Serial Configuration` (`A.R.M.E.D` / `None`)
        * [`assets/hardware/25_mims_cot_transmitting.jpg`](assets/hardware/25_mims_cot_transmitting.jpg) → เปิดสวิตช์ `Transmit CoT: Transmitting own-unit position` สำเร็จ!
        * [`assets/hardware/26_mims_broadcast_tracks.jpg`](assets/hardware/26_mims_broadcast_tracks.jpg) → ทดลองสร้าง `Test01-Trk2..Trk10` พร้อมเปิด `Broadcast`: ผลบน MacBook (`364` แพ็กเก็ต) ยังเห็นเฉพาะ `Test01` (`UDP:43211`) ยังไม่เห็น `Trk` ออก Wi-Fi (ต้องเช็กหน้า `Plugin Management` ว่าปลั๊กอินเครือข่ายใดถูกโหลดอยู่)
        * [`assets/hardware/27_mims_plugins_list_top.jpg`](assets/hardware/27_mims_plugins_list_top.jpg), [`assets/hardware/28_mims_plugins_wayren_loaded.jpg`](assets/hardware/28_mims_plugins_wayren_loaded.jpg) → หน้า **`Plugins Management` (`Loaded Plugins: 3 / 5`)** พบรายการจริงครบทั้ง 5 ตัว (รูปรายละเอียด [`29`](assets/hardware/29_plugin_info_distributed.jpg)–[`33`](assets/hardware/33_plugin_info_wayren.jpg)):
          1. `ASPIS Network (Multicast DNS)` (`builtin.network.v1`, SDK `0.1.2`) — `Not loaded` (ปิด)
          2. `Distributed Network` (`builtin.network.distributed`, libp2p PubSub, SDK `0.1.2`) — `Not loaded` (ปิด)
          3. **`CoT (Multicast XML)`** (`builtin.network.cot`, SDK `0.1.2`) — **`Loaded` (เปิด — ส่งเฉพาะ Own-unit ออก `239.255.225.160:43211`)**
          4. **`MAVLink (TCP)`** (`builtin.network.mavlink`, SDK `0.1.2`) — **`Loaded` (เปิด)**
          5. **`Wayren Network Plugin`** (`com.scytalys.plugin.wayrennetwork`, `v4.0.2-head+Release`, SDK `0.1.2`) — **`Loaded` (เปิด — ฝังตัวคุยกับ Wayren Hub อยู่ใน MIMS Ranger เลย!)**
        * [`assets/hardware/34_mims_plugins_aspis_loaded.jpg`](assets/hardware/34_mims_plugins_aspis_loaded.jpg) → สลับเปิด **`ASPIS Network (Multicast DNS)`** สำเร็จ! พบข้อมูล JSON จริงวิ่งเข้า **`UDP:43210`** ทันที (`"action":"BLUE_FRC"`)!
        * [`assets/hardware/35_inspector_live_7_tracks.png`](assets/hardware/35_inspector_live_7_tracks.png) → หน้าเว็บ Inspector (`531/531` แพ็กเก็ต) จับได้ครบ **`7` Tracks สดพร้อมกัน**: `Test01`, `Test02`, `Test01-Trk6..9` และ `Test02-Trk1`! (ส่วนพอร์ตสาย LAN `en6` ยังเป็น `0` แพ็กเก็ต)
        * **แพ็กเก็ต CoT XML จริงที่ดักจับได้บน Mac (`UDP:43211` จาก `192.168.168.93`):** `uid="Test01"`, `type="a-f-G-U-C-I"`, `lat="13.91378785"`, `lon="100.45215466"`, `hae="7.28"`, `ce="10.20"`!
  * **กล่องตัวที่ 2 — Serial `F82BE6600123` (`Wayren Hub [rev3.3 0.1.10]`):**
    * **พอร์ตบน macOS:** `/dev/cu.usbmodemF82BE66001231`
    * **ผลเช็กฮาร์ดแวร์บูต:** ชิปชาร์จ `bq25730`, ตัววัดแบต `bq76922`, USB-PD `fusb302`, Bluetooth `btmodule 00010400`, ช่อง `analog_tx ch=0/1` และ `i2s` บูตผ่านครบปกติ!
    * **ระดับแบตเตอรี่จริง:** `Est. battery %: 0` (เริ่มต้น `202 mAh`, `15184 mV` → 1 นาทีถัดมาขึ้นเป็น `204 mAh`, `15246 mV`)
    * **สถานะชาร์จตอนเสียบ Mac:** `Dpower New state: ChargerPresent` — **`Input mA: 500`, `Input mV: 4992`, `Charging mA: +126`** (ชาร์จไฟเข้าจริงแล้ว แต่เพราะ Mac จ่าย `5V 500mA` เลยขึ้นช้า แนะนำชาร์จด้วยหัวชาร์จ Type-C PD จะไวขึ้น)
* 👉 **แนวทางลงมือเกาะข้อมูลขั้นถัดไปบนโต๊ะนี้:**
  1. **ชาร์จกล่องดำด้วยหัวชาร์จ Type-C PD (เช่น หัวชาร์จ MacBook)** แล้วเสียบกลับมาเช็กกับ MacBook อีกรอบว่า `%` แบตเตอรี่เพิ่มขึ้นแล้วหรือไม่
  2. **ทางแอป MIMS (`กล่องดำ + มือถือ -> Wi-Fi -> MacBook`):** ต่อ Wi-Fi ให้ `SM-G766B` วงเดียวกับ MacBook, ล็อกอินเข้า `MIMS Ranger` (เช็กว่าผ่านหน้า `Callsign` และลงทะเบียนผ่านได้ไหม), แล้วเปิด `Settings -> Network Settings -> Enable CoT Multicast` เพื่อยิงพิกัด CoT เข้าโปรแกรมรับข้อมูลบน MacBook (`projects/blackbox_to_copv2`) ส่งต่อเข้า COPv2

---

## ชิ้นที่ 6: USB-C Multiport Hub — ORICO `PW11-10P` (สำหรับต่อ LAN + USB เข้ามือถือฐาน)
* **รูปถ่ายจริง:** [`assets/hardware/36_orico_pw11_10p_back_label.jpg`](assets/hardware/36_orico_pw11_10p_back_label.jpg), [`37_orico_pw11_10p_lan_pd_hdmi.jpg`](assets/hardware/37_orico_pw11_10p_lan_pd_hdmi.jpg), [`38_orico_pw11_10p_usbc_host.jpg`](assets/hardware/38_orico_pw11_10p_usbc_host.jpg), [`39_orico_pw11_10p_usb_a_ports.jpg`](assets/hardware/39_orico_pw11_10p_usb_a_ports.jpg)
* **ชื่อรุ่น:** ORICO Type-C 10-in-1 Docking Station (`Model: PW11-10P`)
* **พอร์ตที่มีจริงบนตัวอุปกรณ์:**
  * ขั้วต่อหลัก: USB-C Male (เสียบเข้ามือถือ `SM-G766B` / คอมพ์)
  * ช่องไฟเลี้ยง: `PD 100W` USB-C (Power Input)
  * ช่องเครือข่าย: `1 GigE` (`RJ45` Gigabit Ethernet) ✅ ใช้ต่อสาย LAN ออกจากมือถือฐานได้เลย
  * ช่อง USB Data: `3 × USB-A 3.0 (5Gbps)` ⚠️ *ต้องใช้หัวแปลง `USB-A ผู้ → USB-C เมีย` หากเสียบสายกล่องดำ `841-00004-002` (หัว USB-C) พร้อมสาย LAN*
  * ช่องภาพ & อื่นๆ: `4K HDMI`, `1080P VGA` *(หมายเหตุ: มือถือ `SM-G766B` Galaxy XCover7 Pro ไม่รองรับ DisplayPort Alt Mode ออก HDMI/VGA)*, `Micro SD`, `SD`, `Audio 3.5mm`

---

## อัปเดตข้อมูล Datasheet-HUB-v3_3 & ข้อตรวจวัดเพิ่มเติม (27 พ.ย. 2026)
* **เอกสารอ้างอิงใหม่:** `/Users/meuu/Downloads/Datasheet-HUB-v3_3.pdf` (`Wayren OÜ`, edit `2026-04-09`, 3 หน้า)
* **สเปกสำคัญ:**
  * *"Device is add-on for Wayren ICP communication software."* / NSN: `7025-38-001-5855`
  * **Ethernet Port (`Lumberg 0306 4` / Plug `0332 4`):** เดิน 4 เข็ม (`1=RX+`, `2=RX-`, `3=TX+`, `4=TX-`) จึงจับลิงก์บน Mac (`en6`) ที่ `100baseTX <full-duplex>` (ถูกต้องตามสเปกสาย 2 คู่)
  * **USB Port (`Lumberg 0306 6` / Plug `0332 6`):** เดิน 6 เข็ม (`1=CC1`, `2=VBUS`, `3=D-`, `4=GND`, `5=D+`, `6=CC2`) รองรับ USB 2.0 + USB-PD
  * **Radio/Peripheral Ports `AD1` & `AD2` (`Lumberg 0306 12` / Plug `0332 12`):** 12 เข็มครบ Analog Audio + PTT + RS-232 UART (ตัวอย่างในผัง: `Wildtalk QX`, `ICOM F101`, `BAOFENG UV5RA`)
  * **ปุ่ม Power:** มี `RGB LED indicator` | แบตเตอรี่: `5-cell 83Wh`
* **ตรวจวัด USB-PD & สถานะแบตสด (27 พ.ย. 11:08–11:13):** กล่อง `F82BE6600123` แบตอยู่ที่ `36% → 32%` (`1621 → 1483 mAh`, `17636 → 17418 mV`, `Input mV: 20160`, `Charging mA: -2788` เมื่อเสียบเข้าพอร์ต Mac) และพอร์ต `en6` รับ `Ipkts = 0` แม้กดเปิดกล่องแล้ว

---

## อัปเดตผลเทสต์สาย LAN ORICO + Wayren Singularity SDK (27 พ.ย. 2026 บ่าย)
* **คำยืนยันจากพี่อั๋น (`Aun____` ทาง LINE รูป `#40–#41`):** ส่ง `Datasheet-HUB-v3_3.pdf` และภาพเดโมภาคสนามพร้อมยืนยันว่า **ไม่มีแอป `Wayren Companion` แยก** (ฝั่งผู้ใช้เสียบกล่องดำเข้ามือถือแล้วเปิด `MIMS Ranger` ใช้งานเลย)
* **ผลทดสอบต่อมือถือ `SM-G766B` → `ORICO PW11-10P` → สาย LAN ตรงเข้า Mac (`USB 10/100 LAN 2` / `en10`) (รูป `#42–#46`):**
  * **ฝั่ง MacBook (`en10`):** IP `192.168.99.1 / 255.255.255.0` (`100baseTX <full-duplex>`, MAC `dc:04:5a:4c:f7:a4`)
  * **ฝั่งมือถือ (`eth0`):** ตั้ง `Static IP 192.168.99.2 / 255.255.255.0`, Gateway `192.168.99.1`, DNS `192.168.99.1` *(ต้องปิดสวิตช์ `Ethernet` / ถอดสาย LAN ชั่วคราวก่อนถึงกดปุ่ม `Save` ได้ ไม่เช่นนั้น Samsung One UI จะล็อกปุ่ม Save เป็นสีเทา)*
  * **ปิด Wi-Fi บนมือถือสำเร็จ (เหลือเฉพาะไอคอน `<->` Ethernet):**
    * `ping 192.168.99.2` ตอบกลับ **0.0% packet loss (`1.403–1.793 ms`)**, MAC ปลายทาง `0:e0:4c:68:0:ec`
    * ดักจับแพ็กเก็ตสดผ่านสาย LAN เข้า `192.168.99.1` ได้ครบทั้ง **ASPIS JSON (`UDP:43210` กลุ่ม `239.255.225.150`: `"action":"BLUE_FRC"`, `"trackName":"b"`, `13.91395124, 100.4518947`)** และ **CoT XML (`UDP:43211` กลุ่ม `239.255.225.160`: `uid="b"`, `hae="19.05..."`, `ce="44.5"`)**
  * **ข้อจำกัดการต่อกล่องดำเข้าช่อง `PD 100W` ของ ORICO (รูป `#46`, `#50`):** แม้ตอนเสียบเคยขึ้นป๊อปอัปขอสิทธิ์ แต่เมื่อใช้งานพร้อมสาย LAN ในหน้า `Plugin Wayren Network > Hubs` ยังขึ้นไอคอนปลั๊กขีดฆ่า (`--`) และใต้ `Serial Configuration` ไม่แสดงอุปกรณ์ — ต้องใช้ **หัวแปลง `USB-A (ผู้) ↔ USB-C (เมีย)`** เสียบสายกล่องดำเข้าช่อง `USB-A 3.0` (สีน้ำเงิน) แทนช่อง `PD 100W`
* **ค้นพบหน้าควบคุมเต็มระบบของ Wayren ฝังอยู่ใน `MIMS Ranger` (รูป `#47–#53`):**
  * เข้าจากเมนู **`⋮` > `Plugin Wayren Network`** (ไม่ต้องพึ่งแอป `Wayren Companion` แยก!)
  * แท็บ **`LICENSE` (`#51–#52`):** ขึ้นสถานะ **`• Licensed — Network sync is enabled on this device.`** (`Wayren Singularity SDK`, Licence request: `Wo/9CmyfeH0fEwAi1oRc4fFado73`)
  * แท็บ **`CONFIG > Overview` (`#49–#50`):** พบ Network groups `FO-FDC MC (ee.wayren.udp)` และ `W-FDC Modem (ee.wayren.voxwave)` (สถานะปัจจุบัน `Disabled`), การ์ด `MIMS Ranger Wayren Hub` (`• Allowed`), เมนู **`APIS` (`gRPC`, `REST`, `Endpoint`, `Add API endpoint`)**, `Router`, `Database`, `Devices`, และ **`MONITOR`**
* **คลังภาพหลักฐานเพิ่มเติมวันนี้ (`#40–#53`):**
  * `assets/hardware/40_paun_datasheet_and_demo_chat.jpg` – `53_wayren_plugin_apis_menu.jpg` (สำรองไว้ใน `Desktop/Blackbox_MIMS_COPv2_Dev_Handover/hardware_photos/` ด้วยครบชุด)





