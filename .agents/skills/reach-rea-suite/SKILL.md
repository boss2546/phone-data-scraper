---
name: reach-rea-suite
description: >-
  ชุดเครื่องมือคู่หูแบบพกพา (Portable Bundle) รวม Agent Reach (v1.6.1+ สำหรับค้นหาและอ่านข้อมูล 14 แพลตฟอร์มแบบ Read-Only)
  และ REA / rea-agents (v7.0.0+ สำหรับ Reverse Engineer ไบนารี, Electron/JS, Android APK, HAR และเว็บแอป)
  ใช้เมื่อต้องการสั่งงานทั้งการหาข้อมูล/รีลีสจากอินเทอร์เน็ตแล้วนำ Artifact/Network Capture มาผ่าโครงสร้างต่อ,
  ตรวจสุขภาพทั้งสองระบบพร้อมกัน, หรือติดตั้ง/ซิงก์ชุดสกิลและปลั๊กอินข้ามโปรเจ็คและข้ามเครื่อง
---

# 🛰️ Reach + REA Intelligence Suite (`reach-rea-suite`)

> **"หาให้เจอด้วย Agent Reach → ผ่าให้เห็นไส้ด้วย REA"** — รวมพลัง 2 เครื่องมือหลักเป็นแพ็กเดียว ใช้ได้ทุกโปรเจ็คและพกพาข้ามเครื่องได้ทันที

---

## 1. บทบาทของทั้ง 2 เครื่องมือในแพ็ก

| เครื่องมือ | เวอร์ชันมาตรฐาน | หน้าที่หลัก | สกิลเฉพาะทาง |
|---|---|---|---|
| **Agent Reach** | `v1.6.1+` (`uv` / GitHub Release) | ค้นหา & อ่าน 14 แพลตฟอร์ม (GitHub, YouTube, Bilibili, V2EX, Web, Reddit, Xiaohongshu, Twitter/X, LinkedIn, Boss, Xueqiu, Facebook, Instagram, Xiaoyuzhou) แบบ Read-Only JSON | `agent-reach-ops` |
| **REA (`rea-agents`)** | `v7.0.0+` (Node `22.23.4+` / `24.22.1+` / `26.12.1+`) | วิเคราะห์ & Decompile ไบนารี (Mach-O/ELF/PE), Electron ASAR/JS, Android APK, HAR Network Capture, Runtime Observation และ AgentEnv | `reverse-engineer-anything` |

---

## 2. Playbook แบบประสานงาน (Combined Workflows)

### Playbook A: หา Repo / Release แล้วผ่า Artifact
1. ใช้ **Agent Reach** (`agent-reach github search <query>` หรือ `agent-reach github read <owner/repo>`) เพื่อหาข้อมูล โปรเจ็ค อิชชู หรือลิงก์ Release
2. ดาวน์โหลดหรือชี้ไปยัง Binary / Archive / Package ที่ได้
3. ใช้ **REA** (`rea` CLI หรือ MCP tools `inspect_signature`, `list_architectures`, `inspect_plist`, `inspect_dylibs`, Ghidra/Hopper/Electron tools) เพื่อวิเคราะห์โครงสร้างจริง

### Playbook B: สำรวจเว็บ/แอป แล้วแกะ API & Protocol จาก HAR
1. ใช้ **Agent Reach** (`agent-reach web read <url>` หรือ `agent-reach web search <query>`) เพื่อเก็บเอกสาร API / บริบทแพลตฟอร์ม
2. ใช้ **REA** (`rea inspect-web-network-capture` หรือ CLI/MCP) แกะ HAR / Auth Flow / Endpoint Schema แล้วสรุปหลักฐานเพื่อสร้างตัวเชื่อมต่อหรือทดสอบต่อ

### Playbook C: ตรวจสุขภาพ & พกพาไปโปรเจ็คอื่น / เครื่องอื่น
```bash
# เช็กสถานะทั้ง Agent Reach + REA + Plugin + Skills ในคำสั่งเดียว
python3 run.py suite doctor

# ส่งคำสั่งตรงถึงแต่ละตัวผ่าน Suite
python3 run.py suite reach doctor --text
python3 run.py suite rea --version

# ซิงก์ Plugin + Skills เข้า Antigravity หรือส่งต่อไปโปรเจ็คอื่น
./projects/reach_rea_suite/install.sh --skills-only
./projects/reach_rea_suite/install.sh --skills-only --target /path/to/another-project

# แพ็กเป็นไฟล์ .zip พร้อมย้ายเครื่อง
python3 run.py suite pack
```

---

## 3. กฎเหล็กด้านความปลอดภัย (Combined Guardrails)

- **Agent Reach**: Read-Only 100% ห้ามโพสต์/คอมเมนต์/ขอรหัสผ่าน และ **ห้ามติดตั้งจาก PyPI** (ต้องติดตั้งจาก GitHub Release ด้วย `uv` เท่านั้น)
- **REA**: ใช้เมื่อต้องตรวจหลักฐานจาก Artifact/Binary/Runtime จริงเท่านั้น (ถ้าเป็น source repo ปกติให้อ่านโค้ดตรง ๆ), และรันบน Node `>=24.22.1` / `>=22.23.4` / `>=26.12.1`

---

## 4. สกิลลูกในแพ็ก (Sibling Skills)

- คู่มือปฏิบัติการ Agent Reach ฉบับสมบูรณ์: [agent-reach-ops](../agent-reach-ops/SKILL.md)
- คู่มือ Reverse Engineering ด้วย REA ฉบับสมบูรณ์: [reverse-engineer-anything](../reverse-engineer-anything/SKILL.md)
