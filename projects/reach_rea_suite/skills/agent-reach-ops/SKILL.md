---
name: agent-reach-ops
description: >-
  คู่มือปฏิบัติการฉบับสมบูรณ์สำหรับใช้งานและดูแล Agent Reach v1.6+ (Panniantong/Agent-Reach)
  เพื่อค้นหา อ่านโพสต์ คอมเมนต์ ซับไตเติลวิดีโอ ถอดเสียงพอดแคสต์ และอ่านหน้าเว็บแบบ Read-Only
  ครอบคลุมทั้ง 14 แพลตฟอร์ม (GitHub, YouTube, Bilibili, V2EX, Web, Reddit, Xiaohongshu,
  LinkedIn, Boss Zhipin, Xueqiu, Xiaoyuzhou, Twitter/X, Facebook, Instagram)
  ใช้เมื่อต้องการเรียก `agent-reach` หรือ `python3 run.py reach`, เพิ่ม/ลบช่องทาง, แก้ปัญหา
  Dedicated Browser / Session / Doctor / Update, หรือตรวจสอบขอบเขตความสามารถของแต่ละแพลตฟอร์ม
---

# 👁️ Agent Reach Operations & Architecture Skill (`agent-reach-ops`)

> คู่มือถอดสถาปัตยกรรมและวิธีใช้งาน **Agent Reach** (`v1.6.1+`) แบบเจาะลึกสำหรับ AI Agent และนักพัฒนาใน Monorepo `แซนบล็อกดึงข้อมูล`

---

## 1. สถาปัตยกรรมหลัก & กลไกการทำงาน (Architecture Overview)

1. **หลักการ 3 ชั้นในการเลือกเส้นทาง (3-Layer Routing Policy)**:
   - **ชั้นที่ 1 — MCP ก่อนเสมอ**: ตรวจดูก่อนว่า Session ปัจจุบันมี MCP tools ของ `agent-reach` (`search`, `read`, `creator_inspect`, `people_resolve`, `trend_scan`) ติดตั้งอยู่หรือไม่ ถ้ามีและครอบคลุมแพลตฟอร์มเป้าหมาย ให้เรียก MCP โดยตรง
   - **ชั้นที่ 2 — เครื่องมือสาธารณะของ Agent เอง**: สำหรับเนื้อหาสาธารณะทั่วไป ให้ใช้ Web Search / URL Fetch ของ Agent เองก่อน ถ้าได้เนื้อหาครบแล้ว ไม่ต้องสั่งเพิ่มช่องทางหรือบังคับล็อกอิน
   - **ชั้นที่ 3 — `agent-reach` CLI (Fill the Gaps)**: ใช้เมื่อเครื่องมือเดิมเข้าไม่ถึง ขาด body/comments/subtitles หรือต้องการ action เฉพาะแพลตฟอร์ม
2. **Ordered Fallback Backends (ท่อส่งแบบเรียงลำดับสำรอง)**:
   - ทุก Action มีรายการ Backend สำรองอัตโนมัติ (เช่น `github`: `gh` → `github-api`, `web`: `jina` → `exa`, `bilibili`: `bili-cli` → `bilibili-api`, `xueqiu`: `tencent` → `xueqiu-api`)
   - ช่องทางที่ยังไม่ `add` เมื่อเรียก `search`/`read` จะลองเข้าถึงแบบ `public-web` แบบไม่ระบุตัวตนก่อนเสมอ (ผลลัพธ์จะติดป้าย `backend: "public-web"`) และเลือกบังคับผ่าน `--backend public-web` หรือ `--backend <backend>` ได้
3. **Single JSON Output Contract**:
   - ทุกคำสั่ง (v1.6+) พิมพ์ JSON 1 ก้อนเป็นค่าเริ่มต้น:
     - `schema_version` (`1`), `ok` (`true`/`false`), `action`, `result`
     - `error`: `{ "code", "message", "hint" }` (อ่าน `error.hint` เพื่อดูขั้นตอนถัดไปได้ทันที)
     - `meta.update`: แจ้งเมื่อมีเวอร์ชันใหม่ (ให้แจ้งผู้ใช้ครั้งเดียวต่อการสนทนา และรอผู้ใช้ตกลงก่อนรัน `agent-reach update`)

---

## 2. ตารางคำสั่งหลัก & Wrapper ใน Monorepo (Quick Command Matrix)

