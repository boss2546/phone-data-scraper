import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  safeId,
  buildPostKey,
  buildDeterministicRelativePath,
  prepareExportDataset,
  runExport,
} from "../../extension/lib/export-coordinator.js";
import { createMemoryMediaStore } from "../../extension/lib/idb-store.js";
import { validateExportSchema } from "../../extension/lib/json-exporter.js";

function createMockDownloadsAndUrl({ withObjectUrl = true } = {}) {
  const downloads = [];
  const createdUrls = new Map();
  const revokedUrls = [];
  const onChangedListeners = [];
  let nextId = 1;
  let urlSeq = 1;

  const urlApi = withObjectUrl
    ? {
        createObjectURL(blob) {
          const u = `blob:chrome-extension://mock/${urlSeq++}`;
          createdUrls.set(u, blob);
          return u;
        },
        revokeObjectURL(u) {
          revokedUrls.push(u);
        },
      }
    : undefined;

  const downloadsApi = {
    onChanged: {
      addListener(fn) {
        onChangedListeners.push(fn);
      },
      removeListener(fn) {
        const idx = onChangedListeners.indexOf(fn);
        if (idx !== -1) onChangedListeners.splice(idx, 1);
      },
    },
    async download(opts) {
      const id = nextId++;
      const blob = createdUrls.get(opts.url) || null;
      downloads.push({ id, ...opts, blob });
      return id;
    },
    emitComplete(id) {
      for (const fn of [...onChangedListeners]) {
        fn({ id, state: { current: "complete" } });
      }
    },
  };

  return { downloads, revokedUrls, urlApi, downloadsApi };
}

function unzipBufferToMap(zipBytes) {
  const script = `
import base64, io, json, sys, zipfile
data = sys.stdin.buffer.read()
out = {}
with zipfile.ZipFile(io.BytesIO(data), 'r') as zf:
    assert zf.testzip() is None
    for name in zf.namelist():
        out[name] = base64.b64encode(zf.read(name)).decode('ascii')
print(json.dumps(out))
`;
  const res = spawnSync("python3", ["-c", script], {
    input: Buffer.from(zipBytes),
    encoding: "utf8",
  });
  assert.equal(res.status, 0, res.stderr);
  const raw = JSON.parse(res.stdout);
  const map = new Map();
  for (const [k, b64] of Object.entries(raw)) {
    map.set(k, Buffer.from(b64, "base64"));
  }
  return map;
}

async function seedSampleInput() {
  const idbStore = createMemoryMediaStore();
  const imgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  const cmtImgBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const vidBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
  const cmtVidBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

  await idbStore.putMedia("m_post_img", new Blob([imgBytes], { type: "image/jpeg" }));
  await idbStore.putMedia("m_cmt_img", new Blob([cmtImgBytes], { type: "image/webp" }));
  await idbStore.putMedia("m_post_vid", new Blob([vidBytes], { type: "video/mp4" }));
  await idbStore.putMedia("m_cmt_vid", new Blob([cmtVidBytes], { type: "video/mp4" }));
  // Notice: "m_missing_blob" is intentionally NOT placed in idbStore

  const rawInput = {
    context: {
      context_type: "group",
      source_url: "https://www.facebook.com/groups/sample",
      source_title: "Sample Group",
    },
    scrapeConfig: {
      stopMode: "count",
      targetCount: 5,
      toggles: { comments: true, images: true, videos: true, links: true },
      exports: { images: true, videos: true, xlsx: true, json: true, zip: true },
    },
    sessionState: {
      stopReason: "count_reached",
      startedAt: "2026-11-27T00:00:00.000Z",
      finishedAt: "2026-11-27T00:01:00.000Z",
    },
    posts: [
      {
        post_index: 1,
        post_id: "1015982736412",
        post_url: "https://www.facebook.com/groups/sample/posts/1015982736412",
        context_type: "group",
        author: { name: "Alice", url: "https://www.facebook.com/alice" },
        timestamps: { created_at_iso: "2026-11-26T10:00:00.000Z", created_at_raw: "1h" },
        text: "โพสต์ทดสอบ",
        links: [{ url: "https://example.com", text: "Example" }],
        media: {
          images: [
            {
              media_id: "m_post_img",
              media_type: "image",
              source_url: "https://scontent.fbcdn.net/1.jpg",
              download_status: "downloaded",
              mime_type: "image/jpeg",
            },
            {
              media_id: "m_missing_blob",
              media_type: "image",
              source_url: "https://scontent.fbcdn.net/missing.jpg",
              download_status: "downloaded",
              mime_type: "image/jpeg",
            },
          ],
          videos: [
            {
              media_id: "m_post_vid",
              media_type: "video",
              source_url: "https://video.fbcdn.net/v1.mp4",
              download_status: "downloaded",
              mime_type: "video/mp4",
            },
            {
              media_id: "m_stream_vid",
              media_type: "video",
              source_url: "https://www.facebook.com/watch/?v=555",
              stream_url: "blob:https://www.facebook.com/stream-555",
              download_status: "stream_only_non_direct",
            },
          ],
        },
        comments: [
          {
            comment_index: 1,
            comment_id: "c_1",
            parent_comment_id: null,
            depth: 0,
            author: { name: "Bob", url: null },
            text: "รูปในคอมเมนต์",
            media: {
              images: [
                {
                  media_id: "m_cmt_img",
                  media_type: "image",
                  source_url: "https://scontent.fbcdn.net/c1.webp",
                  download_status: "downloaded",
                  mime_type: "image/webp",
                },
              ],
              videos: [
                {
                  media_id: "m_cmt_vid",
                  media_type: "video",
                  source_url: "https://video.fbcdn.net/cv1.mp4",
                  download_status: "downloaded",
                  mime_type: "video/mp4",
                },
              ],
            },
          },
        ],
      },
    ],
  };

  return { idbStore, rawInput };
}

