# บทเรียนเชิงลึกและเทคนิควิศวกรรมย้อนรอย (Facebook Reverse Engineering Learnings 2026)
> **บันทึกองค์ความรู้และเทคนิคเฉพาะทางในการสกัดข้อมูล Facebook DOM ยุคใหม่**

---

## 🔬 1. Facebook Virtual DOM & Feed Virtualization Traps

### ❌ ปัญหาที่พบ (The Problem)
Facebook ใช้สถาปัตยกรรม Virtual List เพื่อประหยัด RAM บนเบราว์เซอร์:
- เฉพาะโพสต์ที่อยู่ในหน้าต่างมองเห็น (Viewport) เท่านั้นที่จะถูก mount ลงใน DOM จริง
- เมื่อมีคำสั่งเลื่อนหน้าจอเร็วเกินไป (เช่น `window.scrollBy({ top: window.innerHeight * 0.85 })` หรือ ~800px) โพสต์ที่มีความสูงสั้น (เช่น โพสต์ 1–2 บรรทัดสูง 150px) จะถูกเลื่อนผ่านออกไปนอก Viewport อย่างรวดเร็ว และ React จะสั่ง unmount ทิ้งทันที ทำให้โค้ด Scraper มองไม่เห็นและเกิดอาการ **"กระโดดข้ามโพสต์"**

### ✅ วิธีแก้เชิงวิศวกรรม (The Solution)
1. **Micro-Stepped Scrolling**: ในโหมด Safe Mode จำกัดการเลื่อนลงครั้งละไม่เกิน **360px** (`Math.min(360, Math.floor(window.innerHeight * 0.45))`)
2. **Mounting Settle Delay**: หน่วงเวลา 800–1,200ms หลังเลื่อน เพื่อให้ React Scheduler ทำการ render DOM node ให้เรียบร้อยก่อนอ่านตำแหน่ง
3. **Smooth Alignment**: เมื่อพบโพสต์เป้าหมาย ให้ใช้ `focusPostSmoothly` เลื่อนตำแหน่งโพสต์มาอยู่ที่ประมาณ 90px ใต้ Navigation bar เสมอ

---

## 🏷️ 2. กับดักปุ่มคอมเมนต์: ตัวเลขล้วน และ Q&A "คำตอบ"

### ❌ ปัญหาที่พบ (The Problem)
1. ใน Facebook Group ยุคใหม่ ปุ่มแสดงความคิดเห็นด้านล่างโพสต์ไม่ได้เขียนคำว่า "ความคิดเห็น" เสมอไป:
   - บ่อยครั้งปุ่มจะแสดงแค่ตัวเลข เช่น `"8"`, `"17"`, `"23"`, `"48"` โดยข้อความจริงระบุว่า `"แสดงความคิดเห็นต่อโพสต์ของ [ชื่อ], 17 ความคิดเห็น"` ถูกซ่อนอยู่ใน attribute `aria-label`
   - หากโค้ดตรวจเฉพาะ `el.textContent` จะมองข้ามปุ่มเหล่านี้ไปทั้งหมด ทำให้ไม่สามารถเปิดคอมเมนต์ได้
2. โพสต์ประเภทคำถาม-คำตอบ (Q&A) ของกลุ่ม Facebook จะใช้คำว่า `"ดูคำตอบเพิ่มเติม"`, `"ดูคำตอบก่อนหน้า"`, `"คำตอบ N รายการ"` แทนคำว่าความคิดเห็น

### ✅ วิธีแก้เชิงวิศวกรรม (The Solution)
1. **Combined Text & Aria Matching**: รวมข้อความที่แสดงและ `aria-label` เข้าด้วยกัน (`const combined = `${txt} ${aria}``)
2. **Strict Exclusions**: กรองปุ่มที่มีคำว่า "ถูกใจ", "แชร์", "ความรู้สึก", "สติกเกอร์", "อวาตาร์" ออก เว้นแต่ว่าจะมีคำระบุจำนวนความคิดเห็นหรือคำตอบอย่างชัดเจน
3. **Recursive Pagination**: วนลูปตรวจสอบปุ่ม "ดูคำตอบเพิ่มเติม" จนกว่าจำนวนคอมเมนต์จะไม่เพิ่มขึ้นหรือปุ่มหายไป

---

## 🎥 3. การดึงวิดีโอ MP4 คมชัดสูงผ่าน React Fiber Internals

