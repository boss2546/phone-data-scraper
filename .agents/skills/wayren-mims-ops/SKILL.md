---
name: wayren-mims-ops
description: >-
  Diagnostic runbook and wire-protocol reference for Wayren HUB (blackbox),
  MIMS Ranger APK schemas, and blackbox_to_copv2 capture/decoding. Use when
  bringing up HUB USB/ETH LAN links, probing local Wayren ports (8083/8084/17070),
  debugging ADB on SM-G766B, decoding UDP 14000/43210/43211 or TCP 43594
  telemetry, replaying .jsonl captures, or exposing Original MIMS JSON outputs.
---

# Wayren HUB & MIMS Ranger Operations Runbook

> Full 25 `*Domain` field tables & 15 ASPIS JSON schemas live in:
> `projects/blackbox_to_copv2/data/MIMS_EXTRACTED_SCHEMAS.md` (read on demand).

## 1. Original-Data-First Invariant (Strict User Preference)
* Default JSON exports, API previews, and inspector views MUST preserve **pure
  original device/schema fields** (`BlueforceDomain`, `TrackDomain`, `FreeTextDomain`,
  `AlertDomain`, ASPIS JSON `action`s, raw CoT XML) using **only fields actually
  present in the wire payload**.
* Do **NOT** mix downstream/synthetic target fields (e.g., `copv2_positions`,
  ACCS mapping, default `RTA`/`GROUND_VEHICLE`) into the primary Original view.

## 2. Wayren UDP:14000 Wire Framing & Protobuf Gotchas
* **Multi-chunk offset math (`0x80000000`):** Chunk `offset == 0` starts with
  `uint32 BE total_len` followed by payload `[0 : len-4]`. Any subsequent chunk
  with `offset > 0` maps to **`payload_off = offset - 4`**.
* **Multi-chunk datagrams & binary safety:** A single UDP datagram can carry
  multiple `0x80000000` chunks, while binary payloads (JPEG/files) can accidentally
  contain `80 00 00 00`. Split only when `epoch_sec` and `msg_id` stay consistent.
* **Large transfers:** Allow up to multi-MB (`32 MB`) with long TTL (`1800s`) and
  emit `wayren_fragment` progress instead of dropping incomplete `FileDomain` streams.
* **Verified Protobuf field distinctions (`kotlinx.serialization.protobuf`):**
  - `f2.f13.f5.f6.f2.f1` is **`circularError.value` (GPS CEP meters)** — NOT speed.
    True `trackSpeed` is `f2.f13.f6.f1`.
  - In `TrackDomain`: `f2.f13.f2` / `f2.f13.f1.f2` is target callsign, `f2.f10` is
    `unitDescription` (remark), and `f2.f9.f2` is originator BFT callsign.
  - In `FreeTextDomain`: `f2.f7` is `originator` (sender), while `f2.f9` is
    `freeTextGroupRecipientId` (chat room name) — do NOT treat `f2.f9` as sender.
  - In `AlertDomain`: `f2.f9` (`alertSeverity`) maps as `0=GREEN, 1=YELLOW, 2=RED`.
  - String decoder MUST allow Thai UTF-8 (`\u0e00-\u0e7f`) in addition to ASCII.

## 3. Wayren HUB Hardware, ETH LAN & ADB (macOS + SM-G766B)
* Resolve `adb` explicitly: `/Users/meuu/Library/Android/sdk/platform-tools/adb`.
  Re-run `adb -s <serial> forward ...` right before curling `17070`/`18084`/`18083`
  because Samsung USB-C re-enumeration silently clears forwards.
* Never pipe `curl ... | python3 -` with inline heredoc scripts; use `python3 -c`
  or `urllib.request`.
* **Router channel trap:** `GET :8084/api/v1/channel` returns `[]` even when active.
  Real `DomainEnvelope` traffic flows on channel `3883177442805791130`.
* **ETH Bring-Up (`100baseTX`, no OS/DHCP on HUB):**
  1. Connect `USB 6-pin` HUB -> Phone first (`Allow USB connection: ON`), verify
     `/dev/cu.usbmodem*` (`idVendor=0x3853`). Avoid PD-only dock ports; keep HUB charged.
  2. Set `Static IPs` (e.g. `192.168.99.10/24`) in `Wayren Network -> HUBS -> IP Settings` + **Save**.
  3. Set Mac adapter (`AX88179B` / `en5`):
     `networksetup -setmanual "AX88179B" 192.168.99.1 255.255.255.0`.
  4. Bench testing without radio: enable **`FO-FDC MC`** (`225.10.67.39:14000`),
     keep **`W-FDC Modem` OFF** (else `:17070/api/v1/status` breaks).

## 4. Verification & Replay Discipline
* When replaying `data/captures/packets_*.jsonl`, always check `len(bytes.fromhex(hex_preview)) < size_bytes` first so log truncation (`128B`/`512B`) or incomplete wire transfers (`offset=0` missing) are reported separately from parser bugs.
* Re-join IGMP multicast memberships periodically in UDP loops for USB-Ethernet hot-plug recovery.
* Run `python3 -m unittest discover -s tests -p "test_*.py" -v` inside `projects/blackbox_to_copv2` after parser/capture edits.
