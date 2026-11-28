import * as defaultIdbStore from "../lib/idb-store.js";
import * as defaultMediaFetcher from "../lib/media-fetcher.js";

export const STORAGE_KEYS = {
  CONFIG: "scrapeConfig",
  SESSION: "sessionState",
  POSTS: "scrapedPosts",
};

export const KEEPALIVE_ALARM_NAME = "fb_scraper_keepalive";
export const MAX_LOGS = 200;

export const CONTENT_FILES_MAIN = ["content/main-hook.js"];
export const CONTENT_FILES_ISOLATED = [
  "content/dom-selectors.js",
  "content/media-viewer.js",
  "content/comment-expander.js",
  "content/content.js",
];

const VALID_STOP_MODES = new Set(["count", "end", "date_range"]);
const VALID_SCROLL_SPEEDS = new Set(["slow", "normal", "fast", "safe"]);

export function createDefaultScrapeConfig(now = new Date()) {
  const startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  startDate.setUTCHours(0, 0, 0, 0);

  return {
    stopMode: "count",
    targetCount: 10,
    dateRange: {
      startIso: startDate.toISOString(),
      endIso: null,
      upToNow: true,
    },
    toggles: {
      comments: true,
      nestedReplies: true,
      switchAllComments: true,
      images: true,
      openPhotoViewer: true,
      videos: true,
      downloadDirectVideos: true,
      links: true,
    },
    options: {
      authorInfo: true,
      exactTimestamps: true,
      engagementStats: true,
      postContextFlags: true,
      maxCommentsPerPost: 0,
      scrollSpeed: "normal",
      deduplicateSession: true,
    },
    exports: {
      images: true,
      videos: true,
      xlsx: true,
      json: true,
      zip: true,
    },
  };
}

export function createDefaultSessionState() {
  return {
    status: "idle",
    tabId: null,
    contextType: null,
    sourceUrl: null,
    sourceTitle: null,
    startedAt: null,
    finishedAt: null,
    stopReason: null,
    error: null,
    stats: {
      postsExtracted: 0,
      commentsExtracted: 0,
      linksExtracted: 0,
      imagesCollected: 0,
      videosCollected: 0,
      mediaDownloaded: 0,
      mediaStreamOnly: 0,
      mediaFailed: 0,
    },
    logs: [],
  };
}

export function mergeConfig(base, patch = {}) {
  const defaults = createDefaultScrapeConfig();
  const safeBase = base && typeof base === "object" ? base : defaults;
  const safePatch = patch && typeof patch === "object" ? patch : {};

  const merged = {
    stopMode: VALID_STOP_MODES.has(safePatch.stopMode)
      ? safePatch.stopMode
      : VALID_STOP_MODES.has(safeBase.stopMode)
        ? safeBase.stopMode
        : defaults.stopMode,
    targetCount: defaults.targetCount,
    dateRange: {
      ...defaults.dateRange,
      ...(safeBase.dateRange || {}),
      ...(safePatch.dateRange || {}),
    },
    toggles: {
      ...defaults.toggles,
      ...(safeBase.toggles || {}),
      ...(safePatch.toggles || {}),
    },
    options: {
      ...defaults.options,
      ...(safeBase.options || {}),
      ...(safePatch.options || {}),
    },
    exports: {
      ...defaults.exports,
      ...(safeBase.exports || {}),
      ...(safePatch.exports || {}),
    },
  };

  const rawTarget = safePatch.targetCount ?? safeBase.targetCount ?? defaults.targetCount;
  const parsedTarget = Number(rawTarget);
  merged.targetCount =
    Number.isFinite(parsedTarget) && parsedTarget >= 1 ? Math.floor(parsedTarget) : defaults.targetCount;

  const rawMaxComments =
    safePatch.options?.maxCommentsPerPost ?? safeBase.options?.maxCommentsPerPost ?? 0;
  const parsedMaxComments = Number(rawMaxComments);
  merged.options.maxCommentsPerPost =
    Number.isFinite(parsedMaxComments) && parsedMaxComments >= 0 ? Math.floor(parsedMaxComments) : 0;

  if (!VALID_SCROLL_SPEEDS.has(merged.options.scrollSpeed)) {
    merged.options.scrollSpeed = defaults.options.scrollSpeed;
  }

  return merged;
}