test("safeId, buildPostKey, and buildDeterministicRelativePath match exact PROJECT.md § 4 patterns", () => {
  assert.equal(safeId("pfbid02-abc:123/xyz"), "pfbid02_abc_123_xyz");
  assert.equal(safeId("x".repeat(50)).length, 32);
  assert.match(safeId("ภาษาไทยล้วน"), /^id_[0-9a-f]{8}$/);
  assert.equal(safeId(null), "unknown");

  assert.equal(buildPostKey(1, "1015982736412"), "post_001_1015982736412");
  assert.equal(
    buildDeterministicRelativePath({
      postKey: "post_001_1015982736412",
      mediaType: "image",
      parentType: "post",
      mediaIndex: 1,
      ext: "jpg",
    }),
    "media/images/post_001_1015982736412/img_01.jpg"
  );
  assert.equal(
    buildDeterministicRelativePath({
      postKey: "post_001_1015982736412",
      mediaType: "image",
      parentType: "comment",
      commentIndex: 2,
      mediaIndex: 3,
      ext: "webp",
    }),
    "media/images/post_001_1015982736412/cmt_002_img_03.webp"
  );
  assert.equal(
    buildDeterministicRelativePath({
      postKey: "post_001_1015982736412",
      mediaType: "video",
      parentType: "comment",
      commentIndex: 1,
      mediaIndex: 1,
      ext: "mp4",
    }),
    "media/videos/post_001_1015982736412/cmt_001_vid_01.mp4"
  );
});

test("runExport default all-5-checked produces valid .zip where every data.json path exists inside archive and revokes ObjectURL on download complete", async () => {
  const { idbStore, rawInput } = await seedSampleInput();
  const { downloads, revokedUrls, urlApi, downloadsApi } = createMockDownloadsAndUrl();

  const res = await runExport(rawInput, {
    idbStore,
    urlApi,
    downloadsApi,
    exportedAt: "2026-11-27T00:15:00.000Z",
  });

  assert.equal(res.ok, true);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, "fb_scrape_group_20261127T001500Z.zip");

  // Not revoked until download completes
  assert.equal(revokedUrls.length, 0);
  downloadsApi.emitComplete(downloads[0].id);
  assert.equal(revokedUrls.length, 1);

  const zipBytes = new Uint8Array(await downloads[0].blob.arrayBuffer());
  const zipEntries = unzipBufferToMap(zipBytes);
  assert.equal(zipEntries.has("data.json"), true);
  assert.equal(zipEntries.has("workbook.xlsx"), true);
  assert.equal(zipEntries.has("media/images/post_001_1015982736412/img_01.jpg"), true);
  assert.equal(zipEntries.has("media/videos/post_001_1015982736412/vid_01.mp4"), true);
  assert.equal(zipEntries.has("media/images/post_001_1015982736412/cmt_001_img_01.webp"), true);
  assert.equal(zipEntries.has("media/videos/post_001_1015982736412/cmt_001_vid_01.mp4"), true);

  const parsedJson = JSON.parse(zipEntries.get("data.json").toString("utf8"));
  const schemaCheck = validateExportSchema(parsedJson, new Set(zipEntries.keys()));
  assert.deepEqual(schemaCheck, { valid: true, errors: [] });

  // Missing blob downgraded to failed, stream_only_non_direct preserved
  const missingEntry = parsedJson.media_manifest.find((m) => m.media_id === "m_missing_blob");
  assert.equal(missingEntry.download_status, "failed");
  assert.equal(missingEntry.relative_path, null);
  const streamEntry = parsedJson.media_manifest.find((m) => m.media_id === "m_stream_vid");
  assert.equal(streamEntry.download_status, "stream_only_non_direct");
  assert.equal(streamEntry.relative_path, null);
  assert.equal(streamEntry.stream_url, "blob:https://www.facebook.com/stream-555");
});

