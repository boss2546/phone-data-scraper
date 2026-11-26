#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Form & API Interceptor — Code Generator Engine
แปลงข้อมูล Session JSON ที่ได้จากการดักจับ เป็นสคริปต์ Python / Batch CSV / Playwright อัตโนมัติ
"""

import json
import urllib.parse
from pathlib import Path
from typing import Dict, Any, Optional, Tuple


def _resolve_headers_and_auth(session: Dict[str, Any], api: Dict[str, Any]) -> Dict[str, str]:
    headers = api.get("requestHeaders", {}) or {}
    headers_clean = {k: v for k, v in headers.items() if k.lower() not in ["host", "content-length"]}

    cookie_str = session.get("cookieString", "")
    if not cookie_str and session.get("cookies"):
        parts = [f"{c['name']}={c['value']}" for c in session.get("cookies", []) if "name" in c and "value" in c]
        cookie_str = "; ".join(parts)

    if cookie_str and "cookie" not in [k.lower() for k in headers_clean]:
        headers_clean["Cookie"] = cookie_str

    auth_summary = session.get("authSummary", {}) or {}
    bearer_tokens = auth_summary.get("bearerTokens", [])
    if not bearer_tokens:
        # Fallback: scan all captured API calls dynamically
        for call in session.get("apiCalls", []):
            for hk, hv in (call.get("requestHeaders") or {}).items():
                if hk.lower() == "authorization" and str(hv).lower().startswith("bearer "):
                    bearer_tokens = [str(hv)[7:].strip()]
                    break
            if bearer_tokens:
                break

    if bearer_tokens and "authorization" not in [k.lower() for k in headers_clean]:
        headers_clean["Authorization"] = f"Bearer {bearer_tokens[0]}"

    for k, v in auth_summary.get("apiKeys", {}).items():
        if k not in headers_clean:
            headers_clean[k] = v

    return headers_clean


def pick_best_api(session: Dict[str, Any], api_index: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """เลือก API ที่เหมาะสมที่สุด (ให้ความสำคัญกับ FORM/POST ก่อน GET พื้นหลัง) เมื่อไม่ระบุ index"""
    api_calls = session.get("apiCalls", [])
    if not api_calls:
        return None
    if api_index is not None:
        if 0 <= api_index < len(api_calls):
            return api_calls[api_index]
        return None

    for api in api_calls:
        if api.get("isForm") or api.get("category") == "FORM":
            return api
    for api in api_calls:
        if str(api.get("method", "GET")).upper() in ["POST", "PUT", "PATCH", "DELETE"]:
            return api
    return api_calls[0]


def generate_python_requests_script(session: Dict[str, Any], api_index: Optional[int] = None) -> str:
    """สร้างสคริปต์ Python Requests สำหรับยิง API ตรงพร้อม Retry, Query Params, Cookies & Auth อัตโนมัติ"""
    api = pick_best_api(session, api_index)
    if not api:
        return "# ❌ ไม่พบรายการ API ที่บันทึกไว้ในเซสชันนี้"

    url = api.get("url", "")
    method = api.get("method", "GET").upper()
    headers_clean = _resolve_headers_and_auth(session, api)
    body = api.get("requestBody")
    query_params = api.get("queryParams") or {}

    base_url = url
    if query_params:
        parsed = urllib.parse.urlsplit(url)
        base_url = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"

    headers_repr = json.dumps(headers_clean, indent=4, ensure_ascii=False)
    params_repr = f"    params = {json.dumps(query_params, indent=4, ensure_ascii=False)}\n" if query_params else ""
    params_arg = ",\n                params=params" if query_params else ""

    body_arg = ""
    body_repr = ""
    if method in ["POST", "PUT", "PATCH", "DELETE"] and body is not None:
        if isinstance(body, dict) and "_urlSearchParams" in body:
            body_repr = f"    payload = {json.dumps(body['_urlSearchParams'], indent=4, ensure_ascii=False)}\n"
            body_arg = ",\n                data=payload"
        elif isinstance(body, dict) and "_formData" in body:
            body_repr = f"    payload = {json.dumps(body['_formData'], indent=4, ensure_ascii=False)}\n"
            body_arg = ",\n                data=payload"
        elif isinstance(body, dict) or isinstance(body, list):
            body_repr = f"    payload = {repr(body)}\n"
            body_arg = ",\n                json=payload"
        else:
            body_repr = f"    payload = {repr(str(body))}\n"
            body_arg = ",\n                data=payload"

    code = f'''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 🚀 Python Direct API Automation Script (Ready-to-Run with Retry, Cookies 🍪 & Auth 🔑)
# Generated automatically from Form & API Interceptor capture
# Target URL: {url}
# Method: {method}
# ==============================================================================

import requests
import json
import sys
import time

def execute_request(max_retries=3):
    url = {repr(base_url)}
    headers = {headers_repr}
{params_repr}{body_repr}
    session = requests.Session()
    session.headers.update(headers)

    for attempt in range(1, max_retries + 1):
        print(f"📡 [รอบที่ {{attempt}}/{{max_retries}}] กำลังส่งคำขอ [{method}] ไปยัง: {{url}} ...")
        try:
            response = session.{method.lower()}(
                url{params_arg}{body_arg},
                timeout=20
            )
            print(f"📥 สถานะการตอบกลับ: {{response.status_code}} ({{response.reason}})")

            if response.status_code >= 500 and attempt < max_retries:
                time.sleep(1.5 * attempt)
                continue

            try:
                data = response.json()
                print("📄 ข้อมูลที่ได้รับ (JSON):")
                print(json.dumps(data, indent=2, ensure_ascii=False))
                return data
            except Exception:
                print("📄 ข้อมูลที่ได้รับ (Text):")
                print(response.text[:1000])
                return response.text
        except Exception as e:
            print(f"❌ เกิดข้อผิดพลาด: {{e}}", file=sys.stderr)
            if attempt < max_retries:
                time.sleep(1.5 * attempt)
            else:
                return None

if __name__ == "__main__":
    execute_request()
'''
    return code


def generate_batch_csv_script(session: Dict[str, Any], api_index: Optional[int] = None) -> str:
    """สร้างสคริปต์ Python อ่านไฟล์ CSV วนลูปยิง API นำเข้าข้อมูลจำนวนมากอัตโนมัติ"""
    api = pick_best_api(session, api_index)
    if not api:
        return "# ❌ ไม่พบรายการ API สำหรับสร้าง Batch Importer"

    url = api.get("url", "")
    method = api.get("method", "POST").upper()
    headers_clean = _resolve_headers_and_auth(session, api)
    body = api.get("requestBody")
    fields = session.get("formFields", [])

    template_obj: Any = {}
    use_form_data = False
    if isinstance(body, dict):
        if "_urlSearchParams" in body or "_formData" in body:
            use_form_data = True
            template_obj = body.get("_urlSearchParams") or body.get("_formData") or {}
        else:
            template_obj = body
    elif fields:
        for f in fields:
            k = f.get("name") or f.get("id") or f.get("label") or "field"
            template_obj[k] = f.get("value", "")

    cols = list(template_obj.keys())[:10] if isinstance(template_obj, dict) else []
    send_kwarg = "data=payload" if use_form_data else "json=payload"

    return f'''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 📊 Python Batch CSV Importer (วนลูปอ่าน CSV แล้วยิง API พร้อม Rate-Limit)
# Generated automatically from Form & API Interceptor capture
# ตัวอย่างคอลัมน์ใน CSV: {", ".join(cols) if cols else "ใส่คอลัมน์ให้ตรงกับ Payload"}
# ==============================================================================

import csv
import copy
import time
from pathlib import Path
import requests

API_URL = {repr(url)}
HEADERS = {repr(headers_clean)}
BASE_TEMPLATE = {repr(template_obj)}

INPUT_CSV = Path("batch_input.csv")
OUTPUT_CSV = Path("batch_results.csv")
DELAY_SECONDS = 1.0

def deep_override(target_dict, row):
    if not isinstance(target_dict, dict):
        return target_dict
    updated = copy.deepcopy(target_dict)
    for k, v in list(updated.items()):
        if isinstance(v, dict):
            updated[k] = deep_override(v, row)
        elif k in row and row[k] != "":
            updated[k] = row[k]
    return updated

def ensure_sample_csv():
    if INPUT_CSV.exists():
        return
    fieldnames = list(BASE_TEMPLATE.keys()) if isinstance(BASE_TEMPLATE, dict) and BASE_TEMPLATE else ["value"]
    with open(INPUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerow({{k: BASE_TEMPLATE.get(k, "") if isinstance(BASE_TEMPLATE, dict) else "" for k in fieldnames}})
    print(f"📝 สร้างไฟล์ตัวอย่าง {{INPUT_CSV}} ให้แล้ว กรุณาเติมข้อมูลก่อนรันรอบจริงนะคะ")

def run_batch():
    ensure_sample_csv()
    with open(INPUT_CSV, "r", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))

    session = requests.Session()
    session.headers.update(HEADERS)
    results = []

    print(f"🚀 เริ่มนำเข้าข้อมูล {{len(rows)}} แถว ไปยัง {{API_URL}} ...")
    for idx, row in enumerate(rows, 1):
        payload = deep_override(BASE_TEMPLATE, row)
        try:
            resp = session.{method.lower()}(API_URL, {send_kwarg}, timeout=20)
            ok = 200 <= resp.status_code < 300
            print(f"[{{idx}}/{{len(rows)}}] {{'✅' if ok else '⚠️'}} Status {{resp.status_code}}")
            results.append({{"row": idx, "status_code": resp.status_code, "success": ok, "response": resp.text[:300]}})
        except Exception as err:
            print(f"[{{idx}}/{{len(rows)}}] ❌ Error: {{err}}")
            results.append({{"row": idx, "status_code": 0, "success": False, "response": str(err)}})
        if idx < len(rows):
            time.sleep(DELAY_SECONDS)

    with open(OUTPUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["row", "status_code", "success", "response"])
        writer.writeheader()
        writer.writerows(results)
    print(f"🎉 บันทึกผลลัพธ์ลงไฟล์ {{OUTPUT_CSV}} เรียบร้อยค่ะ")

if __name__ == "__main__":
    run_batch()
'''


def generate_playwright_script(session: Dict[str, Any]) -> str:
    """สร้างสคริปต์ Playwright อัตโนมัติสำหรับกรอกฟอร์มจริงทาง UI รองรับ Select, Checkbox, Radio และ ContentEditable"""
    url = session.get("url", "https://example.com")
    fields = session.get("formFields", [])
    submit_btn = session.get("submitButton")

    lines = []
    last_page_url = url
    for f in fields:
        label = f.get("label") or f.get("name") or f.get("id") or "ฟิลด์"
        selector = f.get("selector") or (f"#{f.get('id')}" if f.get("id") else f"[name='{f.get('name')}']")
        val = f.get("value", "")
        f_type = f.get("type", "text")
        tag = f.get("tag", "input")
        f_page = f.get("pageUrl")
        is_iframe = bool(f.get("isIframe"))

        if f_page and f_page != last_page_url and not is_iframe:
            last_page_url = f_page
            parsed_path = urllib.parse.urlsplit(f_page).path or f_page
            lines.append(f"\n        # --- เปลี่ยนหน้าไปยัง: {f_page} ---")
            lines.append(f"        await page.wait_for_url({repr('**' + parsed_path + '*')}, timeout=10000)")

        iframe_hint = " (อยู่ใน <iframe> — ปรับใช้ page.frame_locator(...) หากจำเป็น)" if is_iframe else ""
        safe_sel = repr(selector)
        if f_type == "checkbox":
            lines.append(f"        # {label}{iframe_hint}")
            lines.append(f"        await page.locator({safe_sel}).set_checked({bool(val)})")
        elif f_type == "radio":
            lines.append(f"        # {label}{iframe_hint}")
            lines.append(f"        await page.locator({safe_sel}).check()")
        elif tag == "select" or f_type == "select":
            lines.append(f"        # {label}{iframe_hint}")
            lines.append(f"        await page.locator({safe_sel}).select_option({repr(str(val))})")
        elif f_type == "contenteditable":
            lines.append(f"        # {label} (ContentEditable){iframe_hint}")
            lines.append(f"        await page.locator({safe_sel}).click()")
            lines.append(f"        await page.locator({safe_sel}).fill({repr(str(val))})")
        elif f_type != "file":
            lines.append(f"        # {label}{iframe_hint}")
            lines.append(f"        await page.locator({safe_sel}).fill({repr(str(val))})")

    fields_code = "\n".join(lines) if lines else "        # ไม่พบรายการฟิลด์ที่บันทึก"

    if submit_btn and submit_btn.get("selector"):
        submit_action = f"        # กดปุ่ม {submit_btn.get('text', 'Submit')}\n        await page.locator({repr(submit_btn['selector'])}).click()"
    else:
        submit_action = "        # กดปุ่ม Submit อัตโนมัติ\n        await page.locator('button[type=\"submit\"], input[type=\"submit\"]').first.click()"

    cookies_list = session.get("cookies", [])
    cookies_code = ""
    if cookies_list:
        clean_cookies = []
        for c in cookies_list:
            if "name" in c and "value" in c:
                item = {
                    "name": c["name"],
                    "value": c["value"],
                    "domain": c.get("domain", ""),
                    "path": c.get("path", "/"),
                    "secure": bool(c.get("secure", False))
                }
                if not item["domain"]:
                    del item["domain"]
                clean_cookies.append(item)
        if clean_cookies:
            cookies_code = f"        # 🍪 Inject Captured Cookies for instant authenticated session!\n        await context.add_cookies({repr(clean_cookies)})\n"

    code = f'''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# ==============================================================================
# 🎭 Playwright Browser Automation Script
# Fallback Route: สำหรับใช้กรณีที่ API ยิงตรงไม่ได้ (ติด Cloudflare / Captcha / Signatures)
# ==============================================================================

import asyncio
from playwright.async_api import async_playwright

async def run_form_automation():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        context = await browser.new_context(
            viewport={{"width": 1280, "height": 800}},
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
{cookies_code}        page = await context.new_page()

        print("🌐 กำลังเปิดหน้าเว็บ:", {repr(url)})
        await page.goto({repr(url)}, wait_until="domcontentloaded")
        await page.wait_for_timeout(1200)

        print("📝 กำลังกรอกข้อมูลลงฟอร์มอัตโนมัติตามพฤติกรรมจริง...")
{fields_code}

        print("🔘 กำลังกดส่งข้อมูล (Submit)...")
{submit_action}

        await page.wait_for_timeout(3000)
        print("✅ ดำเนินการกรอกฟอร์มและส่งข้อมูลสำเร็จเรียบร้อยแล้ว!")
        await browser.close()

if __name__ == "__main__":
    asyncio.run(run_form_automation())
'''
    return code
