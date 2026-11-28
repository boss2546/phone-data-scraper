import { runExport } from "../lib/export-coordinator.js";

// DOM Elements
const el = {
  // Stop Mode
  modeCount: document.getElementById("mode-count"),
  modeEnd: document.getElementById("mode-end"),
  modeDate: document.getElementById("mode-date"),
  targetCount: document.getElementById("target-count"),
  rowTargetCount: document.getElementById("row-target-count"),
  dateStart: document.getElementById("date-start"),
  dateNow: document.getElementById("date-now"),
  dateEnd: document.getElementById("date-end"),
  rowDateEnd: document.getElementById("row-date-end"),
  boxDateRange: document.getElementById("box-date-range"),

  // Toggles
  toggleComments: document.getElementById("toggle-comments"),
  toggleNestedReplies: document.getElementById("toggle-nested-replies"),
  toggleAllComments: document.getElementById("toggle-all-comments"),
  toggleImages: document.getElementById("toggle-images"),
  togglePhotoViewer: document.getElementById("toggle-photo-viewer"),
  toggleVideos: document.getElementById("toggle-videos"),
  toggleDownloadVideos: document.getElementById("toggle-download-videos"),
  toggleLinks: document.getElementById("toggle-links"),

  // Options
  optAuthor: document.getElementById("opt-author"),
  optTimestamps: document.getElementById("opt-timestamps"),
  optEngagement: document.getElementById("opt-engagement"),
  optContext: document.getElementById("opt-context"),
  optDedup: document.getElementById("opt-dedup"),
  optMaxComments: document.getElementById("opt-max-comments"),
  optScrollSpeed: document.getElementById("opt-scroll-speed"),

  // Export
  exportZip: document.getElementById("export-zip"),
  exportXlsx: document.getElementById("export-xlsx"),
  exportJson: document.getElementById("export-json"),
  exportImages: document.getElementById("export-images"),
  exportVideos: document.getElementById("export-videos"),

  // Buttons
  btnStart: document.getElementById("btn-start"),
  btnPause: document.getElementById("btn-pause"),
  btnResume: document.getElementById("btn-resume"),
  btnStop: document.getElementById("btn-stop"),
  btnClear: document.getElementById("btn-clear"),
  btnExport: document.getElementById("btn-export"),

  // Status & Telemetry
  sessionBadge: document.getElementById("session-badge"),
  statusDisplay: document.getElementById("status-display"),
  statPosts: document.getElementById("stat-posts"),
  statComments: document.getElementById("stat-comments"),
  statImages: document.getElementById("stat-images"),
  statVideos: document.getElementById("stat-videos"),
  logDisplay: document.getElementById("log-display"),
};

function getSelectedStopMode() {
  if (el.modeEnd.checked) return "end";
  if (el.modeDate.checked) return "date_range";
  return "count";
}

function serializeConfig() {
  const stopMode = getSelectedStopMode();
  const rawTarget = parseInt(el.targetCount.value, 10);
  return {
    stopMode,
    targetCount: isNaN(rawTarget) ? 0 : rawTarget,
    dateRange: {
      startIso: el.dateStart.value ? new Date(el.dateStart.value).toISOString() : null,
      endIso: el.dateEnd.value && !el.dateNow.checked ? new Date(el.dateEnd.value).toISOString() : null,
      upToNow: el.dateNow.checked,
    },
    toggles: {
      comments: el.toggleComments.checked,
      nestedReplies: el.toggleNestedReplies.checked,
      switchAllComments: el.toggleAllComments.checked,
      images: el.toggleImages.checked,
      openPhotoViewer: el.togglePhotoViewer.checked,
      videos: el.toggleVideos.checked,
      downloadDirectVideos: el.toggleDownloadVideos.checked,
      links: el.toggleLinks.checked,
    },
    options: {
      authorInfo: el.optAuthor.checked,
      exactTimestamps: el.optTimestamps.checked,
      engagementStats: el.optEngagement.checked,
      postContextFlags: el.optContext.checked,
      deduplicateSession: el.optDedup.checked,
      maxCommentsPerPost: parseInt(el.optMaxComments.value, 10) || 0,
      scrollSpeed: el.optScrollSpeed.value || "safe",
    },
    exports: {
      zip: el.exportZip.checked,
      xlsx: el.exportXlsx.checked,
      json: el.exportJson.checked,
      images: el.exportImages.checked,
      videos: el.exportVideos.checked,
    },
  };
}