test("runExport handles checkbox combinations: only-zip, subset-zip, standalone (zip=false), all-false error, and SW Data URL fallback", async () => {
  const { idbStore, rawInput } = await seedSampleInput();

  // 1. Only zip=true (other 4 false) -> Combined/All semantics
  {
    const { downloads, urlApi, downloadsApi } = createMockDownloadsAndUrl();
    await runExport(rawInput, {
      idbStore,
      urlApi,
      downloadsApi,
      exportsOverride: { images: false, videos: false, xlsx: false, json: false, zip: true },
      revokeFallbackMs: 10,
    });
    const zipEntries = unzipBufferToMap(new Uint8Array(await downloads[0].blob.arrayBuffer()));
    assert.equal(zipEntries.has("data.json"), true);
    assert.equal(zipEntries.has("workbook.xlsx"), true);
    assert.equal(zipEntries.has("media/images/post_001_1015982736412/img_01.jpg"), true);
    assert.equal(zipEntries.has("media/videos/post_001_1015982736412/vid_01.mp4"), true);
  }

  // 2. Subset ZIP (zip=true, json=true, others false) -> only data.json in ZIP, media excluded cleanly
  {
    const { downloads, urlApi, downloadsApi } = createMockDownloadsAndUrl();
    const res = await runExport(rawInput, {
      idbStore,
      urlApi,
      downloadsApi,
      exportsOverride: { images: false, videos: false, xlsx: false, json: true, zip: true },
      revokeFallbackMs: 10,
    });
    const zipEntries = unzipBufferToMap(new Uint8Array(await downloads[0].blob.arrayBuffer()));
    assert.deepEqual(Array.from(zipEntries.keys()), ["data.json"]);
    assert.equal(
      res.exportData.media_manifest.some((m) => m.download_status === "excluded_by_export_filter"),
      true
    );
  }

  // 3. Standalone (zip=false, all 4 others true) -> individual file downloads
  {
    const { downloads, urlApi, downloadsApi } = createMockDownloadsAndUrl();
    await runExport(rawInput, {
      idbStore,
      urlApi,
      downloadsApi,
      exportsOverride: { images: true, videos: true, xlsx: true, json: true, zip: false },
      exportPrefix: "fb_standalone",
      revokeFallbackMs: 10,
    });
    assert.deepEqual(
      downloads.map((d) => d.filename),
      [
        "fb_standalone/data.json",
        "fb_standalone/workbook.xlsx",
        "fb_standalone/media/images/post_001_1015982736412/img_01.jpg",
        "fb_standalone/media/videos/post_001_1015982736412/vid_01.mp4",
        "fb_standalone/media/images/post_001_1015982736412/cmt_001_img_01.webp",
        "fb_standalone/media/videos/post_001_1015982736412/cmt_001_vid_01.mp4",
      ]
    );
  }

  // 4. All 5 false -> throws clear validation error
  {
    const { urlApi, downloadsApi } = createMockDownloadsAndUrl();
    await assert.rejects(
      () =>
        runExport(rawInput, {
          idbStore,
          urlApi,
          downloadsApi,
          exportsOverride: { images: false, videos: false, xlsx: false, json: false, zip: false },
        }),
      /No export targets selected/
    );
  }

  // 5. Service worker fallback without URL.createObjectURL -> uses data: URL
  {
    const { downloads, downloadsApi } = createMockDownloadsAndUrl({ withObjectUrl: false });
    await runExport(rawInput, {
      idbStore,
      urlApi: {},
      downloadsApi,
      exportsOverride: { images: false, videos: false, xlsx: false, json: true, zip: false },
    });
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].url.startsWith("data:application/json;charset=utf-8;base64,"), true);
  }

  // Confirm prepareExportDataset parity directly
  const prep = await prepareExportDataset(rawInput, { idbStore });
  assert.equal(prep.mediaPayloads.size, 4);
});

