import test from "node:test";
import assert from "node:assert/strict";
import {
  NON_DIRECT_REASON,
  classifyStreamUrl,
  detectMediaFromBytes,
  resolveExtension,
  fetchMediaItem,
} from "../../extension/lib/media-fetcher.js";

test("classifyStreamUrl detects blob, HLS (.m3u8), DASH (.mpd), and direct URLs", () => {
  assert.deepEqual(classifyStreamUrl("blob:https://www.facebook.com/1234-5678"), {
    isDirect: false,
    streamType: "blob",
    reason: NON_DIRECT_REASON,
  });
  assert.deepEqual(
    classifyStreamUrl("https://video.fbcdn.net/v/t42/playlist.m3u8?efg=abc#frag"),
    {
      isDirect: false,
      streamType: "hls",
      reason: NON_DIRECT_REASON,
    }
  );
  assert.deepEqual(classifyStreamUrl("https://video.fbcdn.net/v/manifest.MPD?token=1"), {
    isDirect: false,
    streamType: "dash",
    reason: NON_DIRECT_REASON,
  });
  assert.deepEqual(classifyStreamUrl("https://video.fbcdn.net/v/video.mp4?oh=123"), {
    isDirect: true,
    streamType: null,
    reason: null,
  });
});

test("detectMediaFromBytes identifies magic signatures and rejects disguised HTML/JSON", () => {
  assert.deepEqual(detectMediaFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), {
    mime: "image/jpeg",
    ext: "jpg",
  });
  assert.deepEqual(
    detectMediaFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    { mime: "image/png", ext: "png" }
  );
  const webp = new Uint8Array(12);
  webp.set([0x52, 0x49, 0x46, 0x46], 0);
  webp.set([0x57, 0x45, 0x42, 0x50], 8);
  assert.deepEqual(detectMediaFromBytes(webp), { mime: "image/webp", ext: "webp" });

  const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.deepEqual(detectMediaFromBytes(mp4), { mime: "video/mp4", ext: "mp4" });

  const html = new TextEncoder().encode("  <!DOCTYPE html><html>Login</html>");
  assert.deepEqual(detectMediaFromBytes(html), { invalidTextPayload: true });

  // UTF-8 BOM before <!DOCTYPE html>
  const bomHtml = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("<!DOCTYPE html><html>Error</html>")]);
  assert.deepEqual(detectMediaFromBytes(bomHtml), { invalidTextPayload: true });

  // XML-prefixed DASH <MPD> manifest
  const dashXml = new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>');
  assert.deepEqual(detectMediaFromBytes(dashXml), { invalidStreamManifest: true, isDashXml: true });

  // Additional ISO BMFF MP4 brands: iso5, iso6, mp4v
  for (const brand of ["iso5", "iso6", "mp4v"]) {
    const brandBytes = new TextEncoder().encode(`\x00\x00\x00\x18ftyp${brand}`);
    assert.deepEqual(detectMediaFromBytes(brandBytes), { mime: "video/mp4", ext: "mp4" });
  }
});

test("fetchMediaItem downloads valid JPEG and MP4 payloads cleanly", async () => {
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const mp4Bytes = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00,
  ]);

  const imgResult = await fetchMediaItem(
    {
      media_id: "p001_img01",
      media_type: "image",
      source_url: "https://scontent.fbcdn.net/photo.jpg?size=full",
    },
    {
      fetchImpl: async () =>
        new Response(jpegBytes, { status: 200, headers: { "content-type": "image/jpeg" } }),
    }
  );
  assert.equal(imgResult.mediaItem.download_status, "downloaded");
  assert.equal(imgResult.mediaItem.mime_type, "image/jpeg");
  assert.equal(imgResult.mediaItem.byte_size, jpegBytes.length);
  assert.equal(imgResult.mediaItem.detected_ext, "jpg");
  assert.equal(imgResult.blob.size, jpegBytes.length);

  const vidResult = await fetchMediaItem(
    {
      media_id: "p001_vid01",
      media_type: "video",
      source_url: "https://video.fbcdn.net/clip.mp4",
    },
    {
      fetchImpl: async () =>
        new Response(mp4Bytes, { status: 200, headers: { "content-type": "video/mp4" } }),
    }
  );
  assert.equal(vidResult.mediaItem.download_status, "downloaded");
  assert.equal(vidResult.mediaItem.mime_type, "video/mp4");
  assert.equal(vidResult.mediaItem.detected_ext, "mp4");
});

