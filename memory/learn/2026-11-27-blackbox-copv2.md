# Blackbox → COPv2: Detailed Architecture and Contract Review
วันที่: 2026-11-27
ขอบเขต: อ่าน source ของ bridge, parser, network listeners, store, API, inspector, CLI/config, tests, hardware/session records และ consumer ฝั่ง jdsp-web. ไม่แก้ implementation ไม่เปิดรับอุปกรณ์จริง และไม่ส่งข้อมูลไป external COPv2

## 1. เป้าหมายและขอบเขต
Bridge เป็น Python FastAPI process สำหรับรับ telemetry ที่เผยแพร่ผ่าน network อยู่แล้ว แล้วแปลงไป COPv2. ไม่มีตัวอ่าน serial telemetry ใน listener manager; discover_serial_ports เพียงแสดง device nodes. ไม่มี Wayren SDK, radio driver หรือการตั้งค่าฮาร์ดแวร์อัตโนมัติใน pipeline นี้
สองเส้นทางต้องแยกกัน: MIMS -> Wi-Fi multicast -> Mac (บันทึกเดิมระบุเคยสำเร็จ) และ Wayren HUB -> Ethernet/radio -> Mac (ยังค้างตามบันทึกเดิม)

## 2. File responsibilities
- run.py: CLI --server/--probe/--simulate, เปิด uvicorn และอ่าน runtime config
- config/settings.py: พอร์ต, multicast groups, downstream URL, mission, API key ผ่าน environment; สร้าง data folders
- src/listeners/network_probe.py: ifconfig/hostname discovery, list serial nodes, optional outbound TCP probe
- src/listeners/stream_listeners.py: threads ต่อ UDP port/TCP listener และต่อ TCP client
- src/parsers/packet_parser.py: bytes -> ParseResult -> ParsedTrack
- src/services/capture_store.py: counters, recent captures, latest tracks, JSONL, SSE subscribers และเรียก forwarding
- src/services/copv2_bridge.py: map ParsedTrack เป็น SSE position หรือ ingest record; httpx client
- src/api.py: lifecycle, UI/status/health/ingest/probe/test/config/clear/SSE routes
- web/inspector.html: static UI, status polling, EventSource, config controls
- tests/test_blackbox_bridge.py: 4 parser tests และ 2 integration tests

## 3. Startup/lifecycle/network
create_app สร้าง bridge, store และ listeners. FastAPI lifespan เริ่ม listeners และปิด listeners/client ตอน shutdown.
UDP bind 0.0.0.0 ทุกพอร์ต 43211/43210/14000/6969; join ทุก multicast group บนทุก local IPv4 interface ที่ค้นพบ ไม่ใช่ mapping group ต่อพอร์ตเฉพาะ. fallback INADDR_ANY เมื่อ join ทุก interface ไม่สำเร็จ. Interface membership ถูกกำหนดตอน start ไม่มี watcher เมื่อเปลี่ยน Wi-Fi/LAN
TCP bind 14001/8088, backlog 16, thread แยกต่อ client; recv 16384 bytes, timeout .5s; buffer flush ทั้งก้อนเมื่อพบ newline หรือ </event>, เมื่อ timeout หรือ disconnect. ยังไม่มี incremental framing แยก record พร้อมเก็บส่วนที่ยังไม่ครบ
UDP recv 65535 bytes แล้วเรียก callback synchronous. TCP ก็เรียก callback synchronous. exception จาก parser/callback ที่ไม่ใช่ socket error ไม่ถูกป้องกันใน receive loop และอาจทำ thread หยุด
bind ล้มเหลวจะ log/ใส่ error binding แต่ app ยังเปิด; /health ยังตอบ status healthy จึงไม่ใช่หลักฐานว่า listeners ทุกช่องพร้อม

