import * as defaultIdbStore from "./idb-store.js";
import { classifyStreamUrl, NON_DIRECT_REASON, resolveExtension } from "./media-fetcher.js";
import { buildZip } from "./zip-builder.js";
import { buildXlsxBytes } from "./xlsx-builder.js";
import { buildJsonExport, serializeJsonExport } from "./json-exporter.js";

const SW_DATA_URL_MAX_BYTES = 32 * 1024 * 1024;

function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function safeId(rawId) {
  if (rawId === null || rawId === undefined || rawId === "") {
    return "unknown";
  }
  const rawStr = String(rawId);
  const cleaned = rawStr
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!cleaned) {
    return `id_${fnv1aHex(rawStr)}`.slice(0, 32);
  }
  return cleaned.slice(0, 32);
}

export function buildPostKey(postIndex, postId) {
  const pad3 = String(Math.max(1, Number(postIndex) || 1)).padStart(3, "0");
  return `post_${pad3}_${safeId(postId)}`;
}

export function resolveMediaExtension(mediaItem) {
  return resolveExtension({
    detectedExt: mediaItem?.detected_ext,
    contentType: mediaItem?.mime_type,
    url: mediaItem?.source_url,
    mediaType: mediaItem?.media_type,
  });
}

export function buildDeterministicRelativePath({
  postKey,
  mediaType,
  parentType = "post",
  commentIndex = null,
  mediaIndex = 1,
  ext,
}) {
  const pad2 = (n) => String(Math.max(1, Number(n) || 1)).padStart(2, "0");
  const pad3 = (n) => String(Math.max(1, Number(n) || 1)).padStart(3, "0");
  const safeExt = ext || (mediaType === "video" ? "mp4" : "jpg");
  const folder = mediaType === "video" ? "videos" : "images";
  const prefix = mediaType === "video" ? "vid" : "img";

  if (parentType === "comment") {
    return `media/${folder}/${postKey}/cmt_${pad3(commentIndex)}_${prefix}_${pad2(mediaIndex)}.${safeExt}`;
  }
  return `media/${folder}/${postKey}/${prefix}_${pad2(mediaIndex)}.${safeExt}`;
}

export function resolveEffectiveExports(rawExports = {}) {
  const base = {
    images: Boolean(rawExports.images ?? true),
    videos: Boolean(rawExports.videos ?? true),
    xlsx: Boolean(rawExports.xlsx ?? true),
    json: Boolean(rawExports.json ?? true),
    zip: Boolean(rawExports.zip ?? true),
  };

  const anySelected = base.images || base.videos || base.xlsx || base.json || base.zip;
  const onlyZip = base.zip && !base.images && !base.videos && !base.xlsx && !base.json;

  return {
    anySelected,
    zip: base.zip,
    images: base.images || onlyZip,
    videos: base.videos || onlyZip,
    xlsx: base.xlsx || onlyZip,
    json: base.json || onlyZip,
  };
}

function normalizeStreamUrlCheck(item) {
  const sourceCheck = classifyStreamUrl(item?.source_url);
  if (!sourceCheck.isDirect) return true;
  if (item?.stream_url) {
    const streamCheck = classifyStreamUrl(item.stream_url);
    if (!streamCheck.isDirect && item?.download_status !== "downloaded") return true;
  }
  return false;
}

async function resolveBlobFromStore(idbStore, mediaId) {
  if (!idbStore || !mediaId) return null;
  if (typeof idbStore.getMediaBlob === "function") {
    const b = await idbStore.getMediaBlob(mediaId);
    if (b) return b;
  }
  if (typeof idbStore.getMedia === "function") {
    const rec = await idbStore.getMedia(mediaId);
    if (rec?.blob) return rec.blob;
  }
  return null;
}

function detectContextTypeFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.toLowerCase();
    if (pathname.includes("/groups/")) return "group";
    if (pathname.includes("profile.php") || url.includes("id=1000")) return "profile";
    if (pathname.includes("somchai.dev") || pathname.includes("/user/") || pathname.includes("/people/")) return "profile";
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length > 0) return "page";
  } catch {}
  return null;
}

export async function prepareExportDataset(rawInput = {}, options = {}) {
  const idbStore = options.idbStore || defaultIdbStore;
  const rawPosts = Array.isArray(rawInput.posts) ? rawInput.posts : [];
  const scrapeConfig = rawInput.scrapeConfig || rawInput.scrape_config || {};
  const sessionState = rawInput.sessionState || {};
  const resolvedContextType =
    sessionState.contextType ??
    rawPosts[0]?.context_type ??
    (sessionState.sourceUrl ? detectContextTypeFromUrl(sessionState.sourceUrl) : null);
  const context = rawInput.context || {
    context_type: resolvedContextType,
    source_url: sessionState.sourceUrl ?? null,
    source_title: sessionState.sourceTitle ?? "",
  };

  const effectiveExports = resolveEffectiveExports(
    options.exportsOverride || scrapeConfig.exports || {}
  );
  const toggles = scrapeConfig.toggles || {};

  const mediaPayloads = new Map();
  const mediaManifest = [];
  const skippedItems = [];
  const normalizedPosts = [];
  const usedMediaIds = new Set();
  const usedPostKeys = new Set();

  async function processMediaList(items, { postIndex, postKey, postId, parentType, commentIndex, commentId, mediaType }) {
    const out = [];
    const list = Array.isArray(items) ? items : [];
    for (let idx = 0; idx < list.length; idx++) {
      const rawItem = list[idx] || {};
      const mediaNum = idx + 1;
      const defaultId =
        parentType === "comment"
          ? `p${String(postIndex).padStart(3, "0")}_c${String(commentIndex).padStart(3, "0")}_${mediaType === "video" ? "vid" : "img"}${String(mediaNum).padStart(2, "0")}`
          : `p${String(postIndex).padStart(3, "0")}_${mediaType === "video" ? "vid" : "img"}${String(mediaNum).padStart(2, "0")}`;
      const rawMediaId =
        rawItem.media_id !== undefined &&
        rawItem.media_id !== null &&
        String(rawItem.media_id).trim() !== ""
          ? String(rawItem.media_id)
          : defaultId;
      let mediaId = rawMediaId;
      if (usedMediaIds.has(mediaId)) {
        let dupNum = 2;
        while (usedMediaIds.has(`${rawMediaId}_${dupNum}`)) {
          dupNum += 1;
        }
        mediaId = `${rawMediaId}_${dupNum}`;
      }
      usedMediaIds.add(mediaId);
      const resolvedType = rawItem.media_type || mediaType;

      const baseItem = {
        media_id: mediaId,
        media_type: resolvedType,
        parent_type: parentType,
        post_index: postIndex,
        post_key: postKey,
        post_id: String(postId),
        comment_index: parentType === "comment" ? commentIndex : null,
        comment_id: parentType === "comment" ? (commentId !== null && commentId !== undefined ? String(commentId) : null) : null,
        source_url: rawItem.source_url ?? null,
        stream_url: rawItem.stream_url ?? null,
        relative_path: null,
        download_status: rawItem.download_status || "failed",
        error_or_reason: rawItem.error_or_reason ?? null,
        mime_type: rawItem.mime_type ?? null,
        byte_size: Number.isFinite(Number(rawItem.byte_size)) ? Number(rawItem.byte_size) : 0,
      };

      if (rawItem.download_status === "stream_only_non_direct" || normalizeStreamUrlCheck(rawItem)) {
        const streamItem = {
          ...baseItem,
          relative_path: null,
          stream_url: rawItem.stream_url || rawItem.source_url || null,
          download_status: "stream_only_non_direct",
          error_or_reason: rawItem.error_or_reason || NON_DIRECT_REASON,
          mime_type: null,
          byte_size: 0,
        };
        out.push(streamItem);
        mediaManifest.push(streamItem);
        skippedItems.push(streamItem);
        continue;
      }

      if (rawItem.download_status === "downloaded") {
        const excludedByFilter =
          (resolvedType === "image" && !effectiveExports.images) ||
          (resolvedType === "video" && !effectiveExports.videos);

        if (excludedByFilter) {
          const excludedItem = {
            ...baseItem,
            relative_path: null,
            download_status: "excluded_by_export_filter",
            error_or_reason: "Excluded by export selection",
          };
          out.push(excludedItem);
          mediaManifest.push(excludedItem);
          skippedItems.push(excludedItem);
          continue;
        }

        const blob = await resolveBlobFromStore(idbStore, rawMediaId);
        if (blob && blob.size > 0) {
          const ext = resolveMediaExtension({
            ...rawItem,
            media_type: resolvedType,
            mime_type: rawItem.mime_type || blob.type,
          });
          let effectiveMediaNum = mediaNum;
          let relativePath = buildDeterministicRelativePath({
            postKey,
            mediaType: resolvedType,
            parentType,
            commentIndex,
            mediaIndex: effectiveMediaNum,
            ext,
          });
          while (mediaPayloads.has(relativePath)) {
            effectiveMediaNum += 1;
            relativePath = buildDeterministicRelativePath({
              postKey,
              mediaType: resolvedType,
              parentType,
              commentIndex,
              mediaIndex: effectiveMediaNum,
              ext,
            });
          }

          const readyItem = {
            ...baseItem,
            relative_path: relativePath,
            download_status: "downloaded",
            error_or_reason: null,
            mime_type: rawItem.mime_type || blob.type || (resolvedType === "video" ? "video/mp4" : "image/jpeg"),
            byte_size: blob.size,
          };
          mediaPayloads.set(relativePath, { blob, mediaItem: readyItem });
          out.push(readyItem);
          mediaManifest.push(readyItem);
        } else {
          const downgradedItem = {
            ...baseItem,
            relative_path: null,
            download_status: "failed",
            error_or_reason: "Missing media blob in IndexedDB",
            byte_size: 0,
          };
          out.push(downgradedItem);
          mediaManifest.push(downgradedItem);
          skippedItems.push(downgradedItem);
        }
        continue;
      }

      const failedItem = {
        ...baseItem,
        relative_path: null,
      };
      out.push(failedItem);
      mediaManifest.push(failedItem);
      skippedItems.push(failedItem);
    }
    return out;
  }

  for (let i = 0; i < rawPosts.length; i++) {
    const rawPost = rawPosts[i] || {};
    const rawPostIndex = Number(rawPost.post_index);
    const postIndex =
      Number.isFinite(rawPostIndex) && rawPostIndex >= 1 ? Math.floor(rawPostIndex) : i + 1;
    const rawPostId = rawPost.post_id;
    const postId =
      rawPostId !== undefined && rawPostId !== null && String(rawPostId).trim() !== ""
        ? String(rawPostId).trim()
        : `row_${postIndex}`;
    let postKey = buildPostKey(postIndex, postId);
    if (usedPostKeys.has(postKey)) {
      const pad3 = String(Math.max(1, Number(postIndex) || 1)).padStart(3, "0");
      const baseId = safeId(postId);
      let dupNum = 2;
      while (usedPostKeys.has(postKey)) {
        const tag = `_${dupNum}`;
        const head = baseId.slice(0, Math.max(1, 32 - tag.length));
        postKey = `post_${pad3}_${head}${tag}`;
        dupNum += 1;
      }
    }
    usedPostKeys.add(postKey);

    const rawPostImages = toggles.images === false ? [] : rawPost.media?.images || [];
    const rawPostVideos = toggles.videos === false ? [] : rawPost.media?.videos || [];
    const rawComments = toggles.comments === false ? [] : rawPost.comments || [];
    const rawLinks = toggles.links === false ? [] : rawPost.links || [];

    const postImages = await processMediaList(rawPostImages, {
      postIndex,
      postKey,
      postId,
      parentType: "post",
      commentIndex: null,
      commentId: null,
      mediaType: "image",
    });

    const postVideos = await processMediaList(rawPostVideos, {
      postIndex,
      postKey,
      postId,
      parentType: "post",
      commentIndex: null,
      commentId: null,
      mediaType: "video",
    });

    const normalizedComments = [];
    for (let c = 0; c < rawComments.length; c++) {
      const rawCmt = rawComments[c] || {};
      const rawCmtIndex = Number(rawCmt.comment_index);
      const commentIndex =
        Number.isFinite(rawCmtIndex) && rawCmtIndex >= 1 ? Math.floor(rawCmtIndex) : c + 1;
      const commentId = String(rawCmt.comment_id ?? `c_${postIndex}_${commentIndex}`);

      const cmtImages = await processMediaList(
        toggles.images === false ? [] : rawCmt.media?.images || [],
        {
          postIndex,
          postKey,
          postId,
          parentType: "comment",
          commentIndex,
          commentId,
          mediaType: "image",
        }
      );

      const cmtVideos = await processMediaList(
        toggles.videos === false ? [] : rawCmt.media?.videos || [],
        {
          postIndex,
          postKey,
          postId,
          parentType: "comment",
          commentIndex,
          commentId,
          mediaType: "video",
        }
      );

      normalizedComments.push({
        comment_index: commentIndex,
        comment_id: commentId,
        parent_comment_id:
          rawCmt.parent_comment_id !== undefined ? rawCmt.parent_comment_id : null,
        depth: Number(rawCmt.depth ?? 0),
        author: {
          name: rawCmt.author?.name ?? "",
          url: rawCmt.author?.url ?? null,
        },
        timestamps: {
          created_at_iso: rawCmt.timestamps?.created_at_iso ?? null,
          created_at_unix: rawCmt.timestamps?.created_at_unix ?? null,
          created_at_raw: rawCmt.timestamps?.created_at_raw ?? "",
        },
        text: rawCmt.text ?? "",
        links: toggles.links === false ? [] : Array.isArray(rawCmt.links) ? rawCmt.links : [],
        reactions_count: Number(rawCmt.reactions_count ?? 0),
        media: {
          images: cmtImages,
          videos: cmtVideos,
        },
      });
    }

    const safeCreatedAtIso = rawPost.timestamps?.created_at_iso ?? rawPost.timestamp_iso ?? null;
    const safeCreatedAtUnix = rawPost.timestamps?.created_at_unix ?? rawPost.timestamp_unix ?? null;
    const safeCreatedAtRaw = rawPost.timestamps?.created_at_raw ?? rawPost.timestamp_text ?? "";

    normalizedPosts.push({
      post_index: postIndex,
      post_key: postKey,
      post_id: postId,
      post_url: rawPost.post_url ?? "",
      context_type: rawPost.context_type ?? context.context_type ?? null,
      is_pinned: (scrapeConfig.options?.postContextFlags === false || rawPost.is_pinned === null) ? null : Boolean(rawPost.is_pinned),
      is_sponsored: (scrapeConfig.options?.postContextFlags === false || rawPost.is_sponsored === null) ? null : Boolean(rawPost.is_sponsored),
      author: {
        name: rawPost.author?.name ?? (typeof rawPost.author === "string" ? rawPost.author : ""),
        url: rawPost.author?.url ?? rawPost.author_url ?? null,
      },
      timestamps: {
        created_at_iso: safeCreatedAtIso,
        created_at_unix: safeCreatedAtUnix,
        created_at_raw: safeCreatedAtRaw,
      },
      timestamp_iso: safeCreatedAtIso,
      timestamp_unix: safeCreatedAtUnix,
      timestamp_text: safeCreatedAtRaw,
      text: rawPost.text ?? "",
      links: Array.isArray(rawLinks) ? rawLinks : [],
      engagement: {
        reactions: rawPost.engagement?.reactions ?? null,
        comments: rawPost.engagement?.comments ?? null,
        shares: rawPost.engagement?.shares ?? null,
      },
      media: {
        images: postImages,
        videos: postVideos,
      },
      images: postImages,
      videos: postVideos,
      comments: normalizedComments,
    });
  }

  const safeExportedAt = resolveValidExportedAt(options.exportedAt ?? rawInput.exported_at);

  const exportData = buildJsonExport(
    {
      context,
      scrape_config: scrapeConfig,
      summary: {
        stop_reason: rawInput.summary?.stop_reason ?? sessionState.stopReason ?? null,
        started_at: rawInput.summary?.started_at ?? sessionState.startedAt ?? null,
        finished_at: rawInput.summary?.finished_at ?? sessionState.finishedAt ?? null,
      },
      posts: normalizedPosts,
      media_manifest: mediaManifest,
    },
    { exportedAt: safeExportedAt }
  );

  return {
    exportData,
    mediaPayloads,
    skippedItems,
    effectiveExports,
  };
}

