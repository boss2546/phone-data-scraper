import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  crc32,
  normalizeZipPath,
  toDosDateTime,
  ZipBuilder,
  buildZipBytes,
  buildZip,
} from "../../extension/lib/zip-builder.js";

function runPythonZipInspector(zipBytes) {
  const script = `
import io, json, sys, zipfile, zlib
data = sys.stdin.buffer.read()
with zipfile.ZipFile(io.BytesIO(data), 'r') as zf:
    bad = zf.testzip()
    infos = []
    for info in zf.infolist():
        content = zf.read(info.filename)
        infos.append({
            'filename': info.filename,
            'flag_bits': info.flag_bits,
            'compress_type': info.compress_type,
            'compress_size': info.compress_size,
            'file_size': info.file_size,
            'crc': info.CRC,
            'actual_crc': zlib.crc32(content) & 0xFFFFFFFF,
            'content_utf8': content.decode('utf-8', errors='replace'),
        })
print(json.dumps({'bad': bad, 'infos': infos}))
`;
  const res = spawnSync("python3", ["-c", script], {
    input: Buffer.from(zipBytes),
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Python zipfile failed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

test("crc32 matches Python zlib.crc32 including high-bit (>= 0x80000000) values", () => {
  const samples = [
    new Uint8Array(0),
    new TextEncoder().encode("hello"),
    new TextEncoder().encode("สวัสดีครับ 🚀🔥 Facebook Scraper"),
    crypto.randomBytes(257),
  ];
  for (const sample of samples) {
    const jsCrc = crc32(sample);
    const py = spawnSync(
      "python3",
      ["-c", "import sys, zlib; print(zlib.crc32(sys.stdin.buffer.read()) & 0xFFFFFFFF)"],
      { input: Buffer.from(sample), encoding: "utf8" }
    );
    assert.equal(py.status, 0);
    assert.equal(jsCrc, Number(py.stdout.trim()));
  }
  // Specifically ensure unsigned result with bit 31 set for known payload
  const highBitPayload = new TextEncoder().encode("123456789");
  assert.equal(crc32(highBitPayload), 0xcbf43926);
});

test("normalizeZipPath rejects traversal and empty segments, and ZipBuilder rejects duplicates", () => {
  assert.equal(normalizeZipPath("/media\\images/post_001/img_01.jpg"), "media/images/post_001/img_01.jpg");
  assert.throws(() => normalizeZipPath(""), /empty/);
  assert.throws(() => normalizeZipPath("../secret.txt"), /Invalid ZIP entry/);
  assert.throws(() => normalizeZipPath("a/./b.txt"), /Invalid ZIP entry/);

  const zb = new ZipBuilder();
  zb.addFile("data.json", "{}");
  assert.throws(() => zb.addFile("data.json", "{}"), /Duplicate ZIP entry/);
});

test("buildZipBytes handles empty archive, empty file, Thai/Emoji UTF-8 filenames, and passes unzip -t", async () => {
  const emptyZip = await buildZipBytes([]);
  assert.equal(emptyZip.length, 22);
  const emptyReport = runPythonZipInspector(emptyZip);
  assert.equal(emptyReport.bad, null);
  assert.equal(emptyReport.infos.length, 0);

  const thaiPath = "โพสต์_ทดสอบ_🚀/ข้อมูล.txt";
  const repeatedJson = JSON.stringify({ hello: "world", items: Array(200).fill("Facebook") });
  const randomMedia = crypto.randomBytes(512);

  const zipBytes = await buildZipBytes([
    { path: "empty.txt", data: "" },
    { path: thaiPath, data: "สวัสดีประเทศไทย 🔥" },
    { path: "data.json", data: repeatedJson },
    { path: "media/images/post_001_123/img_01.jpg", data: randomMedia },
  ]);

  const report = runPythonZipInspector(zipBytes);
  assert.equal(report.bad, null);
  assert.equal(report.infos.length, 4);

  const emptyInfo = report.infos[0];
  assert.equal(emptyInfo.crc, 0);
  assert.equal(emptyInfo.compress_type, 0);
  assert.equal(emptyInfo.compress_size, 0);

  const thaiInfo = report.infos[1];
  assert.equal(thaiInfo.filename, thaiPath);
  assert.equal((thaiInfo.flag_bits & 0x0800) !== 0, true);
  assert.equal(thaiInfo.content_utf8, "สวัสดีประเทศไทย 🔥");

  // Also verify UTF-8 flag bit 0x0800 in Local File Header directly
  const lfhView = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  assert.equal(lfhView.getUint32(0, true), 0x04034b50);
  assert.equal((lfhView.getUint16(6, true) & 0x0800) !== 0, true);

  const jsonInfo = report.infos[2];
  assert.equal(jsonInfo.compress_type, 8);
  assert.ok(jsonInfo.compress_size < jsonInfo.file_size);

  const jpgInfo = report.infos[3];
  assert.equal(jpgInfo.compress_type, 0);
  assert.equal(jpgInfo.compress_size, jpgInfo.file_size);

  // Verify with /usr/bin/unzip -t using portable temporary directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fb-scraper-zip-"));
  const tempZipPath = path.join(tmpDir, "test_archive.zip");
  try {
    fs.writeFileSync(tempZipPath, zipBytes);
    const unzipRes = spawnSync("unzip", ["-t", tempZipPath], { encoding: "utf8" });
    assert.equal(unzipRes.status, 0, `unzip -t failed: ${unzipRes.stderr}\n${unzipRes.stdout}`);
    assert.match(unzipRes.stdout, /No errors detected/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ZipBuilder falls back cleanly to STORE when CompressionStream is unavailable", async () => {
  const originalCs = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const blob = await buildZip([{ path: "note.txt", data: "A".repeat(1000) }]);
    assert.equal(blob.type, "application/zip");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const report = runPythonZipInspector(bytes);
    assert.equal(report.bad, null);
    assert.equal(report.infos[0].compress_type, 0);
    assert.equal(report.infos[0].content_utf8, "A".repeat(1000));
  } finally {
    globalThis.CompressionStream = originalCs;
  }

  const dos = toDosDateTime(new Date(Date.UTC(2026, 10, 27, 12, 30, 10)));
  assert.ok(dos.dosTime > 0 && dos.dosDate > 0);
});
