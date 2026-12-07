# 📋 Agent Reach — คู่มือคำสั่งและขอบเขตความสามารถทั้ง 14 แพลตฟอร์ม

> เอกสารนี้อ้างอิงจากผลตรวจสอบจริงของ `agent-reach channels` และ `capability_summary` ใน **Agent Reach v1.6.1**
> คำสั่งทุกรูปแบบรองรับ `--timeout SECONDS` และสามารถเลือก Backend เฉพาะได้ด้วย `--backend <name>` (หรือ `--backend public-web`)

---

## 1. กฎการประเมินผลลัพธ์ (Completeness Rules)

- **Snippets / Page Shell / Comment Count / Subtitle Track List** ≠ เนื้อหาจริง (`body`, `comments`, `subtitles`) — ให้รายงานตรงตามสิ่งที่ดึงได้จริงเท่านั้น
- หากผู้ใช้ข้ามการล็อกอิน ให้ส่งมอบผลลัพธ์จาก `public-web` ที่ได้มาแล้ว ห้ามเดาหรือแต่งข้อมูลที่ขาดหาย
- ช่องทางที่ยังไม่ `add` (กลุ่ม `optional` / `experimental`) สามารถลอง `search` / `read` แบบสาธารณะได้ผ่าน `public-web` (ถ้าช่องทางนั้นประกาศ `public_web` prefix ไว้)

---

## 2. รายละเอียดรายแพลตฟอร์ม (All 14 Channels)

### 🟢 กลุ่ม Default (พร้อมใช้ทันทีหลัง `agent-reach setup`)

#### 1) `github` — GitHub Repositories, Issues & PRs
- **Actions**:
  - `agent-reach github search <query> [--limit 5]`
  - `agent-reach github read <owner/repo | repo/issue/PR URL>`
- **Backends**: `["gh", "github-api"]`
- **หมายเหตุ**: ถ้า `gh` CLI ในเครื่องติดปัญหา auth หรือ TLS (`x509`), Agent Reach จะสลับไปใช้ `github-api` อัตโนมัติ (Repository สาธารณะใช้งานได้โดยไม่ต้องล็อกอิน)

#### 2) `youtube` — YouTube Videos, Subtitles & Whisper Transcription
- **Actions**:
  - `agent-reach youtube read <url_or_id>` — ชื่อคลิป ช่อง วันที่ และคำอธิบาย
  - `agent-reach youtube search <query> [--limit 5]`
  - `agent-reach youtube subtitle <url_or_id> [--lang "zh-Hans,zh,en,en-orig"]` — ดึงซับไตเติล (manual หรือ auto-captions)
  - `agent-reach youtube transcribe <url_or_id>` — ถอดเสียงเป็นข้อความผ่าน `whisper` (ใช้โควตา Groq/OpenAI Key)
- **Backends**: `yt-dlp`, `whisper`
- **ข้อจำกัด**: ไม่มี action `comments` แยก; การมีรายชื่อแทร็กซับไม่การันตีว่ามีเนื้อหาซับจริง; บน macOS/uv ถ้าระบบ SSL certificate ของ Python ขาดอาจขึ้น `CERTIFICATE_VERIFY_FAILED` (ดูวิธีตรวจแก้ใน `sessions-and-troubleshooting.md`)

#### 3) `bilibili` — Bilibili Videos, Trending & Subtitles
- **Actions**:
  - `agent-reach bilibili search <query> [--limit 5]` (`bili-cli`)
  - `agent-reach bilibili read <target>` (`bili-cli`, `bilibili-api`)
  - `agent-reach bilibili hot [--limit 10]` (`bili-cli`, `bilibili-api`)
  - `agent-reach bilibili subtitle <target>` (`bili-cli`)
- **หมายเหตุ**: `bili-cli` (v0.6.2) ถูกติดตั้งไว้ในพื้นที่ส่วนตัวของ Agent Reach; `subtitle` อ่านซับจากวิดีโอส่วนแรก (1P) และอาจต้องสแกน QR ล็อกอิน (`agent-reach login bilibili`)

#### 4) `v2ex` — V2EX Forum Topics & Users
- **Actions**:
  - `agent-reach v2ex hot [--limit 10]`
  - `agent-reach v2ex node <node_name> [--limit 10]` (เช่น `python`, `programmer`, `jobs`)
  - `agent-reach v2ex read <topic_url_or_id>`
  - `agent-reach v2ex user <username>`
- **Backends**: `["v2ex-api"]` (ไม่ต้องล็อกอิน)

#### 5) `web` — Universal Web Search & Clean Reader (Fallback)
- **Actions**:
  - `agent-reach web search <query> [--limit 5]` (`exa`)
  - `agent-reach web read <url>` (`jina`, `exa`)
- **หมายเหตุ**: ใช้เป็นตัวเสริมเมื่อเครื่องมืออ่านเว็บหลักของ Agent ใช้งานไม่ได้ หรือถูกบล็อก

---

### 🟡 กลุ่ม Optional (เปิดใช้งานด้วย `agent-reach add <channel>`)

#### 6) `reddit` — Reddit Posts, Comments & Subreddits
- **Actions**:
  - `agent-reach reddit search <query> [--limit 5]` (`opencli`, `public_web`: `reddit.com/r/`)
  - `agent-reach reddit read <post_url_or_id>` (`opencli`, `public_web`: `reddit.com/r/`, `redd.it/`)
  - `agent-reach reddit subreddit <name> [--limit 10]` (`opencli`)