function resolveValidExportedAt(exportedAtInput) {
  if (
    exportedAtInput === undefined ||
    exportedAtInput === null ||
    exportedAtInput === "" ||
    typeof exportedAtInput === "boolean"
  ) {
    return new Date().toISOString();
  }
  if (typeof exportedAtInput === "number" && !Number.isFinite(exportedAtInput)) {
    return new Date().toISOString();
  }
  const d = exportedAtInput instanceof Date ? exportedAtInput : new Date(exportedAtInput);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString();
  }
  return d.toISOString();
}

function formatTimestampSlug(dateInput) {
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

async function blobToDataUrl(blob) {
  if (blob.size > SW_DATA_URL_MAX_BYTES) {
    throw new Error(
      `Export blob (${blob.size} bytes) exceeds Service Worker Data URL limit; run export from the Side Panel.`
    );
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  const mime = blob.type || "application/octet-stream";
  return `data:${mime};base64,${btoa(binary)}`;
}

async function triggerChromeDownload(downloadsApi, options) {
  if (!downloadsApi || typeof downloadsApi.download !== "function") {
    throw new Error("chrome.downloads API is unavailable");
  }
  if (downloadsApi.download.length >= 2) {
    return new Promise((resolve, reject) => {
      downloadsApi.download(options, (downloadId) => {
        const lastError = globalThis.chrome?.runtime?.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
        } else {
          resolve(downloadId);
        }
      });
    });
  }
  return downloadsApi.download(options);
}

async function downloadBlob({
  blob,
  filename,
  downloadsApi,
  urlApi,
  revokeFallbackMs = 120000,
}) {
  if (typeof urlApi?.createObjectURL === "function") {
    const objectUrl = urlApi.createObjectURL(blob);
    let revoked = false;
    let fallbackTimer = null;
    let changeListener = null;

    const cleanup = () => {
      if (revoked) return;
      revoked = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (changeListener && downloadsApi?.onChanged?.removeListener) {
        downloadsApi.onChanged.removeListener(changeListener);
      }
      urlApi.revokeObjectURL?.(objectUrl);
    };

    let targetDownloadId = null;
    if (downloadsApi?.onChanged?.addListener) {
      changeListener = (delta) => {
        if (
          targetDownloadId !== null &&
          delta?.id === targetDownloadId &&
          (delta?.state?.current === "complete" || delta?.state?.current === "interrupted")
        ) {
          cleanup();
        }
      };
      downloadsApi.onChanged.addListener(changeListener);
    }

    try {
      targetDownloadId = await triggerChromeDownload(downloadsApi, {
        url: objectUrl,
        filename,
        conflictAction: "uniquify",
        saveAs: false,
      });
    } catch (err) {
      cleanup();
      throw err;
    }

    if (downloadsApi?.onChanged?.addListener) {
      fallbackTimer = setTimeout(cleanup, revokeFallbackMs);
      fallbackTimer?.unref?.();
    } else {
      fallbackTimer = setTimeout(cleanup, 50);
      fallbackTimer?.unref?.();
    }

    return { downloadId: targetDownloadId, filename, usedObjectUrl: true };
  }

  const dataUrl = await blobToDataUrl(blob);
  const downloadId = await triggerChromeDownload(downloadsApi, {
    url: dataUrl,
    filename,
    conflictAction: "uniquify",
    saveAs: false,
  });
  return { downloadId, filename, usedObjectUrl: false };
}

export async function runExport(rawInput = {}, options = {}) {
  const downloadsApi = options.downloadsApi || globalThis.chrome?.downloads;
  const urlApi = options.urlApi ?? globalThis.URL;

  const prepared = await prepareExportDataset(rawInput, options);
  const { exportData, mediaPayloads, effectiveExports } = prepared;

  if (!effectiveExports.anySelected) {
    throw new Error("No export targets selected");
  }

  const contextSlug = safeId(exportData.context?.context_type || "facebook");
  const timestampSlug = formatTimestampSlug(exportData.exported_at);
  const exportPrefix = options.exportPrefix || `fb_scrape_${contextSlug}_${timestampSlug}`;

  const downloadedFiles = [];

  if (effectiveExports.zip) {
    const zipEntries = [];
    if (effectiveExports.json) {
      zipEntries.push({
        path: "data.json",
        data: serializeJsonExport(exportData),
      });
    }
    if (effectiveExports.xlsx) {
      zipEntries.push({
        path: "workbook.xlsx",
        data: await buildXlsxBytes(exportData),
      });
    }
    for (const [relativePath, payload] of mediaPayloads.entries()) {
      zipEntries.push({
        path: relativePath,
        data: payload.blob,
        compress: false,
      });
    }

    const zipBlob = await buildZip(zipEntries);
    const result = await downloadBlob({
      blob: zipBlob,
      filename: `${exportPrefix}.zip`,
      downloadsApi,
      urlApi,
      revokeFallbackMs: options.revokeFallbackMs,
    });
    downloadedFiles.push(result);
  }

  if (!effectiveExports.zip || options.alsoDownloadStandaloneWhenZip === true) {
    if (effectiveExports.json) {
      const jsonBlob = new Blob([serializeJsonExport(exportData)], {
        type: "application/json;charset=utf-8",
      });
      downloadedFiles.push(
        await downloadBlob({
          blob: jsonBlob,
          filename: `${exportPrefix}/data.json`,
          downloadsApi,
          urlApi,
          revokeFallbackMs: options.revokeFallbackMs,
        })
      );
    }

    if (effectiveExports.xlsx) {
      const xlsxBytes = await buildXlsxBytes(exportData);
      const xlsxBlob = new Blob([xlsxBytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      downloadedFiles.push(
        await downloadBlob({
          blob: xlsxBlob,
          filename: `${exportPrefix}/workbook.xlsx`,
          downloadsApi,
          urlApi,
          revokeFallbackMs: options.revokeFallbackMs,
        })
      );
    }

    for (const [relativePath, payload] of mediaPayloads.entries()) {
      const isImage = payload.mediaItem.media_type === "image";
      const isVideo = payload.mediaItem.media_type === "video";
      if ((isImage && effectiveExports.images) || (isVideo && effectiveExports.videos)) {
        downloadedFiles.push(
          await downloadBlob({
            blob: payload.blob,
            filename: `${exportPrefix}/${relativePath}`,
            downloadsApi,
            urlApi,
            revokeFallbackMs: options.revokeFallbackMs,
          })
        );
      }
    }
  }

  return {
    ok: true,
    exportPrefix,
    exportData,
    downloadedFiles,
    mediaCount: mediaPayloads.size,
  };
}
