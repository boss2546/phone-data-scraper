export const SCHEMA_VERSION = "1.0.0";

const REQUIRED_TOP_LEVEL_KEYS = [
  "schema_version",
  "exported_at",
  "context",
  "scrape_config",
  "summary",
  "posts",
  "media_manifest",
];

const POST_KEY_RE = /^post_\d{3,}_[a-zA-Z0-9_]{1,32}$/;
const RELATIVE_PATH_RE =
  /^media\/(images|videos)\/post_\d{3,}_[a-zA-Z0-9_]{1,32}\/(cmt_\d{3,}_)?(img|vid)_\d{2,}\.[a-z0-9]+$/;

function collectPostMediaItems(post) {
  const items = [];
  if (Array.isArray(post?.media?.images)) {
    items.push(...post.media.images);
  }
  if (Array.isArray(post?.media?.videos)) {
    items.push(...post.media.videos);
  }
  if (Array.isArray(post?.comments)) {
    for (const comment of post.comments) {
      if (Array.isArray(comment?.media?.images)) {
        items.push(...comment.media.images);
      }
      if (Array.isArray(comment?.media?.videos)) {
        items.push(...comment.media.videos);
      }
    }
  }
  return items;
}

export function buildJsonExport(normalizedDataset = {}, options = {}) {
  const posts = Array.isArray(normalizedDataset.posts) ? normalizedDataset.posts : [];
  const mediaManifest = Array.isArray(normalizedDataset.media_manifest)
    ? normalizedDataset.media_manifest
    : [];

  let totalComments = 0;
  let totalLinks = 0;
  for (const post of posts) {
    totalComments += Array.isArray(post.comments) ? post.comments.length : 0;
    totalLinks += Array.isArray(post.links) ? post.links.length : 0;
    if (Array.isArray(post.comments)) {
      for (const cmt of post.comments) {
        totalLinks += Array.isArray(cmt.links) ? cmt.links.length : 0;
      }
    }
  }

  let imagesDownloaded = 0;
  let videosDownloaded = 0;
  let streamOnlyCount = 0;
  let mediaFailedCount = 0;

  for (const item of mediaManifest) {
    if (item.download_status === "downloaded") {
      if (item.media_type === "image") imagesDownloaded += 1;
      else if (item.media_type === "video") videosDownloaded += 1;
    } else if (item.download_status === "stream_only_non_direct") {
      streamOnlyCount += 1;
    } else if (item.download_status === "failed") {
      mediaFailedCount += 1;
    }
  }

  const exportedAt =
    options.exportedAt || normalizedDataset.exported_at || new Date().toISOString();

  const context = {
    context_type: normalizedDataset.context?.context_type ?? null,
    source_url: normalizedDataset.context?.source_url ?? null,
    source_title: normalizedDataset.context?.source_title ?? "",
  };

  const summary = {
    total_posts: posts.length,
    total_comments: totalComments,
    total_links: totalLinks,
    total_media_items: mediaManifest.length,
    images_downloaded: imagesDownloaded,
    videos_downloaded: videosDownloaded,
    stream_only_non_direct: streamOnlyCount,
    media_failed: mediaFailedCount,
    stop_reason: normalizedDataset.summary?.stop_reason ?? null,
    started_at: normalizedDataset.summary?.started_at ?? null,
    finished_at: normalizedDataset.summary?.finished_at ?? null,
  };

  return {
    schema_version: SCHEMA_VERSION,
    exported_at: exportedAt,
    context,
    scrape_config: normalizedDataset.scrape_config || {},
    summary,
    posts,
    media_manifest: mediaManifest,
  };
}

export function serializeJsonExport(exportObject, { pretty = true } = {}) {
  return pretty ? JSON.stringify(exportObject, null, 2) : JSON.stringify(exportObject);
}

export function buildJsonBlob(exportObject, options = {}) {
  return new Blob([serializeJsonExport(exportObject, options)], {
    type: "application/json;charset=utf-8",
  });
}