test("prepareExportDataset handles >=1000 indices, empty/whitespace post_id, duplicate media_id, and duplicate post_key safely", async () => {
  const idbStore = createMemoryMediaStore();
  const imgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  await idbStore.putMedia("dup_id", new Blob([imgBytes], { type: "image/jpeg" }));

  const manyImages = Array.from({ length: 100 }, (_, i) => {
    const id = `bulk_img_${i + 1}`;
    return {
      media_id: id,
      media_type: "image",
      source_url: `https://scontent.fbcdn.net/bulk_${i + 1}.jpg`,
      download_status: "downloaded",
      mime_type: "image/jpeg",
    };
  });
  for (const m of manyImages) {
    await idbStore.putMedia(m.media_id, new Blob([imgBytes], { type: "image/jpeg" }));
  }
  await idbStore.putMedia("cmt_1000_img", new Blob([imgBytes], { type: "image/jpeg" }));

  const rawInput = {
    context: { context_type: "page", source_url: "https://www.facebook.com/p", source_title: "P" },
    posts: [
      {
        post_index: 1000,
        post_id: "",
        media: { images: manyImages, videos: [] },
        comments: [
          {
            comment_index: 1000,
            comment_id: "c1000",
            media: {
              images: [
                {
                  media_id: "cmt_1000_img",
                  media_type: "image",
                  source_url: "https://scontent.fbcdn.net/c1000.jpg",
                  download_status: "downloaded",
                },
              ],
              videos: [],
            },
          },
        ],
      },
      {
        post_index: 1,
        post_id: "   ",
        media: {
          images: [
            {
              media_id: "dup_id",
              media_type: "image",
              source_url: "https://scontent.fbcdn.net/dup1.jpg",
              download_status: "downloaded",
            },
          ],
          videos: [],
        },
        comments: [],
      },
      {
        post_index: 1,
        post_id: "",
        media: {
          images: [
            {
              media_id: "dup_id",
              media_type: "image",
              source_url: "https://scontent.fbcdn.net/dup2.jpg",
              download_status: "downloaded",
            },
          ],
          videos: [],
        },
        comments: [],
      },
    ],
  };

  const { downloads, urlApi, downloadsApi } = createMockDownloadsAndUrl();
  const res = await runExport(rawInput, {
    idbStore,
    urlApi,
    downloadsApi,
    revokeFallbackMs: 10,
  });
  assert.equal(res.ok, true);

  const zipEntries = unzipBufferToMap(new Uint8Array(await downloads[0].blob.arrayBuffer()));
  const parsedJson = JSON.parse(zipEntries.get("data.json").toString("utf8"));

  assert.equal(parsedJson.posts[0].post_id, "row_1000");
  assert.equal(parsedJson.posts[0].post_key, "post_1000_row_1000");
  assert.equal(parsedJson.posts[0].media.images[99].relative_path, "media/images/post_1000_row_1000/img_100.jpg");
  assert.equal(
    parsedJson.posts[0].comments[0].media.images[0].relative_path,
    "media/images/post_1000_row_1000/cmt_1000_img_01.jpg"
  );

  // Empty & whitespace post_ids fell back to row_1, and duplicate post_key was disambiguated
  assert.equal(parsedJson.posts[1].post_id, "row_1");
  assert.equal(parsedJson.posts[2].post_id, "row_1");
  assert.notEqual(parsedJson.posts[1].post_key, parsedJson.posts[2].post_key);

  // Duplicate media_ids were disambiguated
  const manifestIds = parsedJson.media_manifest.map((m) => m.media_id);
  assert.equal(new Set(manifestIds).size, manifestIds.length);
  assert.equal(manifestIds.includes("dup_id"), true);
  assert.equal(manifestIds.includes("dup_id_2"), true);

  const schemaCheck = validateExportSchema(parsedJson, new Set(zipEntries.keys()));
  assert.deepEqual(schemaCheck, { valid: true, errors: [] });
});