- **หมายเหตุ**: `read` คืนเฉพาะโพสต์และคอมเมนต์ชั้นบนที่โหลดได้ ไม่การันตี full comment tree และไม่มี action โพสต์

#### 7) `xiaohongshu` — Xiaohongshu Notes & Comments
- **Actions**:
  - `agent-reach xiaohongshu search <query> [--limit 5]` (`opencli`, `public_web`: `xiaohongshu.com/explore/`, `xiaohongshu.com/search_result/`, `xhslink.com/`)
  - `agent-reach xiaohongshu read <url_or_id>` (`opencli`, `public_web` เดียวกัน)
  - `agent-reach xiaohongshu comments <url_or_id> [--limit ...]` (`opencli`)
- **ข้อจำกัดสำคัญ**: `read` คืนเฉพาะคำอธิบายข้อความ (Text only) — **ห้าม** อ้างว่าเข้าใจรูปภาพหรือวิดีโอของโพสต์

#### 8) `linkedin` — LinkedIn Jobs & Job Details
- **Actions**:
  - `agent-reach linkedin jobs <query> [--location LOCATION] [--limit 5]` (`opencli`, `public_web`: `linkedin.com/jobs/view/`)
  - `agent-reach linkedin read <job_url>` (`opencli`, `public_web`: `linkedin.com/jobs/view/`)
- **หมายเหตุ**: ตำแหน่งงานสาธารณะลองดึงผ่านเว็บได้โดยไม่ล็อกอิน; การค้นหาในระบบ (`--backend opencli`) ใช้ session ล็อกอิน (ไม่รับประกันการดึง profile รายบุคคลหรือ feed)

#### 9) `boss` — Boss Zhipin Jobs & JD
- **Actions**:
  - `agent-reach boss search <query> [--city CITY] [--limit 5]` (`opencli`, `boss-agent-cli`, `public_web`: `zhipin.com/job_detail/`)
  - `agent-reach boss read <job_url_or_id>` (`boss-agent-cli`, `opencli`, `public_web`: `zhipin.com/job_detail/`)
- **ข้อจำกัดสำคัญ**: หากผลค้นหามี `salary_encoded=true` **ห้ามเดาตัวเลขเงินเดือน** ให้เปิดอ่านรายละเอียดงานด้วย `boss read <link>` เพื่ออ่านค่าจริง; สำหรับ Boss ต้องผูกหน้า CDP หรือใช้ `login boss --new-browser` ตามคู่มือ session

#### 10) `xueqiu` — Xueqiu Stock Quotes & Hot Feeds
- **Actions**:
  - `agent-reach xueqiu quote <symbol>` (เช่น `SH600519`, `00700`, `AAPL`) — `["tencent", "xueqiu-api"]`
  - `agent-reach xueqiu search <query> [--limit 5]` — `["tencent", "xueqiu-api"]`
  - `agent-reach xueqiu hot_posts [--limit 10]` — `["xueqiu-api"]` (ต้องมี session ล็อกอิน)
  - `agent-reach xueqiu hot_stocks [--limit 10]` — `["xueqiu-api"]` (ต้องมี session ล็อกอิน)
- **หมายเหตุ**: หลัง `login xueqiu` ต้องซิงก์ session ด้วย `agent-reach login xueqiu --sync` และ session ฝั่ง community มักหมดอายุภายในไม่กี่ชั่วโมง

#### 11) `xiaoyuzhou` — Xiaoyuzhou Podcast Transcription
- **Actions**:
  - `agent-reach xiaoyuzhou transcribe <episode_url>` (`groq-whisper`)
- **ข้อกำหนด**: ต้องตั้งค่า Groq API Key ก่อนด้วย `agent-reach configure groq-key` (ผู้ใช้พิมพ์ใส่ใน terminal เอง)

---

### 🔴 กลุ่ม Experimental (เปิดใช้ด้วย `agent-reach add <channel>` — แพลตฟอร์มป้องกันบอทเข้มข้น)

#### 12) `twitter` — X / Twitter
- **Actions**:
  - `agent-reach twitter search <query> [--limit 5]` (`opencli`, `public_web`: `x.com/`, `twitter.com/`)
  - `agent-reach twitter profile <username>` (handle ไม่ต้องใส่ `@`)
  - `agent-reach twitter tweets <username> [--limit 5]`
  - `agent-reach twitter thread <tweet_id_or_url>`
- **ข้อจำกัด**: `thread` คืนเฉพาะคำตอบที่โหลดมาได้ ไม่รับประกัน full reply tree

#### 13) `facebook` — Facebook
- **Actions**:
  - `agent-reach facebook search <query> [--limit 5]` (`opencli`, `public_web`: `facebook.com/`)
  - `agent-reach facebook profile <username>` (`opencli`)
- **ข้อจำกัด**: ประกาศเฉพาะ `search` และ `profile` ไม่มี action อ่านโพสต์เต็มหรือส่งออกคอมเมนต์ (สำหรับโปรเจกต์นี้หากต้องการเก็บโพสต์/คอมเมนต์ละเอียดของ Facebook ให้ใช้โมดูลเฉพาะทาง `projects/facebook_scraper/` แทนได้)

#### 14) `instagram` — Instagram
- **Actions**:
  - `agent-reach instagram search <query> [--limit 5]` (`opencli`) — ค้นหาผู้ใช้
  - `agent-reach instagram profile <username>` (`opencli`)
  - `agent-reach instagram posts <username> [--limit 5]` (`opencli`) — คำอธิบายโพสต์ของผู้ใช้ (คืนเฉพาะข้อความ ไม่มี action `read` โพสต์ใด ๆ หรือ `comments`)