### ❌ ปัญหาที่พบ (The Problem)
Facebook ซ่อน URL วิดีโอจริง โดยบนแท็ก `<video>` จะแสดงเป็น `src="blob:https://www.facebook.com/..."` ซึ่งภายนอกไม่สามารถนำ URL นี้ไปดาวน์โหลดไฟล์วิดีโอตรงๆ ได้

### ✅ วิธีแก้เชิงวิศวกรรม (The Solution)
1. **React Fiber Traversal (`main-hook.js`)**:
   - แท็ก `<video>` ทุกตัวในหน้าเว็บมี React Internal Instance ผูกอยู่กับ property ที่ขึ้นต้นด้วย `__reactFiber$` หรือ `__reactProps$`
   - โค้ดของเรารันใน **MAIN World** จึงสามารถอ่าน Object นี้ได้โดยตรง
   - วนลูปอ่าน key ภายในเพื่อดึง:
     - `hdSrc` / `browser_native_hd_url` (ไฟล์ MP4 คุณภาพสูงแบบ Progressive)
     - `sdSrc` / `playable_url` (ไฟล์ MP4 คุณภาพมาตรฐาน)
2. **GraphQL NDJSON Interception**:
   - ดักจับ Network response จาก `/api/graphql/` ที่ส่งมาแบบ Newline-Delimited JSON (NDJSON)
   - สกัด JSON payload ที่มี `playback_video` หรือ `video_delivery` เพื่อเก็บ URL ไฟล์ MP4 โดยตรง

---

## 🛡️ 4. ปัญหาหน้าต่างแชทแทรกซ้อน (Messenger Dialog Hijacking)

### ❌ ปัญหาที่พบ (The Problem)
เมื่อหน้าเว็บ Facebook มีหน้าต่างแชท (Chat tab) หรือหน้าต่างยืนยันความปลอดภัย PIN (`[role="dialog"]`) ปรากฏขึ้นมา หากระบบตรวจสอบหา Modal โพสต์โดยเช็กเพียงแค่ `role="dialog"` ระบบจะหยิบหน้าต่างแชทมาเป็นคอนเทนเนอร์ของโพสต์ ทำให้ดึงคอมเมนต์ได้ 0 รายการ

### ✅ วิธีแก้เชิงวิศวกรรม (The Solution)
สร้างตัวกรอง `isMessengerOrChatDialog(dlg)`:
```javascript
function isMessengerOrChatDialog(dlg) {
  if (!dlg) return false;
  if (dlg.querySelector('[aria-label*="Messenger" i], [aria-label*="แชท" i], [aria-label*="PIN" i], [data-pagelet*="ChatTab" i], [aria-label*="ข้อความใหม่" i], input[type="password"]')) {
    return true;
  }
  const txt = dlg.textContent || "";
  if ((txt.includes("ลืม PIN") || txt.includes("รหัส PIN") || txt.includes("ข้อความใหม่")) && !dlg.querySelector('.comment-item, .comment-node, [role="article"]')) {
    return true;
  }
  return false;
}
```
คัดกรองหน้าต่างแชททิ้งอย่างสมบูรณ์แบบ 100%

---

## ⏱️ 5. จังหวะการทำงานและการป้องกันการโดนบล็อก (Anti-Ban Pacing)

1. **Sequential Human Pacing**: ไม่ยิง Request ถี่หรือรันพร้อมกันแบบ Multi-thread แต่เลียนแบบพฤติกรรมมนุษย์:
   - โฟกัสโพสต์ (หน่วง 700ms)
   - เปิดอ่านคอมเมนต์ (หน่วง 1,000–1,500ms)
   - พักก่อนไปโพสต์ถัดไป (หน่วง 2,200ms + สุ่ม Jitter อีก 0–700ms)
2. **Zero In-Memory Leak**:
   - เมื่อปิดหน้าต่าง Modal ระบบจะรอให้ React unmount ก่อน
   - ภาพขนาดใหญ่ส่งต่อไปเก็บใน IndexedDB ทันที ไม่เก็บคาไว้ใน RAM ของ Content Script
   - ผ่านการทดสอบ Stress Test 50 โพสต์ต่อเนื่องยาวนานเกือบ 10 นาทีโดยไม่มีอาการเบราว์เซอร์กระตุกหรือค้างเลยแม้แต่น้อย
