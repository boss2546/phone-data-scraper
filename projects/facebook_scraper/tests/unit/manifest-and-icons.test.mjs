import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../..");
const EXT_DIR = path.join(PROJECT_ROOT, "extension");

function parsePngIhdr(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.subarray(0, 8).equals(sig), `Invalid PNG signature in ${filePath}`);
  const chunkType = buf.subarray(12, 16).toString("ascii");
  assert.equal(chunkType, "IHDR", `First chunk must be IHDR in ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
  };
}

test("extension/popup directory is removed and legacy Python files remain intact", () => {
  assert.equal(fs.existsSync(path.join(EXT_DIR, "popup")), false);
  assert.equal(fs.existsSync(path.join(PROJECT_ROOT, "run.py")), true);
  assert.equal(fs.existsSync(path.join(PROJECT_ROOT, "src")), true);
});

test("manifest.json conforms strictly to MV3 contract", () => {
  const manifestPath = path.join(EXT_DIR, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background?.service_worker, "background/service-worker.js");
  assert.equal(manifest.background?.type, "module");
  assert.equal(manifest.side_panel?.default_path, "sidepanel/sidepanel.html");
  assert.equal(manifest.action?.default_popup, undefined);

  assert.deepEqual(manifest.permissions, [
    "storage",
    "unlimitedStorage",
    "tabs",
    "scripting",
    "sidePanel",
    "downloads",
    "alarms",
  ]);
  assert.equal(manifest.permissions.includes("activeTab"), false);

  assert.deepEqual(manifest.host_permissions, [
    "https://*.facebook.com/*",
    "https://*.fbcdn.net/*",
    "https://*.fbsbx.com/*",
  ]);
  assert.equal(manifest.host_permissions.includes("<all_urls>"), false);

  assert.equal(manifest.content_scripts.length, 2);
  assert.deepEqual(manifest.content_scripts[0], {
    matches: ["https://*.facebook.com/*"],
    js: ["content/main-hook.js"],
    world: "MAIN",
    run_at: "document_start",
  });
  assert.deepEqual(manifest.content_scripts[1], {
    matches: ["https://*.facebook.com/*"],
    js: [
      "content/dom-selectors.js",
      "content/media-viewer.js",
      "content/comment-expander.js",
      "content/content.js",
    ],
    world: "ISOLATED",
    run_at: "document_idle",
  });

  assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.background.service_worker)));
});

test("icon-16.png, icon-48.png, and icon-128.png exist with exact RGBA PNG dimensions", () => {
  for (const size of [16, 48, 128]) {
    const iconPath = path.join(EXT_DIR, "icons", `icon-${size}.png`);
    assert.equal(fs.existsSync(iconPath), true, `Missing ${iconPath}`);
    const ihdr = parsePngIhdr(iconPath);
    assert.equal(ihdr.width, size);
    assert.equal(ihdr.height, size);
    assert.equal(ihdr.bitDepth, 8);
    assert.equal(ihdr.colorType, 6, `Expected RGBA colorType=6 for ${iconPath}`);
  }
});
