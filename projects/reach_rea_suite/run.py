#!/usr/bin/env python3
"""Unified CLI launcher for Reach + REA Intelligence Suite (`projects/reach_rea_suite`)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

SUITE_DIR = Path(__file__).resolve().parent
if str(SUITE_DIR) not in sys.path:
    sys.path.insert(0, str(SUITE_DIR))

from src.suite import ReachReaSuite


def print_banner() -> None:
    print("=" * 72)
    print("🛰️  Reach + REA Intelligence Suite (แพ็กรวม Agent Reach + REA)")
    print("   ค้นหา/อ่านข้อมูล 14 แพลตฟอร์ม + วิเคราะห์/ถอดรหัส Binary/App/HAR")
    print("=" * 72)


def interactive_menu(suite: ReachReaSuite) -> int:
    while True:
        print_banner()
        print("เลือกคำสั่งที่ต้องการใช้งาน:")
        print("  [1] 🩺 ตรวจสุขภาพทั้ง Agent Reach + REA + Plugin (doctor)")
        print("  [2] 👁️  รันคำสั่ง Agent Reach (เช่น doctor --text / channels / github search ...)")
        print("  [3] 🔬 รันคำสั่ง REA (เช่น --version / inspect-signature /bin/ls)")
        print("  [4] 🔄 ซิงก์ Plugin + Skills เข้า Antigravity (และโปรเจ็คอื่น)")
        print("  [5] 📦 แพ็กเป็นไฟล์ .zip พร้อมพกพาไปเครื่องใหม่ (pack)")
        print("  [0] ออกจากโปรแกรม")
        print("-" * 72)

        choice = input("👉 เลือกเมนู (0-5): ").strip()
        if choice == "0":
            return 0
        elif choice == "1":
            print(json.dumps(suite.doctor(), ensure_ascii=False, indent=2))
        elif choice == "2":
            raw = input("พิมพ์คำสั่งต่อท้าย agent-reach (ค่าเริ่มต้น: doctor --text): ").strip() or "doctor --text"
            suite.run_reach(raw.split())
        elif choice == "3":
            raw = input("พิมพ์คำสั่งต่อท้าย rea (ค่าเริ่มต้น: --version): ").strip() or "--version"
            suite.run_rea(raw.split())
        elif choice == "4":
            proj = input("ระบุพาธโปรเจ็คอื่น (เว้นว่างถ้าซิงก์เฉพาะ Global Antigravity): ").strip()
            res = suite.sync_plugin(target_project_dir=Path(proj) if proj else None)
            print(json.dumps(res, ensure_ascii=False, indent=2))
        elif choice == "5":
            zip_path = suite.pack()
            print(f"✅ แพ็กไฟล์พร้อมพกพาเรียบร้อย: {zip_path}")
        else:
            print("❌ ตัวเลือกไม่ถูกต้อง")

        input("\nกด Enter เพื่อกลับสู่เมนู...")


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    suite = ReachReaSuite()

    if not args:
        return interactive_menu(suite)

    cmd = args[0].lower()
    if cmd in ("-h", "--help", "help"):
        print_banner()
        print("การใช้งานผ่าน CLI:")
        print("  python3 run.py doctor | status            # ตรวจสุขภาพทั้งสองระบบ + Plugin")
        print("  python3 run.py reach <args...>            # ส่งคำสั่งถึง agent-reach")
        print("  python3 run.py rea <args...>              # ส่งคำสั่งถึง rea (v7.0.0+)")
        print("  python3 run.py sync [--target <dir>]      # ซิงก์ Plugin + Skills")
        print("  python3 run.py pack [--out <zip_path>]    # สร้างไฟล์ .zip พร้อมพกพา")
        return 0

    if cmd in ("doctor", "status"):
        report = suite.doctor()
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["ok"] else 1

    if cmd == "reach":
        return suite.run_reach(args[1:] or ["doctor", "--text"])

    if cmd == "rea":
        return suite.run_rea(args[1:] or ["--version"])

    if cmd == "sync":
        target_dir: Path | None = None
        if "--target" in args[1:]:
            idx = args.index("--target")
            if idx + 1 < len(args):
                target_dir = Path(args[idx + 1])
        res = suite.sync_plugin(target_project_dir=target_dir)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if cmd == "pack":
        out_path: Path | None = None
        if "--out" in args[1:]:
            idx = args.index("--out")
            if idx + 1 < len(args):
                out_path = Path(args[idx + 1])
        zip_path = suite.pack(output_path=out_path)
        print(json.dumps({"ok": True, "zip_path": str(zip_path)}, ensure_ascii=False, indent=2))
        return 0

    print(f"❌ ไม่รู้จักคำสั่ง: {cmd} (ดูวิธีใช้ด้วย --help)", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
