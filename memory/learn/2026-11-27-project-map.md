# แผนที่โปรเจ็ค แซนบล็อกดึงข้อมูล
วันที่สำรวจ: 2026-11-27
ขอบเขต: อ่านโครงสร้าง 15 โมดูล, entrypoints, core services/parsers, extension manifests, dependencies, tests และ QA records; ไม่ใช่การ audit ทุกบรรทัดหรือ live certification

## สถาปัตยกรรมจริง
เป็น modular multi-project repository รวม Python CLI, Chrome MV3 extensions, HTML studios, FastAPI/Flask services และเครื่องมือวิเคราะห์ binary ไม่มี backend/database กลางสำหรับทุกโมดูล
Root run.py ลงทะเบียน 15 โมดูลและ aliases แล้วใช้ subprocess.run กับ sys.executable โดยเปลี่ยน cwd ไปโมดูลนั้น จึงแยก import namespace src/config ตาม process ได้ แต่ใช้ Python environment เดียวกับ launcher ไม่ได้เลือก virtualenv รายโมดูลอัตโนมัติ
คำสั่ง status นับไฟล์ data และรายชื่อ HTML เท่านั้น ไม่ตรวจ service health, freshness หรือความครบถ้วนของข้อมูล
รูปแบบทั่วไป: run.py -> config/settings.py -> src/scrapers -> src/services -> data -> HTML/JSON/CSV/API

## โมดูลทั้ง 15
| โมดูล | กลไกและผลลัพธ์ที่พบ |
|---|---|
| facebook_scraper | Python Playwright persistent browser เก็บ DOM posts แล้ว regex แยกรุ่น/ราคา/แบต ส่ง JSON/CSV; มี extension อีกสายที่ใช้ service worker, IndexedDB และ JSON/XLSX/ZIP แต่ checkout นี้ขาดไฟล์ content/sidepanel ที่ manifest อ้าง |
| bma_weather_radar | อ่าน bulletin จากเว็บ กทม. และโหลด GIF เรดาร์สองสถานี บันทึก bma_radar_latest.json |
| compasia_scraper | เก็บ Shopify products/links แล้วแยก variants, รูป, ข้อความแบต/ประกัน ส่ง JSON/CSV |
| instagram_scraper | Internal web_profile_info API -> profile และ timeline edges/GraphSidecar -> ข้อมูลและรูป; ไม่มี pagination ใน scraper ที่อ่าน |
| advice_scraper | urllib + regex หา JSON-LD, SKU, ราคา, รูป 700px และสเปกย่อ |
| market_intelligence | อ่าน Apple full catalog และ CompAsia catalog; จับคู่ชื่อแบบ substring แล้วรายงาน official_price, secondhand_matches, deal_status; ยังไม่มี Facebook ingestion หรือคำนวณส่วนต่างราคาจริง |
| user_account_generator | สุ่ม persona และเขียน JSON/CSV; ไม่ได้สร้างบัญชีบนบริการภายนอกจริง |
| apple_scraper | catalog/spec/compare crawlers + media/background removal + deep assets + SQLite builder + unified catalog + HTML studio และ components React/Vue/PHP |
| rea_reverse_engineering | Python wrapper เรียก local rea binary หรือ npx -y rea-agents; มี binary/HAR/plist/dylib inspections และสคริปต์สำรวจ Wispr; package.json เป็นข้อมูล Wispr Flow จึงห้ามตีความเป็น package ของทั้ง repo |
| app_store_scraper | สคริปต์ logos/Play screenshots/App Store screenshots; standalone AppStoreScraper รองรับ iTunes lookup/search, ดาวน์โหลดหลายเธรด และ metadata |
| pydronewire | UDP control 7099, RTSP video, OpenCV optical flow; Flask web controller มี token, state/arming guards และค่าเริ่มต้น dry-run; --live จึงส่งคำสั่งจริง |
| media_downloader_extension | MV3 UI/content/background -> local companion 127.0.0.1:8765 -> Pillow/FFmpeg/ffprobe/yt-dlp -> PNG/JPG/MP4; มี native messaging และ daemon installer |
| vesselfinder_scraper | binary radar/search/location/track decoder + HTML/JSON fetch + grid scanner -> memory cache/export files -> FastAPI และ HTML studio |
| form_api_interceptor | MAIN world ดัก fetch/XHR/beacon -> ISOLATED content บันทึก fields -> service worker/session storage -> sidepanel/export/webhook -> Python Requests, Batch CSV และ Playwright generators |
| blackbox_to_copv2 | UDP multicast/TCP/HTTP -> CoT XML/NMEA/JSON parsers -> normalized tracks -> memory ring buffer + JSONL -> SSE fan-out และ optional downstream HTTP ingest |