## 4. Parser and normalized semantics
parse_payload decode UTF-8 replace errors; เลือก CoT ก่อน NMEA ก่อน JSON มิฉะนั้น raw_unknown. หนึ่ง payload ใช้ parser หนึ่งชนิด ไม่มีการรวมหลายชนิดในก้อนเดียว
ParsedTrack fields: serial_number/callsign/display_name, latitude/longitude, altitude_m/speed_kph/heading_deg/accuracy_m, asset_domain/equipment_type/service_branch, recorded_at/raw_type/remarks/extra
CoT: regex หา event blocks -> ElementTree -> point; uid เป็น identity; contact.callsign เป็นชื่อ; speed m/s คูณ 3.6; course modulo 360; hae/ce sentinel >=9999990 ถูกแปลง None; time/start ใช้เป็นเวลาต้นทาง. CoT stale ถูกละเลย
NMEA: รองรับ GGA/RMC, ddmm.mmmm -> decimal degrees, S/W ติดลบ, speed knots คูณ 1.852. ตรวจ checksum เฉพาะเมื่อมี *. RMC รับ status A หรือว่าง; GGA ยังไม่ตรวจ fix-quality. timestamp ใช้เวลารับ ไม่ใช่ UTC/date ใน sentence. identity fallback BB-<source-ip> จึงไม่แยกหลายอุปกรณ์หลัง gateway IP เดียว
JSON: รองรับ object, array หรือ object.positions array. aliases เช่น trackLatitude/trackLongitude, trackName/trackGuid, trackUpdatedAt. MIMS BLUE_FRC/TRK_DATA ใช้ parser เดียวกัน; ไม่ต้องตรง action จึงรับ generic JSON ได้ด้วย
JSON identity precedence: serialNumber > serial_number > deviceId > device_id > uid > hub_serial > trackName > trackGuid > id > source IP fallback. ชื่อจึงชนะ GUID. trackSpeed/speed ถูกตีความเป็น km/h โดยไม่มี unit metadata; หน่วยของแหล่งจริงต้องยืนยันก่อนใช้เป็นข้อมูลอ้างอิง
Timestamp numeric >1e11 ถือเป็น milliseconds มิฉะนั้น seconds; string ส่งผ่านโดยไม่ validate; ค่ามหาศาลทำ fromtimestamp ล้มเหลว
Domain จาก CoT/SIDC/battle dimension; AIR -> AIRCRAFT/RTAF, SEA -> SEA_SURFACE/RTN, ที่เหลือ GROUND/GROUND_VEHICLE/RTA. นี่เป็น default mapping ในโค้ด ไม่ใช่การพิสูจน์เหล่าทัพ/ประเภทอุปกรณ์จริง. SIDC เต็มไม่ได้ส่งออกใน SSE; NMEA GGA/RMC ไม่ถูกรวมเพื่อรักษาความสูง/ความเร็วข้าม sentence

## 5. CaptureStore and persistence
record_packet: parse -> build SSE/ingest preview -> lock counters/recent/latest -> append JSONL -> broadcast SSE -> synchronous optional HTTP forward
Recent capture deque maxlen 200; tracks dictionary keyed identityKey ไม่มี TTL, recordedAt order check หรือ reload จาก disk. หลาย track identity เดียวจะเขียนทับกัน; packet เก่าสามารถทับ latest ได้
Counters total_packets นับ receive callback ไม่ใช่จำนวน packet ทั้ง network (TCP framing ไม่ตรง packet); total_tracks_decoded เป็นจำนวน track records สะสม ไม่ใช่ unique devices. active_devices_count คือ unique identity ที่ยังอยู่ใน memory ไม่พิสูจน์ online
JSONL วันละไฟล์ มี metadata, decoded payload, text_preview 300 chars, hex_preview 128 bytes; ไม่เก็บ raw bytes เต็ม. disk errors ถูกกลืน; ไม่มี retention/rotation ใน store
clear ล้าง recent captures/latest tracks แต่ไม่ลบ JSONL ไม่ reset counters และไม่ส่ง SSE remove event; browser ที่ถือ marker อยู่จึงไม่ได้รับคำสั่งลบจาก endpoint นี้
SSE queue ต่อ client 100 batches; เต็มแล้วทิ้งเก่าสุด. ไม่มี event ID/replay/Last-Event-ID. subscribe แล้วส่ง initial snapshot และ live batches; keepalive ทุก 15s; disconnect unsubscribe

