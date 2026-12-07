#!/usr/bin/env python3
"""Interactive and CLI wrapper for Agent Reach (`projects/agent_reach`)."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from src.runner import AgentReachRunner


def print_banner() -> None:
    print("=" * 72)
    print("👁️  Agent Reach Suite (14 Platforms, One Read-Only CLI)")
    print("   ดึงข้อมูล ค้นหา อ่านโพสต์ ซับไตเติล และข้อมูลเว็บแบบไม่ต้องจ่ายค่า API")
    print("=" * 72)


def _print_result(res: dict[str, Any], save_name: str | None = None, runner: AgentReachRunner | None = None) -> int:
    if res["data"] is not None:
        print(json.dumps(res["data"], ensure_ascii=False, indent=2))
    elif res["raw_stdout"]:
        print(res["raw_stdout"])

    if res["raw_stderr"]:
        print(res["raw_stderr"], file=sys.stderr)

    if save_name and runner is not None:
        payload = res["data"] if res["data"] is not None else {"raw_stdout": res["raw_stdout"]}
        out_path = runner.save_export(save_name, payload)
        print(f"\n💾 บันทึกผลลัพธ์ลงไฟล์: {out_path}")

    if not res["success"] and res["error_hint"]:
        print(f"\n💡 คำแนะนำ ({res['error_code']}): {res['error_hint']}", file=sys.stderr)

    return 0 if res["success"] else (res["returncode"] or 1)


def interactive_menu(runner: AgentReachRunner) -> int:
    while True:
        print_banner()
        print("เลือกคำสั่งที่ต้องการใช้งาน:")
        print("  [1] 🩺 ตรวจสุขภาพทุกช่องทาง (agent-reach doctor --text)")
        print("  [2] 📋 ดูรายชื่อแพลตฟอร์มและ Actions ทั้ง 14 ช่องทาง (channels)")
        print("  [3] 🧪 ทดสอบยิงจริง 1 ช่องทาง (agent-reach check <channel> --text)")
        print("  [4] 🔗 อ่านเนื้อหาจาก URL อัตโนมัติ (agent-reach read <url>)")
        print("  [5] 🌐 ค้นหา/อ่านบนแพลตฟอร์ม (<channel> <action> <query>)")
        print("  [6] 🧩 ดูตำแหน่ง Skill ที่เชื่อมต่อไว้ (agent-reach skill)")
        print("  [7] ℹ️  ดูเวอร์ชันปัจจุบัน (agent-reach version)")
        print("  [0] ออกจากโมดูล")
        print("-" * 72)

        choice = input("👉 เลือกเมนู (0-7): ").strip()
        if choice == "0":
            return 0
        elif choice == "1":
            _print_result(runner.doctor(text=True))
        elif choice == "2":
            _print_result(runner.channels())
        elif choice == "3":
            channel = input("ระบุชื่อช่องทาง (เช่น github, v2ex, web, youtube): ").strip()
            if channel:
                _print_result(runner.check(channel, text=True))
        elif choice == "4":
            url = input("วาง URL ที่ต้องการอ่าน: ").strip()
            if url:
                _print_result(runner.read(url), save_name="read", runner=runner)
        elif choice == "5":
            channel = input("ช่องทาง (เช่น github, youtube, web, v2ex): ").strip()
            action = input("คำสั่งย่อย (เช่น search, read, hot, subtitle): ").strip()
            query = input("พารามิเตอร์/คำค้นหา (เว้นว่างได้): ").strip()
            if channel and action:
                extra = [query] if query else []
                _print_result(
                    runner.query(channel, action, extra),
                    save_name=f"{channel}_{action}",
                    runner=runner,
                )
        elif choice == "6":
            _print_result(runner.skill())
        elif choice == "7":
            _print_result(runner.version())
        else:
            print("❌ ตัวเลือกไม่ถูกต้อง กรุณาลองใหม่")

        input("\nกด Enter เพื่อกลับสู่เมนู...")


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    runner = AgentReachRunner()

    if not runner.is_available():
        print(
            "❌ ไม่พบคำสั่ง `agent-reach` ในเครื่องนี้\n"
            "💡 ติดตั้งผ่าน GitHub Release ได้ด้วย:\n"
            "   uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip\n"
            "   agent-reach setup",
            file=sys.stderr,
        )
        return 1

    if not args:
        return interactive_menu(runner)

    save_export = False
    if "--save" in args:
        save_export = True
        args = [a for a in args if a != "--save"]

    cmd = args[0].lower()
    if cmd in ("-h", "--help", "help"):
        print_banner()
        print("การใช้งานผ่าน CLI:")
        print("  python3 run.py status|doctor [--json]    # ตรวจสถานะช่องทางทั้งหมด")
        print("  python3 run.py channels                  # ดูรายชื่อแพลตฟอร์มและ Actions ทั้งหมด")
        print("  python3 run.py check <channel> [--json]  # ทดสอบเชื่อมต่อจริงรายช่องทาง")
        print("  python3 run.py read <url> [--save]       # อ่านเนื้อหาจาก URL อัตโนมัติ")
        print("  python3 run.py <channel> <action> [...]  # ส่งต่อคำสั่งตรงถึง agent-reach")
        print("  (ใส่ --save เพื่อบันทึก JSON ลง projects/agent_reach/data/exports/)")
        return 0

    if cmd in ("status", "doctor"):
        use_json = "--json" in args[1:]
        res = runner.doctor(text=not use_json)
        return _print_result(res, save_name="doctor" if save_export else None, runner=runner)

    if cmd == "check" and len(args) >= 2:
        use_json = "--json" in args[2:]
        res = runner.check(args[1], text=not use_json)
        return _print_result(res, save_name=f"check_{args[1]}" if save_export else None, runner=runner)

    expect_json = "--text" not in args
    res = runner.run(args, expect_json=expect_json)
    save_label = "_".join(args[:2]) if save_export else None
    return _print_result(res, save_name=save_label, runner=runner)


if __name__ == "__main__":
    sys.exit(main())