## เส้นทางข้อมูลสำคัญ
1. Apple crawler -> variants -> SQLite categories/products/sub_models/colors/product_images/variants -> deep asset table -> unified catalog และ static JS/HTML. Unified builder ต้องมีฐานข้อมูลและ product_deep_assets อยู่ก่อน
2. Apple + CompAsia exported files -> MarketIntelligenceAnalyzer -> CSV; ไม่มี scheduler หรือ data contract กลางรับประกันว่าข้อมูลทันสมัยและเทียบรุ่น/ความจุเดียวกัน
3. Form interceptor v1.3.0: live buffer 100, APIs/session 500, saved sessions 30, debounce 250ms; merge fields ข้ามหน้าและเก็บ cookies หลาย origin; stop webhook timeout 3s. Python server รับ /api/capture และสร้างสคริปต์สามชนิด
4. VesselFinder warm-load JSON cache -> worker refresh ทุกประมาณ 120s หลังรอบงาน -> RAM และ JSON/CSV/GeoJSON/JS; ไม่พบ SQL backend สำหรับโมดูลนี้
5. Blackbox CaptureStore มี deque 200 captures และ queue 100 ต่อ SSE subscriber; track dictionary ยังไม่มี TTL; เขียน JSONL ต่อ packet; forward HTTP ใน receive path โดยตรงและมี timeout 5s

## Runtime และพอร์ต
| ระบบ | ค่าเริ่มต้น |
|---|---|
| Media companion | 127.0.0.1:8765 |
| Form webhook | 127.0.0.1:8091 |
| Drone web | 0.0.0.0:8080 (มี fallback หา port ว่าง) |
| Vessel Docker | host 8088 -> container 8000 |
| Blackbox API | 0.0.0.0:8097 |
| Blackbox UDP | 43211,43210,14000,6969 |
| Blackbox TCP | 14001,8088 |
| COPv2 downstream | localhost:8096/api/v1/tracking/positions; forwarding ปิดเป็นค่าเริ่มต้น |
Vessel Docker กับ Blackbox TCP ใช้ host port 8088 ซ้ำ จึงอาจ bind ชนกันเมื่อเปิดพร้อมกัน
Root requirements มี requests, beautifulsoup4, playwright, Pillow เท่านั้น; FastAPI/uvicorn/httpx/pydantic, Flask/OpenCV/numpy, Node/REA, FFmpeg/yt-dlp ต้องจัดตามโมดูล
พบ compose เฉพาะ VesselFinder: 1 service, data bind mount, restart policy, log rotation, healthcheck. ไม่ใช่ระบบ Docker 3-tier ทั้ง repo

