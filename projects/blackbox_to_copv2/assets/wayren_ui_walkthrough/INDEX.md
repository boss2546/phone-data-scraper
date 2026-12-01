# Wayren Network Plugin — UI Walkthrough Archive (2026-11-30)

บันทึกภาพถ่ายหน้าจอจริงจากเมนู **Plugin Wayren Network** บนเครื่องสนาม (`SM-G766B`) เรียงลำดับตามหมวดเมนู เพื่อใช้ย้อนตรวจสอบและประกอบรายงานโครงการ

---

## สรุปภาพรวมการสำรวจ

| ลำดับ | หมวด / เมนูใน `Plugin Wayren Network` | โฟลเดอร์ | จำนวนภาพ | ช่วงเวลาที่ถ่าย | จุดค้นพบสำคัญ |
|---|---|---|---:|---|---|
| 01 | `CONFIG` -> `Router` | [01_config_router/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/01_config_router) | 4 | 10:13 น. | `Enabled: ON`, เป็นศูนย์กลางเก็บและส่งต่อข้อความให้ผู้ร้องขอ (`requester`) |
| 02 | `CONFIG` -> `Database` (`Router message storage`) | [02_config_database_storage/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage) | 9 | 10:20–10:21 น. | ปัจจุบันตั้งเป็น `Memory` (รองรับ `Sqlite` เช่น `./data.db`), `Delete expired messages: ON`, Docs ระบุให้ตั้งค่า `APIS -> + Endpoint` ต่อ |
| 03 | `CONFIG` -> `HUBS` -> `MIMS Ranger Wayren Hub` (`WHMUX Device`) | [03_config_hubs_whmux_device/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device) | 14 | 10:24–10:26 น. | `Allow USB connection: ON`, `Bluetooth/TTY: OFF`, `Serial Number` ยังว่าง, `Enable IP stack: ON` (*"Does not affect Ax/Dx ports."*) |
| 04 | `CONFIG` -> `HUBS` -> `+ Hub` (`Configure HUB`) | [04_config_hubs_add_hub/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub) | 9 | 10:31–10:32 น. | หน้าสร้าง/นำเข้า HUB ใหม่ (`Name`, `Description`, `Import configuration`, `Revert/Save`) และ **สังเกตพบว่าหัวข้อ `APIS` ในเมนูซ้ายตอนนี้ว่าง** |
| 05 | `CONFIG` -> `APIS` -> `gRPC` (`API Endpoint`) | [05_config_apis_grpc/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc) | 5 | 10:35–10:36 น. | `Name: gRPC`, `Type: Grpc`, `Address: 127.0.0.1:8083`, `Enabled: ON`; Docs ระบุตัวอย่าง `0.0.0.0:7070` และแนะนำ `Sync Modules` |
| 06 | `CONFIG` -> `APIS` -> `REST` (`API Endpoint`) | [06_config_apis_rest/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest) | 6 | 10:38 น. | `Name: REST`, `Description: MIMS Ranger Web UI`, `Type: Rest`, `Address: 127.0.0.1:8084`, `Enabled: ON` (ไม่มีปุ่ม Export/Delete) |
| 07 | `CONFIG` -> `APIS` -> `+ Endpoint` (`Add api endpoints`) | [07_config_apis_add_endpoint/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint) | 6 | 10:39–10:40 น. | ฟอร์มสร้าง Endpoint ใหม่: `Name`, `Description`, `Type` (`Grpc` / `Rest`), แถบ `Revert / Save`, Docs ยกตัวอย่าง `0.0.0.0:7070` |
| 08 | `CONFIG` -> `NETWORKS` -> `FO-FDC MC` (`Network group`) | [08_config_networks_fo_fdc_mc/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc) | 15 | 10:41–10:43 น. | `MIMS Ranger Multicast Group`, **`Enabled: OFF`**, Driver `ee.wayren.udp`, `225.10.67.39:14000`, `MTU 4000/700`, `Sync Frequency 10000ms` |
| 09 | `CONFIG` -> `NETWORKS` -> `W-FDC Modem` (`VoxWave`) | [09_config_networks_w_fdc_modem/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem) | 9 | 10:52 น. | **ตัวรับ-ส่งวิทยุ Analog/ICOM!** Driver `ee.wayren.voxwave`, `MTU 1000/700`, `Pre/Post Delay 500/400`, `CSMA`, `Debug Audio File: modem_trace.bin` |
| 10 | `CONFIG` -> `NETWORKS` -> `+ Network` (`Add network group`) | [10_config_networks_add_network/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network) | 7 | 10:54 น. | ฟอร์มสร้าง Network Group ใหม่: `Name`, `Description`, `Select Sync module (TAC)`, `Select profile`, ปุ่ม `Import configuration`, `Revert/Save` |
| 11 | `CONFIG` -> `Preferences` | [11_config_preferences/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/11_config_preferences) | 4 | 10:56 น. | `Theme: Light` (สลับ `DARK`), `Language: English`, **`Config level`: `Normal`** (เลือกได้ `Essentials / Normal / Advanced`) |
| 12 | `CONFIG` -> `SYNC MODULES` -> `TAC` (`Sync module`) | [12_config_sync_modules_tac/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac) | 6 | 10:58–10:59 น. | `Name: TAC`, `Enabled: ON`, หัวข้อ `Upstream` (Docs ระบุ `Set type to inproc`), แนะนำเชื่อมต่อไป `Network groups` |
| 13 | `CONFIG` -> `Overview` & `Devices` (ต่อกล่อง `F82BE6600115` แล้ว) | [13_config_overview_devices_connected/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected) | 6 | 11:07–11:10 น. | มือถือเจอครบ 5 พอร์ตของ HUB `F82BE6600115`: `A1/A2 (WH Analog)`, `D1/D2 (WH Digital)`, `ETH (WH Ethernet)` |
| 14 | `MIMS-COPv2` Diagnostic (สแกนพอร์ต `8083/8084/17070` & แฟ้ม MIMS) | [14_diagnostic_8084_and_mims_files/](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/14_diagnostic_8084_and_mims_files) | 2 | 30 พ.ย.–1 ธ.ค. | **`v2.0.3` ยืนยันสดบนมือถือ:** `8084 ping=200(pong)`, `17070 status=ok`, `W-FDC=false`, `FO-FDC=false`, `channel=[]` |