test("prepareExportDataset resolves rawMediaId before disambiguated mediaId and guards non-finite post_index / invalid exportedAt", async () => {
  const idbStore = createMemoryMediaStore();
  const bytesDup = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xaa, 0x01]);
  const bytesDup2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xbb, 0x02]);
  await idbStore.putMedia("dup", new Blob([bytesDup], { type: "image/jpeg" }));
  await idbStore.putMedia("dup_2", new Blob([bytesDup2], { type: "image/jpeg" }));
  await idbStore.putMedia("missing_dup_2", new Blob([bytesDup2], { type: "image/jpeg" }));

  const rawInput = {
    context: { context_type: "group", source_url: "https://www.facebook.com/groups/g", source_title: "G" },
    posts: [
      {
        post_index: "not_a_num",
        post_id: "p1",
        media: {
          images: [
            { media_id: "dup", media_type: "image", source_url: "https://scontent.fbcdn.net/1.jpg", download_status: "downloaded" },
            { media_id: "dup", media_type: "image", source_url: "https://scontent.fbcdn.net/2.jpg", download_status: "downloaded" },
            { media_id: "dup_2", media_type: "image", source_url: "https://scontent.fbcdn.net/3.jpg", download_status: "downloaded" },
          ],
          videos: [],
        },
        comments: [],
      },
      {
        post_index: Number.NaN,
        post_id: "p2",
        media: {
          images: [
            // "missing_dup" is NOT in IDB, while "missing_dup_2" IS in IDB;
            // disambiguating the 2nd "missing_dup" to "missing_dup_2" must NOT steal "missing_dup_2"'s blob.
            { media_id: "missing_dup", media_type: "image", source_url: "https://scontent.fbcdn.net/4.jpg", download_status: "downloaded" },
            { media_id: "missing_dup", media_type: "image", source_url: "https://scontent.fbcdn.net/5.jpg", download_status: "downloaded" },
            { media_id: "missing_dup_2", media_type: "image", source_url: "https://scontent.fbcdn.net/6.jpg", download_status: "downloaded" },
          ],
          videos: [],
        },
        comments: [],
      },
    ],
  };

  const { downloads, urlApi, downloadsApi } = createMockDownloadsAndUrl();
  const res = await runExport(rawInput, {
    idbStore,
    urlApi,
    downloadsApi,
    exportedAt: "not-a-valid-date",
    revokeFallbackMs: 10,
  });

  assert.equal(res.ok, true);
  assert.equal(Number.isNaN(new Date(res.exportData.exported_at).getTime()), false);
  assert.equal(res.exportData.posts[0].post_index, 1);
  assert.equal(res.exportData.posts[1].post_index, 2);

  const zipEntries = unzipBufferToMap(new Uint8Array(await downloads[0].blob.arrayBuffer()));
  const parsedJson = JSON.parse(zipEntries.get("data.json").toString("utf8"));

  const p1Imgs = parsedJson.posts[0].media.images;
  assert.equal(p1Imgs[0].media_id, "dup");
  assert.equal(p1Imgs[1].media_id, "dup_2");
  assert.equal(p1Imgs[2].media_id, "dup_2_2");
  assert.equal(zipEntries.get(p1Imgs[0].relative_path)[4], 0xaa);
  assert.equal(zipEntries.get(p1Imgs[1].relative_path)[4], 0xaa);
  assert.equal(zipEntries.get(p1Imgs[2].relative_path)[4], 0xbb);

  const p2Imgs = parsedJson.posts[1].media.images;
  assert.equal(p2Imgs[0].download_status, "failed");
  assert.equal(p2Imgs[1].media_id, "missing_dup_2");
  assert.equal(p2Imgs[1].download_status, "failed");
  assert.equal(p2Imgs[2].media_id, "missing_dup_2_2");
  assert.equal(p2Imgs[2].download_status, "downloaded");
  assert.equal(zipEntries.get(p2Imgs[2].relative_path)[4], 0xbb);

  const schemaCheck = validateExportSchema(parsedJson, new Set(zipEntries.keys()));
  assert.deepEqual(schemaCheck, { valid: true, errors: [] });
});
