# 👁️ Agent Reach — 14-Platform Read-Only Web & Social Intelligence

> โมดูลเชื่อมต่อและคู่มือการใช้งาน **Agent Reach** ([Panniantong/Agent-Reach](https://github.com/Panniantong/Agent-Reach)) ภายใน Monorepo `แซนบล็อกดึงข้อมูล` สำหรับให้ AI Agent และ CLI ค้นหา อ่านโพสต์ ดึงคอมเมนต์ ดึงซับไตเติลวิดีโอ และอ่านหน้าเว็บจาก 14 แพลตฟอร์มผ่านคำสั่งเดียว (`agent-reach`) โดยส่งออกเป็น JSON มาตรฐานและ **อ่านอย่างเดียว (Read-Only)**

---

## 🏛️ สถาปัตยกรรมและการทำงานภายใน (Architecture & Fallback Pipeline)

Agent Reach ถูกออกแบบมาแก้ปัญหาที่ AI Agent ทั่วไปเข้าถึงเว็บปิด/เว็บที่ต้องล็อกอิน/เว็บที่ติด anti-bot ไม่ได้ โดยทำงานเป็น **3 ชั้น**:

1. **Routing 3 ลำดับ (MCP -> เครื่องมือเดิมของ Agent -> Agent Reach)**:
   - ถ้า Session มี MCP ของ `agent-reach` ติดตั้งอยู่ ให้เรียก MCP ก่อน
   - ถ้าเป็นเนื้อหาสาธารณะทั่วไป ให้ใช้เครื่องมือค้นหา/อ่านเว็บเดิมของ Agent ก่อน
   - เมื่อเครื่องมือเดิมเข้าไม่ถึง ขาดเนื้อหา/คอมเมนต์/ซับไตเติล หรือเป็นแพลตฟอร์มเฉพาะ ให้เรียก `agent-reach` CLI
2. **Ordered Fallback Backends ต่อ Action**:
   - แต่ละแพลตฟอร์มจะมีรายการ Backend เรียงลำดับจากตัวหลักไปตัวสำรอง เช่น:
     - `github`: `gh` CLI → (ถ้าพัง/ไม่ล็อกอิน) fallback ไป `github-api` อัตโนมัติ
     - `web`: `jina` Reader → fallback ไป `exa`
     - `bilibili`: `bili-cli` → fallback ไป `bilibili-api`
     - `xueqiu`: `tencent` → fallback ไป `xueqiu-api`
     - `boss`: `opencli` ↔ `boss-agent-cli`
   - ช่องทางที่ยังไม่ `add` (เช่น `reddit`, `xiaohongshu`, `twitter`, `facebook`, `linkedin`, `boss`) เมื่อเรียก `search`/`read` จะลองเข้าถึงแบบ `public-web` แบบไม่ระบุตัวตนก่อน (ผลลัพธ์จะมี `backend: public-web`)
3. **Single JSON Output Contract**:
   - ทุกคำสั่ง (v1.6+) จะพิมพ์ JSON 1 ก้อนเสมอ มีโครงสร้างหลัก `schema_version`, `ok`, `action`, `result`, `error` (`code`, `message`, `hint`), และ `meta.update` (ถ้ามีเวอร์ชันใหม่)

---

## 📊 แผนที่ทั้ง 14 ช่องทาง (Verified on v1.6.1)

| ช่องทาง | ระดับ | Actions ที่รองรับ | Backends | การยืนยันตัวตน / ข้อกำหนด |
|---|---|---|---|---|
| `github` | `default` | `search`, `read` | `gh`, `github-api` | ไม่ต้องล็อกอิน (สำหรับ repo สาธารณะ) |
| `youtube` | `default` | `read`, `search`, `subtitle`, `transcribe` | `yt-dlp`, `whisper` | `transcribe` ใช้ Groq/OpenAI Key |
| `bilibili` | `default` | `search`, `read`, `hot`, `subtitle` | `bili-cli`, `bilibili-api` | `subtitle` อาจต้องล็อกอิน QR (`login bilibili`) |
| `v2ex` | `default` | `hot`, `node`, `read`, `user` | `v2ex-api` | ไม่ต้องล็อกอิน |
| `web` | `default` | `search`, `read` | `exa`, `jina` | ไม่ต้องล็อกอิน |
| `reddit` | `optional` | `search`, `read`, `subreddit` | `opencli` (+ `public-web`) | ล็อกอินผ่าน Dedicated Browser |
| `xiaohongshu` | `optional` | `search`, `read`, `comments` | `opencli` (+ `public-web`) | ล็อกอินผ่าน Dedicated Browser (คืนเฉพาะข้อความ) |
| `linkedin` | `optional` | `jobs`, `read` | `opencli` (+ `public-web`) | งานสาธารณะไม่ต้องล็อกอิน; ค้นหาในเว็บต้องล็อกอิน |
| `boss` | `optional` | `search`, `read` | `opencli`, `boss-agent-cli` (+ `public-web`) | ล็อกอินผ่าน Dedicated Browser |
| `xueqiu` | `optional` | `quote`, `search`, `hot_posts`, `hot_stocks` | `tencent`, `xueqiu-api` | ดูราคาไม่ต้องล็อกอิน; `hot_posts`/`hot_stocks` ต้องล็อกอิน |
| `xiaoyuzhou` | `optional` | `transcribe` | `groq-whisper` | ต้องตั้ง Groq Key (`configure groq-key`) |
| `twitter` | `experimental` | `search`, `profile`, `tweets`, `thread` | `opencli` (+ `public-web`) | ล็อกอินผ่าน Dedicated Browser |
| `facebook` | `experimental` | `search`, `profile` | `opencli` (+ `public-web`) | ล็อกอินผ่าน Dedicated Browser |
| `instagram` | `experimental` | `search`, `profile`, `posts` | `opencli` | ล็อกอินผ่าน Dedicated Browser |

> ระดับ `experimental` อาจเปลี่ยนโครงสร้างหน้าเว็บ/ป้องกันบอทหนักกว่ากลุ่มอื่นและอาจหยุดทำงานได้ทุกเมื่อ

---

## 🚀 วิธีใช้งาน (Quick Start)

### 1. เรียกผ่าน Root Master CLI ของโปรเจกต์
```bash
# เปิดเมนู Interactive
python3 run.py reach

# ตรวจสุขภาพทุกช่องทาง (ออฟไลน์)
python3 run.py reach doctor

# ดูรายชื่อแพลตฟอร์มและพารามิเตอร์ทั้งหมด
python3 run.py reach channels

# ทดสอบยิงจริงรายช่องทาง
python3 run.py reach check github
python3 run.py reach check v2ex

# อ่านลิงก์อัตโนมัติ (ตรวจจับช่องทางจาก URL) พร้อมบันทึกผลลง data/exports/
python3 run.py reach read https://github.com/Panniantong/Agent-Reach --save

# ค้นหา YouTube / GitHub / Web
python3 run.py reach github search "ai agent" --limit 5
python3 run.py reach web search "model context protocol" --limit 5
```

### 2. เรียกใช้คำสั่ง `agent-reach` โดยตรง
```bash
export PATH="$HOME/.local/bin:$PATH"

agent-reach version
agent-reach doctor --text
agent-reach check github --text

# เพิ่ม / ลบ ช่องทางเสริม (ติดตั้งเครื่องมือให้อัตโนมัติใน ~/.agent-reach/)
agent-reach add xiaohongshu
agent-reach remove xiaohongshu

# จัดการการล็อกอินด้วยตัวเอง (ห้ามให้ Agent ล็อกอินแทน)
agent-reach login reddit
agent-reach logout reddit

# ตั้งค่า Key / Proxy / Port (รันใน Terminal ของผู้ใช้เอง)
agent-reach configure groq-key
agent-reach configure proxy
agent-reach configure browser-port 9333

# อัปเดต / ถอนการติดตั้งแบบเช็กก่อน
agent-reach update --check
agent-reach update
agent-reach uninstall --dry-run
```

---

## 🌐 Dedicated Browser & การจัดการ Session (`~/.agent-reach/`)

- Agent Reach แยก **Dedicated Browser** (`CloakBrowser` เป็นหลัก หรือ fallback ไป Chrome ที่ติดตั้งในเครื่อง) ออกจาก Chrome ส่วนตัวของผู้ใช้ ไม่แตะต้องเบราว์เซอร์หลัก
- รันแบบ **Headless** โดยปกติ และปิดอัตโนมัติเมื่อว่างครบ 10 นาที (เปิดหน้าต่างเฉพาะตอนผู้ใช้สั่ง `agent-reach login <channel>`)
- **Concurrency & Rate Guard**: รันพร้อมกันได้สูงสุด **2 งานต่อแพลตฟอร์ม** และ **4 งานรวมทุกแพลตฟอร์ม** และเว้นระยะระหว่างการค้นหาบนแพลตฟอร์มเดียวกันอย่างน้อย **10 วินาที**
- พอร์ต CDP เริ่มต้นคือ `9222` (ถ้าชนกับโปรแกรมอื่นให้ย้ายด้วย `agent-reach configure browser-port <port>`)

---

## ⚠️ การติดตั้งและข้อควรระวังด้านความปลอดภัย

- **ห้ามติดตั้งจาก PyPI**: แพ็กเกจชื่อ `agent-reach` บน PyPI **ไม่ใช่โปรเจกต์นี้** ต้องติดตั้งจาก GitHub Release ด้วย `uv` เท่านั้น:
  ```bash
  uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip
  agent-reach setup
  ```
- **Read-Only เสมอ**: ไม่โพสต์ ไม่คอมเมนต์ ไม่กดไลก์ และไม่ส่งข้อความ
- **ห้ามส่งรหัสผ่านหรือ Cookie ในแชท**: ให้ผู้ใช้ล็อกอินด้วยตัวเองในหน้าต่างที่เปิดขึ้น และแนะนำให้ใช้บัญชีรอง (Secondary Account) สำหรับช่องทางโซเชียล
- **สกิลประจำ Workspace**: ดูคู่มือปฏิบัติการฉบับเต็มสำหรับ AI Agent ได้ที่ [`.agents/skills/agent-reach-ops/SKILL.md`](../../.agents/skills/agent-reach-ops/SKILL.md)