---

## 01. Router (`CONFIG -> Router`)

- ค่าที่พบ:
  - `Name`: `Plugin Wayren Network Router`
  - `Description`: ว่าง
  - `Enabled`: `ON` (`Enable router.`)
- Docs สรุป:
  - *Purpose:* *"Router is a hub that stores and provides messages to requesters."*
  - *Configuring:* *"Router needs: A name, Enable Router"*
  - *After Configuring:* *"Set up storage. (See storage tab)"*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_router_name_description_purpose.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/01_config_router/01_router_name_description_purpose.jpg) | ช่อง `Name`, `Description`, `Enabled` และ `Docs -> Purpose` |
| 02 | [02_router_enabled_on_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/01_config_router/02_router_enabled_on_tooltip.jpg) | Tooltip ของ `Enabled` (`Enable router.`) |
| 03 | [03_router_docs_configuring_requirements.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/01_config_router/03_router_docs_configuring_requirements.jpg) | `Docs -> Configuring` ข้อกำหนดการตั้งค่า Router |
| 04 | [04_router_docs_after_configuring_storage.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/01_config_router/04_router_docs_after_configuring_storage.jpg) | `Docs -> After Configuring` แนะนำให้ไปตั้งค่า `storage` ต่อ |

---

## 02. Database / Router message storage (`CONFIG -> Database`)

- ค่าที่พบ:
  - `Type`: `Memory` (ตัวเลือกที่มี: `Sqlite`, `Memory`)
  - `Database File Path`: ว่าง (ตัวอย่างใน Docs สำหรับ Sqlite: `./data.db`)
  - `Delete expired messages`: `ON` (`Delete expired messages.`)
- Docs สรุป:
  - *Purpose:* *"Storage will store data so it can be synchronized to other network nodes and provided to applications that request it."*
  - *In Memory:* *"In Memory database will loose data when application is restarted"*
  - *Sqlite:* *"Sqlite database is default choice if you wish to store ... Set Database File Path. for example ./data.db"*
  - *After Configuring:* *"Set up API for applications to use. (Press + button under AP... section)"*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_db_type_memory_default.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/01_db_type_memory_default.jpg) | ภาพรวมหน้า `Router message storage` ค่า `Type: Memory` |
| 02 | [02_db_type_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/02_db_type_tooltip.jpg) | Tooltip ของ `Type` (`Type of the storage.`) |
| 03 | [03_db_type_dropdown_sqlite_memory.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/03_db_type_dropdown_sqlite_memory.jpg) | Dropdown ของ `Type` แสดง `Sqlite` และ `Memory` (เลือกอยู่) |
| 04 | [04_db_file_path_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/04_db_file_path_tooltip.jpg) | Tooltip ของ `Database File Path` (`Storage file (database file).`) |
| 05 | [05_db_delete_expired_messages_on.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/05_db_delete_expired_messages_on.jpg) | Tooltip ของ `Delete expired messages` (`ON`) |
| 06 | [06_db_docs_configuring_two_types.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/06_db_docs_configuring_two_types.jpg) | `Docs -> Configuring` อธิบาย Database 2 ชนิด (`In Memory` และ `Sqlite`) |
| 07 | [07_db_docs_in_memory_warning.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/07_db_docs_in_memory_warning.jpg) | `Docs -> In Memory` เตือนว่าข้อมูลจะหายเมื่อรีสตาร์ตแอป |
| 08 | [08_db_docs_sqlite_example_path.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/08_db_docs_sqlite_example_path.jpg) | `Docs -> Sqlite` แนะนำตัวอย่าง `Database File Path` (`./data.db`) |
| 09 | [09_db_docs_after_configuring_api.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/02_config_database_storage/09_db_docs_after_configuring_api.jpg) | `Docs -> After Configuring` แนะนำให้ไปกด `+` ใต้หัวข้อ `APIS` |

---

## 03. HUBS -> MIMS Ranger Wayren Hub (`WHMUX Device`)

