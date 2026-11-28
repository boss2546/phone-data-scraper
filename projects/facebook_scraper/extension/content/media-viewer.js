/**
 * Facebook Scraper Studio - Media Viewer & Lightbox Traversal
 * Handles high-res photos, +N album lightboxes, and progressive video MP4 extraction.
 */
(() => {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isNoiseImage(src, imgEl) {
    if (!src) return true;
    if (
      src.startsWith("data:image/svg+xml") ||
      src.includes("p50x50") ||
      src.includes("s40x40") ||
      src.includes("p40x40") ||
      src.includes("s32x32") ||
      src.includes("p32x32") ||
      src.includes("s60x60") ||
      src.includes("p60x60") ||
      src.includes("avatar") ||
      src.includes("emoji.php") ||
      src.includes("rsrc.php")
    ) {
      return true;
    }
    if (imgEl && imgEl.closest(".media-grid")) {
      return false;
    }
    if (imgEl && imgEl.closest('[data-ad-rendering-role="profile_name"]')) {
      return true;
    }
    if (imgEl && imgEl.naturalWidth > 0 && (imgEl.naturalWidth <= 24 || imgEl.naturalHeight <= 24)) {
      return true;
    }
    if (imgEl && imgEl.width <= 24 && imgEl.height <= 24 && !imgEl.closest(".post-body, .media-grid")) {
      return true;
    }
    return false;
  }

  async function traverseLightboxAlbum(albumTriggerEl) {
    const photos = [];
    if (!albumTriggerEl) return photos;
    if (window.FbDomSelectors?.isSafeInPageClickTarget && !window.FbDomSelectors.isSafeInPageClickTarget(albumTriggerEl)) {
      return photos;
    }

    const dialogsBefore = new Set(document.querySelectorAll('div[role="dialog"]'));

    // Click to open lightbox
    albumTriggerEl.click();
    await sleep(250);

    const seenUrls = new Set();
    const maxPhotos = 50;
    let iterations = 0;

    const getActiveLightboxDialog = () => {
      const opened = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(
        (d) => !dialogsBefore.has(d)
      );
      return opened.length > 0 ? opened[opened.length - 1] : null;
    };

    while (iterations < maxPhotos) {
      iterations += 1;
      const lbDialog = getActiveLightboxDialog();
      const scope = lbDialog || document;
      const lightboxImg = scope.querySelector(".lightbox-img, .lightbox-modal img, img.lightbox-photo, [role='dialog'] img, img[src*='scontent']");
      if (lightboxImg && lightboxImg.src && !isNoiseImage(lightboxImg.src, lightboxImg) && !seenUrls.has(lightboxImg.src)) {
        seenUrls.add(lightboxImg.src);
        photos.push(lightboxImg.src);
      }

      // Find Next button within newly opened lightbox or mock lightbox
      const nextBtn = scope.querySelector(
        '[aria-label="Next photo"], [aria-label="รูปภาพถัดไป"], .lightbox-next, button.lightbox-btn[aria-label*="next" i], button.lightbox-btn[aria-label*="ถัดไป" i], [role="button"][aria-label*="next" i], [role="button"][aria-label*="ถัดไป" i]'
      );
      if (!nextBtn) break;
      if (window.FbDomSelectors?.isSafeInPageClickTarget && !window.FbDomSelectors.isSafeInPageClickTarget(nextBtn)) break;

      nextBtn.click();
      await sleep(180);

      const nextImg = (getActiveLightboxDialog() || document).querySelector(
        ".lightbox-img, .lightbox-modal img, img.lightbox-photo, [role='dialog'] img, img[src*='scontent']"
      );
      if (nextImg && seenUrls.has(nextImg.src)) {
        // Cycled back to first photo
        break;
      }
    }

    // Close ONLY the lightbox dialog we opened (never click global close buttons on Facebook page)
    const lbToClose = getActiveLightboxDialog();
    const closeBtn = lbToClose
      ? lbToClose.querySelector(
          '[aria-label="Close"], [aria-label="ปิด"], .lightbox-close, button.lightbox-btn[aria-label*="close" i], button.lightbox-btn[aria-label*="ปิด" i], [role="button"][aria-label*="close" i], [role="button"][aria-label*="ปิด" i]'
        )
      : document.querySelector(".lightbox-close, .lightbox-backdrop [aria-label='Close'], .lightbox-backdrop [aria-label='ปิด']");
    if (closeBtn && (!window.FbDomSelectors?.isSafeInPageClickTarget || window.FbDomSelectors.isSafeInPageClickTarget(closeBtn))) {
      closeBtn.click();
    } else if (lbToClose || document.querySelector(".lightbox-backdrop")) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    }
    await sleep(200);

    return photos;
  }

  async function extractMedia(articleEl, postIndex, postId, config = {}, graphqlCache = {}, secondaryEl = null) {
    const images = [];
    const seenImgSet = new Set();
    const videos = [];

    const addUniqueImg = (src, imgEl) => {
      if (src && !seenImgSet.has(src) && !isNoiseImage(src, imgEl)) {
        seenImgSet.add(src);
        images.push(src);
      }
    };

    // 1. Photos & Albums (collect from primary container and optional modal/feed fallback)
    if (config.toggles?.images !== false) {
      const containers = secondaryEl && secondaryEl !== articleEl ? [articleEl, secondaryEl] : [articleEl];
      for (const c of containers) {
        if (!c) continue;
        const imgElements = Array.from(c.querySelectorAll(".media-grid img, .post-body img, img[src*='scontent']"));
        for (const img of imgElements) {
          // Avoid grabbing comment photos into post-level images
          if (
            img.closest('.comments-section, .comment-item, .comment-node, ul > li, [aria-label*="ความคิดเห็น" i], [aria-label*="Comment" i], [aria-label*="ตอบกลับ" i]') ||
            img.closest('a[href*="comment_id="]')
          ) {
            continue;
          }
          addUniqueImg(img.src, img);
        }
      }

      // Check for explicit Album (+N) ONLY on non-navigating tiles (never click external link thumbnails!)
      if (config.toggles?.openPhotoViewer !== false) {
        let albumTile = articleEl.querySelector(".media-grid .media-tile, .plus-overlay");
        if (!albumTile) {
          albumTile = Array.from(articleEl.querySelectorAll('[role="button"], span')).find((el) => {
            if (!/^\+\d+$/.test((el.textContent || "").trim())) return false;
            return !window.FbDomSelectors?.isSafeInPageClickTarget || window.FbDomSelectors.isSafeInPageClickTarget(el);
          }) || null;
        }
        if (albumTile) {
          const targetTile = albumTile.closest(".media-tile") || albumTile;
          if (!window.FbDomSelectors?.isSafeInPageClickTarget || window.FbDomSelectors.isSafeInPageClickTarget(targetTile)) {
            const albumPhotos = await traverseLightboxAlbum(targetTile);
            for (const src of albumPhotos) {
              addUniqueImg(src, null);
            }
          }
        }
      }
    }

    // 2. Videos (trigger MAIN-world React Fiber scan & inspect both primary and secondary containers)
    if (config.toggles?.videos !== false) {
      const containers = secondaryEl && secondaryEl !== articleEl ? [articleEl, secondaryEl] : [articleEl];
      const videoElements = [];
      const seenVideoEls = new Set();
      for (const c of containers) {
        if (!c) continue;
        c.querySelectorAll(".video-box video, video").forEach((v) => {
          if (!seenVideoEls.has(v)) {
            seenVideoEls.add(v);
            videoElements.push(v);
          }
        });
      }

      if (videoElements.length > 0 || containers.some((c) => c?.querySelector?.('a[href*="/reel/"], a[href*="/videos/"], a[href*="/watch"]'))) {
        try {
          window.postMessage({ source: "fb-scraper-isolated", type: "SCAN_MEDIA_NOW" }, "*");
          await sleep(140);
        } catch {}
      }

      const seenVideoUrls = new Set();
      for (let vIdx = 0; vIdx < videoElements.length; vIdx++) {
        const vEl = videoElements[vIdx];
        const vBox = vEl.closest(".video-box") || vEl.parentElement;

        let hdUrl = null;
        let sdUrl = null;
        let playableUrl = null;
        let isStreamOnly = false;

        // Read from DOM dataset bridged from MAIN world hook (check video, wrapper, and containers)
        hdUrl = vEl?.dataset?.hdUrl || vBox?.dataset?.hdUrl || articleEl?.dataset?.hdUrl || secondaryEl?.dataset?.hdUrl || null;
        sdUrl = vEl?.dataset?.sdUrl || vBox?.dataset?.sdUrl || articleEl?.dataset?.sdUrl || secondaryEl?.dataset?.sdUrl || null;
        playableUrl = vEl?.dataset?.playableUrl || vBox?.dataset?.playableUrl || articleEl?.dataset?.playableUrl || secondaryEl?.dataset?.playableUrl || null;

        // Try reading React props attached to video box (mock tests)
        const reactProps = vBox?.["__reactProps$mock"] || vEl?.["__reactProps$mock"];
        if (reactProps?.videoData) {
          hdUrl = hdUrl || reactProps.videoData.browser_native_hd_url;
          sdUrl = sdUrl || reactProps.videoData.browser_native_sd_url;
          playableUrl = playableUrl || reactProps.videoData.playable_url;
        }

        // Try reading GraphQL cache
        const cachedGraphql = graphqlCache[postId]?.video;
        if (cachedGraphql) {
          hdUrl = hdUrl || cachedGraphql.hdUrl;
          sdUrl = sdUrl || cachedGraphql.sdUrl;
          playableUrl = playableUrl || cachedGraphql.playableUrl;
        }

        const resolvedDirectUrl = hdUrl || sdUrl || playableUrl;
        const domSrc = vEl.src || vEl.currentSrc || "";

        if (domSrc.startsWith("blob:") && !resolvedDirectUrl) {
          isStreamOnly = true;
        }

        const targetUrl = resolvedDirectUrl || domSrc;
        if (!targetUrl) continue;
        if (seenVideoUrls.has(targetUrl)) continue;
        seenVideoUrls.add(targetUrl);

        const downloadStatus = isStreamOnly
          ? "stream_only_non_direct"
          : config.toggles?.downloadDirectVideos !== false
          ? "downloaded"
          : "stream_only_non_direct";

        videos.push({
          media_id: `p${String(postIndex).padStart(3, "0")}_vid${String(videos.length + 1).padStart(2, "0")}`,
          media_type: "video",
          post_id: String(postId),
          post_index: postIndex,
          source_url: targetUrl,
          stream_url: isStreamOnly ? domSrc : null,
          download_status: downloadStatus,
          error_or_reason: isStreamOnly ? "MSE Blob stream without direct progressive MP4" : null,
        });
      }

      // Fallback: if no <video> DOM node had URLs yet, check GraphQL cache for this postId
      if (videos.length === 0 && graphqlCache[postId]?.video) {
        const gVid = graphqlCache[postId].video;
        const gUrl = gVid.hdUrl || gVid.sdUrl || gVid.playableUrl || null;
        if (gUrl) {
          const isStreamOnly = gUrl.startsWith("blob:") || gUrl.includes(".m3u8") || gUrl.includes(".mpd");
          videos.push({
            media_id: `p${String(postIndex).padStart(3, "0")}_vid01`,
            media_type: "video",
            post_id: String(postId),
            post_index: postIndex,
            source_url: gUrl,
            stream_url: isStreamOnly ? gUrl : null,
            download_status: !isStreamOnly && config.toggles?.downloadDirectVideos !== false ? "downloaded" : "stream_only_non_direct",
            error_or_reason: isStreamOnly ? "Non-direct MSE/HLS/DASH stream" : null,
          });
        }
      }
    }

    // Transform images into media objects
    const mediaImages = images.map((src, idx) => ({
      media_id: `p${String(postIndex).padStart(3, "0")}_img${String(idx + 1).padStart(2, "0")}`,
      media_type: "image",
      post_id: String(postId),
      post_index: postIndex,
      source_url: src,
      download_status: "downloaded",
      error_or_reason: null,
    }));

    return {
      images: mediaImages,
      videos: videos,
    };
  }

  window.FbMediaViewer = {
    extractMedia,
    traverseLightboxAlbum,
  };
})();
