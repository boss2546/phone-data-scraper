# สถาปัตยกรรมระบบ Facebook Scraper Studio (v2.0.0 Architecture)
> **Enterprise-Grade Client-Side Scraping Engine on Chrome Extensions Manifest V3**

---

## 🏛️ ภาพรวมสถาปัตยกรรม (High-Level Architecture)

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           Google Chrome Browser Tab                             │
│                                                                                 │
│   ┌────────────────────────────────┐     ┌──────────────────────────────────┐   │
│   │   MAIN World Content Script    │     │  ISOLATED World Content Script   │   │
│   │       (main-hook.js)           │     │   (content.js, comment-expander) │   │
│   │  - Monkey-patches window.fetch │     │   (media-viewer, dom-selectors)  │   │
│   │  - Intercepts GraphQL & NDJSON │◄───►│  - Sequential DOM Crawler        │   │
│   │  - React Fiber props inspector │ msg │  - Modal open/close controller   │   │
│   │  - Dispatches custom events    │     │  - Comment & Reply expander      │   │
│   └────────────────────────────────┘     └─────────────────┬────────────────┘   │
└────────────────────────────────────────────────────────────┼────────────────────┘
                                                             │ chrome.runtime.sendMessage
                                                             ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                       Service Worker (background.js)                            │
│  - State Machine (idle -> scraping -> paused -> completed)                      │
│  - Media Fetcher (downloads binary blobs for images & MP4 videos)               │
│  - IndexedDB Persistence (fb_scraper_media_db)                                  │
│  - Message Bus coordinating Content Script and Sidepanel                        │
└────────────────────────────┬───────────────────────────────┬────────────────────┘
                             │                               │
                             ▼                               ▼
┌────────────────────────────────────────┐       ┌────────────────────────────────┐
│      Sidepanel UI (sidepanel.js)       │       │    In-Browser Export Engine    │
│  - Real-time Stats & Thai Logs Display │       │  - xlsx-builder.js (OOXML)     │
│  - Config & Speed Mode Controller      │       │  - zip-builder.js (CRC32/Store)│
│  - Live Status Badge (completed, etc.) │       │  - Zero-server client-side dl  │
└────────────────────────────────────────┘       └────────────────────────────────┘
```

---

## 🧩 องค์ประกอบหลักของระบบ (Core Components)

### 1. Dual-World Content Script Execution
Facebook มีระบบความปลอดภัยและ Scope ที่แยก DOM ออกจาก Global JS object:
- **MAIN World (`main-hook.js`)**:
  - รันในบริบทของหน้าเว็บจริง (Page Context)
  - ดักจับ `window.fetch` และ `XMLHttpRequest` เพื่ออ่าน GraphQL response และ NDJSON สตรีมมิ่ง
  - ฟังก์ชัน `scanRealVideoFiber`: เข้าถึง React Fiber node (`__reactFiber$` / `__reactProps$`) ของ `<video>` เพื่ออ่าน URL ไฟล์ `.mp4` ต้นฉบับ (`hdSrc`, `sdSrc`, `progressive_urls`, `browser_native_hd_url`) ที่ไม่ได้แสดงใน DOM ปกติ
  - ส่งข้อมูลข้ามโลกผ่าน `window.postMessage` ไปยัง Isolated World
- **ISOLATED World (`content.js`, `dom-selectors.js`, `comment-expander.js`, `media-viewer.js`)**:
  - รันในบริบทของ Extension มีสิทธิ์เรียกใช้ `chrome.runtime` API
  - ควบคุมการเลื่อนฟีด โฟกัสโพสต์ และเปิดปิด Modal

---

### 2. Sequential Post Engine & Safe DOM Navigation
- **Virtual DOM Overshoot Guard**:
  - Facebook ใช้ Virtual List ในการเรนเดอร์ฟีด เมื่อเลื่อนหน้าจอเร็วเกินไป โพสต์จะถูก unmount ทิ้งทันที
  - ในโหมด Safe Mode ระบบจะเลื่อนหน้าจอทีละ **360px** (`window.innerHeight * 0.45`) และหน่วงเวลารอให้ React mount โพสต์เสร็จก่อน จึงไม่มีการกระโดดข้ามโพสต์สั้น
- **One-by-One Processing Loop**:
  - โฟกัสโพสต์ทีละโพสต์ด้วย `scrollIntoView`
  - ขยายข้อความ "ดูเพิ่มเติม" บนตัวโพสต์
  - ตรวจจับปุ่มคอมเมนต์ทั้งที่เป็นข้อความ และปุ่มตัวเลข (`aria-label*="ความคิดเห็น"`)
  - ขยายคอมเมนต์ครบทุกระดับ
  - ดึงรูปภาพ/วิดีโอ
  - สั่งปิดหน้าต่างโพสต์ Modal (`closeAllNewDialogs`) ก่อนที่จะก้าวไปยังโพสต์ถัดไป

---

### 3. Deep Comment & Replies Expansion Strategy
- **Sort Switcher**:
  - ค้นหาปุ่มเรียงลำดับ เช่น "เกี่ยวข้องมากที่สุด" (Most Relevant) แล้วคลิกเพื่อสลับเป็น **"ความคิดเห็นทั้งหมด" (All Comments)** ทำให้ดึงคอมเมนต์ที่โดนซ่อนทั้งหมดออกมา
- **Multi-Phase Pagination**:
  - รองรับปุ่ม `"ดูความคิดเห็นเพิ่มเติม"`, `"ดูความคิดเห็นก่อนหน้า"`, `"ดูคำตอบเพิ่มเติม"`, `"ดูคำตอบอีก"`, และ `"คำตอบ N รายการ"`
  - วนลูปคลิกต่อเนื่องและตรวจสอบจำนวนคอมเมนต์จนกว่าจะไม่มีปุ่มเปิดเหลืออยู่
- **Nested Replies Unfolding**:
  - กางการตอบกลับย่อยใต้คอมเมนต์ (`"ดูการตอบกลับ"`, `"ตอบกลับอีก"`) แบบ deduplicated ป้องกันการคลิกซ้ำ

---

### 4. Binary Media Fetching & In-Browser Export
- **Service Worker Media Fetcher**:
  - Content Script ส่ง URL รูปภาพและวิดีโอไปยัง Service Worker ผ่านข้อความ `FETCH_MEDIA_ITEM`
  - Service Worker ทำการ `fetch` binary blob โดยตรง และตรวจสอบ Magic Bytes (`0xFF 0xD8 0xFF` สำหรับ JPEG, `ftyp` สำหรับ MP4) เพื่อป้องกันการโหลดหน้า HTML หรือ Error page มาเป็นไฟล์สื่อ
  - เก็บ binary ลงใน **IndexedDB (`fb_scraper_media_db/media_blobs`)**
- **In-Memory Streaming ZIP & XLSX**:
  - `xlsx-builder.js`: สร้างไฟล์สมุดงาน Excel (.xlsx) มาตรฐาน OpenXML (OOXML) 4 แผ่นงานโดยตรงจาก JavaScript โดยไม่ต้องพึ่งไลบรารีภายนอกขนาดใหญ่
  - `zip-builder.js`: รวบรวมไฟล์ทั้งหมด บันทึก CRC32 และสร้างไฟล์ `.zip` ส่งออกผ่าน `URL.createObjectURL(blob)` ทันที
