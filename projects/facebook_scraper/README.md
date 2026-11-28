# 📘 Facebook Scraper & Studio Suite (v2.0.0)

โมดูลดึงข้อมูลอัจฉริยะจาก Facebook ครบวงจร ทั้ง **Chrome Extension Manifest V3 (Facebook Scraper Studio)** สำหรับใช้งานสดบนเบราว์เซอร์จริง และ **Python Automation Pipeline**

---

## 📚 เอกสารคู่มือระบบ (Documentation)
- 📖 [**USER_GUIDE.md**](./USER_GUIDE.md) - คู่มือการติดตั้งและใช้งาน Extension สำหรับผู้ใช้ทั่วไป (ภาษาไทย เข้าใจง่าย ละเอียดทุกขั้นตอน)
- 🏛️ [**ARCHITECTURE.md**](./ARCHITECTURE.md) - สถาปัตยกรรมระบบ Extension MV3, Dual-World Execution, React Fiber Traversal, และ IndexedDB Media Store
- 🔬 [**LEARNINGS.md**](./LEARNINGS.md) - ถอดบทเรียนเชิงลึกและเทคนิควิศวกรรมย้อนรอย Facebook DOM ยุค 2026 (Virtual DOM Overshoot, ปุ่มตัวเลข, Q&A "คำตอบ", Anti-Ban Pacing)

---

## ✨ ความสามารถหลัก (Features)

### 1. Facebook Scraper Studio (Chrome Extension MV3)
- **Sequential One-by-One Engine**: เลื่อนหน้าจอ โฟกัสโพสต์ทีละโพสต์ และสั่งปิด Modal ก่อนไปโพสต์ถัดไป ไม่กระโดดข้ามโพสต์สั้น
- **Deep Comments & Replies**: รองรับปุ่มตัวเลข (`8`, `17`, `23`), ระบบคำถาม-คำตอบ Q&A (`"ดูคำตอบเพิ่มเติม"`), สลับโหมดเป็น "ความคิดเห็นทั้งหมด", และคลี่การตอบกลับย่อย (Nested replies)
- **Complete Media Harvester**: ดาวน์โหลดไฟล์รูปภาพคมชัดสูงทั้งจากโพสต์หลักและรูปที่แนบในคอมเมนต์ (`cmt_*_img_*.jpg`) พร้อมสกัดวิดีโอ MP4 แท้ผ่าน React Fiber
- **In-Browser Client Export**: ส่งออกไฟล์ `.zip` ที่สร้างสดในเบราว์เซอร์ทันที โดยมีทั้ง `data.json`, `workbook.xlsx` 4 แผ่นงาน, และโฟลเดอร์รูปภาพแยกตามโพสต์ ปลอดภัยไม่ผ่านเซิร์ฟเวอร์ภายนอก

### 2. Python Automation & Data Cleaner
- **GraphQL / Post Interception**: ดักจับโพสต์จาก Facebook Groups / Pages
- **NLP Regex Extractor**: สกัดชื่อรุ่น (iPhone, iPad, Samsung Galaxy), ความจุ, ราคา (บาท), สุขภาพแบตเตอรี่ (%) และรูปภาพ
- **Multi-Format Export**: ส่งออกข้อมูลอัตโนมัติในรูปแบบ JSON สะอาด และ CSV พร้อมเปิดใน Excel

---

## 🚀 วิธีใช้งาน (Usage)

### ก. ใช้งานผ่าน Chrome Extension (แนะนำ)
1. เปิด `chrome://extensions/` บน Google Chrome แล้วเปิด Developer mode
2. คลิก **Load unpacked** แล้วเลือกโฟลเดอร์ `projects/facebook_scraper/extension`
3. เข้ากลุ่มหรือเพจ Facebook แล้วเปิด **Sidepanel**
4. เลือกโหมด **"ปลอดภัย / ช้าทีละโพสต์ (Safe Mode)"** แล้วคลิก **"เริ่ม (Start)"**

### ข. ใช้งานผ่าน Python CLI
```bash
# 1. ใช้งานผ่านเมนูแบบ Interactive
python3 run.py

# 2. คลีนไฟล์ JSON ที่มีอยู่เป็น CSV/JSON
python3 run.py parse

# 3. สั่ง Playwright ไปดึงหน้ากลุ่ม Facebook
python3 run.py "https://www.facebook.com/groups/..."
```

---

## 📁 โครงสร้างไดเรกทอรี (Directory Structure)
```
facebook_scraper/
├── extension/          # 🧩 Chrome Extension Manifest V3 (Facebook Scraper Studio)
│   ├── manifest.json   # Extension Manifest MV3
│   ├── background/     # Service Worker (State Machine & Media Fetcher)
│   ├── content/        # Content Scripts (Dual-World: main-hook & isolated crawler)
│   ├── sidepanel/      # Sidepanel UI & Live Stats Display
│   ├── lib/            # In-Browser ZIP & Excel XLSX Builders
│   └── icons/          # Extension Icons (16, 48, 128)
├── tests/              # 🧪 ชุดทดสอบอัตโนมัติ 100% (Unit 33/33, E2E Tier 1-4)
├── config/             # การตั้งค่า Headers, User session
├── data/               # โฟลเดอร์เก็บข้อมูลส่งออก CSV/JSON
├── src/                # Python Core Scraper & Cleaner
├── USER_GUIDE.md       # คู่มือผู้ใช้ฉบับสมบูรณ์
├── ARCHITECTURE.md     # เอกสารสถาปัตยกรรมระบบ
├── LEARNINGS.md        # ถอดบทเรียนเชิงลึกและเทคนิค DOM
├── requirements.txt    # แพ็กเกจ Python
└── run.py              # CLI Master Launcher
```
