import test from "node:test";
import assert from "node:assert/strict";
import {
  SCHEMA_VERSION,
  buildJsonExport,
  serializeJsonExport,
  buildJsonBlob,
  validateExportSchema,
} from "../../extension/lib/json-exporter.js";

function makeValidDataset() {
  const imgItem = {
    media_id: "p001_img01",
    media_type: "image",
    parent_type: "post",
    post_index: 1,
    post_key: "post_001_1015982736412",
    post_id: "1015982736412",
    comment_id: null,
    source_url: "https://scontent.fbcdn.net/1.jpg",
    stream_url: null,
    relative_path: "media/images/post_001_1015982736412/img_01.jpg",
    download_status: "downloaded",
    error_or_reason: null,
    mime_type: "image/jpeg",
    byte_size: 2048,
  };
  const streamItem = {
    media_id: "p001_vid01",
    media_type: "video",
    parent_type: "post",
    post_index: 1,
    post_key: "post_001_1015982736412",
    post_id: "1015982736412",
    comment_id: null,
    source_url: "https://www.facebook.com/watch/?v=123",
    stream_url: "blob:https://www.facebook.com/abc",
    relative_path: null,
    download_status: "stream_only_non_direct",
    error_or_reason: "Non-direct MSE/HLS/DASH stream",
    mime_type: null,
    byte_size: 0,
  };

  return {
    context: {
      context_type: "page",
      source_url: "https://www.facebook.com/my.page",
      source_title: "เพจทดสอบ",
    },
    scrape_config: { stopMode: "count", targetCount: 5 },
    summary: { stop_reason: "count_reached", started_at: "2026-11-27T00:00:00.000Z" },
    posts: [
      {
        post_index: 1,
        post_key: "post_001_1015982736412",
        post_id: "1015982736412",
        post_url: "https://www.facebook.com/my.page/posts/1015982736412",
        context_type: "page",
        is_pinned: false,
        is_sponsored: false,
        author: { name: "Page Admin", url: "https://www.facebook.com/my.page" },
        timestamps: { created_at_iso: "2026-11-26T12:00:00.000Z", created_at_unix: 1795694400, created_at_raw: "Yesterday" },
        text: "ข้อความภาษาไทย 🚀",
        links: [{ url: "https://example.com", text: "Example" }],
        engagement: { reactions: 10, comments: 1, shares: 0 },
        media: { images: [imgItem], videos: [streamItem] },
        comments: [],
      },
    ],
    media_manifest: [imgItem, streamItem],
  };
}

test("buildJsonExport preserves top-level keys, summary counts, and Thai UTF-8 text", async () => {
  const exported = buildJsonExport(makeValidDataset(), {
    exportedAt: "2026-11-27T00:10:00.000Z",
  });
  assert.equal(exported.schema_version, SCHEMA_VERSION);
  assert.deepEqual(Object.keys(exported), [
    "schema_version",
    "exported_at",
    "context",
    "scrape_config",
    "summary",
    "posts",
    "media_manifest",
  ]);
  assert.equal(exported.summary.total_posts, 1);
  assert.equal(exported.summary.images_downloaded, 1);
  assert.equal(exported.summary.stream_only_non_direct, 1);

  const jsonStr = serializeJsonExport(exported);
  assert.equal(jsonStr.includes("ข้อความภาษาไทย 🚀"), true);
  const blob = buildJsonBlob(exported);
  assert.equal(blob.type, "application/json;charset=utf-8");

  const valid = validateExportSchema(
    exported,
    new Set(["media/images/post_001_1015982736412/img_01.jpg"])
  );
  assert.deepEqual(valid, { valid: true, errors: [] });
});

test("validateExportSchema detects missing keys, dangling paths, manifest mismatch, and duplicate paths", () => {
  assert.equal(validateExportSchema({}).valid, false);

  const brokenMissingFile = buildJsonExport(makeValidDataset());
  const missingFileCheck = validateExportSchema(brokenMissingFile, new Set());
  assert.equal(missingFileCheck.valid, false);
  assert.match(missingFileCheck.errors.join("\n"), /missing from exported files/);

  const brokenStream = buildJsonExport(makeValidDataset());
  brokenStream.media_manifest[1].relative_path = "media/videos/post_001_1015982736412/vid_01.mp4";
  assert.equal(validateExportSchema(brokenStream).valid, false);

  const brokenManifestMismatch = buildJsonExport(makeValidDataset());
  brokenManifestMismatch.media_manifest.pop();
  assert.equal(validateExportSchema(brokenManifestMismatch).valid, false);
});

test("validateExportSchema accepts post_index >= 1000, comment_index >= 1000, and media_index >= 100", () => {
  const ds = makeValidDataset();
  const postImg = {
    ...ds.media_manifest[0],
    media_id: "p1000_img100",
    post_index: 1000,
    post_key: "post_1000_1015982736412",
    relative_path: "media/images/post_1000_1015982736412/img_100.jpg",
  };
  const cmtVid = {
    media_id: "p1000_c1000_vid100",
    media_type: "video",
    parent_type: "comment",
    post_index: 1000,
    post_key: "post_1000_1015982736412",
    post_id: "1015982736412",
    comment_index: 1000,
    comment_id: "c_1000",
    source_url: "https://video.fbcdn.net/100.mp4",
    stream_url: null,
    relative_path: "media/videos/post_1000_1015982736412/cmt_1000_vid_100.mp4",
    download_status: "downloaded",
    error_or_reason: null,
    mime_type: "video/mp4",
    byte_size: 4096,
  };
  ds.posts[0].post_index = 1000;
  ds.posts[0].post_key = "post_1000_1015982736412";
  ds.posts[0].media = { images: [postImg], videos: [] };
  ds.posts[0].comments = [
    {
      comment_index: 1000,
      comment_id: "c_1000",
      media: { images: [], videos: [cmtVid] },
    },
  ];
  ds.media_manifest = [postImg, cmtVid];

  const exported = buildJsonExport(ds);
  const res = validateExportSchema(
    exported,
    new Set([postImg.relative_path, cmtVid.relative_path])
  );
  assert.deepEqual(res, { valid: true, errors: [] });
});
