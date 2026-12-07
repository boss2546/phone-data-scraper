# 🛰️ Reach + REA Intelligence Suite (`reach-rea-suite`)

> แพ็กเกจรวมพลังระหว่าง **Agent Reach (`v1.6.1+`)** และ **REA / `rea-agents` (`v7.0.0+`)** แบบครบวงจร — ติดตั้งเป็น **Global Antigravity Plugin** เพื่อใช้งานข้ามทุกโปรเจ็คในเครื่อง และสามารถ **พกพาเป็น `.zip` ไปติดตั้งเครื่องใหม่หรือโปรเจ็คอื่นได้ทันทีในคำสั่งเดียว**

---

## 📦 สิ่งที่แพ็กรวมอยู่ในชุดนี้

| องค์ประกอบ | พาธในแพ็กเกจ | หน้าที่ |
|---|---|---|
| **Antigravity Plugin Manifest** | `plugin.json` | ประกาศปลั๊กอิน `reach-rea-suite` สำหรับ Antigravity IDE |
| **MCP Config** | `mcp_config.json` | ลงทะเบียน MCP Server `reach-rea-suite-rea` (`rea-agents@7.0.0`) |
| **Always-On Routing Rule** | `rules/AGENTS.md` | กฎแนะนำ AI ให้เลือกใช้ Agent Reach / REA / Combined Workflow อัตโนมัติ |
| **3 Skills ครบชุด** | `skills/reach-rea-suite/`, `skills/agent-reach-ops/`, `skills/reverse-engineer-anything/` | สกิลหลัก + คู่มือ Agent Reach + คู่มือ REA (`8 references`) |
| **Unified Python CLI** | `run.py`, `src/suite.py` | ตรวจสุขภาพรวม (`doctor`), สั่ง `reach`/`rea`, `sync`, และ `pack` เป็น `.zip` |
| **One-Command Installer** | `install.sh` | สคริปต์ติดตั้งครบชุดบน macOS / Linux |

---

## 🚀 วิธีใช้งาน & พกพาไปใช้ที่อื่น

### 1. ใช้งานในโปรเจ็คนี้ผ่าน Root CLI
```bash
# ตรวจสุขภาพทั้ง Agent Reach + REA + Plugin ในคำสั่งเดียว
python3 run.py suite doctor

# ส่งคำสั่งถึง Agent Reach ผ่าน Suite
python3 run.py suite reach doctor --text
python3 run.py suite reach github search "ai agent" --limit 5

# ส่งคำสั่งถึง REA ผ่าน Suite (เลือก Node 24+ ที่รองรับให้อัตโนมัติ)
python3 run.py suite rea --version
python3 run.py suite rea inspect-signature /bin/ls --format json

# ซิงก์ Plugin + Skills และแพ็กเป็น .zip
python3 run.py suite sync
python3 run.py suite pack
```

### 2. ส่งต่อชุดสกิลเข้าโปรเจ็คอื่นบนเครื่องเดียวกัน
```bash
./projects/reach_rea_suite/install.sh --skills-only --target /path/to/another-project
```
*(ส่วน Antigravity Plugin ที่ `~/.gemini/config/plugins/reach-rea-suite/` จะทำงานให้อัตโนมัติในทุกโปรเจ็คอยู่แล้ว)*

### 3. ย้ายไปติดตั้งเครื่องใหม่ (macOS / Linux)
1. ก๊อปไฟล์ `projects/reach_rea_suite/data/reach-rea-suite-v1.0.0.zip` ไปยังเครื่องเป้าหมาย
2. แตกไฟล์แล้วรันคำสั่งเดียว:
   ```bash
   unzip reach-rea-suite-v1.0.0.zip
   cd reach-rea-suite
   ./install.sh
   ```
   ตัวติดตั้งจะลง `uv` + `agent-reach` (จาก GitHub Release เท่านั้น ห้ามลงจาก PyPI) + `rea-agents@latest` (เช็ก Node `22.23.4+`/`24.22.1+`/`26.12.1+`) พร้อมซิงก์ Plugin และ Skills ให้ครบถ้วนทันที!