export function isFacebookUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "facebook.com" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

export function detectContextTypeFromUrl(url) {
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
  return "page";
}

function collectMediaItemsFromPost(postRecord) {
  const items = [];
  if (Array.isArray(postRecord?.media?.images)) {
    items.push(...postRecord.media.images);
  }
  if (Array.isArray(postRecord?.media?.videos)) {
    items.push(...postRecord.media.videos);
  }
  if (Array.isArray(postRecord?.comments)) {
    for (const cmt of postRecord.comments) {
      if (Array.isArray(cmt?.media?.images)) items.push(...cmt.media.images);
      if (Array.isArray(cmt?.media?.videos)) items.push(...cmt.media.videos);
    }
  }
  return items;
}

function countAllMediaItems(posts) {
  let count = 0;
  for (const post of posts) {
    count += collectMediaItemsFromPost(post).length;
  }
  return count;
}

function appendLog(logs, entry, timestampIso) {
  const next = Array.isArray(logs) ? [...logs] : [];
  if (!entry) return next;
  const normalized =
    typeof entry === "string"
      ? { level: "info", message: entry, timestamp: timestampIso }
      : {
          level: entry.level || "info",
          message: String(entry.message || ""),
          timestamp: entry.timestamp || timestampIso,
        };
  next.push(normalized);
  if (next.length > MAX_LOGS) {
    return next.slice(next.length - MAX_LOGS);
  }
  return next;
}

