# 🛠️ Agent Reach — Dedicated Browser, Session, Doctor & Troubleshooting

> คู่มือเจาะลึกการดูแลระบบ เบราว์เซอร์เฉพาะกิจ (`~/.agent-reach/`), การจัดการล็อกอิน, สถานะของ `doctor`, การตั้งค่า Proxy/Port และการ Rollback เวอร์ชัน

---

## 1. สถาปัตยกรรม Dedicated Browser (`CloakBrowser` / Chrome Fallback)

- **แยกพื้นที่ 100%**: ช่องทางที่ต้องใช้เบราว์เซอร์ทั้งหมดใช้โปรไฟล์กลางร่วมกันภายใต้ `~/.agent-reach/` โดย **ไม่ปิดและไม่แก้ไข** Chrome ส่วนตัวของผู้ใช้
- **ลำดับเลือก Kernel**: ใช้ `CloakBrowser` เป็นหลัก; หากดาวน์โหลด/ติดตั้งไม่สำเร็จ จะ fallback ไปใช้ Chrome ในเครื่องอัตโนมัติ (สามารถสั่งลองโหลด CloakBrowser ใหม่ภายหลังได้ด้วย `agent-reach browser setup --retry-cloak`)
- **โหมดการทำงาน & Idle Lifecycle**:
  - ปกติรันแบบ **Headless** (ไม่มีหน้าต่างเด้งรบกวน)
  - ปิดตัวเองอัตโนมัติเมื่อไม่ได้ใช้งานครบ **10 นาที** และเปิดใหม่เมื่อมีคำสั่งถัดไป
  - เปิดหน้าต่างให้เห็นเฉพาะตอนสั่ง `agent-reach login <channel>` และระหว่างที่หน้าต่าง Login เปิดอยู่ คำสั่งอื่นจะใช้หน้าต่างนั้นต่อโดยไม่ปิดทิ้ง จนกว่าผู้ใช้จะปิดหน้าต่าง
- **Concurrency & Rate Protection**:
  - รันพร้อมกันได้สูงสุด **2 งานต่อแพลตฟอร์ม** และ **4 งานรวมทุกแพลตฟอร์ม** (งานเกินจะเข้าคิวรอสูงสุด 2 นาที ถ้าเต็มตลอดจึงคืน `BUSY`)
  - การค้นหาบนแพลตฟอร์มเดียวกันถูกเว้นระยะขั้นต่ำ **10 วินาที** เสมอ
- **คำสั่งควบคุม Browser**:
  ```bash
  agent-reach browser status             # ดูสถานะเบราว์เซอร์และโปรไฟล์
  agent-reach browser setup              # เตรียม Kernel และ OpenCLI extension
  agent-reach browser setup --retry-cloak
  agent-reach browser stop               # สั่งหยุด Dedicated Browser
  agent-reach browser profiles           # ดูรายชื่อโปรไฟล์เบราว์เซอร์ที่ตรวจพบ
  agent-reach browser use <ID>           # เลือกโปรไฟล์ต้นทางที่ต้องการ
  ```

---

## 2. การจัดการ Session & การล็อกอินอย่างปลอดภัย

1. **Reuse Session อัตโนมัติ (เมื่อเชื่อมต่อ OpenCLI Bridge แล้ว)**:
   - เมื่อเข้าใช้เว็บใดครั้งแรก หาก Chrome ของผู้ใช้เชื่อมต่อ OpenCLI extension อยู่ Agent Reach จะคัดลอก **เฉพาะ Cookie ของเว็บไซต์นั้น** ไปยัง Dedicated Browser (ไม่แตะต้อง Password Store หรือเว็บอื่น)
   - สามารถสั่งนำเข้าด้วยตนเองแบบไม่เปิดหน้าต่างได้:
     ```bash
     agent-reach login <channel> --import-existing
     ```
2. **การล็อกอินโดยผู้ใช้ (`NEED_LOGIN`)**:
   - สั่งเปิดหน้าต่าง Dedicated Browser ไปยังหน้า Login:
     ```bash
     agent-reach login <channel>
     ```
   - ผู้ใช้กรอกชื่อผู้ใช้/รหัสผ่าน/สแกน QR ด้วยตัวเองเท่านั้น
   - **กรณีพิเศษ**:
     - `xueqiu`: หลังล็อกอินเสร็จให้รัน `agent-reach login xueqiu --sync`
     - `boss`: ใช้ `agent-reach browser bind boss http://127.0.0.1:<PORT>` หรือ `agent-reach login boss --new-browser` แล้วตามด้วย `agent-reach login boss --sync`
     - `linkedin` / `bilibili`: รองรับ `--native` (`agent-reach login <channel> --native`) เพื่อคง Native Session
3. **การออกจากระบบ / ล้างสิทธิ์**:
   - `agent-reach logout <channel>` — ล้าง Cookie และสถานะของช่องทางนั้น (ไม่กระทบช่องทางอื่น และจะไม่ auto-import ซ้ำโดยพลการ)
   - `agent-reach remove <channel>` — ปิดช่องทางและล้าง Storage/Cookie ของช่องทางนั้นทั้งหมด

