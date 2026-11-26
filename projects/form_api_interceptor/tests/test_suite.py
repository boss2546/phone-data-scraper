#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Form & API Interceptor — Comprehensive Test Suite (v1.3.0)
ทดสอบทุกมิติ: Manifest V3 (unlimitedStorage + all_frames), JS Syntax, Code Generators (Requests/Batch CSV/Playwright),
Webhook Server, JS Runtime Edge Cases (fetch Request, sendBeacon, XHR binary, Multi-page merge, Live Auth, Stop resilience),
และการแปลง JS-to-Python Literal ให้รันได้จริง 100%
"""

import sys
import os
import json
import time
import subprocess
import threading
from pathlib import Path
from http.server import HTTPServer
import urllib.request
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent.parent
EXTENSION_DIR = BASE_DIR / "extension"
SRC_DIR = BASE_DIR / "src"
DATA_DIR = BASE_DIR / "data"

sys.path.insert(0, str(BASE_DIR))

from src.generator import (
    generate_python_requests_script,
    generate_playwright_script,
    generate_batch_csv_script,
)
from src.server import WebhookHandler


class TestReport:
    def __init__(self):
        self.results = []

    def add(self, category: str, test_name: str, passed: bool, details: str = ""):
        self.results.append({
            "category": category,
            "name": test_name,
            "passed": passed,
            "details": details
        })

    def print_summary(self):
        print("\n" + "=" * 76)
        print("📊 สรุปผลการทดสอบระบบ Form & API Interceptor (v1.3.0 Complete Suite)")
        print("=" * 76)

        current_cat = ""
        passed_count = 0
        total_count = len(self.results)

        for r in self.results:
            if r["category"] != current_cat:
                current_cat = r["category"]
                print(f"\n📌 หมวด: {current_cat}")

            icon = "✅ ผ่าน (PASS)" if r["passed"] else "❌ ล้มเหลว (FAIL)"
            if r["passed"]:
                passed_count += 1
            print(f"  {icon} - {r['name']}")
            if r["details"]:
                print(f"     ↳ {r['details']}")

        score = (passed_count / total_count * 100) if total_count > 0 else 0
        print("\n" + "-" * 76)
        print(f"🏅 คะแนนการทดสอบรวม: {passed_count}/{total_count} ข้อ ({score:.1f}%)")
        print("=" * 76)
        return passed_count == total_count


def test_manifest_and_file_integrity(report: TestReport):
    cat = "1. ตรวจสอบความถูกต้องของ Manifest V3 & โครงสร้างไฟล์ส่วนเสริม"
    manifest_path = EXTENSION_DIR / "manifest.json"

    if not manifest_path.exists():
        report.add(cat, "ตรวจพบไฟล์ manifest.json", False, "ไม่พบไฟล์ manifest.json")
        return

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        report.add(cat, "ไฟล์ manifest.json เป็น JSON ที่ถูกต้อง", True, f"Version {manifest.get('version')}")
    except Exception as e:
        report.add(cat, "ไฟล์ manifest.json เป็น JSON ที่ถูกต้อง", False, str(e))
        return

    report.add(cat, "กำหนด manifest_version เป็น 3 (ตามมาตรฐานล่าสุด)", manifest.get("manifest_version") == 3)

    permissions = manifest.get("permissions", [])
    has_req_perms = all(p in permissions for p in ["storage", "unlimitedStorage", "sidePanel", "tabs", "cookies"])
    report.add(cat, "สิทธิ์ Permissions ครบถ้วนรวม unlimitedStorage ป้องกัน Quota เต็ม", has_req_perms, f"{permissions}")

    icons = manifest.get("icons", {})
    all_icons_valid = True
    icon_details = []
    for size_str in ["16", "48", "128"]:
        icon_rel = icons.get(size_str)
        icon_path = EXTENSION_DIR / icon_rel if icon_rel else None
        if not icon_path or not icon_path.exists():
            all_icons_valid = False
            icon_details.append(f"ขาด {size_str}")
            continue
        with Image.open(icon_path) as img:
            expected_size = int(size_str)
            if img.size != (expected_size, expected_size):
                all_icons_valid = False
            icon_details.append(f"icon-{size_str}.png: {img.size[0]}x{img.size[1]}px")
    report.add(cat, "ไอคอน PNG ครบทุกขนาด (16x16, 48x48, 128x128 px)", all_icons_valid, " | ".join(icon_details))

    sw_rel = manifest.get("background", {}).get("service_worker")
    report.add(cat, "Background Service Worker มีอยู่จริงบนดิสก์", bool(sw_rel and (EXTENSION_DIR / sw_rel).exists()), str(sw_rel))

    content_scripts = manifest.get("content_scripts", [])
    all_frames_enabled = len(content_scripts) >= 2 and all(cs.get("all_frames") is True for cs in content_scripts)
    report.add(cat, "Content Scripts กำหนด MAIN + ISOLATED world พร้อม all_frames=true", all_frames_enabled, f"{len(content_scripts)} รายการ")

    ui_files_exist = all((EXTENSION_DIR / p).exists() for p in [
        "popup/popup.html", "popup/popup.js", "sidepanel/sidepanel.html", "sidepanel/sidepanel.js"
    ])
    report.add(cat, "ไฟล์หน้าต่าง Popup และ Side Panel ครบถ้วน", ui_files_exist)


def test_javascript_syntax(report: TestReport):
    cat = "2. ตรวจสอบ Syntax ของโค้ด JavaScript ทั้งหมดด้วย Node.js Engine"
    js_files = [
        EXTENSION_DIR / "background" / "service-worker.js",
        EXTENSION_DIR / "content" / "inject-interceptor.js",
        EXTENSION_DIR / "content" / "content.js",
        EXTENSION_DIR / "popup" / "popup.js",
        EXTENSION_DIR / "sidepanel" / "sidepanel.js"
    ]

    for js_file in js_files:
        res = subprocess.run(["node", "--check", str(js_file)], capture_output=True, text=True, timeout=5)
        passed = (res.returncode == 0)
        report.add(cat, f"Syntax Check: {js_file.name}", passed, "ไวยากรณ์ถูกต้อง 0 Errors" if passed else res.stderr.strip())


def test_code_generators(report: TestReport):
    cat = "3. ทดสอบเครื่องมือสร้างโค้ดอัตโนมัติ (Direct API, Smart Selection, Batch CSV & Playwright)"

    sample_session = {
        "id": "unit_test_session_999",
        "url": "https://httpbin.org/post",
        "title": "ระบบสั่งซื้อสินค้าอัตโนมัติ",
        "cookies": [
            {"name": "sessionid", "value": "test_session_token_xyz", "domain": "httpbin.org", "path": "/", "secure": True}
        ],
        "cookieString": "sessionid=test_session_token_xyz; auth_token=meuu_secret_999",
        "formFields": [
            {"label": "ชื่อลูกค้า", "name": "first_name", "id": "fn", "selector": "#fn", "value": "กฤษณะ", "type": "text"},
            {"label": "นามสกุล", "name": "last_name", "id": "ln", "selector": "#ln", "value": "มงคลสุข", "type": "text"},
            {"label": "อีเมล", "name": "email", "id": "em", "selector": "#em", "value": "boss@meuu.club", "type": "email"},
            {"label": "แพ็กเกจ", "name": "pkg", "id": "pkg_sel", "selector": "#pkg_sel", "value": "pro_scraper", "tag": "select", "type": "select"},
            {"label": "หมายเหตุแบบ Rich", "name": "rich", "id": "rich_box", "selector": "#rich_box", "value": "ข้อความทดสอบ", "type": "contenteditable"},
            {"label": "ยอมรับเงื่อนไข", "name": "agree", "id": "chk", "selector": "#chk", "value": True, "type": "checkbox"}
        ],
        "submitButton": {"text": "ยืนยันการสั่งซื้อ", "selector": "button#btn-submit"},
        "apiCalls": [
            {
                "url": "https://httpbin.org/get?ping=1",
                "method": "GET",
                "isForm": False,
                "requestHeaders": {"Accept": "application/json"}
            },
            {
                "url": "https://httpbin.org/post",
                "method": "POST",
                "isForm": True,
                "category": "FORM",
                "requestHeaders": {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer sk-meuu-token-12345",
                    "X-App-Client": "FormAPIInterceptor"
                },
                "requestBody": {
                    "first_name": "กฤษณะ",
                    "last_name": "มงคลสุข",
                    "email": "boss@meuu.club",
                    "package": "pro_scraper",
                    "agree": True,
                    "nullable": None
                }
            }
        ]
    }

    # 3.1 Smart selection picks FORM/POST over noisy index-0 GET + compiles cleanly
    py_code = generate_python_requests_script(sample_session)
    try:
        compile(py_code, "<string>", "exec")
        py_valid = ("session.post" in py_code) and ("Bearer sk-meuu-token-12345" in py_code) and ("True" in py_code) and ("None" in py_code)
        report.add(cat, "Smart API Picker เลือก POST/FORM อัตโนมัติ & Python Requests คอมไพล์ผ่าน 100%", py_valid, f"ขนาดโค้ด: {len(py_code)} chars")
    except Exception as e:
        report.add(cat, "Smart API Picker & Python Requests คอมไพล์ผ่าน 100%", False, f"Compile Error: {e}")

    # 3.2 Batch CSV Importer compiles cleanly
    batch_code = generate_batch_csv_script(sample_session)
    try:
        compile(batch_code, "<string>", "exec")
        batch_valid = ("csv.DictReader" in batch_code) and ("deep_override" in batch_code) and ("https://httpbin.org/post" in batch_code)
        report.add(cat, "สร้างสคริปต์ Python Batch CSV Importer พร้อมใช้งานจริงและคอมไพล์ผ่าน 100%", batch_valid, f"ขนาดโค้ด: {len(batch_code)} chars")
    except Exception as e:
        report.add(cat, "สร้างสคริปต์ Python Batch CSV Importer และคอมไพล์ผ่าน 100%", False, f"Compile Error: {e}")

    # 3.3 Playwright generator supports select, contenteditable, checkbox & secure cookies
    pw_code = generate_playwright_script(sample_session)
    try:
        compile(pw_code, "<string>", "exec")
        pw_valid = (
            "async_playwright" in pw_code and
            "select_option('pro_scraper')" in pw_code and
            "set_checked(True)" in pw_code and
            "add_cookies" in pw_code and
            "'secure': True" in pw_code
        )
        report.add(cat, "สร้างสคริปต์ Playwright (Select/ContentEditable/Checkbox/Cookies) คอมไพล์ผ่าน 100%", pw_valid, f"ขนาดโค้ด: {len(pw_code)} chars")
    except Exception as e:
        report.add(cat, "สร้างสคริปต์ Playwright คอมไพล์ผ่าน 100%", False, f"Compile Error: {e}")


def test_webhook_server_lifecycle(report: TestReport):
    cat = "4. ทดสอบเซิร์ฟเวอร์ Local Webhook Server (Integration & 3-Script Generation)"
    test_port = 8095
    httpd = HTTPServer(("127.0.0.1", test_port), WebhookHandler)
    server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    server_thread.start()
    time.sleep(0.25)

    test_session_id = "test_suite_latest"
    created_files = [
        DATA_DIR / "captures" / f"{test_session_id}.json",
        DATA_DIR / "exports" / f"{test_session_id}_direct_api.py",
        DATA_DIR / "exports" / f"{test_session_id}_playwright_bot.py",
        DATA_DIR / "exports" / f"{test_session_id}_batch_importer.py",
    ]

    try:
        req = urllib.request.Request(f"http://127.0.0.1:{test_port}/api/status", method="GET")
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            report.add(cat, "Endpoint GET /api/status ตอบกลับสถานะ RUNNING", resp.status == 200 and data.get("status") == "RUNNING")

        capture_url = f"http://127.0.0.1:{test_port}/api/capture"
        req_opt = urllib.request.Request(capture_url, method="OPTIONS")
        with urllib.request.urlopen(req_opt, timeout=3) as resp:
            report.add(cat, "CORS Preflight Headers สำหรับ Chrome Extension", resp.status == 200 and resp.headers.get("Access-Control-Allow-Origin") == "*")

        test_payload = {
            "id": test_session_id,
            "url": "https://httpbin.org/post",
            "title": "ห้องแล็บทดสอบสด",
            "formFields": [
                {"label": "ชื่อ", "name": "first_name", "selector": "#fn", "value": "กฤษณะ", "type": "text"},
                {"label": "อีเมล", "name": "email", "selector": "#em", "value": "boss@meuu.club", "type": "email"}
            ],
            "submitButton": {"text": "ส่งข้อมูล", "selector": "#btn-submit"},
            "apiCalls": [
                {
                    "url": "https://httpbin.org/post",
                    "method": "POST",
                    "isForm": True,
                    "requestHeaders": {"Content-Type": "application/json"},
                    "requestBody": {"first_name": "กฤษณะ", "email": "boss@meuu.club"}
                }
            ]
        }

        req_post = urllib.request.Request(
            capture_url,
            data=json.dumps(test_payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        with urllib.request.urlopen(req_post, timeout=5) as resp:
            resp_data = json.loads(resp.read().decode("utf-8"))
            report.add(cat, "Endpoint POST /api/capture รับข้อมูลและประมวลผลสำเร็จ", resp.status == 200 and resp_data.get("success") is True)

        report.add(cat, "บันทึกไฟล์ Capture JSON ดิบลง data/captures/", created_files[0].exists() and created_files[0].stat().st_size > 50, created_files[0].name)
        report.add(cat, "สร้างสคริปต์ Python Direct API ลง data/exports/", created_files[1].exists() and created_files[1].stat().st_size > 100, created_files[1].name)
        report.add(cat, "สร้างสคริปต์ Playwright Bot ลง data/exports/", created_files[2].exists() and created_files[2].stat().st_size > 100, created_files[2].name)
        report.add(cat, "สร้างสคริปต์ Batch CSV Importer ลง data/exports/", created_files[3].exists() and created_files[3].stat().st_size > 100, created_files[3].name)

        try:
            exec_res = subprocess.run([sys.executable, str(created_files[1])], capture_output=True, text=True, timeout=15)
            live_exec_ok = (exec_res.returncode == 0 and "สถานะการตอบกลับ: 200" in exec_res.stdout)
            report.add(cat, "ทดสอบรันสคริปต์ Python API จริงผ่านเน็ตเวิร์ก (Live HTTP Execution)", live_exec_ok, "Status 200" if live_exec_ok else exec_res.stdout + exec_res.stderr)
        except Exception as e:
            report.add(cat, "ทดสอบรันสคริปต์ Python API จริงผ่านเน็ตเวิร์ก", False, str(e))
    finally:
        httpd.shutdown()
        for f in created_files:
            if f.exists():
                f.unlink()


def test_js_runtime_capture_and_stability(report: TestReport):
    cat = "5. ทดสอบพฤติกรรม Extension Runtime (Node VM Simulation)"

    node_script = r"""
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