- ค่าที่พบ:
  - `Enabled`: `ON` (`Enables/disables this entire config section.`)
  - `LRF connected to D0`: `OFF` (`Enable scanning of port D0 for LRF measurements.`)
  - `LRF connected to D1`: `OFF` (`Enable scanning of port D1 for LRF measurements.`)
  - `Allow USB connection`: `ON`
  - `Allow TTY connection`: `OFF` (`Allow connecting to this hub over TTY.`)
  - `Allow Bluetooth connection`: `OFF` (`Allow connecting to this hub over Bluetooth.`)
  - `Name`: `MIMS Ranger Wayren Hub` (`Display name. Informative.`)
  - `Serial Number`: ว่าง (`Serial Number. Used to match this config section to a physical device.`)
  - `IP Settings -> Enable IP stack`: `ON` (`Enables/disables IP-related functions. Does not affect Ax/Dx ports.`)
  - `MAC Address`: ว่าง (`Ethernet MAC address to use instead of default (XX:XX:XX:XX:XX:XX).`)
  - `Enable DHCP`: `OFF`
  - `Hostname`: ว่าง (`Hostname to use during DHCP requests.`)
  - `Static IPs`: placeholder `XXX.XXX.XXX.XXX/XX` + `+ Add`
  - `Static Routes`: `+ Add` (Docs: `Subnet`, `Gateway`, `Source`)
  - ปุ่มด้านล่าง: `Export` | `Delete` (**ห้ามกด Delete**)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_whmux_enabled_lrf_d0_d1.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/01_whmux_enabled_lrf_d0_d1.jpg) | `Enabled: ON` tooltip + `LRF connected to D0/D1` + `Docs -> WHMUX Device` |
| 02 | [02_whmux_lrf_d0_tooltip_usb_on.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/02_whmux_lrf_d0_tooltip_usb_on.jpg) | Tooltip ของ `LRF connected to D0` และสวิตช์ `Allow USB connection: ON` |
| 03 | [03_whmux_lrf_d1_tooltip_usb_on_tty_off.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/03_whmux_lrf_d1_tooltip_usb_on_tty_off.jpg) | Tooltip ของ `LRF connected to D1` + `Allow USB: ON`, `Allow TTY: OFF` |
| 04 | [04_whmux_usb_tty_bluetooth_switches.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/04_whmux_usb_tty_bluetooth_switches.jpg) | สถานะสวิตช์ `USB: ON`, `TTY: OFF`, `Bluetooth: OFF` + Docs `Device IP Configuration` |
| 05 | [05_whmux_tty_tooltip_bt_name.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/05_whmux_tty_tooltip_bt_name.jpg) | Tooltip ของ `Allow TTY connection` และ `Name: MIMS Ranger Wayren Hub` |
| 06 | [06_whmux_bluetooth_tooltip_name_serial.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/06_whmux_bluetooth_tooltip_name_serial.jpg) | Tooltip ของ `Allow Bluetooth connection` + `Name`, `Serial Number` |
| 07 | [07_whmux_name_tooltip_serial.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/07_whmux_name_tooltip_serial.jpg) | Tooltip ของ `Name` (`Display name. Informative.`) |
| 08 | [08_whmux_serial_number_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/08_whmux_serial_number_tooltip.jpg) | Tooltip ของ `Serial Number` และส่วน `IP Settings` / `Static IPs` |
| 09 | [09_whmux_ip_settings_enable_ip_stack_ax_dx.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/09_whmux_ip_settings_enable_ip_stack_ax_dx.jpg) | `IP Settings` -> Tooltip ของ `Enable IP stack: ON` (*"Does not affect Ax/Dx ports."*) |
| 10 | [10_whmux_mac_address_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/10_whmux_mac_address_tooltip.jpg) | Tooltip ของ `MAC Address` และ `Enable DHCP` / `Hostname` |
| 11 | [11_whmux_enable_dhcp_tooltip.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/11_whmux_enable_dhcp_tooltip.jpg) | Tooltip ของ `Enable DHCP` + Docs `Static Routes` (`Subnet`, `Gateway`, `Source`) |
| 12 | [12_whmux_hostname_tooltip_static_ips_routes.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/12_whmux_hostname_tooltip_static_ips_routes.jpg) | Tooltip ของ `Hostname` (`Hostname to use during DHCP requests.`) |
| 13 | [13_whmux_static_ips_add_input.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/13_whmux_static_ips_add_input.jpg) | ส่วน `Static IPs` ช่องกรอก `XXX.XXX.XXX.XXX/XX` และปุ่ม `+ Add` |
| 14 | [14_whmux_static_routes_add_export_delete.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/03_config_hubs_whmux_device/14_whmux_static_routes_add_export_delete.jpg) | ส่วน `Static Routes` (`+ Add`) และปุ่ม `Export` / `Delete` ด้านล่าง |

---

## 04. HUBS -> + Hub (`CONFIG -> HUBS -> + Hub / Configure HUB`)