## ข้อค้นพบที่มีหลักฐาน
- Facebook extension ขาด 6 paths: content/main-hook.js, content/dom-selectors.js, content/media-viewer.js, content/comment-expander.js, content/content.js, sidepanel/sidepanel.html. จึงยังโหลดใช้งานครบตาม manifest ไม่ได้
- AdviceScraper ใช้ json.loads โดยไม่มี import json; broad except กลืน NameError. การป้อน HTML fixture แบบ offline ได้ status=success แต่ name=null และ price=null แม้ fixture มีค่าครบ เป็นการตรวจแบบจำลองข้อมูล ไม่ใช่ live website test
- BMA ตั้ง status=rain_detected ทุกครั้งที่ bulletin ไม่มีข้อความ “ไม่พบกลุ่มฝน” รวมทั้งข้อความ fetch error จึงปนสถานะ failure กับ rain
- Market Intelligence functionality แคบกว่า README: ไม่มีการคำนวณส่วนลด/price distribution และไม่มี Facebook loader
- CompAsia กำหนดค่าแบต 80-100% และประกัน 1 เดือนเป็น default เมื่อหาไม่พบ; ควรแยก inferred/default จาก observed data
- Form webhook ใช้ session id จาก request ต่อเป็น path โดยตรง ยังไม่เห็น path containment validation ใน handler
- API key ปรากฏในไฟล์คำแนะนำของโปรเจ็ค; ไม่คัดลอกค่าลงรายงานนี้. Captured cookies/headers/generated code เป็นข้อมูลอ่อนไหว และ .gitignore ยังไม่ได้ครอบคลุม capture ทุกโมดูล
- Blackbox API มี wildcard CORS, listen 0.0.0.0 และ routes ingest/config/clear/probe ไม่มี authentication dependency ใน create_app ที่อ่าน; ควรจำกัดเครือข่ายก่อนเปิดใช้นอกเครื่อง/LAN ที่ไว้ใจ
- Blackbox synchronous forwarding อาจทำ receive path ช้าเมื่อ downstream ช้า; JSONL ไม่มี retention ใน CaptureStore; tracks ไม่มี expiry
- Root launcher ไม่ส่งต่อ child return code ผ่าน sys.exit จึงอาจรายงาน process สำเร็จแม้ child ล้มเหลว
- REA มี absolute Node path ของเครื่องนี้และ npx fallback ไม่ pin เวอร์ชันในคำสั่ง จึงมี portability/reproducibility risk

## หลักฐานตรวจสอบในรอบนี้
PASS: python3 run.py status รันได้และแสดง 15 โมดูล
PASS: Python AST syntax parse 129 source/test files (ไม่รวม data exports) ไม่มี syntax error; ไม่ได้พิสูจน์ runtime/import correctness
PASS: manifest referenced files ของ Form Interceptor และ Media Grabber ที่ตรวจมีครบ
PARTIAL: Facebook manifest referenced files ขาด 6 รายการ
CONFIRMED: Advice offline fixture แสดงการสูญเสีย JSON-LD fields โดยยังคืน success
NOT RUN: live scraping, authenticated session replay, extension browser E2E, drone hardware, external COPv2 forwarding, full unit/integration suites
พบ tests ของ Facebook unit/E2E, Form runtime/codegen/webhook, Media browser E2E, Drone UDP/control, Blackbox parser/socket/HTTP/SSE, REA tools แต่ยังไม่ได้รันชุดเหล่านี้
ไม่พบ .github/workflows; .github มี copilot-instructions.md
ไม่พบ qa_debug_reports/BUG_*.md รวม BUG_REPORT_INBOX.md ณ เวลาสำรวจ. COURT_VERIFIED_SEAL ลงวันที่ 2026-10-25 แต่ FIXED_REPORT_OUTBOX ระบุแก้ 2026-11-08 จึงไม่ถือเป็นผลยืนยันโค้ดปัจจุบัน
Root README ยังมีหัวข้อ 11 subprojects และตัวอย่างเมนู 9 ระบบ ขณะที่ registry จริงเป็น 15
memory เดิมโฟกัส Form v1.3.0 และ Wispr archive ไม่ใช่ภาพรวมสถานะทุกโมดูล

## แนวทางทำงานต่อ
เลือกโมดูลตามเป้าหมายและใช้ run.py ของโมดูล/alias; ติดตั้งเฉพาะ dependencies ที่จำเป็น; แยกขั้นอ่าน/แปลงข้อมูลออกจากคำสั่งส่ง request หรือควบคุมอุปกรณ์จริง
ลำดับแก้ที่เหมาะสม: คืนไฟล์ Facebook extension -> Advice import/response correctness -> data quality ของ BMA/Market/CompAsia -> secrets/path/network guards -> dependency reproducibility และ tests กลาง
รอบนี้ไม่แก้ implementation และไม่ปรับ QA seal. บันทึกเฉพาะแผนที่และบริบทความจำ