async function syncConfigToBackground() {
  try {
    const config = serializeConfig();
    await chrome.runtime.sendMessage({ type: "UPDATE_CONFIG", config });
  } catch (err) {
    console.warn("Failed to sync config to background:", err);
  }
}

function updateUiFromState(sessionState = {}, config = {}, posts = []) {
  const status = sessionState.status || "idle";

  // Badge & Status Indicator
  el.statusDisplay.textContent = status;
  el.statusDisplay.className = `status-indicator ${status}`;
  el.sessionBadge.textContent = status.toUpperCase();

  // Button States
  if (status === "running") {
    el.btnStart.disabled = true;
    el.btnPause.disabled = false;
    el.btnPause.style.display = "inline-flex";
    el.btnResume.style.display = "none";
    el.btnStop.disabled = false;
  } else if (status === "paused") {
    el.btnStart.disabled = true;
    el.btnPause.style.display = "none";
    el.btnResume.style.display = "inline-flex";
    el.btnResume.disabled = false;
    el.btnStop.disabled = false;
  } else {
    el.btnStart.disabled = false;
    el.btnPause.disabled = true;
    el.btnPause.style.display = "inline-flex";
    el.btnResume.style.display = "none";
    el.btnStop.disabled = true;
  }

  // Lock configuration inputs while scrape is running or paused
  const isRunningOrPaused = status === "running" || status === "paused";
  const configInputs = document.querySelectorAll(
    ".config-card input, .config-card select"
  );
  configInputs.forEach((inp) => {
    inp.disabled = isRunningOrPaused;
  });

  // Export button state
  const anyExportChecked = Boolean(
    el.exportZip.checked ||
    el.exportXlsx.checked ||
    el.exportJson.checked ||
    el.exportImages.checked ||
    el.exportVideos.checked
  );
  const hasFinishedSession = status === "completed" || status === "stopped" || Boolean(sessionState.finishedAt);
  const hasPosts = (Array.isArray(posts) && posts.length > 0) || parseInt(el.statPosts.textContent, 10) > 0;
  const canExport = anyExportChecked && status !== "running" && (hasPosts || hasFinishedSession);
  el.btnExport.disabled = !canExport;

  // Counters
  const stats = sessionState.stats || {};
  el.statPosts.textContent = stats.postsExtracted ?? posts.length ?? 0;
  el.statComments.textContent = stats.commentsExtracted ?? 0;
  el.statImages.textContent = stats.imagesCollected ?? stats.imagesDownloaded ?? 0;
  el.statVideos.textContent = stats.videosCollected ?? stats.videosDownloaded ?? 0;

  // Logs
  if (Array.isArray(sessionState.logs) && sessionState.logs.length > 0) {
    el.logDisplay.textContent = sessionState.logs
      .slice(-25)
      .map((entry) => (typeof entry === "string" ? entry : entry?.message || JSON.stringify(entry)))
      .filter(Boolean)
      .join("\n");
    el.logDisplay.scrollTop = el.logDisplay.scrollHeight;
  }
}