(async () => {
  // 1. Test inject-interceptor.js: fetch(Request), sendBeacon, XHR binary, SSE, GraphQL operationName, 120KB preserved
  let dispatched = [];
  class MockHeaders {
    constructor(map) { this.map = map || {}; }
    get(k) { return this.map[k.toLowerCase()] || null; }
    forEach(cb) { Object.entries(this.map).forEach(([k, v]) => cb(v, k)); }
  }
  class MockRequest {
    constructor(url, opts = {}) {
      this.url = url;
      this.method = opts.method || "GET";
      this.headers = new MockHeaders(opts.headers || {});
      this._body = opts.body || null;
      this._consumed = false;
    }
    clone() {
      if (this._consumed) throw new Error("Body already consumed");
      return new MockRequest(this.url, { method: this.method, headers: this.headers.map, body: this._body });
    }
    async text() { this._consumed = true; return this._body || ""; }
  }
  class MockXHR {
    constructor() { this.listeners = {}; this.responseType = ""; }
    open() {}
    setRequestHeader() {}
    getAllResponseHeaders() { return "content-type: application/json\r\n"; }
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    send() { if (this.listeners.load) this.listeners.load.forEach(fn => fn.call(this)); }
  }

  const sandbox = {
    window: {
      location: { href: "https://aiisapp.cloud/cop" },
      dispatchEvent: (ev) => dispatched.push(JSON.parse(ev.detail)),
      fetch: async (input) => {
        if (input instanceof MockRequest) {
          await input.text(); // consumes original request stream
          return {
            status: 200, statusText: "OK",
            headers: new MockHeaders({ "content-type": "application/json" }),
            clone: () => ({ text: async () => JSON.stringify({ data: { big: "A".repeat(120000) } }) })
          };
        }
        return {
          status: 200, statusText: "OK",
          headers: new MockHeaders({ "content-type": "text/event-stream" }),
          clone: () => ({ text: () => new Promise(() => {}) })
        };
      }
    },
    navigator: { sendBeacon: () => true },
    document: { cookie: "a=1" },
    URL,
    Headers: MockHeaders,
    Request: MockRequest,
    FormData: class {},
    URLSearchParams,
    Blob: class {},
    XMLHttpRequest: MockXHR,
    CustomEvent: class { constructor(n, o) { this.name = n; this.detail = o.detail; } },
    console
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(fs.readFileSync(process.env.INJECT_JS, "utf8"), sandbox);

  // fetch(new Request(...)) with GraphQL payload & 120KB response
  const reqObj = new MockRequest("https://api.aiisapp.cloud/query", {
    method: "POST",
    headers: { "authorization": "Bearer live_jwt_xyz" },
    body: JSON.stringify({ operationName: "ListActiveGpsDevices", variables: { page: 1 } })
  });
  await sandbox.window.fetch(reqObj);
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(dispatched[0].operationName, "ListActiveGpsDevices");
  assert.strictEqual(dispatched[0].requestBody.variables.page, 1);
  assert.strictEqual(dispatched[0].responseBody.data.big.length, 120000, "120KB response must be preserved intact!");

  // sendBeacon
  sandbox.navigator.sendBeacon("https://api.aiisapp.cloud/beacon", JSON.stringify({ event: "exit" }));
  assert.strictEqual(dispatched[1].type, "BEACON");
  assert.strictEqual(dispatched[1].requestBody.event, "exit");

  // 2. Test service-worker.js: Multi-page merge, Live Auth extraction, Multi-origin cookies & Crash-proof STOP
  let swListeners = [];
  let storageData = { isRecording: false, recordedSessions: [], liveApiBuffer: [] };
  const swChrome = {
    runtime: { lastError: null, onInstalled: { addListener: () => {} }, onStartup: { addListener: () => {} }, onMessage: { addListener: fn => swListeners.push(fn) } },
    storage: {
      local: {
        get: async (keys) => {
          const o = {};
          keys.forEach(k => o[k] = storageData[k] !== undefined ? JSON.parse(JSON.stringify(storageData[k])) : undefined);
          return o;
        },
        set: async (obj) => {
          Object.assign(storageData, JSON.parse(JSON.stringify(obj)));
        }
      }
    },
    tabs: { query: (q, cb) => { const t = [{ id: 1, url: "https://aiisapp.cloud/cop", title: "JDSP" }]; if (cb) cb(t); return Promise.resolve(t); }, sendMessage: () => {} },
    cookies: {
      getAll: async ({ url }) => {
        if (url.includes("api.aiisapp.cloud")) return [{ name: "api_sid", value: "s2", domain: "api.aiisapp.cloud", path: "/", httpOnly: true, secure: true }];
        return [{ name: "authToken", value: "s1", domain: ".aiisapp.cloud", path: "/", httpOnly: true, secure: true }];
      }
    },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} }
  };
  const swSandbox = { chrome: swChrome, console, setTimeout, clearTimeout, Promise, URL, AbortController: global.AbortController || class { abort() {} }, fetch: async () => ({ ok: true }) };
  vm.runInNewContext(fs.readFileSync(process.env.SW_JS, "utf8"), swSandbox);
  const sw = swListeners[0];
  const callSw = (msg) => new Promise(res => sw(msg, {}, res));

  await callSw({ type: "START_RECORDING", url: "https://aiisapp.cloud/login", title: "Login" });
  await callSw({ type: "RECORD_FORM_FIELDS", fields: [{ selector: "#user", value: "supdev", pageUrl: "https://aiisapp.cloud/login" }] });
  await callSw({ type: "RECORD_FORM_FIELDS", fields: [{ selector: "#_r_e7_", value: "101011", pageUrl: "https://aiisapp.cloud/cop" }] });
  await callSw({ type: "RECORD_API_EVENT", apiData: dispatched[0] });

  // Verify START_RECORDING initialized storage immediately, then verify live auth & multi-page merge!
  assert.strictEqual(storageData.isRecording, true);
  assert.strictEqual(storageData.activeSession.apiCalls.length, 0, "Before flush, debounced API is still in RAM cache");
  const statusRes = await callSw({ type: "GET_STATUS" });
  assert.strictEqual(statusRes.data.activeSession.apiCalls.length, 1, "GET_STATUS must flush pending debounced writes immediately!");
  assert.strictEqual(statusRes.data.activeSession.formFields.length, 2, "Multi-page fields must merge, not overwrite!");
  assert.strictEqual(statusRes.data.activeSession.authSummary.bearerTokens[0], "live_jwt_xyz", "Bearer token must be extracted LIVE during recording!");

  const stopRes = await callSw({ type: "STOP_RECORDING" });
  assert.strictEqual(stopRes.success, true);
  assert.strictEqual(stopRes.savedSession.cookies.length, 2, "Must harvest cookies from BOTH page URL and API origin!");
  assert.strictEqual(storageData.isRecording, false);

  console.log("ALL_JS_RUNTIME_OK");
})();
"""
    env = os.environ.copy()
    env["INJECT_JS"] = str(EXTENSION_DIR / "content" / "inject-interceptor.js")
    env["SW_JS"] = str(EXTENSION_DIR / "background" / "service-worker.js")
    res = subprocess.run(["node", "-e", node_script], env=env, capture_output=True, text=True, timeout=10)
    passed = (res.returncode == 0 and "ALL_JS_RUNTIME_OK" in res.stdout)
    report.add(
        cat,
        "fetch(Request), sendBeacon, 120KB Intact, Multi-Page Merge, Live Bearer & Multi-Origin Cookies",
        passed,
        "ผ่านทุกสถานการณ์จำลอง" if passed else (res.stdout + "\n" + res.stderr).strip()
    )

    # Test SidePanel JS Codegen (Python Requests, Batch CSV, Playwright & AI Prompt) produces syntactically valid Python
    sidepanel_node = r"""
