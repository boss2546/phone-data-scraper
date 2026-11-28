export const NON_DIRECT_REASON = "Non-direct MSE/HLS/DASH stream";

const STREAM_MIME_TYPES = new Set([
  "application/dash+xml",
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/mpegurl",
  "audio/x-mpegurl",
]);

const XML_SNIFF_MIME_TYPES = new Set(["application/xml", "text/xml"]);

const TEXT_ERROR_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "application/json",
  "text/plain",
  "application/xml",
  "text/xml",
]);

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heic",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

const ALLOWED_URL_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "avif",
  "heic",
  "mp4",
  "mov",
  "webm",
]);

function cleanMimeType(rawContentType) {
  if (!rawContentType || typeof rawContentType !== "string") return "";
  return rawContentType.split(";")[0].trim().toLowerCase();
}

function extractUrlPathname(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    return new URL(rawUrl).pathname.toLowerCase();
  } catch {
    return rawUrl.split(/[?#]/)[0].toLowerCase();
  }
}

export function classifyStreamUrl(url) {
  if (!url || typeof url !== "string") {
    return { isDirect: true, streamType: null, reason: null };
  }
  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();

  if (lower.startsWith("blob:")) {
    return { isDirect: false, streamType: "blob", reason: NON_DIRECT_REASON };
  }

  const pathname = extractUrlPathname(trimmed);
  if (pathname.endsWith(".m3u8")) {
    return { isDirect: false, streamType: "hls", reason: NON_DIRECT_REASON };
  }
  if (pathname.endsWith(".mpd")) {
    return { isDirect: false, streamType: "dash", reason: NON_DIRECT_REASON };
  }

  return { isDirect: true, streamType: null, reason: null };
}

function asciiAt(bytes, start, length) {
  if (bytes.length < start + length) return "";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

export function detectMediaFromBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // GIF: GIF8
  if (bytes.length >= 4 && asciiAt(bytes, 0, 4) === "GIF8") {
    return { mime: "image/gif", ext: "gif" };
  }

  // WebP: RIFF....WEBP
  if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === "RIFF" && asciiAt(bytes, 8, 4) === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }

  // EBML / WebM: 1A 45 DF A3
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return { mime: "video/webm", ext: "webm" };
  }

  // ISO BMFF: ....ftyp<brand>
  if (bytes.length >= 12 && asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") {
      return { mime: "image/avif", ext: "avif" };
    }
    if (brand === "heic" || brand === "heix" || brand === "mif1") {
      return { mime: "image/heic", ext: "heic" };
    }
    if (brand === "qt  ") {
      return { mime: "video/quicktime", ext: "mov" };
    }
    if (
      brand === "mp41" ||
      brand === "mp42" ||
      brand === "isom" ||
      brand === "iso2" ||
      brand === "iso5" ||
      brand === "iso6" ||
      brand === "mp4v" ||
      brand === "avc1" ||
      brand === "M4V "
    ) {
      return { mime: "video/mp4", ext: "mp4" };
    }
  }

  // Check for HTML / XML / JSON error payloads disguised with wrong MIME
  let offset = 0;
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    offset = 3;
  }
  const maxLeadOffset = offset + 64;
  while (offset < bytes.length && offset < maxLeadOffset && bytes[offset] <= 0x20) {
    offset++;
  }
  const sampleLen = Math.min(bytes.length - offset, 2048);
  if (sampleLen > 0) {
    let sample = "";
    for (let i = 0; i < sampleLen; i++) {
      sample += String.fromCharCode(bytes[offset + i]);
    }
    const lowerSample = sample.toLowerCase();
    if (
      lowerSample.startsWith("<!doctype") ||
      lowerSample.startsWith("<html") ||
      lowerSample.startsWith("<?xml") ||
      lowerSample.startsWith("<xml") ||
      lowerSample.startsWith("<mpd") ||
      lowerSample.startsWith("#extm3u") ||
      lowerSample.startsWith("{") ||
      lowerSample.startsWith("[")
    ) {
      if (
        lowerSample.startsWith("<mpd") ||
        ((lowerSample.startsWith("<?xml") || lowerSample.startsWith("<xml")) &&
          lowerSample.includes("<mpd"))
      ) {
        return { invalidStreamManifest: true, isDashXml: true };
      }
      if (lowerSample.startsWith("#extm3u")) {
        return { invalidStreamManifest: true };
      }
      return { invalidTextPayload: true };
    }
  }

  return null;
}

export function resolveExtension({ detectedExt, contentType, url, mediaType } = {}) {
  if (detectedExt && typeof detectedExt === "string") {
    const norm = detectedExt.toLowerCase().replace(/^\./, "");
    return norm === "jpeg" ? "jpg" : norm;
  }

  const cleaned = cleanMimeType(contentType);
  if (cleaned && MIME_TO_EXT[cleaned]) {
    return MIME_TO_EXT[cleaned];
  }

  const pathname = extractUrlPathname(url);
  const dotIdx = pathname.lastIndexOf(".");
  if (dotIdx !== -1) {
    const ext = pathname.slice(dotIdx + 1);
    if (ALLOWED_URL_EXTENSIONS.has(ext)) {
      return ext === "jpeg" ? "jpg" : ext;
    }
  }

  return mediaType === "video" ? "mp4" : "jpg";
}