- ค่าที่พบ:
  - หน้าสร้างโปรไฟล์ HUB ใหม่: `Name`, `Description`, ปุ่ม **`Import configuration`** (สำหรับนำเข้าไฟล์คอนฟิกที่ `Export` ออกมา)
  - แถบด้านล่าง: **`Revert`** / **`Save`**
  - หมายเหตุสำคัญจากภาพ `01_sidebar_plus_hub_selected_configure_hub.jpg`: ในเมนูซ้ายใต้หัวข้อ **`APIS`** ไม่ปรากฏรายการ `gRPC`, `REST`, `+ Endpoint` (ซึ่งเคยเห็นในภาพวันที่ 27 พ.ย. เวลา 13:20 น.) — ต้องตรวจสอบเพิ่มเติมในขั้นถัดไป

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_sidebar_plus_hub_selected_configure_hub.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/01_sidebar_plus_hub_selected_configure_hub.jpg) | แถบเมนูซ้ายเลือก `+ Hub`, เห็นหัวข้อ `APIS` (ว่าง) และ `Preferences` |
| 02 | [02_configure_hub_name_description_revert_save.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/02_configure_hub_name_description_revert_save.jpg) | ช่อง `Name`, `Description` และแถบ `Revert / Save` |
| 03 | [03_configure_hub_import_configuration_button.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/03_configure_hub_import_configuration_button.jpg) | ปุ่ม `Import configuration` |
| 04 | [04_configure_hub_docs_mac_dhcp.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/04_configure_hub_docs_mac_dhcp.jpg) | `Docs` อธิบาย `MAC Address` และ `DHCP` |
| 05 | [05_configure_hub_docs_dhcp_hostname_static_ips.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/05_configure_hub_docs_dhcp_hostname_static_ips.jpg) | `Docs` อธิบาย `DHCP Hostname` และ `Static IP Addresses` |
| 06 | [06_configure_hub_docs_static_ips_details.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/06_configure_hub_docs_static_ips_details.jpg) | `Docs` รายละเอียด `Static IP Addresses` (enable/disable ราย IP, IPv4/IPv6) |
| 07 | [07_configure_hub_docs_static_routes_subnet.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/07_configure_hub_docs_static_routes_subnet.jpg) | `Docs` หัวข้อ `Static Routes` และพารามิเตอร์ `Subnet` |
| 08 | [08_configure_hub_docs_static_routes_params.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/08_configure_hub_docs_static_routes_params.jpg) | `Docs` พารามิเตอร์ `Subnet`, `Gateway`, `Source` |
| 09 | [09_configure_hub_docs_source_routing.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/04_config_hubs_add_hub/09_configure_hub_docs_source_routing.jpg) | `Docs` คำอธิบาย `Source: Source address for routing` |

---

## 05. APIS -> gRPC (`CONFIG -> APIS -> gRPC / API Endpoint`)

- ค่าที่พบ:
  - `Name`: `gRPC`
  - `Description`: `MIMS Ranger gRPC`
  - `Enabled`: `ON`
  - `Type`: `Grpc` (ตัวเลือกใน Docs: `Rest` หรือ `Grpc`)
  - `Address`: `127.0.0.1:8083` (ช่องสีเทา/ล็อกไว้สำหรับ `MIMS Ranger gRPC`)
- Docs สรุป (`API Endpoint`):
  - *Purpose:* *"API allows applications to send and receive data. Usually API address is documented by application."*
  - *Configuring:* *"Give API a name / Give API a type defined by your application. (Rest or Grpc) / Give API an address in format IP:PORT. Usually port is defined by application. Example 0.0.0.0:7070 / Enable API"*
  - *After Configuring:* *"Set up Sync Module (Press + button under Sync Modules)"*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_grpc_name_description_purpose.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc/01_grpc_name_description_purpose.jpg) | ช่อง `Name: gRPC`, `Description: MIMS Ranger gRPC` และ `Docs -> API Endpoint` |
| 02 | [02_grpc_enabled_on_docs_purpose.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc/02_grpc_enabled_on_docs_purpose.jpg) | สวิตช์ `Enabled: ON` และข้อความ `Purpose` |
| 03 | [03_grpc_type_address_127_0_0_1_8083.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc/03_grpc_type_address_127_0_0_1_8083.jpg) | ค่า `Type: Grpc` และ `Address: 127.0.0.1:8083` |
| 04 | [04_grpc_docs_example_0000_7070_sync_module.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc/04_grpc_docs_example_0000_7070_sync_module.jpg) | `Docs -> Configuring` ตัวอย่าง `0.0.0.0:7070` และ `After Configuring -> Sync Module` |
| 05 | [05_grpc_docs_after_configuring_sync_module.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/05_config_apis_grpc/05_grpc_docs_after_configuring_sync_module.jpg) | `Docs -> After Configuring`: แนะนำให้กด `+` ใต้ `Sync Modules` |

---

## 06. APIS -> REST (`CONFIG -> APIS -> REST / API Endpoint`)

- ค่าที่พบ:
  - `Name`: `REST`
  - `Description`: `MIMS Ranger Web UI`
  - `Enabled`: `ON`
  - `Type`: `Rest` (dropdown แสดงตัวเลือก `Grpc`, `Rest`)
  - `Address`: `127.0.0.1:8084` (ใช้สำหรับหน้า Web UI นี้โดยเฉพาะ และไม่มีปุ่ม Delete/Export ด้านล่าง)
