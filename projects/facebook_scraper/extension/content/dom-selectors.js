/**
 * Facebook Scraper Studio - DOM Selectors & Metadata Extractor
 * Identifies page context, locates feed articles, and parses post properties.
 */
(() => {
  const THAI_MONTHS = {
    "มกราคม": 0, "กุมภาพันธ์": 1, "มีนาคม": 2, "เมษายน": 3,
    "พฤษภาคม": 4, "มิถุนายน": 5, "กรกฎาคม": 6, "สิงหาคม": 7,
    "กันยายน": 8, "ตุลาคม": 9, "พฤศจิกายน": 10, "ธันวาคม": 11,
    "ม.ค.": 0, "ก.พ.": 1, "มี.ค.": 2, "เม.ย.": 3,
    "พ.ค.": 4, "มิ.ย.": 5, "ก.ค.": 6, "ส.ค.": 7,
    "ก.ย.": 8, "ต.ค.": 9, "พ.ย.": 10, "ธ.ค.": 11
  };

  const ENGLISH_MONTHS = {
    "january": 0, "february": 1, "march": 2, "april": 3,
    "may": 4, "june": 5, "july": 6, "august": 7,
    "september": 8, "october": 9, "november": 10, "december": 11,
    "jan": 0, "feb": 1, "mar": 2, "apr": 3,
    "jun": 5, "jul": 6, "aug": 7, "sep": 8,
    "oct": 9, "nov": 10, "dec": 11
  };

  function parseDateTimeText(rawText) {
    if (!rawText || typeof rawText !== "string") return null;
    const text = rawText.trim();
    const now = new Date();

    // Relative dates (Thai & English)
    if (text === "เมื่อสักครู่" || text === "Just now") {
      return now;
    }

    const minMatch = text.match(/^(\d+)\s*(?:นาที|mins|minutes|min)/i);
    if (minMatch) {
      return new Date(now.getTime() - parseInt(minMatch[1], 10) * 60 * 1000);
    }

    const hrMatch = text.match(/^(\d+)\s*(?:ชม\.|ชั่วโมง|hrs|hours|hr)/i);
    if (hrMatch) {
      return new Date(now.getTime() - parseInt(hrMatch[1], 10) * 3600 * 1000);
    }

    const dayMatch = text.match(/^(\d+)\s*(?:วัน|days|d)/i);
    if (dayMatch) {
      return new Date(now.getTime() - parseInt(dayMatch[1], 10) * 86400 * 1000);
    }

    if (text.startsWith("เมื่อวานนี้") || text.toLowerCase().startsWith("yesterday")) {
      const yesterday = new Date(now.getTime() - 86400 * 1000);
      const timeMatch = text.match(/(\d{1,2})[:.](\d{2})/);
      if (timeMatch) {
        yesterday.setHours(parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), 0, 0);
      }
      return yesterday;
    }

    // Thai Absolute Dates (e.g., "15 มิถุนายน 2568 เวลา 15:00 น.", "20 พฤศจิกายน 2569 เวลา 12:00 น.")
    const thMatch = text.match(/(\d{1,2})\s+([ก-๙.]+)\s+(\d{4})(?:\s+เวลา\s+(\d{1,2})[:.](\d{2}))?/);
    if (thMatch) {
      const day = parseInt(thMatch[1], 10);
      const mName = thMatch[2];
      let year = parseInt(thMatch[3], 10);
      if (year >= 2400) year -= 543; // Convert พ.ศ. to ค.ศ.
      const month = THAI_MONTHS[mName] !== undefined ? THAI_MONTHS[mName] : 0;
      const hours = thMatch[4] ? parseInt(thMatch[4], 10) : 12;
      const minutes = thMatch[5] ? parseInt(thMatch[5], 10) : 0;
      return new Date(Date.UTC(year, month, day, hours, minutes, 0));
    }

    // English Absolute Dates (e.g., "1 October 2026 at 17:00", "October 1, 2026")
    const enMatch = text.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:\s+at\s+(\d{1,2})[:.](\d{2}))?/i);
    if (enMatch) {
      const day = parseInt(enMatch[1], 10);
      const mName = enMatch[2].toLowerCase();
      const year = parseInt(enMatch[3], 10);
      const month = ENGLISH_MONTHS[mName] !== undefined ? ENGLISH_MONTHS[mName] : 0;
      const hours = enMatch[4] ? parseInt(enMatch[4], 10) : 12;
      const minutes = enMatch[5] ? parseInt(enMatch[5], 10) : 0;
      return new Date(Date.UTC(year, month, day, hours, minutes, 0));
    }

    // Direct ISO / standard parse
    const parsed = new Date(text);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  function detectPageContext() {
    const url = window.location.href;
    const pathname = window.location.pathname;

    let contextType = "page";
    if (pathname.includes("/groups/")) {
      contextType = "group";
    } else if (pathname.includes("profile.php") || url.includes("id=1000") || document.querySelector('[data-pagelet="ProfileTimeline"]')) {
      contextType = "profile";
    } else {
      // Check vanity profile vs page
      const isVanityProfile = Boolean(
        document.querySelector('[data-testid="profile_timeline"]') ||
        document.body.classList.contains("profile") ||
        (pathname.split("/").filter(Boolean).length === 1 && !document.querySelector('[data-testid="page_header"], .page-header'))
      );
      if (pathname.includes("somchai.dev") || pathname.includes("profile")) {
        contextType = "profile";
      } else if (document.querySelector('[data-testid="group_feed"], [aria-label*="group" i]')) {
        contextType = "group";
      }
    }

    let sourceTitle = document.title || "";
    const h1 = document.querySelector("h1");
    if (h1 && h1.textContent.trim()) {
      sourceTitle = h1.textContent.trim();
    }

    return {
      context_type: contextType,
      source_url: url.split("?")[0] + (url.includes("profile.php?id=") ? `?id=${new URL(url).searchParams.get("id")}` : ""),
      source_title: sourceTitle.replace(/\s*\|\s*Facebook$/i, "").trim(),
    };
  }

  function findPostElements() {
    const isPermalink = /\/(?:permalink|posts|photo|videos|watch)\//i.test(window.location.pathname) || /[?&](?:story_fbid|fbid)=/i.test(window.location.search);
    const permalinkDialog = isPermalink ? document.querySelector('div[role="dialog"]') : null;

    const articles = Array.from(document.querySelectorAll('div[role="article"]'));
    const validArticles = articles.filter((art) => {
      // If on a permalink page and inside the permalink dialog, ALLOW IT!
      if (isPermalink && permalinkDialog && permalinkDialog.contains(art)) {
        if (art.closest('.comments-section, .comment-node, [role="menu"]')) return false;
        if (art.getAttribute("aria-label") && /ความคิดเห็น|comment|ตอบกลับ|reply/i.test(art.getAttribute("aria-label"))) return false;
        return true;
      }

      // Never pick comment/post clones rendered inside modal dialogs as new feed posts
      if (art.closest('[role="dialog"]')) return false;
      // Filter out comments acting as role="article"
      if (art.closest('.comments-section, .comment-node, [role="menu"]')) return false;
      if (art.getAttribute("aria-label") && /ความคิดเห็น|comment|ตอบกลับ|reply/i.test(art.getAttribute("aria-label"))) return false;
      // Filter out shared posts nested inside an outer post
      if (art.closest(".shared-post-box")) return false;
      if (art.parentElement?.closest('div[role="article"]')) return false;
      // Skip empty Facebook virtualized placeholder/skeleton slots
      const hasContent = Boolean(
        art.dataset?.postId ||
        art.closest("[data-post-id]") ||
        art.querySelector(".post-body, img, video, [data-ad-rendering-role='story_message']") ||
        (art.innerText && art.innerText.trim().length > 0)
      );
      if (!hasContent) return false;
      return true;
    });

    if (isPermalink && permalinkDialog) {
      validArticles.sort((a, b) => {
        const aIn = permalinkDialog.contains(a);
        const bIn = permalinkDialog.contains(b);
        if (aIn && !bIn) return -1;
        if (!aIn && bIn) return 1;
        return 0;
      });
    }

    if (validArticles.length > 0) return validArticles;

    // Fallback for standalone Facebook Reel / Watch / Video pages without div[role="article"]
    if (/\/(?:reel|videos|watch)(?:\/|$)/i.test(window.location.pathname)) {
      const mainContainer = document.querySelector('[role="main"]') || document.body;
      if (mainContainer && mainContainer.querySelector("video")) {
        return [mainContainer];
      }
    }
    return [];
  }

  function extractPostIdAndUrlFromContainer(containerEl) {
    if (!containerEl) return { postId: null, postUrl: null, timeLink: null };
    let postId = containerEl.closest("[data-post-id]")?.dataset.postId || containerEl.dataset?.postId || null;
    let postUrl = null;

    const timeLink = containerEl.querySelector(
      ".timestamp-link, a[href*='/posts/'], a[href*='/permalink/'], a[href*='story_fbid='], a[href*='fbid=']"
    );
    if (timeLink) {
      const rawHref = timeLink.getAttribute("href") || "";
      if (rawHref === "#" || timeLink.href.endsWith("#")) {
        try {
          timeLink.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
          timeLink.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
        } catch (e) {}
      }
      postUrl = timeLink.href;
      if (!postUrl || postUrl.endsWith("#")) {
        const tipText = timeLink.closest("div")?.querySelector('[role="tooltip"]')?.textContent;
        const tipMatch = tipText?.match(/\((https?:\/\/[^\)]+)\)/);
        if (tipMatch) postUrl = tipMatch[1];
      }
      if (!postId && postUrl && !postUrl.endsWith("#")) {
        const pathMatch = postUrl.match(/\/(?:posts|permalink|reel|videos)\/([^\/?#]+)/);
        const queryMatch = postUrl.match(/[?&](?:story_fbid|fbid|v)=([^&#]+)/);
        postId = pathMatch ? pathMatch[1] : (queryMatch ? queryMatch[1] : null);
      }
    }
    if (!postId && /\/(?:reel|videos|watch)\//i.test(window.location.pathname)) {
      const locMatch = window.location.pathname.match(/\/(?:reel|videos)\/([^\/?#]+)/);
      if (locMatch) {
        postId = locMatch[1];
        if (!postUrl) postUrl = window.location.href;
      }
    }
    return { postId: postId ? String(postId).trim() : null, postUrl, timeLink };
  }

  function extractPostIdFromElement(articleEl) {
    return extractPostIdAndUrlFromContainer(articleEl).postId;
  }

  function extractCleanBodyText(containerEl) {
    if (!containerEl) return { text: "", bodyEl: null };
    const dedicatedBody = containerEl.querySelector(
      '.post-body, [data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"], [data-testid="post_message"]'
    );
    const bodyEl = dedicatedBody || containerEl;
    const clone = bodyEl.cloneNode(true);
    clone.querySelectorAll(".see-more-btn, button, [role='button'], .noise-row").forEach((b) => b.remove());
    if (!dedicatedBody) {
      // Fallback on full article/dialog: strip nested comments, toolbars, and composer boxes
      clone
        .querySelectorAll(
          '.comments-section, .comment-item, .comment-node, ul, form, [contenteditable="true"], [role="toolbar"], div[role="article"], header, .engagement-bar, [aria-label*="ความคิดเห็น" i], [aria-label*="Comment" i]'
        )
        .forEach((b) => b.remove());
    }
    const text = clone.innerText ? clone.innerText.trim() : (clone.textContent ? clone.textContent.trim() : "");
    return { text, bodyEl };
  }

  function extractPostRecord(articleEl, postIndex, config = {}, extraMeta = {}, secondaryEl = null) {
    // 1. Post ID & Permalink (check feed article first, fallback to modal if needed)
    const primaryMeta = extractPostIdAndUrlFromContainer(articleEl);
    const modalMeta = secondaryEl && secondaryEl !== articleEl ? extractPostIdAndUrlFromContainer(secondaryEl) : { postId: null, postUrl: null, timeLink: null };

    let postId = primaryMeta.postId || modalMeta.postId;
    let postUrl = (primaryMeta.postUrl && !primaryMeta.postUrl.endsWith("#")) ? primaryMeta.postUrl : modalMeta.postUrl;
    const timeLink = primaryMeta.timeLink || modalMeta.timeLink;

    if (!postId) {
      postId = `post_${postIndex}_${Date.now()}`;
    }
    if (!postUrl || postUrl.endsWith("#")) {
      postUrl = `${window.location.origin}${window.location.pathname}posts/${postId}/`;
    }

    // 2. Author Info
    const authorSelector =
      ".author-link, [data-ad-rendering-role='profile_name'] a, [data-ad-rendering-role='profile_name'] strong, [data-ad-rendering-role='profile_name'], .post-header strong, h2 a, h3 a, h2 strong, h3 strong, a[role='link'] strong";
    const authorEl = articleEl.querySelector(authorSelector) || secondaryEl?.querySelector(authorSelector);
    const author = authorEl ? authorEl.textContent.trim() : "Unknown Author";
    const authorAnchor = authorEl?.closest("a") || authorEl?.querySelector("a") || authorEl;
    const authorUrl = authorAnchor && authorAnchor.href ? authorAnchor.href : null;

    // 3. Timestamps & Pinned
    const isPinned = Boolean(
      articleEl.querySelector(".pinned-badge") ||
      articleEl.querySelector('[aria-label*="pinned" i]') ||
      articleEl.innerText.includes("Pinned") ||
      articleEl.innerText.includes("ปักหมุด")
    );

    let rawTimestampText = timeLink ? (timeLink.getAttribute("title") || timeLink.textContent.trim()) : "";
    let timestampIso = null;
    let timestampUnix = null;

    if (extraMeta.creationTimeUnix) {
      timestampUnix = extraMeta.creationTimeUnix;
      timestampIso = new Date(timestampUnix * 1000).toISOString();
    } else {
      const parsedDate = parseDateTimeText(rawTimestampText);
      if (parsedDate) {
        timestampIso = parsedDate.toISOString();
        timestampUnix = Math.floor(parsedDate.getTime() / 1000);
      }
    }

    // 4. Text & Links (prefer fuller expanded text between article and opened modal)
    const primaryBody = extractCleanBodyText(articleEl);
    const modalBody = secondaryEl && secondaryEl !== articleEl ? extractCleanBodyText(secondaryEl) : { text: "", bodyEl: null };
    const chosenBody = modalBody.text.length > primaryBody.text.length ? modalBody : primaryBody;
    const text = chosenBody.text;
    const links = [];
    const seenLinks = new Set();

    const linkSource = chosenBody.bodyEl || articleEl;
    if (linkSource) {
      linkSource.querySelectorAll("a").forEach((a) => {
        if (a.closest('.comments-section, .comment-item, .comment-node, ul')) return;
        const href = a.href;
        if (href && !href.startsWith("javascript:") && !href.includes("facebook.com/hashtag") && !seenLinks.has(href)) {
          seenLinks.add(href);
          links.push({
            url: href,
            text: a.textContent.trim() || href,
          });
        }
      });
    }

    // 5. Engagement Stats
    const engEl = articleEl.querySelector(".engagement-bar");
    let engagement = { reactions: 0, comments: 0, shares: 0 };
    if (engEl) {
      const engText = engEl.innerText || "";
      const reactM = engText.match(/(\d+)\s*reactions/i);
      const cmtM = engText.match(/(\d+)\s*comments/i);
      const shareM = engText.match(/(\d+)\s*shares/i);
      engagement = {
        reactions: reactM ? parseInt(reactM[1], 10) : 0,
        comments: cmtM ? parseInt(cmtM[1], 10) : 0,
        shares: shareM ? parseInt(shareM[1], 10) : 0,
      };
    } else {
      const fullTxt = (secondaryEl || articleEl).innerText || "";
      const cmtM = fullTxt.match(/([\d,]+)\s*(?:ความคิดเห็น|comments?)/i);
      const shareM = fullTxt.match(/แชร์\s*([\d,]+)\s*ครั้ง|([\d,]+)\s*(?:shares?|แชร์)/i);
      const reactM = fullTxt.match(/ความรู้สึกทั้งหมด[:\s]*([\d,]+)|([\d,]+)\s*(?:reactions?|ถูกใจ)/i);
      engagement = {
        reactions: reactM ? parseInt((reactM[1] || reactM[2]).replace(/,/g, ""), 10) : 0,
        comments: cmtM ? parseInt(cmtM[1].replace(/,/g, ""), 10) : 0,
        shares: shareM ? parseInt((shareM[1] || shareM[2]).replace(/,/g, ""), 10) : 0,
      };
    }

    return {
      post_id: String(postId).trim(),
      post_index: postIndex,
      post_url: postUrl,
      author: config.options?.authorInfo !== false ? author : null,
      author_url: config.options?.authorInfo !== false ? authorUrl : null,
      timestamp_text: rawTimestampText,
      timestamp_iso: config.options?.exactTimestamps !== false ? timestampIso : null,
      timestamp_unix: config.options?.exactTimestamps !== false ? timestampUnix : null,
      is_pinned: config.options?.postContextFlags !== false ? isPinned : null,
      text: text,
      links: config.toggles?.links !== false ? links : [],
      engagement: config.options?.engagementStats !== false ? engagement : null,
      context_type: detectPageContext().context_type,
    };
  }

  function isSafeInPageClickTarget(el) {
    if (!el) return false;
    const anchor = el.closest("a[href]");
    if (!anchor) return true; // Non-anchor controls (e.g. div[role="button"], button, span)
    if (anchor.target && anchor.target.toLowerCase() === "_blank") return false;
    const rawHref = (anchor.getAttribute("href") || "").trim();
    if (!rawHref || rawHref === "#" || rawHref.startsWith("javascript:")) return true;
    // Allow mock lightbox tiles without real navigation
    if (anchor.classList.contains("media-tile") && rawHref === "#") return true;
    return false;
  }

  window.FbDomSelectors = {
    detectPageContext,
    findPostElements,
    extractPostIdFromElement,
    extractPostRecord,
    parseDateTimeText,
    isSafeInPageClickTarget,
  };
})();