function setupEventListeners() {
  // Stop Mode visibility toggling
  function refreshModeVisibility() {
    const mode = getSelectedStopMode();
    el.rowTargetCount.style.display = mode === "count" ? "flex" : "none";
    el.boxDateRange.style.display = mode === "date_range" ? "flex" : "none";
  }

  [el.modeCount, el.modeEnd, el.modeDate].forEach((r) => {
    r.addEventListener("change", () => {
      refreshModeVisibility();
      syncConfigToBackground();
    });
  });

  el.dateNow.addEventListener("change", () => {
    el.rowDateEnd.style.display = el.dateNow.checked ? "none" : "flex";
    syncConfigToBackground();
  });

  el.targetCount.addEventListener("input", () => {
    const val = parseInt(el.targetCount.value, 10);
    if (el.statusDisplay.textContent !== "running" && el.statusDisplay.textContent !== "paused") {
      el.btnStart.disabled = isNaN(val) || val < 1;
    }
  });

  [el.exportZip, el.exportXlsx, el.exportJson, el.exportImages, el.exportVideos].forEach((cb) => {
    cb.addEventListener("change", () => {
      const anyExportChecked = Boolean(
        el.exportZip.checked ||
        el.exportXlsx.checked ||
        el.exportJson.checked ||
        el.exportImages.checked ||
        el.exportVideos.checked
      );
      const curStatus = el.statusDisplay.textContent.toLowerCase().trim();
      const hasPosts = parseInt(el.statPosts.textContent, 10) > 0;
      const hasFinishedSession = curStatus === "completed" || curStatus === "stopped";
      const canExport = anyExportChecked && curStatus !== "running" && (hasPosts || hasFinishedSession);
      el.btnExport.disabled = !canExport;
    });
  });

  // Attach change listener to all form inputs
  const allInputs = document.querySelectorAll("input, select");
  allInputs.forEach((input) => {
    input.addEventListener("change", () => {
      syncConfigToBackground();
    });
  });

  // Action Buttons
  const urlParams = new URLSearchParams(window.location.search);
  const targetTabId = urlParams.get("tabId") ? parseInt(urlParams.get("tabId"), 10) : null;

  el.btnStart.addEventListener("click", async () => {
    try {
      const config = serializeConfig();
      if (config.stopMode === "count" && (!config.targetCount || config.targetCount < 1)) {
        el.logDisplay.textContent = "❌ Invalid target count: must be >= 1";
        return;
      }
      if (config.stopMode === "date_range" && config.dateRange?.startIso && config.dateRange?.endIso && !config.dateRange?.upToNow) {
        if (new Date(config.dateRange.startIso) > new Date(config.dateRange.endIso)) {
          el.logDisplay.textContent = "❌ Invalid date range: start date must be before end date";
          return;
        }
      }
      await syncConfigToBackground();
      const res = await chrome.runtime.sendMessage({ type: "START_SCRAPE", tabId: targetTabId, config });
      if (!res.ok) {
        el.logDisplay.textContent = `❌ ${res.error || "ไม่สามารถเริ่มดึงข้อมูลได้"}`;
      }
    } catch (e) {
      console.error(e);
    }
  });

  el.btnPause.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "PAUSE_SCRAPE" });
  });

  el.btnResume.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "RESUME_SCRAPE" });
  });

  el.btnStop.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "STOP_SCRAPE" });
  });

  el.btnClear.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "CLEAR_SESSION" });
    el.statPosts.textContent = "0";
    el.statComments.textContent = "0";
    el.statImages.textContent = "0";
    el.statVideos.textContent = "0";
    el.logDisplay.textContent = "ล้างข้อมูลเซสชันเรียบร้อย";
  });

  el.btnExport.addEventListener("click", async () => {
    try {
      const snap = await chrome.storage.local.get(["scrapedPosts", "sessionState", "scrapeConfig"]);
      const posts = snap.scrapedPosts || [];
      const rawInput = {
        posts,
        sessionState: snap.sessionState || {},
        scrapeConfig: snap.scrapeConfig || serializeConfig(),
      };
      const alsoDownload = Boolean(
        el.exportZip.checked &&
        (el.exportJson.checked || el.exportXlsx.checked || el.exportImages.checked || el.exportVideos.checked)
      );
      await runExport(rawInput, {
        alsoDownloadStandaloneWhenZip: alsoDownload,
        exportsOverride: {
          zip: el.exportZip.checked,
          xlsx: el.exportXlsx.checked,
          json: el.exportJson.checked,
          images: el.exportImages.checked,
          videos: el.exportVideos.checked,
        },
      });
    } catch (err) {
      console.error("Export error:", err);
      alert("เกิดข้อผิดพลาดในการส่งออก: " + (err.message || err));
    }
  });

  // Storage listener for real-time reactivity
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      chrome.storage.local.get(["sessionState", "scrapeConfig", "scrapedPosts"], (data) => {
        updateUiFromState(data.sessionState, data.scrapeConfig, data.scrapedPosts);
      });
    }
  });
}

async function init() {
  setupEventListeners();
  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
    if (res?.ok) {
      updateUiFromState(res.sessionState, res.scrapeConfig, res.scrapedPosts);
    }
  } catch (err) {
    console.warn("Could not fetch initial state:", err);
  }
}

document.addEventListener("DOMContentLoaded", init);