---

## 3. ความหมายของสถานะใน `agent-reach doctor`

| สถานะ | ความหมาย | สิ่งที่ต้องทำ |
|---|---|---|
| `ready` | ผ่านการทดสอบ Live Check ภายใน 24 ชม. ล่าสุด | พร้อมใช้งานตาม action ที่ผ่าน |
| `search_ready` | การทดสอบ `search` ได้ผลลัพธ์ภายใน 24 ชม. | `read` หรือ action อื่นต้องตรวจสอบแยก |
| `unverified` | ติดตั้ง/พร้อมแล้ว แต่ยังไม่เคยรัน `check` ใน 24 ชม. | รัน `agent-reach check <channel> --text` |
| `not_added` | ช่องทางเสริมที่ยังไม่ได้เปิดใช้งาน | รัน `agent-reach add <channel>` |
| `needs_setup` | ขาดเครื่องมือ Key หรือ Bridge (ดูใน `problems`) | รัน `add` หรือทำตามขั้นตอนตั้งค่าใน `problems` |
| `needs_login` | การทดสอบล่าสุดล้มเหลวเพราะต้องล็อกอิน | ให้ผู้ใช้รัน `agent-reach login <channel>` |
| `cooldown` | อยู่ในช่วงรอปลด Rate Limit | รอตามเวลา `retry_after_seconds` |
| `broken` | การทดสอบล่าสุดล้มเหลวจากสาเหตุอื่น (เช่น SSL, Upstream) | ตรวจผล `check <channel> --text` ก่อนพิจารณา `update` |

> หากเห็น `regressed: true` ใน JSON ของ `doctor` แปลว่าช่องทางนั้นเคยผ่านมาก่อนแต่รอบล่าสุดล้มเหลว

---

## 4. การตั้งค่า Key, Proxy, CDP Port และ Skill Link

### API Keys & Proxy (ผู้ใช้กรอกใน Terminal เอง)
```bash
agent-reach configure groq-key        # สำหรับถอดเสียง YouTube / Xiaoyuzhou
agent-reach configure openai-key      # ทางเลือกสำรองสำหรับ Whisper
agent-reach configure github-token    # เพิ่ม Rate Limit ของ GitHub API
agent-reach configure proxy           # ตั้ง Proxy (ซ่อนค่า input; มีผลทุกคำสั่ง)
# หรือ pipe แบบไม่ใช้ prompt:
# agent-reach configure proxy --stdin
```
*(หมายเหตุ: ค่า `HTTPS_PROXY` ใน shell มีลำดับความสำคัญสูงกว่าค่า proxy ที่บันทึกไว้)*

### แก้ปัญหา Port ชน (`Port 9222 belongs to an unmanaged browser`)
อย่าไปปิด Chrome/เครื่องมือดีบั๊กของผู้ใช้ ให้ย้ายพอร์ต CDP ของ Agent Reach แทน:
```bash
agent-reach configure browser-port 9333
```

### แก้ปัญหา `yt-dlp` / `gh` ติด TLS / SSL บน macOS + `uv`
- อาการที่พบบ่อยใน macOS sandbox หรือ Python จาก `uv`:
  - `gh`: `tls: failed to verify certificate: x509` → `github` จะ fallback ไป `github-api` ให้อัตโนมัติ
  - `yt-dlp`: `[SSL: CERTIFICATE_VERIFY_FAILED] unable to get local issuer certificate` → ตรวจสอบ `SSL_CERT_FILE` / `REQUESTS_CA_BUNDLE` หรือติดตั้งใบรับรอง CA / ใช้ proxy/system cert ที่ถูกต้องในเครื่องก่อนรัน `agent-reach check youtube --text`

### จัดการ Skill Link ให้ AI ตัวอื่น
```bash
agent-reach skill                               # ดูพาธจริงและ symlink ทั้งหมด
agent-reach skill link <path-to-skills-dir>     # เชื่อมให้ AI ตัวอื่นเห็นสกิล
agent-reach skill unlink <path-to-skills-dir>   # ถอดการลิงก์ระดับ user-wide (กัน update มาสร้างซ้ำ)
```

---

## 5. การอัปเดต, Rollback และถอนการติดตั้ง

```bash
# ตรวจสอบเวอร์ชันใหม่โดยยังไม่เปลี่ยนเครื่อง
agent-reach update --check

# อัปเกรด Agent Reach + เครื่องมือทุกช่องทาง + Skill (ทำเมื่อผู้ใช้ตกลงเท่านั้น)
agent-reach update

# Rollback ไปเวอร์ชันก่อนหน้าหากเวอร์ชันใหม่มีปัญหา
uv tool install --force https://github.com/Panniantong/Agent-Reach/archive/refs/tags/v<previous>.zip
agent-reach update --sync-only

# ถอนการติดตั้งอย่างปลอดภัย (แสดงรายการที่จะลบก่อนเสมอ)
agent-reach uninstall --dry-run
agent-reach uninstall
```