export function validateExportSchema(exportObject, existingFilesSet = null) {
  const errors = [];
  if (!exportObject || typeof exportObject !== "object") {
    return { valid: false, errors: ["Export object must be an object"] };
  }

  for (const key of REQUIRED_TOP_LEVEL_KEYS) {
    if (!(key in exportObject)) {
      errors.push(`Missing required top-level key: ${key}`);
    }
  }

  if (typeof exportObject.schema_version !== "string" || !exportObject.schema_version) {
    errors.push("schema_version must be a non-empty string");
  }
  if (typeof exportObject.exported_at !== "string" || !exportObject.exported_at) {
    errors.push("exported_at must be a non-empty ISO string");
  }
  if (!Array.isArray(exportObject.posts)) {
    errors.push("posts must be an array");
  }
  if (!Array.isArray(exportObject.media_manifest)) {
    errors.push("media_manifest must be an array");
  }

  if (!Array.isArray(exportObject.posts) || !Array.isArray(exportObject.media_manifest)) {
    return { valid: errors.length === 0, errors };
  }

  const manifestById = new Map();
  const seenRelativePaths = new Set();

  for (const item of exportObject.media_manifest) {
    if (!item?.media_id) {
      errors.push("media_manifest item missing media_id");
      continue;
    }
    if (manifestById.has(item.media_id)) {
      errors.push(`Duplicate media_id in media_manifest: ${item.media_id}`);
    }
    manifestById.set(item.media_id, item);

    if (item.download_status === "downloaded") {
      if (typeof item.relative_path !== "string" || !RELATIVE_PATH_RE.test(item.relative_path)) {
        errors.push(`Invalid relative_path for downloaded media ${item.media_id}: ${item.relative_path}`);
      } else {
        if (seenRelativePaths.has(item.relative_path)) {
          errors.push(`Duplicate relative_path in media_manifest: ${item.relative_path}`);
        }
        seenRelativePaths.add(item.relative_path);
        if (existingFilesSet && !existingFilesSet.has(item.relative_path)) {
          errors.push(`Downloaded media file missing from exported files: ${item.relative_path}`);
        }
      }
    } else if (item.download_status === "stream_only_non_direct") {
      if (item.relative_path !== null) {
        errors.push(`stream_only_non_direct item ${item.media_id} must have relative_path === null`);
      }
      if (!item.source_url && !item.stream_url) {
        errors.push(`stream_only_non_direct item ${item.media_id} must preserve source_url or stream_url`);
      }
    }
  }

  let nestedMediaCount = 0;
  for (let i = 0; i < exportObject.posts.length; i++) {
    const post = exportObject.posts[i];
    if (typeof post.post_index !== "number") {
      errors.push(`posts[${i}].post_index must be a number`);
    }
    if (typeof post.post_key !== "string" || !POST_KEY_RE.test(post.post_key)) {
      errors.push(`posts[${i}].post_key invalid: ${post.post_key}`);
    }
    if (!post.post_id || typeof post.post_id !== "string") {
      errors.push(`posts[${i}].post_id must be a non-empty string`);
    }
    if (!Array.isArray(post.media?.images) || !Array.isArray(post.media?.videos)) {
      errors.push(`posts[${i}].media.images and media.videos must be arrays`);
    }
    if (!Array.isArray(post.comments)) {
      errors.push(`posts[${i}].comments must be an array`);
    }

    const nestedItems = collectPostMediaItems(post);
    nestedMediaCount += nestedItems.length;
    for (const item of nestedItems) {
      const manifestItem = manifestById.get(item.media_id);
      if (!manifestItem) {
        errors.push(`Nested media item ${item.media_id} missing from media_manifest`);
        continue;
      }
      if (
        manifestItem.relative_path !== item.relative_path ||
        manifestItem.download_status !== item.download_status ||
        manifestItem.source_url !== item.source_url
      ) {
        errors.push(`Nested media item ${item.media_id} diverges from media_manifest`);
      }
    }
  }

  if (nestedMediaCount !== exportObject.media_manifest.length) {
    errors.push(
      `media_manifest length (${exportObject.media_manifest.length}) does not match nested media count (${nestedMediaCount})`
    );
  }

  return { valid: errors.length === 0, errors };
}