test("fetchMediaItem classifies blob/HLS/DASH URLs and manifest MIME types as stream_only_non_direct without fetching blobs", async () => {
  let called = false;
  const blobUrlRes = await fetchMediaItem(
    {
      media_id: "p001_vid01",
      media_type: "video",
      source_url: "blob:https://www.facebook.com/abc-123",
    },
    {
      fetchImpl: async () => {
        called = true;
        return new Response();
      },
    }
  );
  assert.equal(called, false);
  assert.equal(blobUrlRes.mediaItem.download_status, "stream_only_non_direct");
  assert.equal(blobUrlRes.mediaItem.relative_path, null);
  assert.equal(blobUrlRes.mediaItem.error_or_reason, NON_DIRECT_REASON);
  assert.equal(blobUrlRes.blob, null);

  const hlsMimeRes = await fetchMediaItem(
    {
      media_id: "p001_vid02",
      media_type: "video",
      source_url: "https://video.fbcdn.net/stream",
    },
    {
      fetchImpl: async () =>
        new Response("#EXTM3U\n", {
          status: 200,
          headers: { "content-type": "application/vnd.apple.mpegurl" },
        }),
    }
  );
  assert.equal(hlsMimeRes.mediaItem.download_status, "stream_only_non_direct");
  assert.equal(hlsMimeRes.blob, null);

  const xmlDashRes = await fetchMediaItem(
    {
      media_id: "p001_vid03",
      media_type: "video",
      source_url: "https://video.fbcdn.net/stream-xml",
    },
    {
      fetchImpl: async () =>
        new Response('<?xml version="1.0" encoding="UTF-8"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>', {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        }),
    }
  );
  assert.equal(xmlDashRes.mediaItem.download_status, "stream_only_non_direct");
  assert.equal(xmlDashRes.mediaItem.relative_path, null);
  assert.equal(xmlDashRes.blob, null);

  for (const xmlMime of ["application/xml", "text/xml"]) {
    const mimeDashRes = await fetchMediaItem(
      {
        media_id: `p001_vid_${xmlMime}`,
        media_type: "video",
        source_url: "https://video.fbcdn.net/dash-manifest",
      },
      {
        fetchImpl: async () =>
          new Response('<?xml version="1.0" encoding="UTF-8"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>', {
            status: 200,
            headers: { "content-type": `${xmlMime}; charset=utf-8` },
          }),
      }
    );
    assert.equal(mimeDashRes.mediaItem.download_status, "stream_only_non_direct");
    assert.equal(mimeDashRes.blob, null);
  }

  const longPreambleDashRes = await fetchMediaItem(
    {
      media_id: "p001_vid_preamble",
      media_type: "video",
      source_url: "https://video.fbcdn.net/dash-preamble",
    },
    {
      fetchImpl: async () =>
        new Response(
          `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${"x".repeat(700)} -->\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>`,
          {
            status: 200,
            headers: { "content-type": "application/xml" },
          }
        ),
    }
  );
  assert.equal(longPreambleDashRes.mediaItem.download_status, "stream_only_non_direct");
  assert.equal(longPreambleDashRes.blob, null);
});

test("fetchMediaItem marks HTTP errors, HTML payloads, 0-byte bodies, and timeouts as failed", async () => {
  const http403 = await fetchMediaItem(
    { media_id: "m1", media_type: "image", source_url: "https://scontent.fbcdn.net/403.jpg" },
    { fetchImpl: async () => new Response("Forbidden", { status: 403 }) }
  );
  assert.equal(http403.mediaItem.download_status, "failed");
  assert.equal(http403.mediaItem.error_or_reason, "HTTP 403");

  const disguisedHtml = await fetchMediaItem(
    { media_id: "m2", media_type: "image", source_url: "https://scontent.fbcdn.net/login.jpg" },
    {
      fetchImpl: async () =>
        new Response("<html><body>Sign in</body></html>", {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
    }
  );
  assert.equal(disguisedHtml.mediaItem.download_status, "failed");
  assert.match(disguisedHtml.mediaItem.error_or_reason, /HTML\/JSON/);

  const bomDisguisedHtml = await fetchMediaItem(
    { media_id: "m2_bom", media_type: "image", source_url: "https://scontent.fbcdn.net/login-bom.jpg" },
    {
      fetchImpl: async () =>
        new Response(
          new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("<!DOCTYPE html><html>Login</html>")]),
          {
            status: 200,
            headers: { "content-type": "image/jpeg" },
          }
        ),
    }
  );
  assert.equal(bomDisguisedHtml.mediaItem.download_status, "failed");
  assert.match(bomDisguisedHtml.mediaItem.error_or_reason, /HTML\/JSON/);

  for (const xmlMime of ["application/xml", "text/xml"]) {
    const nonMpdXml = await fetchMediaItem(
      { media_id: `m2_xml_${xmlMime}`, media_type: "video", source_url: "https://video.fbcdn.net/error.xml" },
      {
        fetchImpl: async () =>
          new Response('<?xml version="1.0"?><Error><Code>AccessDenied</Code></Error>', {
            status: 200,
            headers: { "content-type": xmlMime },
          }),
      }
    );
    assert.equal(nonMpdXml.mediaItem.download_status, "failed");
    assert.match(nonMpdXml.mediaItem.error_or_reason, /Unexpected content-type/);
  }

  const emptyBody = await fetchMediaItem(
    { media_id: "m3", media_type: "image", source_url: "https://scontent.fbcdn.net/empty.jpg" },
    {
      fetchImpl: async () =>
        new Response(new Uint8Array(0), { status: 200, headers: { "content-type": "image/jpeg" } }),
    }
  );
  assert.equal(emptyBody.mediaItem.download_status, "failed");
  assert.match(emptyBody.mediaItem.error_or_reason, /0 bytes/);

  const timedOut = await fetchMediaItem(
    { media_id: "m4", media_type: "image", source_url: "https://scontent.fbcdn.net/slow.jpg" },
    {
      timeoutMs: 15,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    }
  );
  assert.equal(timedOut.mediaItem.download_status, "failed");
  assert.match(timedOut.mediaItem.error_or_reason, /timed out/i);

  assert.equal(resolveExtension({ contentType: "image/jpeg", mediaType: "image" }), "jpg");
  assert.equal(
    resolveExtension({ url: "https://scontent.fbcdn.net/pic.webp?oh=1", mediaType: "image" }),
    "webp"
  );
});