- Docs สรุป: เหมือนหน้า `gRPC` (`API Endpoint` — ตัวอย่าง `0.0.0.0:7070` และ *After Configuring: Set up Sync Module (Press + button under Sync Modules)*)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_rest_name_description_web_ui.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/01_rest_name_description_web_ui.jpg) | `Name: REST`, `Description: MIMS Ranger Web UI` และ `Docs -> Purpose` |
| 02 | [02_rest_enabled_on_type_rest.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/02_rest_enabled_on_type_rest.jpg) | สวิตช์ `Enabled: ON` และ `Type: Rest` |
| 03 | [03_rest_address_127_0_0_1_8084.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/03_rest_address_127_0_0_1_8084.jpg) | ค่า `Address: 127.0.0.1:8084` |
| 04 | [04_rest_type_dropdown_grpc_rest.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/04_rest_type_dropdown_grpc_rest.jpg) | Dropdown ของ `Type` (`Grpc`, `Rest`) |
| 05 | [05_rest_address_docs_example_0000_7070.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/05_rest_address_docs_example_0000_7070.jpg) | ท้ายฟอร์ม `Address` และ `Docs` ตัวอย่าง `0.0.0.0:7070` |
| 06 | [06_rest_bottom_docs_after_configuring_sync_module.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/06_config_apis_rest/06_rest_bottom_docs_after_configuring_sync_module.jpg) | ด้านล่างสุดของหน้า `REST` (ไม่มีปุ่ม `Export/Delete`) |

---

## 07. APIS -> + Endpoint (`CONFIG -> APIS -> + Endpoint / Add api endpoints`)

- ค่าที่พบ:
  - ฟอร์มเพิ่ม API Endpoint ใหม่: `Name`, `Description`, `Type` (`Grpc` / `Rest`) และแถบด้านล่าง `Revert` / `Save`
  - Docs สรุปเหมือนหน้า `API Endpoint` (`Example 0.0.0.0:7070`, `Enable API`, และ *After Configuring: Set up Sync Module (Press + button under Sync Modules)*)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_add_endpoint_name_description_revert_save.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/01_add_endpoint_name_description_revert_save.jpg) | ช่อง `Name`, `Description` และแถบ `Revert / Save` |
| 02 | [02_add_endpoint_description_type_blank.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/02_add_endpoint_description_type_blank.jpg) | ช่อง `Description` และ `Type` (ยังไม่เลือกค่า) |
| 03 | [03_add_endpoint_type_dropdown_grpc_rest.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/03_add_endpoint_type_dropdown_grpc_rest.jpg) | Dropdown `Type` แสดง `Grpc` และ `Rest` |
| 04 | [04_add_endpoint_docs_configuring_name_type.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/04_add_endpoint_docs_configuring_name_type.jpg) | `Docs -> Configuring` ข้อกำหนด `Name` และ `Type` |
| 05 | [05_add_endpoint_docs_ip_port_0000_7070.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/05_add_endpoint_docs_ip_port_0000_7070.jpg) | `Docs -> Configuring` ตัวอย่าง `IP:PORT` (`0.0.0.0:7070`) และ `Enable API` |
| 06 | [06_add_endpoint_docs_after_configuring_sync_module.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/07_config_apis_add_endpoint/06_add_endpoint_docs_after_configuring_sync_module.jpg) | `Docs -> After Configuring` แนะนำให้ไปตั้ง `Sync Modules` ต่อ |

---

## 08. NETWORKS -> FO-FDC MC (`CONFIG -> NETWORKS -> FO-FDC MC / Network group`)

- ค่าที่พบ (`MIMS Ranger Multicast Group`):
  - `Description`: `MIMS Ranger Multicast Group`
  - `Enabled`: `OFF` *(ปิดอยู่ — เป็นวง UDP Multicast สำหรับ IP Network)*
  - `Crypto`: `Enabled: OFF`, `Crypto Key`: ว่าง
  - `Filters`: `Enabled: OFF`, `Filter list`: ว่าง
  - `Transport`:
    - `Driver`: `ee.wayren.udp`
    - `Version`: `*`
    - `Cooldown (ms)`: ว่าง
    - `Maximum MTU`: `4000`, `Desired MTU`: `700`
    - `Bind Address`: `0.0.0.0:14000`
    - `Destination Address`: `225.10.67.39:14000`
    - `Multicast TTL`: `5`, `Multicast Group`: `225.10.67.39`, `Multicast Interface Address`: `auto`
    - `HUB Ethernet Port (Optional)`: ว่าง
  - `Tunables`:
    - `Allowed Collision Probability`: `0.01`
    - `Sync Frequency (ms)`: `10000`
    - `Sync Deadline (ms)`: ว่าง
    - `Support message expiry`: `OFF`
    - `Invert sync priority`: `OFF`
  - `Advanced Parameters`: ยุบไว้ (ยังไม่ได้เปิดดู) | ปุ่มด้านล่าง: `Export` | `Delete`
- Docs สรุป (`Network group`):
  - *Purpose:* *"Connection can be established between nodes in IP networks or when using serial/voxwave, between analog radios."*
  - *Transport Section:* *"Select Driver. udp for IP networks, voxwave if you are using a voxwave modem, and serial for others."*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_sidebar_networks_fo_fdc_mc_w_fdc_modem.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/01_sidebar_networks_fo_fdc_mc_w_fdc_modem.jpg) | เมนูซ้ายหมวด `NETWORKS`: `FO-FDC MC`, `W-FDC Modem`, `+ Network` และ `Preferences` |
