import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  EXCEL_MAX_CELL_CHARS,
  sanitizeXmlText,
  colToLetter,
  buildWorkbookParts,
  buildXlsxBytes,
  buildXlsxBlob,
} from "../../extension/lib/xlsx-builder.js";

function inspectXlsxWithPython(xlsxBytes) {
  const script = `
import io, json, sys, zipfile
import xml.etree.ElementTree as ET

data = sys.stdin.buffer.read()
with zipfile.ZipFile(io.BytesIO(data), 'r') as zf:
    bad = zf.testzip()
    names = zf.namelist()
    parsed = {}
    for name in names:
        raw = zf.read(name).decode('utf-8')
        root = ET.fromstring(raw)
        parsed[name] = root.tag
    wb_root = ET.fromstring(zf.read('xl/workbook.xml'))
    ns = {'main': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    sheet_names = [el.attrib['name'] for el in wb_root.findall('.//main:sheet', ns)]
    posts_xml = zf.read('xl/worksheets/sheet2.xml').decode('utf-8')
    styles_xml = zf.read('xl/styles.xml').decode('utf-8')
print(json.dumps({
    'bad': bad,
    'names': names,
    'sheet_names': sheet_names,
    'posts_xml': posts_xml,
    'styles_xml': styles_xml,
}))
`;
  const res = spawnSync("python3", ["-c", script], {
    input: Buffer.from(xlsxBytes),
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Python XLSX check failed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

test("colToLetter maps 1-based column indices accurately", () => {
  assert.equal(colToLetter(1), "A");
  assert.equal(colToLetter(26), "Z");
  assert.equal(colToLetter(27), "AA");
  assert.equal(colToLetter(52), "AZ");
});

test("sanitizeXmlText strips invalid control chars, fixes lone surrogates, and enforces 32,767 char limit", () => {
  const dirty = "Hello\x00\x01\x08\x0B\x0C\x1F\uFFFEWorld\t\n\r\uD83Da\uDC00b";
  const cleaned = sanitizeXmlText(dirty);
  assert.equal(cleaned, "HelloWorld\t\n\r\uFFFDa\uFFFDb");

  // Put surrogate pair right across truncation cut index (32767 - 14 = 32753)
  const prefix = "A".repeat(32752);
  const emoji = "🚀"; // 2 UTF-16 code units at 32752..32753
  const longText = prefix + emoji + "B".repeat(500);
  const truncated = sanitizeXmlText(longText);
  assert.ok(truncated.length <= EXCEL_MAX_CELL_CHARS);
  assert.equal(truncated.endsWith("...[TRUNCATED]"), true);
  // Ensure no trailing lone high surrogate before suffix
  const beforeSuffix = truncated.slice(0, truncated.length - "...[TRUNCATED]".length);
  const lastCharCode = beforeSuffix.charCodeAt(beforeSuffix.length - 1);
  assert.equal(lastCharCode >= 0xd800 && lastCharCode <= 0xdbff, false);
});

test("buildXlsxBytes generates valid 4-sheet OOXML workbook preserving Facebook IDs, Thai/Emoji, and XML escaping", async () => {
  const sampleExport = {
    schema_version: "1.0.0",
    exported_at: "2026-11-27T00:00:00.000Z",
    context: {
      context_type: "group",
      source_url: "https://www.facebook.com/groups/test",
      source_title: "กลุ่มทดสอบ 🚀",
    },
    scrape_config: {
      stopMode: "count",
      toggles: { comments: true, images: true, videos: true, links: true },
    },
    summary: {
      total_posts: 1,
      total_comments: 1,
      total_links: 1,
      total_media_items: 2,
      images_downloaded: 1,
      videos_downloaded: 0,
      stream_only_non_direct: 1,
      media_failed: 0,
      stop_reason: "count_reached",
      started_at: "2026-11-27T00:00:00.000Z",
      finished_at: "2026-11-27T00:01:00.000Z",
    },
    posts: [
      {
        post_index: 1,
        post_key: "post_001_1015982736412019283",
        post_id: "1015982736412019283",
        post_url: "https://www.facebook.com/groups/test/posts/1015982736412019283",
        context_type: "group",
        is_pinned: false,
        is_sponsored: false,
        author: { name: "ผู้เขียน <A&B>", url: "https://www.facebook.com/user1" },
        timestamps: { created_at_iso: "2026-11-26T10:00:00.000Z", created_at_raw: "1 ชม." },
        text: "=SUM(A1:A2) ทดสอบภาษาไทย 🔥 <script>&\"'</script>\x00",
        links: [{ url: "https://example.com?a=1&b=2", text: "Link" }],
        engagement: { reactions: 42, comments: 5, shares: 2 },
        media: {
          images: [
            {
              media_id: "p001_img01",
              relative_path: "media/images/post_001_1015982736412019283/img_01.jpg",
              download_status: "downloaded",
            },
          ],
          videos: [
            {
              media_id: "p001_vid01",
              relative_path: null,
              source_url: "https://www.facebook.com/watch/?v=999",
              stream_url: "blob:https://www.facebook.com/abc",
              download_status: "stream_only_non_direct",
            },
          ],
        },
        comments: [
          {
            comment_index: 1,
            comment_id: "9988776655443322110",
            parent_comment_id: null,
            depth: 0,
            author: { name: "ผู้ตอบ", url: null },
            timestamps: { created_at_iso: "2026-11-26T10:05:00.000Z", created_at_raw: "5 นาที" },
            text: "ยอดเยี่ยมครับ 👍",
            links: [],
            reactions_count: 3,
            media: { images: [], videos: [] },
          },
        ],
      },
    ],
    media_manifest: [
      {
        media_id: "p001_img01",
        media_type: "image",
        parent_type: "post",
        post_index: 1,
        post_key: "post_001_1015982736412019283",
        post_id: "1015982736412019283",
        comment_index: null,
        comment_id: null,
        relative_path: "media/images/post_001_1015982736412019283/img_01.jpg",
        download_status: "downloaded",
        source_url: "https://scontent.fbcdn.net/img.jpg",
        stream_url: null,
        mime_type: "image/jpeg",
        byte_size: 1234,
        error_or_reason: null,
      },
      {
        media_id: "p001_vid01",
        media_type: "video",
        parent_type: "post",
        post_index: 1,
        post_key: "post_001_1015982736412019283",
        post_id: "1015982736412019283",
        comment_index: null,
        comment_id: null,
        relative_path: null,
        download_status: "stream_only_non_direct",
        source_url: "https://www.facebook.com/watch/?v=999",
        stream_url: "blob:https://www.facebook.com/abc",
        mime_type: null,
        byte_size: 0,
        error_or_reason: "Non-direct MSE/HLS/DASH stream",
      },
    ],
  };

  const parts = buildWorkbookParts(sampleExport);
  assert.equal(parts.sheets.length, 4);

  const bytes = await buildXlsxBytes(sampleExport);
  const inspected = inspectXlsxWithPython(bytes);
  assert.equal(inspected.bad, null);
  assert.deepEqual(inspected.sheet_names, ["Summary", "Posts", "Comments", "Media_Index"]);

  // Verify 19-digit Facebook ID is inlineStr (never numeric precision loss)
  assert.match(inspected.posts_xml, /t="inlineStr" s="0"><is><t xml:space="preserve">1015982736412019283<\/t>/);
  // Verify formula-like text stays literal inlineStr
  assert.match(inspected.posts_xml, /=SUM\(A1:A2\) ทดสอบภาษาไทย/);
  // Verify OOXML styles.xml includes none + gray125 required fills
  assert.match(inspected.styles_xml, /patternType="none"/);
  assert.match(inspected.styles_xml, /patternType="gray125"/);

  const blob = await buildXlsxBlob(sampleExport);
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.ok(blob.size > 500);
});