function buildFailedResult(mediaItem, reason) {
  return {
    mediaItem: {
      ...mediaItem,
      relative_path: null,
      download_status: "failed",
      error_or_reason: reason,
      mime_type: null,
      byte_size: 0,
    },
    blob: null,
  };
}

function buildStreamOnlyResult(mediaItem, streamUrl) {
  return {
    mediaItem: {
      ...mediaItem,
      relative_path: null,
      stream_url: mediaItem?.stream_url || streamUrl || null,
      download_status: "stream_only_non_direct",
      error_or_reason: NON_DIRECT_REASON,
      mime_type: null,
      byte_size: 0,
    },
    blob: null,
  };
}

export async function fetchMediaItem(
  mediaItem,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = 30000,
    maxBytes = 200 * 1024 * 1024,
    credentials = "include",
  } = {}
) {
  if (!mediaItem || typeof mediaItem !== "object") {
    return buildFailedResult({}, "Invalid mediaItem");
  }

  const sourceUrl = typeof mediaItem.source_url === "string" ? mediaItem.source_url.trim() : "";
  if (!sourceUrl) {
    if (mediaItem.stream_url) {
      return buildStreamOnlyResult(mediaItem, mediaItem.stream_url);
    }
    return buildFailedResult(mediaItem, "Missing source_url");
  }

  const streamCheck = classifyStreamUrl(sourceUrl);
  if (!streamCheck.isDirect) {
    return buildStreamOnlyResult(mediaItem, sourceUrl);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    return buildFailedResult(mediaItem, "Invalid source_url");
  }

  if (!["http:", "https:", "data:"].includes(parsedUrl.protocol)) {
    return buildFailedResult(mediaItem, `Unsupported URL protocol: ${parsedUrl.protocol}`);
  }

  if (typeof fetchImpl !== "function") {
    return buildFailedResult(mediaItem, "fetch implementation unavailable");
  }

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timeoutId = null;
  if (controller && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timeoutId = setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs);
  }

  let response;
  try {
    response = await fetchImpl(sourceUrl, {
      credentials,
      redirect: "follow",
      signal: controller?.signal,
    });
  } catch (err) {
    if (timeoutId !== null) clearTimeout(timeoutId);
    const reason =
      err?.name === "AbortError" ? `Fetch timed out after ${timeoutMs}ms` : err?.message || "Network error";
    return buildFailedResult(mediaItem, reason);
  }

  try {
    if (!response || !response.ok) {
      const status = response ? response.status : "unknown";
      return buildFailedResult(mediaItem, `HTTP ${status}`);
    }

    const contentType = cleanMimeType(response.headers?.get?.("content-type"));
    if (STREAM_MIME_TYPES.has(contentType)) {
      return buildStreamOnlyResult(mediaItem, sourceUrl);
    }
    if (TEXT_ERROR_MIME_TYPES.has(contentType) && !XML_SNIFF_MIME_TYPES.has(contentType)) {
      return buildFailedResult(mediaItem, `Unexpected content-type: ${contentType}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    if (bytes.byteLength === 0) {
      return buildFailedResult(mediaItem, "Empty media payload (0 bytes)");
    }
    if (bytes.byteLength > maxBytes) {
      return buildFailedResult(mediaItem, `Media exceeds max size (${bytes.byteLength} > ${maxBytes})`);
    }

    const magic = detectMediaFromBytes(bytes);
    if (magic?.invalidStreamManifest || magic?.isDashXml) {
      return buildStreamOnlyResult(mediaItem, sourceUrl);
    }
    if (XML_SNIFF_MIME_TYPES.has(contentType)) {
      return buildFailedResult(mediaItem, `Unexpected content-type: ${contentType}`);
    }
    if (magic?.invalidTextPayload) {
      return buildFailedResult(mediaItem, "Invalid media payload (HTML/JSON received)");
    }

    const fallbackMime = mediaItem.media_type === "video" ? "video/mp4" : "image/jpeg";
    const mimeType = magic?.mime || contentType || fallbackMime;
    const ext = resolveExtension({
      detectedExt: magic?.ext,
      contentType: mimeType,
      url: sourceUrl,
      mediaType: mediaItem.media_type,
    });

    const blob = new Blob([bytes], { type: mimeType });

    return {
      mediaItem: {
        ...mediaItem,
        download_status: "downloaded",
        error_or_reason: null,
        mime_type: mimeType,
        byte_size: bytes.byteLength,
        detected_ext: ext,
      },
      blob,
    };
  } catch (err) {
    const reason =
      err?.name === "AbortError" ? `Fetch timed out after ${timeoutMs}ms` : err?.message || "Fetch read error";
    return buildFailedResult(mediaItem, reason);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}