> หมายเหตุ: หาก Subshell ไม่มี `~/.local/bin` ใน `PATH` ให้ใช้ `export PATH="$HOME/.local/bin:$PATH"` หรือเรียกผ่าน Wrapper `python3 run.py reach ...` ที่จัดการ `PATH` ให้อัตโนมัติ

| วัตถุประสงค์ | คำสั่งตรง (`agent-reach`) | คำสั่งผ่าน Monorepo (`run.py`) |
|---|---|---|
| ดูเวอร์ชัน & วิธีติดตั้ง | `agent-reach version` | `python3 run.py reach version` |
| ดูรายการแพลตฟอร์ม & พารามิเตอร์ | `agent-reach channels` | `python3 run.py reach channels` |
| ตรวจสุขภาพออฟไลน์ทุกช่องทาง | `agent-reach doctor --text` | `python3 run.py reach doctor` |
| ทดสอบเชื่อมต่อจริงรายช่องทาง | `agent-reach check <channel> --text` | `python3 run.py reach check <channel>` |
| อ่านลิงก์อัตโนมัติ (เดาช่องทางจาก URL) | `agent-reach read <url>` | `python3 run.py reach read <url> [--save]` |
| สั่ง Action เฉพาะแพลตฟอร์ม | `agent-reach <channel> <action> [args] [--timeout S]` | `python3 run.py reach <channel> <action> [args] [--save]` |
| เปิดใช้ / ปิด ช่องทางเสริม | `agent-reach add <channel>` / `remove <channel>` | — *(รันผ่าน `agent-reach` ตรง)* |
| ล็อกอิน / ออกจากระบบด้วยตนเอง | `agent-reach login <channel>` / `logout <channel>` | — |
| ตั้งค่า Key / Proxy / Browser Port | `agent-reach configure groq-key\|openai-key\|proxy\|github-token\|browser-port` | — |
| อัปเดต / ถอนการติดตั้ง | `agent-reach update` / `uninstall --dry-run` | — |
| จัดการ Skill Link ข้าม AI Client | `agent-reach skill` / `skill link <dir>` / `skill unlink <dir>` | — |

---

## 3. สรุปทั้ง 14 ช่องทาง (14 Channels Matrix — Verified on v1.6.1)

| ช่องทาง | ระดับ | Actions ที่รองรับ | Backends หลัก | ความต้องการ Auth / Key |
|---|---|---|---|---|
| `github` | `default` | `search`, `read` | `gh`, `github-api` | ไม่ต้องล็อกอิน (Public) |
| `youtube` | `default` | `read`, `search`, `subtitle`, `transcribe` | `yt-dlp`, `whisper` | `transcribe` ต้องมี Groq/OpenAI Key |
| `bilibili` | `default` | `search`, `read`, `hot`, `subtitle` | `bili-cli`, `bilibili-api` | `subtitle` อาจต้องล็อกอิน QR |
| `v2ex` | `default` | `hot`, `node`, `read`, `user` | `v2ex-api` | ไม่ต้องล็อกอิน |
| `web` | `default` | `search`, `read` | `exa`, `jina` | ไม่ต้องล็อกอิน |
| `reddit` | `optional` | `search`, `read`, `subreddit` | `opencli` (+ `public-web`) | ล็อกอิน Dedicated Browser |
| `xiaohongshu` | `optional` | `search`, `read`, `comments` | `opencli` (+ `public-web`) | ล็อกอิน Dedicated Browser |
| `linkedin` | `optional` | `jobs`, `read` | `opencli` (+ `public-web`) | งานสาธารณะไม่ต้องล็อกอิน; ในเว็บต้องล็อกอิน |
| `boss` | `optional` | `search`, `read` | `opencli`, `boss-agent-cli` (+ `public-web`) | ล็อกอิน Dedicated Browser |
| `xueqiu` | `optional` | `quote`, `search`, `hot_posts`, `hot_stocks` | `tencent`, `xueqiu-api` | ราคาหุ้นไม่ต้องล็อกอิน; `hot_*` ต้องล็อกอิน |
| `xiaoyuzhou` | `optional` | `transcribe` | `groq-whisper` | ต้องตั้ง Groq Key (`configure groq-key`) |
| `twitter` | `experimental` | `search`, `profile`, `tweets`, `thread` | `opencli` (+ `public-web`) | ล็อกอิน Dedicated Browser |
| `facebook` | `experimental` | `search`, `profile` | `opencli` (+ `public-web`) | ล็อกอิน Dedicated Browser |
| `instagram` | `experimental` | `search`, `profile`, `posts` | `opencli` | ล็อกอิน Dedicated Browser |