export function createServiceWorkerHandlers({
  chromeApi = globalThis.chrome,
  idbStore = defaultIdbStore,
  mediaFetcher = defaultMediaFetcher,
  now = () => new Date(),
} = {}) {
  // Promise chains purely to serialize storage RMW and startScrape within one SW wakeup;
  // zero authoritative state is cached in globals.
  let storageQueue = Promise.resolve();
  let startQueue = Promise.resolve();
  const connectedPorts = new Set();

  function enqueueStorageOp(fn) {
    const prev = storageQueue;
    let release;
    storageQueue = new Promise((resolve) => {
      release = resolve;
    });
    return (async () => {
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    })();
  }

  function enqueueStartOp(fn) {
    const prev = startQueue;
    let release;
    startQueue = new Promise((resolve) => {
      release = resolve;
    });
    return (async () => {
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    })();
  }

  async function readAllStorage() {
    const raw = await chromeApi.storage.local.get([
      STORAGE_KEYS.CONFIG,
      STORAGE_KEYS.SESSION,
      STORAGE_KEYS.POSTS,
    ]);
    const scrapeConfig = mergeConfig(createDefaultScrapeConfig(now()), raw[STORAGE_KEYS.CONFIG]);
    const sessionState = raw[STORAGE_KEYS.SESSION]
      ? {
          ...createDefaultSessionState(),
          ...raw[STORAGE_KEYS.SESSION],
          stats: {
            ...createDefaultSessionState().stats,
            ...(raw[STORAGE_KEYS.SESSION].stats || {}),
          },
          logs: Array.isArray(raw[STORAGE_KEYS.SESSION].logs) ? raw[STORAGE_KEYS.SESSION].logs : [],
        }
      : createDefaultSessionState();
    const scrapedPosts = Array.isArray(raw[STORAGE_KEYS.POSTS]) ? raw[STORAGE_KEYS.POSTS] : [];
    return { scrapeConfig, sessionState, scrapedPosts };
  }

  async function setBadge(text, color) {
    try {
      if (chromeApi?.action?.setBadgeText) {
        await chromeApi.action.setBadgeText({ text });
      }
      if (color && chromeApi?.action?.setBadgeBackgroundColor) {
        await chromeApi.action.setBadgeBackgroundColor({ color });
      }
    } catch {
      // Ignore badge errors in headless/test environments
    }
  }

  async function configurePanelBehavior() {
    try {
      await chromeApi?.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });
    } catch {
      // Ignore if sidePanel API unavailable
    }
  }

  async function clearKeepaliveAlarm() {
    try {
      await chromeApi?.alarms?.clear?.(KEEPALIVE_ALARM_NAME);
    } catch {
      // Ignore alarm errors
    }
  }

  async function startKeepaliveAlarm() {
    try {
      await chromeApi?.alarms?.create?.(KEEPALIVE_ALARM_NAME, { periodInMinutes: 0.5 });
    } catch {
      // Ignore alarm errors
    }
  }

  async function broadcastStateUpdated(snapshot) {
    const payload = {
      type: "STATE_UPDATED",
      sessionState: snapshot.sessionState,
      scrapeConfig: snapshot.scrapeConfig,
      postsCount: snapshot.scrapedPosts.length,
      mediaCount: countAllMediaItems(snapshot.scrapedPosts),
    };

    for (const port of connectedPorts) {
      try {
        port.postMessage(payload);
      } catch {
        connectedPorts.delete(port);
      }
    }

    try {
      await chromeApi?.runtime?.sendMessage?.(payload);
    } catch {
      // Expected when Side Panel or other listeners are closed
    }
  }

  async function ensureDefaults() {
    await configurePanelBehavior();
    return enqueueStorageOp(async () => {
      const raw = await chromeApi.storage.local.get([
        STORAGE_KEYS.CONFIG,
        STORAGE_KEYS.SESSION,
        STORAGE_KEYS.POSTS,
      ]);
      const updates = {};
      if (!raw[STORAGE_KEYS.CONFIG]) {
        updates[STORAGE_KEYS.CONFIG] = createDefaultScrapeConfig(now());
      }
      if (!raw[STORAGE_KEYS.SESSION]) {
        updates[STORAGE_KEYS.SESSION] = createDefaultSessionState();
      }
      if (!Array.isArray(raw[STORAGE_KEYS.POSTS])) {
        updates[STORAGE_KEYS.POSTS] = [];
      }
      if (Object.keys(updates).length > 0) {
        await chromeApi.storage.local.set(updates);
      }
      return readAllStorage();
    });
  }

  async function getState() {
    const { scrapeConfig, sessionState, scrapedPosts } = await enqueueStorageOp(readAllStorage);
    let idbCount = 0;
    try {
      idbCount = await idbStore.countMedia();
    } catch {
      idbCount = 0;
    }
    return {
      ok: true,
      sessionState,
      scrapeConfig,
      postsCount: scrapedPosts.length,
      mediaCount: Math.max(countAllMediaItems(scrapedPosts), idbCount),
    };
  }

  async function updateConfig(configPatch) {
    const updated = await enqueueStorageOp(async () => {
      const { scrapeConfig, sessionState, scrapedPosts } = await readAllStorage();
      const nextConfig = mergeConfig(scrapeConfig, configPatch);
      await chromeApi.storage.local.set({ [STORAGE_KEYS.CONFIG]: nextConfig });
      return { scrapeConfig: nextConfig, sessionState, scrapedPosts };
    });
    await broadcastStateUpdated(updated);
    return { ok: true, scrapeConfig: updated.scrapeConfig };
  }

  async function ensureContentScriptsInjected(tabId) {
    try {
      const pingResp = await chromeApi.tabs.sendMessage(tabId, { type: "PING" });
      if (pingResp && pingResp.ok) {
        return { ok: true, alreadyInjected: true };
      }
    } catch {
      // Content script not injected yet; proceed with executeScript fallback
    }

    try {
      await chromeApi.scripting.executeScript({
        target: { tabId },
        files: CONTENT_FILES_MAIN,
        world: "MAIN",
      });
      await chromeApi.scripting.executeScript({
        target: { tabId },
        files: CONTENT_FILES_ISOLATED,
        world: "ISOLATED",
      });
      return { ok: true, alreadyInjected: false };
    } catch (err) {
      return {
        ok: false,
        error: err?.message || "Failed to inject Facebook scraper content scripts",
      };
    }
  }

  async function resolveTargetTab(explicitTabId) {
    if (Number.isInteger(explicitTabId)) {
      return chromeApi.tabs.get(explicitTabId);
    }
    const tabs = await chromeApi.tabs.query({ active: true, currentWindow: true });
    const active = tabs?.[0] || null;
    if (active && isFacebookUrl(active.url)) {
      return active;
    }
    const allTabs = await chromeApi.tabs.query({});
    const fbTab = allTabs?.find((t) => isFacebookUrl(t.url));
    return fbTab || active;
  }

  function isActiveStartRun(sessionState, tabId, startedAt) {
    return (
      Boolean(sessionState) &&
      sessionState.status === "running" &&
      sessionState.tabId === tabId &&
      sessionState.startedAt === startedAt
    );
  }

  async function startScrape(message = {}) {
    return enqueueStartOp(async () => {
      const preCheck = await enqueueStorageOp(readAllStorage);
      if (preCheck.sessionState.status === "running" && !message.force) {
        return { ok: false, error: "A scraping session is already running" };
      }

      let tab = null;
      try {
        tab = await resolveTargetTab(message.tabId);
      } catch (err) {
        return { ok: false, error: err?.message || "Target tab not found" };
      }

      if (!tab || !Number.isInteger(tab.id)) {
        return { ok: false, error: "No active browser tab found" };
      }

      if (!isFacebookUrl(tab.url)) {
        return {
          ok: false,
          error: "Active tab must be an HTTPS Facebook Group, Page, or Profile URL",
        };
      }

      if (message.config) {
        if (message.config.stopMode === "count" && typeof message.config.targetCount === "number" && message.config.targetCount < 1) {
          return { ok: false, error: "targetCount must be >= 1" };
        }
        if (message.config.stopMode === "date_range" && message.config.dateRange?.startIso && message.config.dateRange?.endIso && !message.config.dateRange?.upToNow) {
          if (new Date(message.config.dateRange.startIso) > new Date(message.config.dateRange.endIso)) {
            return { ok: false, error: "Invalid date range: start date must be before end date" };
          }
        }
      }

      const nextConfig = mergeConfig(preCheck.scrapeConfig, message.config);
      const startedAt = now().toISOString();

      try {
        await idbStore.clearAllMedia();
      } catch {
        // Ignore IDB errors if not supported in unit mock
      }

      await enqueueStorageOp(async () => {
        const nextSession = {
          ...createDefaultSessionState(),
          status: "running",
          tabId: tab.id,
          sourceUrl: tab.url,
          sourceTitle: tab.title || "",
          contextType: detectContextTypeFromUrl(tab.url),
          startedAt,
          logs: appendLog([], { level: "info", message: `Starting scrape on ${tab.url}` }, startedAt),
        };
        await chromeApi.storage.local.set({
          [STORAGE_KEYS.CONFIG]: nextConfig,
          [STORAGE_KEYS.SESSION]: nextSession,
          [STORAGE_KEYS.POSTS]: [],
        });
        return { scrapeConfig: nextConfig, sessionState: nextSession, scrapedPosts: [] };
      });

      const injection = await ensureContentScriptsInjected(tab.id);
      if (!injection.ok) {
        const errorOutcome = await enqueueStorageOp(async () => {
          const current = await readAllStorage();
          if (!isActiveStartRun(current.sessionState, tab.id, startedAt)) {
            return { aborted: true, snapshot: current };
          }
          const failedAt = now().toISOString();
          const nextSession = {
            ...current.sessionState,
            status: "error",
            finishedAt: failedAt,
            stopReason: "injection_failed",
            error: injection.error,
            logs: appendLog(
              current.sessionState.logs,
              { level: "error", message: injection.error },
              failedAt
            ),
          };
          await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
          return { aborted: false, snapshot: { ...current, sessionState: nextSession } };
        });
        if (errorOutcome.aborted) {
          return {
            ok: false,
            error: "Scraping session was stopped or cleared before start completed",
            sessionState: errorOutcome.snapshot.sessionState,
          };
        }
        await setBadge("ERR", "#DC2626");
        await clearKeepaliveAlarm();
        await broadcastStateUpdated(errorOutcome.snapshot);
        return { ok: false, error: injection.error };
      }

      const postInjectCheck = await enqueueStorageOp(readAllStorage);
      if (!isActiveStartRun(postInjectCheck.sessionState, tab.id, startedAt)) {
        return {
          ok: false,
          error: "Scraping session was stopped or cleared before start completed",
          sessionState: postInjectCheck.sessionState,
        };
      }

      await startKeepaliveAlarm();
      await setBadge("RUN", "#1877F2");

      const preDispatchCheck = await enqueueStorageOp(readAllStorage);
      if (!isActiveStartRun(preDispatchCheck.sessionState, tab.id, startedAt)) {
        await clearKeepaliveAlarm();
        if (
          preDispatchCheck.sessionState.status === "idle" ||
          preDispatchCheck.sessionState.status === "completed"
        ) {
          await setBadge("", "#1877F2");
        }
        return {
          ok: false,
          error: "Scraping session was stopped or cleared before start completed",
          sessionState: preDispatchCheck.sessionState,
        };
      }

      try {
        await chromeApi.tabs.sendMessage(tab.id, { type: "CMD_START", config: nextConfig });
      } catch (err) {
        const msg = err?.message || "Failed to send CMD_START to content script";
        const errorOutcome = await enqueueStorageOp(async () => {
          const current = await readAllStorage();
          if (!isActiveStartRun(current.sessionState, tab.id, startedAt)) {
            return { aborted: true, snapshot: current };
          }
          const failedAt = now().toISOString();
          const nextSession = {
            ...current.sessionState,
            status: "error",
            finishedAt: failedAt,
            stopReason: "start_dispatch_failed",
            error: msg,
            logs: appendLog(current.sessionState.logs, { level: "error", message: msg }, failedAt),
          };
          await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
          return { aborted: false, snapshot: { ...current, sessionState: nextSession } };
        });
        if (errorOutcome.aborted) {
          return {
            ok: false,
            error: "Scraping session was stopped or cleared before start completed",
            sessionState: errorOutcome.snapshot.sessionState,
          };
        }
        await setBadge("ERR", "#DC2626");
        await clearKeepaliveAlarm();
        await broadcastStateUpdated(errorOutcome.snapshot);
        return { ok: false, error: msg };
      }

      await broadcastStateUpdated(preDispatchCheck);
      return { ok: true, sessionState: preDispatchCheck.sessionState, scrapeConfig: nextConfig };
    });
  }

  async function pauseScrape() {
    const snapshot = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      if (current.sessionState.status !== "running") {
        return { ok: false, error: "Session is not running", snapshot: current };
      }
      const ts = now().toISOString();
      const nextSession = {
        ...current.sessionState,
        status: "paused",
        logs: appendLog(current.sessionState.logs, "Scraping paused", ts),
      };
      await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
      return { ok: true, snapshot: { ...current, sessionState: nextSession } };
    });

    if (!snapshot.ok) return { ok: false, error: snapshot.error };
    if (Number.isInteger(snapshot.snapshot.sessionState.tabId)) {
      try {
        await chromeApi.tabs.sendMessage(snapshot.snapshot.sessionState.tabId, { type: "CMD_PAUSE" });
      } catch {
        // Best-effort delivery
      }
    }
    await setBadge("PAUSE", "#D97706");
    await broadcastStateUpdated(snapshot.snapshot);
    return { ok: true, sessionState: snapshot.snapshot.sessionState };
  }

  async function resumeScrape() {
    const snapshot = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      if (current.sessionState.status !== "paused") {
        return { ok: false, error: "Session is not paused", snapshot: current };
      }
      const ts = now().toISOString();
      const nextSession = {
        ...current.sessionState,
        status: "running",
        logs: appendLog(current.sessionState.logs, "Scraping resumed", ts),
      };
      await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
      return { ok: true, snapshot: { ...current, sessionState: nextSession } };
    });

    if (!snapshot.ok) return { ok: false, error: snapshot.error };
    if (Number.isInteger(snapshot.snapshot.sessionState.tabId)) {
      try {
        await chromeApi.tabs.sendMessage(snapshot.snapshot.sessionState.tabId, { type: "CMD_RESUME" });
      } catch {
        // Best-effort delivery
      }
    }
    await setBadge("RUN", "#1877F2");
    await broadcastStateUpdated(snapshot.snapshot);
    return { ok: true, sessionState: snapshot.snapshot.sessionState };
  }

  async function stopScrape(message = {}) {
    const stopInit = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const ts = now().toISOString();
      const nextSession = {
        ...current.sessionState,
        status: "stopping",
        logs: appendLog(current.sessionState.logs, "Stopping scrape requested", ts),
      };
      await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
      return { ...current, sessionState: nextSession };
    });

    let tabReached = false;
    if (!message.immediate && Number.isInteger(stopInit.sessionState.tabId)) {
      try {
        await chromeApi.tabs.sendMessage(stopInit.sessionState.tabId, { type: "CMD_STOP" });
        tabReached = true;
      } catch {
        tabReached = false;
      }
    }

    if (!tabReached || message.immediate) {
      const completed = await enqueueStorageOp(async () => {
        const current = await readAllStorage();
        const ts = now().toISOString();
        const nextSession = {
          ...current.sessionState,
          status: "completed",
          finishedAt: ts,
          stopReason: "manual_stop",
          logs: appendLog(current.sessionState.logs, "Scrape stopped manually", ts),
        };
        await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
        return { ...current, sessionState: nextSession };
      });
      await clearKeepaliveAlarm();
      await setBadge("", "#1877F2");
      await broadcastStateUpdated(completed);
      return { ok: true, sessionState: completed.sessionState };
    }

    await broadcastStateUpdated(stopInit);
    return { ok: true, sessionState: stopInit.sessionState };
  }

  async function clearSession() {
    try {
      await idbStore.clearAllMedia();
    } catch {
      // Ignore IDB clear errors if unavailable
    }

    const cleared = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const nextSession = createDefaultSessionState();
      await chromeApi.storage.local.set({
        [STORAGE_KEYS.SESSION]: nextSession,
        [STORAGE_KEYS.POSTS]: [],
      });
      return { scrapeConfig: current.scrapeConfig, sessionState: nextSession, scrapedPosts: [] };
    });

    await clearKeepaliveAlarm();
    await setBadge("", "#1877F2");
    await broadcastStateUpdated(cleared);
    return { ok: true, sessionState: cleared.sessionState };
  }

  async function fetchAndStoreMediaItem(mediaItem) {
    const result = await mediaFetcher.fetchMediaItem(mediaItem);
    const updatedItem = result.mediaItem;

    if (updatedItem.download_status === "downloaded" && result.blob) {
      await idbStore.putMedia(updatedItem.media_id, result.blob, {
        mime_type: updatedItem.mime_type,
        byte_size: updatedItem.byte_size,
        post_id: updatedItem.post_id ?? null,
        post_index: updatedItem.post_index ?? null,
        relative_path: updatedItem.relative_path ?? null,
      });
    }

    return { ok: true, mediaItem: updatedItem };
  }

  async function handleContentReady(message, sender) {
    const snapshot = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const senderTabId = sender?.tab?.id;
      if (
        current.sessionState.tabId === null ||
        senderTabId === undefined ||
        senderTabId === current.sessionState.tabId
      ) {
        const nextSession = {
          ...current.sessionState,
          contextType: message.contextType || current.sessionState.contextType,
          sourceUrl: message.url || current.sessionState.sourceUrl,
          sourceTitle: message.sourceTitle || current.sessionState.sourceTitle,
        };
        await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
        return { ...current, sessionState: nextSession };
      }
      return current;
    });
    await broadcastStateUpdated(snapshot);
    return { ok: true };
  }

  async function handlePostExtracted(message) {
    const postRecord = message?.postRecord;
    if (!postRecord || typeof postRecord !== "object") {
      return { ok: false, error: "postRecord is required" };
    }

    const result = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const deduplicate = current.scrapeConfig.options?.deduplicateSession !== false;
      const trimmedId = postRecord.post_id != null ? String(postRecord.post_id).trim() : "";
      const candidateId = trimmedId !== "" ? trimmedId : null;
      const trimmedUrl = postRecord.post_url != null ? String(postRecord.post_url).trim() : "";
      const candidateUrl = trimmedUrl !== "" ? trimmedUrl : null;

      if (deduplicate) {
        const duplicate = current.scrapedPosts.some((p) => {
          const existingId = p.post_id != null ? String(p.post_id).trim() : "";
          const existingUrl = p.post_url != null ? String(p.post_url).trim() : "";
          return (
            (candidateId && existingId && existingId === candidateId) ||
            (!candidateId && candidateUrl && existingUrl && existingUrl === candidateUrl)
          );
        });
        if (duplicate) {
          return { deduplicated: true, snapshot: current };
        }
      }

      const nextIndex = postRecord.post_index ?? current.scrapedPosts.length + 1;
      const storedPost = { ...postRecord, post_index: nextIndex };
      const nextPosts = [...current.scrapedPosts, storedPost];

      const postMedia = collectMediaItemsFromPost(storedPost);
      const imagesAdded = postMedia.filter((m) => m.media_type === "image").length;
      const videosAdded = postMedia.filter((m) => m.media_type === "video").length;
      const downloadedAdded = postMedia.filter((m) => m.download_status === "downloaded").length;
      const streamOnlyAdded = postMedia.filter(
        (m) => m.download_status === "stream_only_non_direct"
      ).length;
      const failedAdded = postMedia.filter((m) => m.download_status === "failed").length;
      const commentsAdded = Array.isArray(storedPost.comments) ? storedPost.comments.length : 0;
      const linksAdded = Array.isArray(storedPost.links) ? storedPost.links.length : 0;

      const prevStats = current.sessionState.stats;
      const nextSession = {
        ...current.sessionState,
        contextType: storedPost.context_type || current.sessionState.contextType,
        stats: {
          postsExtracted: nextPosts.length,
          commentsExtracted: (prevStats.commentsExtracted || 0) + commentsAdded,
          linksExtracted: (prevStats.linksExtracted || 0) + linksAdded,
          imagesCollected: (prevStats.imagesCollected || 0) + imagesAdded,
          videosCollected: (prevStats.videosCollected || 0) + videosAdded,
          mediaDownloaded: (prevStats.mediaDownloaded || 0) + downloadedAdded,
          mediaStreamOnly: (prevStats.mediaStreamOnly || 0) + streamOnlyAdded,
          mediaFailed: (prevStats.mediaFailed || 0) + failedAdded,
        },
      };

      await chromeApi.storage.local.set({
        [STORAGE_KEYS.POSTS]: nextPosts,
        [STORAGE_KEYS.SESSION]: nextSession,
      });

      return {
        deduplicated: false,
        snapshot: {
          scrapeConfig: current.scrapeConfig,
          sessionState: nextSession,
          scrapedPosts: nextPosts,
        },
      };
    });

    if (!result.deduplicated) {
      await broadcastStateUpdated(result.snapshot);
    }

    return {
      ok: true,
      deduplicated: result.deduplicated,
      postsCount: result.snapshot.scrapedPosts.length,
    };
  }

  async function handleScrapeProgress(message) {
    const snapshot = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const ts = now().toISOString();
      const nextStats = message?.stats
        ? { ...current.sessionState.stats, ...message.stats }
        : current.sessionState.stats;
      const nextLogs = message?.logEntry
        ? appendLog(current.sessionState.logs, message.logEntry, ts)
        : current.sessionState.logs;
      const nextSession = {
        ...current.sessionState,
        stats: nextStats,
        logs: nextLogs,
      };
      await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
      return { ...current, sessionState: nextSession };
    });
    await broadcastStateUpdated(snapshot);
    return { ok: true };
  }

  async function handleScrapeFinished(message = {}) {
    const snapshot = await enqueueStorageOp(async () => {
      const current = await readAllStorage();
      const ts = now().toISOString();
      const hasError = Boolean(message.error);
      const nextStatus = hasError ? "error" : "completed";
      const nextReason = message.reason || (hasError ? "error" : "completed");
      const nextSession = {
        ...current.sessionState,
        status: nextStatus,
        finishedAt: ts,
        stopReason: nextReason,
        error: message.error || null,
        logs: appendLog(
          current.sessionState.logs,
          {
            level: hasError ? "error" : "info",
            message: hasError ? `Scrape failed: ${message.error}` : `Scrape finished (${nextReason})`,
          },
          ts
        ),
      };
      await chromeApi.storage.local.set({ [STORAGE_KEYS.SESSION]: nextSession });
      return { ...current, sessionState: nextSession };
    });

    await clearKeepaliveAlarm();
    await setBadge(snapshot.sessionState.status === "error" ? "ERR" : "", "#DC2626");
    await broadcastStateUpdated(snapshot);
    return { ok: true, sessionState: snapshot.sessionState };
  }

  async function handleAlarm(alarm) {
    if (!alarm || alarm.name !== KEEPALIVE_ALARM_NAME) return;
    const { sessionState } = await enqueueStorageOp(readAllStorage);
    if (sessionState.status !== "running" && sessionState.status !== "paused") {
      await clearKeepaliveAlarm();
      return;
    }

    if (Number.isInteger(sessionState.tabId)) {
      try {
        await chromeApi.tabs.get(sessionState.tabId);
      } catch {
        await handleScrapeFinished({
          reason: "tab_closed",
          error: "Scraped tab is no longer available",
        });
      }
    }
  }

  async function handleTabRemoved(tabId) {
    const { sessionState } = await enqueueStorageOp(readAllStorage);
    if (
      sessionState.tabId === tabId &&
      (sessionState.status === "running" ||
        sessionState.status === "paused" ||
        sessionState.status === "stopping")
    ) {
      await handleScrapeFinished({
        reason: "tab_closed",
        error: "Scraped tab was closed before completion",
      });
    }
  }

  async function handleTabUpdated(tabId, changeInfo, tab) {
    if (!changeInfo || !changeInfo.url) return;
    const { sessionState } = await enqueueStorageOp(readAllStorage);
    if (sessionState.tabId !== tabId || sessionState.status !== "running") return;

    const newUrl = changeInfo.url;
    const isFacebook = isFacebookUrl(newUrl);
    const isLoginOrCheckpoint = isFacebook && (newUrl.includes("/login") || newUrl.includes("/checkpoint"));

    if (!isFacebook || isLoginOrCheckpoint) {
      await handleScrapeFinished({
        reason: "navigated_away",
        error: `แท็บเบราว์เซอร์เปลี่ยนเส้นทาง (${newUrl}) ระบบหยุดการทำงานและเก็บข้อมูลที่ดึงไว้เรียบร้อยแล้ว`,
      });
    }
  }

  async function handleMessage(message, sender) {
    if (!message || typeof message.type !== "string") {
      return { ok: false, error: "Invalid message format" };
    }

    switch (message.type) {
      case "GET_STATE":
        return getState();
      case "UPDATE_CONFIG":
        return updateConfig(message.config);
      case "START_SCRAPE":
        return startScrape(message);
      case "PAUSE_SCRAPE":
        return pauseScrape();
      case "RESUME_SCRAPE":
        return resumeScrape();
      case "STOP_SCRAPE":
        return stopScrape(message);
      case "CLEAR_SESSION":
        return clearSession();
      case "FETCH_MEDIA_ITEM":
        return fetchAndStoreMediaItem(message.mediaItem);
      case "CONTENT_READY":
        return handleContentReady(message, sender);
      case "POST_EXTRACTED":
        return handlePostExtracted(message);
      case "SCRAPE_PROGRESS":
        return handleScrapeProgress(message);
      case "SCRAPE_FINISHED":
        return handleScrapeFinished(message);
      case "STATE_UPDATED":
        return { ok: true };
      default:
        return { ok: false, error: `Unknown message type: ${message.type}` };
    }
  }

  function registerListeners() {
    void configurePanelBehavior();

    chromeApi?.runtime?.onInstalled?.addListener(() => {
      void ensureDefaults();
    });

    chromeApi?.runtime?.onStartup?.addListener(() => {
      void ensureDefaults();
    });

    chromeApi?.runtime?.onMessage?.addListener((message, sender, sendResponse) => {
      (async () => {
        try {
          const response = await handleMessage(message, sender);
          sendResponse(response);
        } catch (err) {
          sendResponse({ ok: false, error: err?.message || String(err) });
        }
      })();
      return true;
    });

    chromeApi?.runtime?.onConnect?.addListener((port) => {
      connectedPorts.add(port);
      port.onDisconnect?.addListener(() => {
        connectedPorts.delete(port);
      });
    });

    chromeApi?.alarms?.onAlarm?.addListener((alarm) => {
      void handleAlarm(alarm);
    });

    chromeApi?.tabs?.onRemoved?.addListener((tabId) => {
      void handleTabRemoved(tabId);
    });

    chromeApi?.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
      void handleTabUpdated(tabId, changeInfo, tab);
    });
  }

  return {
    ensureDefaults,
    getState,
    updateConfig,
    startScrape,
    pauseScrape,
    resumeScrape,
    stopScrape,
    clearSession,
    fetchAndStoreMediaItem,
    ensureContentScriptsInjected,
    handleContentReady,
    handlePostExtracted,
    handleScrapeProgress,
    handleScrapeFinished,
    handleAlarm,
    handleTabRemoved,
    handleTabUpdated,
    handleMessage,
    registerListeners,
  };
}

if (typeof chrome !== "undefined" && chrome.runtime) {
  const handlers = createServiceWorkerHandlers({
    chromeApi: chrome,
    idbStore: defaultIdbStore,
    mediaFetcher: defaultMediaFetcher,
  });
  handlers.registerListeners();
}
