/**
 * Facebook Scraper Studio - MAIN World GraphQL & Network Interceptor
 * Injected at document_start in the MAIN world to monitor GraphQL responses and React Fiber props.
 */
(() => {
  if (window.__FB_SCRAPER_MAIN_HOOK_INSTALLED__) return;
  window.__FB_SCRAPER_MAIN_HOOK_INSTALLED__ = true;

  const MSG_SOURCE = "fb-scraper-main-hook";

  function dispatchToIsolated(type, payload) {
    window.postMessage({ source: MSG_SOURCE, type, payload }, "*");
  }

  // Intercept window.fetch (supports both JSON and multi-line GraphQL NDJSON)
  function parseGraphqlTextAndDispatch(text, url) {
    if (!text || typeof text !== "string") return;
    const cleaned = text.replace(/^for\s*\(\s*;\s*;\s*\)\s*;\s*/, "").trim();
    if (!cleaned) return;
    const lines = cleaned.split(/\r?\n/);
    for (const line of lines) {
      const t = line.trim();
      if (!t || (!t.startsWith("{") && !t.startsWith("["))) continue;
      try {
        handleGraphqlPayload(JSON.parse(t), url);
      } catch (e) {}
    }
  }

  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (url.includes("/api/graphql/") || url.includes("graphql")) {
        const clone = response.clone();
        clone.text().then((txt) => {
          parseGraphqlTextAndDispatch(txt, url);
        }).catch(() => {});
      }
    } catch (e) {
      // Ignore background parsing errors
    }
    return response;
  };

  // Intercept XMLHttpRequest
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._fbUrl = url;
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (body) {
    this.addEventListener("load", function () {
      try {
        if (this._fbUrl && (this._fbUrl.includes("/api/graphql/") || this._fbUrl.includes("graphql"))) {
          if (this.responseType === "" || this.responseType === "text") {
            parseGraphqlTextAndDispatch(this.responseText, this._fbUrl);
          }
        }
      } catch (e) {}
    });
    return originalSend.call(this, body);
  };

  function extractVideoFromObjectTree(root, maxDepth = 10) {
    const out = { hdUrl: null, sdUrl: null, playableUrl: null, dashManifest: null, id: null, isLive: false };
    const seen = new Set();

    function walk(obj, depth) {
      if (!obj || typeof obj !== "object" || depth > maxDepth) return;
      if (seen.has(obj)) return;
      seen.add(obj);

      if (Array.isArray(obj)) {
        for (let i = 0; i < Math.min(obj.length, 25); i++) {
          walk(obj[i], depth + 1);
        }
        return;
      }

      const candHd =
        obj.browser_native_hd_url ||
        obj.playable_url_quality_hd ||
        obj.hdSrc ||
        obj.hd_src ||
        obj.hdSrcNoRateLimit ||
        null;
      const candSd =
        obj.browser_native_sd_url ||
        obj.sdSrc ||
        obj.sd_src ||
        obj.sdSrcNoRateLimit ||
        null;
      const candPlay = obj.playable_url || null;

      if (typeof candHd === "string" && candHd.startsWith("http") && !out.hdUrl) out.hdUrl = candHd;
      if (typeof candSd === "string" && candSd.startsWith("http") && !out.sdUrl) out.sdUrl = candSd;
      if (typeof candPlay === "string" && candPlay.startsWith("http") && !out.playableUrl) out.playableUrl = candPlay;
      if (typeof obj.dash_manifest === "string" && !out.dashManifest) out.dashManifest = obj.dash_manifest;
      if (obj.is_live_stream === true) out.isLive = true;

      const prog = obj.videoDeliveryResponseFragment?.videoDeliveryResponseResult?.progressive_urls || obj.progressive_urls;
      if (Array.isArray(prog)) {
        for (const entry of prog) {
          const u = entry?.progressive_url;
          const q = String(entry?.metadata?.quality || "").toUpperCase();
          if (typeof u === "string" && u.startsWith("http")) {
            if (q === "HD" && !out.hdUrl) out.hdUrl = u;
            else if (!out.sdUrl) out.sdUrl = u;
          }
        }
      }

      for (const k of Object.keys(obj)) {
        if (k === "_owner" || k === "alternate" || k === "stateNode" || k === "return" || k === "sibling" || k === "children") continue;
        let val;
        try {
          val = obj[k];
        } catch {
          continue;
        }
        if (val && typeof val === "object") walk(val, depth + 1);
      }
    }

    walk(root, 0);
    return out;
  }

  function handleGraphqlPayload(payload, requestUrl) {
    if (!payload || typeof payload !== "object") return;

    // Check for video_story attachments (mock & standard schema)
    const videoStory = payload?.data?.video_story;
    if (videoStory) {
      const attachments = videoStory.attachments || [];
      for (const att of attachments) {
        const media = att?.media;
        if (media && (media.__typename === "Video" || media.playable_url || media.browser_native_hd_url || media.hdSrc)) {
          const parsed = extractVideoFromObjectTree(media, 6);
          dispatchToIsolated("GRAPHQL_VIDEO_METADATA", {
            postId: videoStory.id,
            url: videoStory.url,
            creationTimeUnix: videoStory.creation_time,
            video: {
              id: media.id,
              hdUrl: parsed.hdUrl || media.browser_native_hd_url,
              sdUrl: parsed.sdUrl || media.browser_native_sd_url,
              playableUrl: parsed.playableUrl || media.playable_url,
              dashManifest: media.dash_manifest,
              isLive: media.is_live_stream,
            },
          });
        }
      }
    }

    // Check general GraphQL node for creation_time or video delivery URLs
    const node = payload?.data?.node;
    if (node && typeof node === "object") {
      if (node.creation_time) {
        dispatchToIsolated("GRAPHQL_POST_TIMING", {
          postId: node.id,
          creationTimeUnix: node.creation_time,
        });
      }
      const treeVid = extractVideoFromObjectTree(node, 8);
      if (node.id && (treeVid.hdUrl || treeVid.sdUrl || treeVid.playableUrl)) {
        dispatchToIsolated("GRAPHQL_VIDEO_METADATA", {
          postId: node.post_id || node.id,
          url: node.url || null,
          creationTimeUnix: node.creation_time || null,
          video: treeVid,
        });
      }
    }

    // Check for comment sorting / feedback
    if (payload?.data?.feedback) {
      dispatchToIsolated("GRAPHQL_FEEDBACK", {
        feedbackId: payload.data.feedback.id,
        totalCount: payload.data.feedback.total_count,
      });
    }
  }

  function applyVideoInfoToElement(el, vidInfo) {
    if (!el || !vidInfo) return;
    if (vidInfo.hdUrl && !el.dataset.hdUrl) el.dataset.hdUrl = vidInfo.hdUrl;
    if (vidInfo.sdUrl && !el.dataset.sdUrl) el.dataset.sdUrl = vidInfo.sdUrl;
    if (vidInfo.playableUrl && !el.dataset.playableUrl) el.dataset.playableUrl = vidInfo.playableUrl;
  }

  function scanRealVideoFiber(videoEl) {
    const info = { hdUrl: null, sdUrl: null, playableUrl: null };
    const merge = (cand) => {
      if (!cand) return;
      if (!info.hdUrl && cand.hdUrl) info.hdUrl = cand.hdUrl;
      if (!info.sdUrl && cand.sdUrl) info.sdUrl = cand.sdUrl;
      if (!info.playableUrl && cand.playableUrl) info.playableUrl = cand.playableUrl;
    };

    // 1. Walk DOM ancestors' __reactProps$ / __reactFiber$
    let cur = videoEl;
    for (let up = 0; up < 16 && cur; up++) {
      const rKeys = Object.keys(cur).filter((k) => k.startsWith("__reactProps$") || k.startsWith("__reactFiber$"));
      for (const rk of rKeys) {
        const obj = cur[rk];
        if (!obj) continue;
        merge(extractVideoFromObjectTree(obj.memoizedProps || obj, 8));
        if (info.hdUrl && info.sdUrl) break;
      }
      if (info.hdUrl && info.sdUrl) break;
      cur = cur.parentElement;
    }

    // 2. Walk React Fiber `return` chain on the <video> node
    if (!info.hdUrl || !info.sdUrl) {
      const fk = Object.keys(videoEl).find((k) => k.startsWith("__reactFiber$"));
      if (fk) {
        let fib = videoEl[fk];
        for (let step = 0; step < 25 && fib; step++) {
          if (fib.memoizedProps) merge(extractVideoFromObjectTree(fib.memoizedProps, 7));
          if (fib.memoizedState) merge(extractVideoFromObjectTree(fib.memoizedState, 6));
          if (info.hdUrl && info.sdUrl) break;
          fib = fib.return;
        }
      }
    }

    return info.hdUrl || info.sdUrl || info.playableUrl ? info : null;
  }

  const scannedVideoTimestamps = new WeakMap();

  function scanMainWorldProps(force = false) {
    document.querySelectorAll(".video-box, [role='article'], video").forEach((el) => {
      // Mock props path
      const reactProps = el["__reactProps$mock"] || el.querySelector?.("video")?.["__reactProps$mock"];
      if (reactProps?.story && reactProps?.videoData) {
        applyVideoInfoToElement(el, {
          hdUrl: reactProps.videoData.browser_native_hd_url,
          sdUrl: reactProps.videoData.browser_native_sd_url,
          playableUrl: reactProps.videoData.playable_url,
        });
        dispatchToIsolated("GRAPHQL_VIDEO_METADATA", {
          postId: reactProps.story.id,
          url: reactProps.story.url,
          creationTimeUnix: reactProps.story.creation_time,
          video: {
            id: reactProps.videoData.id,
            hdUrl: reactProps.videoData.browser_native_hd_url,
            sdUrl: reactProps.videoData.browser_native_sd_url,
            playableUrl: reactProps.videoData.playable_url,
            dashManifest: reactProps.videoData.dash_manifest,
            isLive: reactProps.videoData.is_live_stream,
          },
        });
      }

      // Live Facebook React Fiber path for <video> elements (3s cooldown unless forced)
      if (el.tagName === "VIDEO" && (!el.dataset.hdUrl && !el.dataset.sdUrl && !el.dataset.playableUrl)) {
        const lastTry = scannedVideoTimestamps.get(el) || 0;
        if (!force && Date.now() - lastTry < 3000) return;
        scannedVideoTimestamps.set(el, Date.now());
        const fiberInfo = scanRealVideoFiber(el);
        if (fiberInfo) {
          applyVideoInfoToElement(el, fiberInfo);
          if (el.parentElement) applyVideoInfoToElement(el.parentElement, fiberInfo);
          const ownerArticle = el.closest("[role='article'], [role='dialog']");
          if (ownerArticle) applyVideoInfoToElement(ownerArticle, fiberInfo);
        }
      }
    });
  }

  setInterval(() => scanMainWorldProps(false), 350);
  document.addEventListener("DOMContentLoaded", () => scanMainWorldProps(false));
  scanMainWorldProps(true);

  // Listen for queries from ISOLATED world to read React fiber / props
  window.addEventListener("message", (event) => {
    if (event.data?.source !== "fb-scraper-isolated") return;
    if (event.data.type === "SCAN_MEDIA_NOW") {
      scanMainWorldProps(true);
      return;
    }
    if (event.data.type === "QUERY_REACT_PROPS") {
      const { queryId, elementSelector } = event.data;
      const targetEl = document.querySelector(elementSelector);
      if (targetEl) {
        const mockProps = targetEl["__reactProps$mock"] || null;
        dispatchToIsolated("REACT_PROPS_RESULT", { queryId, mockProps });
      }
    }
  });
})();
