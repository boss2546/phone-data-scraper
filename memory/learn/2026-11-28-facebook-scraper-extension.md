# 🧠 Oracle Knowledge Extraction: Facebook Scraper Studio V2
**Target**: `projects/facebook_scraper/extension/`  
**Date**: 2026-11-28  
**Author**: Maymint & Boss  
**Category**: Web Scraping, Chrome Extension MV3, Reverse Engineering, Facebook DOM Virtualization  

---

## 1. Executive Architecture & Mission
- **Core Goal**: สร้างระบบดูดข้อมูล Facebook (โพสต์, คอมเมนต์, รูปภาพ, วิดีโอ MP4) ที่ปลอดภัย รันบน Chrome Extension Manifest V3 โดยตรง ไม่ต้องพึ่งพา Selenium/Playwright ใน Production และผ่านการรับรองความเสถียรบน Live Facebook Group อย่างสมบูรณ์ 100%
- **Key Modules**:
  - `extension/manifest.json`: Manifest V3 ประกาศ `side_panel`, `storage`, `downloads`, `scripting`, และ Dual-World content scripts
  - `extension/content/main-hook.js`: MAIN World script อ่าน React Fiber properties (`__reactFiber$`) เพื่อดึง URL ไฟล์ MP4 วิดีโอตรง และสตรีมมิ่ง GraphQL NDJSON
  - `extension/content/content.js`: ISOLATED World Master controller ทำงานแบบ Sequential One-by-One Crawler
  - `extension/content/comment-expander.js`: ระบบขยายคอมเมนต์ สลับ "ความคิดเห็นทั้งหมด" รองรับปุ่มตัวเลข และ Q&A "คำตอบเพิ่มเติม"
  - `extension/content/media-viewer.js`: สกัดรูปภาพและวิดีโอจากทั้งโพสต์หลักและคอมเมนต์
  - `extension/background/service-worker.js`: จัดการ State Machine, ดาวน์โหลดไฟล์ Binary สื่อเข้า IndexedDB, และสร้างแพ็กเกจส่งออก
  - `extension/lib/zip-builder.js` & `xlsx-builder.js`: สร้างไฟล์ `.zip` และ `.xlsx` สดๆ บนเบราว์เซอร์

---

## 2. Technical Breakthroughs & Failure Modes Resolved

### 1) Virtual DOM Overshoot vs Micro-Stepping
- **Symptom**: การข้ามโพสต์สั้น (เช่น โพสต์ 1-2 บรรทัด) ในฟีด Facebook เมื่อสกรอลล์ลง
- **Root Cause**: Facebook Virtualizer ถอด DOM node ออกทันทีที่หลุดขอบ Viewport การสั่ง `window.scrollBy` 800px ข้ามโพสต์เตี้ยๆ ไปทั้งหมด
- **Solution**: เลื่อนฟีดทีละ 360px (`window.innerHeight * 0.45`) พร้อมหน่วงเวลาให้ React render node เสร็จก่อน

### 2) Numeric Comment Buttons & Group Q&A Formats
- **Symptom**: ไม่เปิดอ่านคอมเมนต์ในกลุ่ม หรือเปิดได้เพียงบางโพสต์
- **Root Cause**:
  1. ปุ่มคอมเมนต์ในกลุ่ม Facebook แสดงเพียงตัวเลข เช่น `"8"`, `"17"` โดยข้อความจริงอยู่ใน `aria-label="แสดงความคิดเห็นต่อโพสต์ของ..., 17 ความคิดเห็น"`
  2. โพสต์ประเภทคำถาม-คำตอบ ใช้คำว่า `"ดูคำตอบเพิ่มเติม"` แทนคำว่าความคิดเห็น
- **Solution**: รวม `txt` และ `aria-label` ในการค้นหาปุ่ม พร้อมกรองปุ่มถูกใจ/แชร์ออกอย่างเข้มงวด

### 3) Messenger / E2E Chat PIN Dialog Hijacking
- **Symptom**: เมื่อมีแชทข้อความใหม่หรือหน้าต่าง PIN เปิดขึ้นมา ระบบเลือกแชทนั้นเป็น Modal โพสต์ ทำให้ดึงคอมเมนต์ได้ 0
- **Solution**: เพิ่มฟังก์ชัน `isMessengerOrChatDialog()` ตรวจจับและคัดกรองหน้าต่างแชทออกจากการตรวจจับ Modal โพสต์

### 4) Facebook Video MP4 via React Fiber
- **Symptom**: แท็ก `<video>` ของ Facebook แสดงเป็น `src="blob:..."` นำไปดาวน์โหลดตรงไม่ได้
- **Solution**: รัน Script ใน MAIN world วนลูปอ่าน React Internal Fiber (`__reactFiber$`) สกัด property `browser_native_hd_url`, `hdSrc`, `sdSrc` ซึ่งเป็น Direct MP4 URL

---

## 3. Production Verification Benchmarks
- **Stress Test Benchmark (50 โพสต์ต่อเนื่อง)**:
  - 50/50 โพสต์ครบถ้วน (0 skipped, 0 duplicated)
  - 448 คอมเมนต์ครบทุกระดับ
  - 201 รูปภาพดาวน์โหลดสำเร็จ (0 ล้มเหลว)
  - รันยาวนาน 590 วินาที โดยไม่เกิด Memory Leak หรือเบราว์เซอร์ค้าง
- **Regression Suites**:
  - Unit Tests: 33/33 PASS
  - Tier 4 E2E Tests: 10/10 PASS