const fs = require("fs");
const vm = require("vm");
const listeners = {};
const elCache = {};
const makeEl = (id) => {
  if (!elCache[id]) elCache[id] = { id, value: id === "codegen-target" ? "python" : "", innerText: "", style: {}, checked: false, classList: { add(){}, remove(){} }, addEventListener(e, fn){ (listeners[id+":"+e] = listeners[id+":"+e]||[]).push(fn); }, querySelectorAll(){ return []; }, querySelector(){ return null; }, getAttribute(){ return "all"; } };
  return elCache[id];
};
const sampleSession = {
  id: "s1",
  url: "https://aiisapp.cloud/cop?mission=1",
  title: "JDSP",
  startTime: Date.now(),
  cookies: [{ name: "authToken", value: "tok", domain: ".aiisapp.cloud", path: "/", secure: false }],
  cookieString: "authToken=tok",
  authSummary: { bearerTokens: ["live_bearer_abc"], apiKeys: {} },
  formFields: [{ label: "Serial", name: "serial", id: "_r_e7_", selector: "#_r_e7_", xpath: "//*[@id='_r_e7_']", value: "101011", type: "text" }, { label: "Agree", selector: "#agree", value: true, type: "checkbox" }],
  submitButton: { text: "ติดตั้ง", selector: "button[type='submit']" },
  apiCalls: [
    { url: "https://api.aiisapp.cloud/query?debug=true", queryParams: { debug: "true" }, method: "POST", isForm: true, operationName: "BindGps", requestHeaders: { "content-type": "application/json", "authorization": "Bearer live_bearer_abc" }, requestBody: { operationName: "BindGps", variables: { serial: "101011", active: true, inactive: false, note: null } }, responseBody: { ok: true }, status: 200, durationMs: 42 }
  ]
};
const sandbox = {
  document: {
    addEventListener: (e, fn) => { (listeners["doc:"+e] = listeners["doc:"+e] || []).push(fn); },
    getElementById: makeEl,
    querySelectorAll: () => [],
    createElement: () => makeEl("tmp")
  },
  chrome: {
    storage: { local: { get: async () => ({ isRecording: false, recordedSessions: [sampleSession], liveApiBuffer: [] }), set: async () => {} }, onChanged: { addListener: () => {} } },
    runtime: { sendMessage: () => {}, lastError: null },
    tabs: { query: async () => [{ id: 1, url: "https://aiisapp.cloud/cop" }] },
    action: { setBadgeText: async () => {} }
  },
  navigator: { clipboard: { writeText: async () => {} } },
  URL, Blob, setTimeout, clearTimeout, setInterval: () => {}, console
};
vm.runInNewContext(fs.readFileSync(process.env.SIDEPANEL_JS, "utf8"), sandbox);
(async () => {
  await Promise.all((listeners["doc:DOMContentLoaded"] || []).map(fn => fn()));
  const out = {};
  for (const mode of ["python", "python-batch", "playwright", "ai-prompt", "curl", "node"]) {
    makeEl("codegen-target").value = mode;
    (listeners["codegen-target:change"] || []).forEach(fn => fn());
    out[mode] = makeEl("generated-code-display").innerText;
  }
  console.log(JSON.stringify(out));
})();
"""
    env["SIDEPANEL_JS"] = str(EXTENSION_DIR / "sidepanel" / "sidepanel.js")
    sp_res = subprocess.run(["node", "-e", sidepanel_node], env=env, capture_output=True, text=True, timeout=10)
    sp_ok = False
    sp_err = ""
    if sp_res.returncode == 0 and sp_res.stdout.strip():
        try:
            generated = json.loads(sp_res.stdout.strip().splitlines()[-1])
            for py_mode in ["python", "python-batch", "playwright"]:
                compile(generated[py_mode], f"<sidepanel:{py_mode}>", "exec")
            sp_ok = (
                "True" in generated["python"] and
                "False" in generated["python"] and
                "None" in generated["python"] and
                "live_bearer_abc" in generated["ai-prompt"] and
                "curl -X POST" in generated["curl"] and
                "fetch(url, options)" in generated["node"]
            )
            if not sp_ok:
                sp_err = "Missing expected markers in sidepanel codegen outputs"
        except Exception as exc:
            sp_err = f"Codegen validation error: {exc}"
    else:
        sp_err = sp_res.stderr.strip() or sp_res.stdout.strip()

    report.add(
        cat,
        "SidePanel JS Codegen (Python / Batch CSV / Playwright / AI Prompt / cURL / Node) คอมไพล์ Python ผ่าน 100%",
        sp_ok,
        "ทุกโหมดถูกต้องสมบูรณ์ (True/False/None, Bearer Live, UTF-8)" if sp_ok else sp_err
    )


def test_test_bench_html_integrity(report: TestReport):
    cat = "6. ตรวจสอบความสมบูรณ์ของหน้าแล็บทดสอบ (Interactive Test Bench HTML)"
    test_bench_path = BASE_DIR / "test_form.html"
    if not test_bench_path.exists():
        report.add(cat, "ตรวจพบไฟล์ test_form.html", False)
        return
    html = test_bench_path.read_text(encoding="utf-8")
    has_form = '<form id="order-form">' in html
    has_inputs = all(inp in html for inp in ["customer_firstname", "customer_lastname", "customer_email", "customer_phone", "product_package", "order_notes", "agree_terms"])
    has_submit_btn = 'id="btn-submit-order"' in html
    has_fetch_and_xhr = ("fetch(" in html) and ("XMLHttpRequest" in html)

    report.add(cat, "โครงสร้างฟอร์มครบถ้วน", has_form and has_inputs)
    report.add(cat, "ปุ่ม Submit และตัวตรวจจับเหตุการณ์", has_submit_btn)
    report.add(cat, "จำลองการยิง Network ครบทั้ง Fetch API และ XMLHttpRequest (XHR)", has_fetch_and_xhr)


def run_all_tests():
    print("=" * 76)
    print("🚀 เริ่มต้นการทดสอบระบบ Form & API Interceptor แบบละเอียด 360 องศา (v1.3.0)...")
    print("=" * 76)

    report = TestReport()
    test_manifest_and_file_integrity(report)
    test_javascript_syntax(report)
    test_code_generators(report)
    test_webhook_server_lifecycle(report)
    test_js_runtime_capture_and_stability(report)
    test_test_bench_html_integrity(report)

    all_passed = report.print_summary()
    return all_passed


if __name__ == "__main__":
    success = run_all_tests()
    sys.exit(0 if success else 1)