| 02 | [02_fofdc_name_description_multicast_group.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/02_fofdc_name_description_multicast_group.jpg) | `Name` tooltip + `Description: MIMS Ranger Multicast Group` |
| 03 | [03_fofdc_enabled_off_docs_ip_serial_voxwave.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/03_fofdc_enabled_off_docs_ip_serial_voxwave.jpg) | สวิตช์ `Enabled: OFF` และ Docs ระบุ IP / serial / voxwave |
| 04 | [04_fofdc_crypto_disabled_key.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/04_fofdc_crypto_disabled_key.jpg) | หมวด `Crypto` (`Enabled: OFF`, `Crypto Key`) |
| 05 | [05_fofdc_filters_disabled_search_channel.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/05_fofdc_filters_disabled_search_channel.jpg) | หมวด `Filters` (`Enabled: OFF`, `Filter list`) |
| 06 | [06_fofdc_transport_driver_ee_wayren_udp.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/06_fofdc_transport_driver_ee_wayren_udp.jpg) | `Transport` -> `Driver: ee.wayren.udp`, `Version: *` |
| 07 | [07_fofdc_transport_version_cooldown_mtu.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/07_fofdc_transport_version_cooldown_mtu.jpg) | `Version`, `Cooldown (ms)`, `Maximum MTU` |
| 08 | [08_fofdc_transport_mtu_4000_700_bind.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/08_fofdc_transport_mtu_4000_700_bind.jpg) | `Maximum MTU: 4000`, `Desired MTU: 700` |
| 09 | [09_fofdc_transport_bind_14000_dest_225_10_67_39.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/09_fofdc_transport_bind_14000_dest_225_10_67_39.jpg) | `Bind Address: 0.0.0.0:14000`, `Destination: 225.10.67.39:14000` |
| 10 | [10_fofdc_transport_dest_ttl5_multicast_group.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/10_fofdc_transport_dest_ttl5_multicast_group.jpg) | `Destination Address`, `Multicast TTL: 5` |
| 11 | [11_fofdc_transport_mc_group_auto_iface_hub_port.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/11_fofdc_transport_mc_group_auto_iface_hub_port.jpg) | `Multicast Group: 225.10.67.39`, `Interface: auto`, `HUB Ethernet Port` |
| 12 | [12_fofdc_tunables_advanced_export_delete.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/12_fofdc_tunables_advanced_export_delete.jpg) | หัวข้อ `Tunables`, `Advanced Parameters`, ปุ่ม `Export / Delete` |
| 13 | [13_fofdc_tunables_collision_001_sync_10000ms.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/13_fofdc_tunables_collision_001_sync_10000ms.jpg) | `Allowed Collision Probability: 0.01`, `Sync Frequency: 10000` |
| 14 | [14_fofdc_tunables_sync_freq_deadline_expiry.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/14_fofdc_tunables_sync_freq_deadline_expiry.jpg) | `Sync Frequency (ms)`, `Sync Deadline (ms)`, `Support message expiry` |
| 15 | [15_fofdc_tunables_expiry_invert_priority_advanced.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/08_config_networks_fo_fdc_mc/15_fofdc_tunables_expiry_invert_priority_advanced.jpg) | `Support message expiry: OFF`, `Invert sync priority: OFF`, `Advanced Parameters` |

---

## 09. NETWORKS -> W-FDC Modem (`CONFIG -> NETWORKS -> W-FDC Modem`)

- ค่าที่พบ (ส่วน `Transport` ของวิทยุอนาล็อก VoxWave — ยังไม่ได้ถ่ายส่วนบนสุด `Name/Enabled/Crypto/Filters` และส่วน `Tunables/Advanced` ที่ยุบไว้):
  - `Driver`: `ee.wayren.voxwave` (`Version: *`, `Cooldown (ms)`: ว่าง)
  - `Maximum MTU`: `1000`, `Desired MTU`: `700`
  - `Device`: ว่าง
  - `Pre Delay`: `500`, `Post Delay`: `400`
  - `CSMA Timeslot Duration`: `100`, `CSMA Slot Claiming Probability`: `0.1`, `CSMA Cooldown`: `4000`
  - `Carrier Detection Method`: `emulate`, `Carrier Free Delay`: `3000`
  - `Debug Audio File`: `modem_trace.bin`
  - `Receiver Noise Threshold`: Slider อยู่ฝั่งขวาสุด
  - `Receiver Max Gain`: Slider อยู่ฝั่งซ้ายสุด

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_wfdc_driver_ee_wayren_voxwave_version.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/01_wfdc_driver_ee_wayren_voxwave_version.jpg) | `Driver: ee.wayren.voxwave`, `Version: *` |
| 02 | [02_wfdc_cooldown_maximum_mtu_1000.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/02_wfdc_cooldown_maximum_mtu_1000.jpg) | `Cooldown (ms)` (ว่าง) และ `Maximum MTU: 1000` |
| 03 | [03_wfdc_mtu_1000_700_device.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/03_wfdc_mtu_1000_700_device.jpg) | `Maximum MTU: 1000`, `Desired MTU: 700` |
| 04 | [04_wfdc_device_pre_delay_500_post_delay.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/04_wfdc_device_pre_delay_500_post_delay.jpg) | `Device` (ว่าง) และ `Pre Delay: 500` |
| 05 | [05_wfdc_post_delay_400_csma_timeslot_100.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/05_wfdc_post_delay_400_csma_timeslot_100.jpg) | `Post Delay: 400`, `CSMA Timeslot Duration: 100` |
| 06 | [06_wfdc_csma_prob_01_cooldown_4000.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/06_wfdc_csma_prob_01_cooldown_4000.jpg) | `CSMA Slot Claiming Probability: 0.1`, `CSMA Cooldown: 4000` |
| 07 | [07_wfdc_carrier_detect_emulate_free_delay_3000.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/07_wfdc_carrier_detect_emulate_free_delay_3000.jpg) | `Carrier Detection Method: emulate`, `Carrier Free Delay: 3000` |
| 08 | [08_wfdc_debug_audio_modem_trace_bin_noise_threshold.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/08_wfdc_debug_audio_modem_trace_bin_noise_threshold.jpg) | `Debug Audio File: modem_trace.bin` และ `Receiver Noise Threshold` |
| 09 | [09_wfdc_receiver_max_gain_tunables_advanced.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/09_config_networks_w_fdc_modem/09_wfdc_receiver_max_gain_tunables_advanced.jpg) | `Receiver Max Gain` และแถบ `Tunables` / `Advanced Parameters` |