## 6. Output contracts
SSE envelope: {type: tracking.position.batch, missionId?: query value, positions: [...]}
Position: positionId random, sourceSystem BLACKBOX, identityType SERIAL_NUMBER, serialNumber, identityKey/normalizedIdentity BLACKBOX:SERIAL_NUMBER:<id>, callsign, displayName, assetDomain, equipmentType, channel BLACKBOX, serviceBranch, latitude,longitude,recordedAt,receivedAt; optional altitudeM/speedKph/headingDeg/accuracyM
missionId ใน SSE มาจาก query ของผู้ subscribe แล้วติดป้ายให้ทุก track; ไม่มี mission filtering/authorization และไม่ใช้ forward_config.mission_id
HTTP ingest ส่ง JSON array; deviceId,transactionId,chanel (สะกดแบบนี้),sourceSystem,serviceBranch,callsign,name,timestamp,remark,latitude,longitude,altitude,speed,heading,missionId optional. channel mapping AIR / GPS_WHITE_BOX_BOAT / GPS_WHITE_BOX. ค่าความสูง/ความเร็ว/heading ที่ไม่ทราบถูกเปลี่ยนเป็น 0 และ altitude/heading ปัดเป็น integer ต่างจาก SSE ที่ละ field
Forward ปิดค่าเริ่มต้น; httpx POST timeout 5s + x-api-key ถ้าตั้ง; ไม่มี retry/backoff/durable queue; success ตรวจ HTTP status ไม่อ่าน business acceptance. config เปลี่ยนใน memory ไม่ persist. forwarding inline อาจถ่วง listener และ HTTP event loop

## 7. Actual jdsp-web consumer
อ่าน /Users/meuu/dev/copv2/jdsp-web/src/features/planning/map-planning-v2/hooks/useGlobalTracking.ts และ trackingEventOrder.ts/trackingMarkerStore.ts/globalTrackingMapPayload.ts
- ต้อง activeMissionId มิฉะนั้นไม่เปิด stream
- โหลด GraphQL copLatestTrackingSnapshot และเปิด SSE พร้อมกัน; buffer live events ระหว่าง snapshot loading
- SSE URL จาก getEnv: runtime window.__RUNTIME_CONFIG__ ชนะ build env; fallback ใน hook ปัจจุบัน localhost:5085 (ต่างจาก bridge downstream 8096)
- เติม missionId query และ Authorization bearer เมื่อมี Keycloak token; ใช้ EventSource implementation ที่ inject fetch headers ได้
- mapper รับทั้ง long keys positions/missionId และ compact p/m. BLACKBOX/SERIAL_NUMBER อยู่ใน types และ bridge payload มี required identity fields
- ไม่มี bindingId/targetType/targetId จาก bridge -> mapper เป็น UNREGISTERED; ไม่ได้กลายเป็นหน่วย/ยุทโธปกรณ์ใน mission โดยอัตโนมัติ
- markerStore deduplicate positionId และปฏิเสธ recordedAt <= previous; เวลาที่ผิด/เก่ามีผลต่ออัปเดต
- staleAt default AIR/GROUND +120s, SEA +300s ใน mapper; ไม่ได้หมายถึงการลบ track ใน bridge
- reconnect เรียก GraphQL snapshot ใหม่; snapshot replace store. จึงควรทดสอบกรณีใช้ Bridge SSE โดยตรงแต่ backend snapshot ไม่มี track เดียวกัน
- เปลี่ยน VITE_TRACKING_SSE_URL ไป bridge จะเปลี่ยนแหล่ง live stream ของ hook นี้ทั้งตัว ไม่ได้เพิ่ม stream Blackbox ขนานกับแหล่งเดิม
- มีสองตัวเลือก: direct SSE เหมาะทดสอบการแสดงข้อมูลสด; backend ingest เหมาะรวม pipeline กลาง แต่ต้องตรวจ endpoint/auth/identity/mission persistence กับ backend จริง
ไม่พบ source ของ tracking backend ใน /Users/meuu/dev/copv2 ที่ตรวจ (พบ jdsp-web และ aircraft/marine microservices); ยังไม่ยืนยัน server acceptance หรือ DB persistence
GitNexus CLI context ใช้งานไม่ได้: No indexed repositories found. Graphify executable และ exploring skill ที่ AGENTS อ้างไม่พบ; ใช้ source inspection แทน ไม่อ้าง graph evidence