---

## 4. กฎการรับมือ Error Codes & Stop Rules

เมื่อได้ผล `ok: false` ให้ดู `error.code` แล้วปฏิบัติตามกติกาต่อไปนี้ (ห้าม retry วนลูปหรือสลับบัญชี/backend เอง):

- **`NEED_SETUP`**: ขาดเครื่องมือ, Key, หรือ Browser Connection → รัน `agent-reach doctor --text` แล้วแก้ตามปัญหา หรือ `agent-reach add <channel>`
- **`NEED_LOGIN`**: ยังไม่ล็อกอินหรือ Session หมดอายุ → ให้ผู้ใช้รัน `agent-reach login <channel>` และกรอกล็อกอินเอง (ห้ามขอรหัสผ่าน และอย่าลบ Session เมื่อเจอแค่ Network Error)
- **`RATE_LIMITED`**: โดนแพลตฟอร์มจำกัดความถี่ → **หยุดทันที** รอตาม `retry_after_seconds` ห้ามสลับ backend
- **`PLATFORM_BLOCKED`**: ติด CAPTCHA / Risk Check → **หยุดทันที** ให้ผู้ใช้แก้บนหน้าเว็บทางการด้วยตัวเอง ห้ามบายพาสหรือสลับบัญชี
- **`BUSY`**: คิวเบราว์เซอร์เต็มเกิน 2 นาที หรือผู้ใช้เปิดหน้าต่าง Login ค้างอยู่ → รอแล้วลองใหม่ภายหลัง ห้ามปิดหน้าต่างผู้ใช้
- **`UPSTREAM_BROKEN`**: เครื่องมือต้นทางหรือโครงสร้างแพลตฟอร์มเปลี่ยน → จด Error + Version, ขอความเห็นชอบผู้ใช้ก่อนรัน `agent-reach update` 1 ครั้ง ห้ามแก้ไขไฟล์ใน env ของ upstream
- **`TIMEOUT`**: ไม่ทันเวลา → เช็กด้วย `doctor --text`, เพิ่ม `--timeout SECONDS` หรือตั้ง proxy
- **`NOT_FOUND` / `BAD_INPUT`**: ลิงก์/ID ผิด หรือ argument ผิด → เช็กด้วย `agent-reach channels`

---

## 5. กฎเหล็กด้านความปลอดภัย (Security Red Lines)

1. **Read-Only 100%**: ใช้เพื่อค้นหาและอ่านเท่านั้น ห้ามโพสต์ คอมเมนต์ กดไลก์ หรือส่งข้อความ
2. **ห้ามติดตั้งจาก PyPI**: แพ็กเกจ `agent-reach` บน PyPI **ไม่ใช่โปรเจกต์นี้** ต้องติดตั้งจาก GitHub Release (`https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip`) ด้วย `uv tool install` เท่านั้น
3. **ห้ามขอล็อกอิน/รหัสผ่าน/Cookie**: ให้ผู้ใช้ล็อกอินเองผ่านหน้าต่าง Dedicated Browser และแนะนำให้ใช้บัญชีรอง (Secondary Account)
4. **ไม่แก้ไขไฟล์ระบบของ User เองโดยพลการ**: ทุกอย่างอยู่ใน `~/.agent-reach/` และก่อนถอนการติดตั้งต้องแสดง `agent-reach uninstall --dry-run` ให้ผู้ใช้ยืนยันก่อนเสมอ

---

## 6. เอกสารอ้างอิงเชิงลึก (References)

- คู่มือเจาะลึกทั้ง 14 แพลตฟอร์ม พารามิเตอร์ และข้อจำกัดรายช่องทาง: [references/channels-and-commands.md](references/channels-and-commands.md)
- คู่มือ Dedicated Browser, การ Reuse Session, Doctor Status, Proxy/Port, และ Rollback: [references/sessions-and-troubleshooting.md](references/sessions-and-troubleshooting.md)
- โมดูล Wrapper ใน Monorepo: [projects/agent_reach/README.md](../../../projects/agent_reach/README.md) และ [projects/agent_reach/src/runner.py](../../../projects/agent_reach/src/runner.py)