---

## 10. NETWORKS -> + Network (`CONFIG -> NETWORKS -> + Network / Add network group`)

- ค่าที่พบ:
  - ฟอร์มเพิ่มวงเครือข่ายใหม่: `Name`, `Description`, `Select Sync module` (ค่าเริ่มต้นที่แสดงคือ `TAC`), `Select profile`, ปุ่ม `Import configuration`, และแถบ `Revert` / `Save`
  - Docs สรุปเหมือนหน้า `Network group` (*udp for IP networks, voxwave if you are using voxwave modem, and serial for others*)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_add_network_name_description_revert_save.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/01_add_network_name_description_revert_save.jpg) | `Name`, `Description`, แถบ `Revert / Save` |
| 02 | [02_add_network_select_sync_module_tac.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/02_add_network_select_sync_module_tac.jpg) | ช่อง `Select Sync module` แสดงค่า `TAC` |
| 03 | [03_add_network_select_sync_module_profile.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/03_add_network_select_sync_module_profile.jpg) | `Select Sync module (TAC)` และ `Select profile` |
| 04 | [04_add_network_select_profile_import_config.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/04_add_network_select_profile_import_config.jpg) | ช่อง `Select profile` และปุ่ม `Import configuration` |
| 05 | [05_add_network_docs_driver_udp_voxwave_serial.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/05_add_network_docs_driver_udp_voxwave_serial.jpg) | `Docs -> Configuring` คำอธิบาย `udp / voxwave / serial` |
| 06 | [06_add_network_docs_enable_after_configuring.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/06_add_network_docs_enable_after_configuring.jpg) | `Docs` ข้อกำหนดเปิด Network group และ `After Configuring` |
| 07 | [07_add_network_docs_verify_connection.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/10_config_networks_add_network/07_add_network_docs_verify_connection.jpg) | `Docs -> After Configuring` (`Verify if data connection between nodes work.`) |

---

## 11. Preferences (`CONFIG -> Preferences`)

- ค่าที่พบ (`Docs` ปิดใช้งานเป็นสีเทาในหน้านี้):
  - `Theme`: Light (มีปุ่มสลับ `DARK`)
  - `Language`: `English`
  - `Config level`: **`Normal`** (Slider มี 3 ระดับ: `Essentials` / `Normal` / `Advanced`)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_preferences_theme_dark_language_english.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/11_config_preferences/01_preferences_theme_dark_language_english.jpg) | `Theme` (สวิตช์ `DARK`) และ `Language: English` |
| 02 | [02_preferences_language_config_level_advanced.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/11_config_preferences/02_preferences_language_config_level_advanced.jpg) | `Language: English` และ `Config level` ด้านบน (`Advanced`) |
| 03 | [03_preferences_config_level_normal_selected.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/11_config_preferences/03_preferences_config_level_normal_selected.jpg) | `Config level` ตำแหน่งปัจจุบันอยู่ที่ **`Normal`** |
| 04 | [04_preferences_config_level_essentials.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/11_config_preferences/04_preferences_config_level_essentials.jpg) | `Config level` ด้านล่าง (`Essentials`) |

---

## 12. SYNC MODULES -> TAC (`CONFIG -> SYNC MODULES -> TAC`)

- ค่าที่พบ:
  - `Name`: `TAC`
  - `Description`: ว่าง, `Callsign`: ว่าง
  - `Enabled`: `ON`
  - `Upstream`: ยุบไว้ (Docs ระบุ *"Set type to inproc (under Upstream section)"*)
- Docs สรุป (`Sync module`):
  - *Purpose:* *"Sync Module is responsible of synchronizing data between network nodes."*
  - *Configuring:* *"Give Sync Module a name / Set type to inproc (under Upstream section) / Enable Sync Module"*
  - *After Configuring:* *"Set up a network group. (Press + button under Network groups)"*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_sidebar_sync_modules_tac_preferences.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/01_sidebar_sync_modules_tac_preferences.jpg) | เมนูซ้ายแสดง `SYNC MODULES -> TAC` เหนือ `Preferences` |
| 02 | [02_tac_name_description_purpose.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/02_tac_name_description_purpose.jpg) | `Name: TAC`, `Description` และ `Docs -> Sync module / Purpose` |
| 03 | [03_tac_description_callsign_configuring.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/03_tac_description_callsign_configuring.jpg) | ช่อง `Callsign` และ `Docs -> Configuring` |
| 04 | [04_tac_enabled_on_upstream_docs_inproc.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/04_tac_enabled_on_upstream_docs_inproc.jpg) | `Enabled: ON`, แถบ `Upstream`, และคำอธิบาย `inproc` |
| 05 | [05_tac_upstream_collapsed_after_configuring.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/05_tac_upstream_collapsed_after_configuring.jpg) | `Upstream` (ยุบอยู่) และ `After Configuring -> Network group` |
| 06 | [06_tac_docs_setup_network_group.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/12_config_sync_modules_tac/06_tac_docs_setup_network_group.jpg) | `Docs -> After Configuring` (`Set up a network group.`) |