## 8. Inspector semantics
GET /api/status?limit=25 ทุก 4s และหลัง SSE event; EventSource เปิดเองหนึ่ง connection จึง sse_clients >0 ไม่พิสูจน์ COPv2 เชื่อมแล้ว
โชว์ active tracks/recent packet previews/interfaces/bindings/serial nodes/config. แสดงชื่อผ่าน escapeHtml และ payload preview ผ่าน textContent
UI บันทึก enabled/ingest_url/mission_id แต่ไม่มี API-key input ใน saveConfig; backend รองรับ key ผ่าน env/API
UI ไม่ได้วาดแผนที่ COPv2; badge SSE live เพียงบอก stream เปิด ไม่รับรองมี valid positions หรือส่งเข้า backend สำเร็จ

## 9. Proven checks (this conversation)
PASS 4 parser unit tests + real UDP -> CaptureStore -> local HTTP ingest integration = 5 tests (turn ก่อน)
PASS existing FastAPI HTTP+SSE TestClient integration = 1 test (รอบนี้), รวม existing tests 6/6 โดยรันเป็นสองชุด
PASS temporary real uvicorn/httpx test: HTTP ingest 200/1 track; SSE initial batch + mission echo; subsequent live SSE update. ใช้ generated sample CoT และ localhost port ชั่วคราว ไม่ใช่อุปกรณ์จริง และปิด server แล้ว
Edge fixtures confirmed:
- JSON object ปกติ parse 1 track
- NDJSON 2 records ในก้อนเดียว -> 0 tracks, Extra data
- trackName เดียว GUID ต่าง -> 2 parsed tracks แต่ serial_number เดียว จึงชนใน store
- GGA fix quality 0 + no checksum -> ยังได้ 1 track
- timestamp 1e100 -> OverflowError
ข้อค้นพบ TCP partial frame loss, blocking forward, clear semantics เป็น source-level analysis ยังไม่ทำ network stress/fault-injection

## 10. Historical evidence and unfinished work
SESSION_REPORT 2026-11-26 ระบุรับ 670/670 และ 7 tracks ผ่าน Wi-Fi; หมายถึงตัวนับที่ระบบเห็น ไม่ใช่หลักฐานวัด packet loss เทียบ sender. sse_clients 2 ไม่พิสูจน์ขึ้น COP map
บันทึกเดิมระบุ Wayren HUB สองกล่อง, MIMS Ranger v2.11.0, CoT 43211 และ ASPIS BLUE_FRC/TRK_DATA 43210. Wayren Ethernet ยัง 0 packets; IP/แบต/การเสียบอุปกรณ์เป็นข้อมูลวันเดิม ไม่ใช่สถานะสด
งานเชื่อมครบจริงยังต้องยืนยัน: device emitting -> receiver -> normalized track -> correct identity/mission -> backend acceptance หรือ SSE consumer -> map visibility -> reconnect/restart behavior

## 11. Priorities for later implementation (not changed now)
1. กำหนด canonical identity โดยไม่ชน/เปลี่ยนตามชื่อและข้าม CoT/ASPIS
2. TCP framing และ malformed-input isolation เพื่อไม่เสีย listener
3. รักษา raw packets เต็ม + error counters + truthful health/freshness
4. แยก forward queue/retry/retention ออกจาก receive path
5. เลือก direct SSE หรือ central ingest พร้อมยืนยัน auth/mission/binding contracts
6. ทดสอบจริงบน map และ network/hardware; อย่าแปล PASS ของ synthetic tests เป็น device certification