---

## 13. Overview & Devices ขณะต่อกล่อง Wayren HUB จริง (`F82BE6600115`)

- ค่าที่พบหลังเสียบต่อมือถือกับ Wayren HUB `F82BE6600115` (ตรวจพบเวลา `Today 11:07`):
  - `A1 port of HUB F82BE6600115` (`WH Analog` / `WH_ANALOG Devices`)
  - `A2 port of HUB F82BE6600115` (`WH Analog`)
  - `D1 port of HUB F82BE6600115` (`WH Digital`)
  - `D2 port of HUB F82BE6600115` (`WH Digital`)
  - `ETH port of HUB F82BE6600115` (`WH Ethernet` / `WH_ETH Devices`)
  - *(ทุกพอร์ตแสดงสถานะ `MAC address missing` ซึ่งเป็นปกติของ virtual/multiplexed port ในแอป)*

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_overview_devices_hub_F82BE6600115_all_5_ports.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/01_overview_devices_hub_F82BE6600115_all_5_ports.png) | หน้า `Overview -> Devices` เห็นครบทั้ง 5 พอร์ตของ `F82BE6600115` |
| 02 | [02_devices_wh_analog_A1_F82BE6600115.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/02_devices_wh_analog_A1_F82BE6600115.png) | รายละเอียด `WH_ANALOG Devices -> A1 port of HUB F82BE6600115` |
| 03 | [03_devices_wh_analog_A2_F82BE6600115.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/03_devices_wh_analog_A2_F82BE6600115.png) | รายละเอียด `A2 port of HUB F82BE6600115` |
| 04 | [04_devices_wh_digital_D1_F82BE6600115.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/04_devices_wh_digital_D1_F82BE6600115.png) | รายละเอียด `D1 port of HUB F82BE6600115` |
| 05 | [05_devices_wh_digital_D2_F82BE6600115.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/05_devices_wh_digital_D2_F82BE6600115.png) | รายละเอียด `D2 port of HUB F82BE6600115` |
| 06 | [06_devices_wh_eth_ETH_F82BE6600115.png](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/13_config_overview_devices_connected/06_devices_wh_eth_ETH_F82BE6600115.png) | รายละเอียด `WH_ETH Devices -> ETH port of HUB F82BE6600115` |

---

## 14. ผลสแกนจากปุ่ม Diagnostic ในแอป `MIMS-COPv2` (`8083 / 8084` & แฟ้ม MIMS)

- ผลที่ตรวจพบบนเครื่องจริง (`SM-G766B`):
  - `TCP Loopback เปิดอยู่: 8083, 8084` *(แอป `MIMS-COPv2` เชื่อมต่อถึงพอร์ต Wayren ทั้งสองได้จริง!)*
  - `HTTP 127.0.0.1:8083` และ `127.0.0.1:8084`: ทุก path ที่เดาไว้ตอบ `404` *(ต้องตรวจสอบ path / proto route จริงของ Wayren Singularity)*
  - ไฟล์ใน `/storage/emulated/0/MIMS Ranger/`:
    - `license/device_uuid.txt` (`36B`), `license.txt` (`582B`)
    - `plugins/com.scytalys.plugin.wayrennetwork/persistent-config.json` (`28,036B`)
    - `plugins/com.scytalys.plugin.wayrennetwork/license.pem` (`545B`)
    - `lastKnownPositions/lastKnownPositions.xml` (`578B`)
    - `MissionPlans/mission_plan_DM-261130_110530.JSON` (`207B`)

| # | ไฟล์ภาพ | สิ่งที่บันทึกในภาพ |
|---|---|---|
| 01 | [01_mims_copv2_diagnostic_8083_8084_and_files.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/14_diagnostic_8084_and_mims_files/01_mims_copv2_diagnostic_8083_8084_and_files.jpg) | ผลสแกนพอร์ต `8083/8084` และรายการไฟล์ในโฟลเดอร์ `MIMS Ranger/` (`v2.0.2`) |
| 02 | [02_mims_copv2_v203_diagnostic_8084_17070.jpg](file:///Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/blackbox_to_copv2/assets/wayren_ui_walkthrough/14_diagnostic_8084_and_mims_files/02_mims_copv2_v203_diagnostic_8084_17070.jpg) | ผลสแกนจาก `v2.0.3`: `8084 ping: 200 (pong)`, `17070 W-FDC=false / FO-FDC=false`, `channel=[]` |

---

## รายการเมนูที่กำลังไล่ตรวจต่อ
- [ ] ขยายดู `Upstream` ในหน้า `TAC` (ดูตัวเลือกใน `Upstream` เช่น `inproc` / ค่าอื่นๆ)
- [ ] `W-FDC Modem` ส่วนบนสุด (`Enabled`, `Crypto`, `Filters`)
- [ ] แท็บ **`MONITOR`** (`Devices`, `History`, หน้าสถานะต่างๆ)
