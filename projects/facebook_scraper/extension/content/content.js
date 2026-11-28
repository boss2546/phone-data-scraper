/**
 * Facebook Scraper Studio - Master Content Script (ISOLATED World)
 * Sequential One-by-One Post Engine:
 * Focus 1 Post -> Open Post/Comments -> Wait & Expand -> Extract Post & Comments -> Extract Media -> Close Post -> Pause -> Next Post
 */
(() => {
  if (window.__FB_SCRAPER_CONTENT_INSTALLED__) return;
  window.__FB_SCRAPER_CONTENT_INSTALLED__ = true;

  let isRunning = false;
  let isPaused = false;
  let shouldAbort = false;
  let currentConfig = null;

  const graphqlCache = {};
  const processedPostIds = new Set();
  let extractedCount = 0;
  let consecutiveOlderCount = 0;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    return Boolean(el && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0));
  }

  function isMessengerOrChatDialog(dlg) {
    if (!dlg) return false;
    if (dlg.querySelector('[aria-label*="Messenger" i], [aria-label*="แชท" i], [aria-label*="PIN" i], [data-pagelet*="ChatTab" i], [aria-label*="ข้อความใหม่" i], input[type="password"]')) {
      return true;
    }
    const txt = dlg.textContent || "";
    if ((txt.includes("ลืม PIN") || txt.includes("รหัส PIN") || txt.includes("ข้อความใหม่")) && !dlg.querySelector('.comment-item, .comment-node, [role="article"]')) {
      return true;
    }
    return false;
  }

  function findNewlyOpenedDialog(dialogsBefore) {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(
      (dlg) => !dialogsBefore.has(dlg) && isVisible(dlg) && !isMessengerOrChatDialog(dlg)
    );
    if (dialogs.length === 0) return null;

    // Pick largest real modal (>= 300x180) and ignore tiny hovercards/tooltips/popovers
    let bestLarge = null;
    let bestLargeArea = 0;
    for (const dlg of dialogs) {
      const rect = dlg.getBoundingClientRect();
      if (rect.width >= 300 && rect.height >= 180) {
        const area = rect.width * rect.height;
        if (area >= bestLargeArea) {
          bestLarge = dlg;
          bestLargeArea = area;
        }
      }
    }
    return bestLarge || dialogs[dialogs.length - 1];
  }

  // 1. Listen for GraphQL messages from MAIN world hook
  window.addEventListener("message", (event) => {
    if (event.data?.source !== "fb-scraper-main-hook") return;
    const { type, payload } = event.data;

    if (type === "GRAPHQL_VIDEO_METADATA") {
      const pid = String(payload.postId);
      if (!graphqlCache[pid]) graphqlCache[pid] = {};
      graphqlCache[pid].video = payload.video;
      if (payload.creationTimeUnix) {
        graphqlCache[pid].creationTimeUnix = payload.creationTimeUnix;
      }
    } else if (type === "GRAPHQL_POST_TIMING") {
      const pid = String(payload.postId);
      if (!graphqlCache[pid]) graphqlCache[pid] = {};
      graphqlCache[pid].creationTimeUnix = payload.creationTimeUnix;
    }
  });

  // 2. Listen for commands from Service Worker / Side Panel
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "PING") {
      sendResponse({ pong: true, ok: true });
      return true;
    }

    if (message.type === "CMD_START") {
      currentConfig = message.config || {};
      shouldAbort = false;
      isPaused = false;
      if (!isRunning) {
        runScrapeLoop(currentConfig);
      }
      sendResponse({ ok: true, status: "started" });
      return true;
    }

    if (message.type === "CMD_PAUSE") {
      isPaused = true;
      sendResponse({ ok: true, status: "paused" });
      return true;
    }

    if (message.type === "CMD_RESUME") {
      isPaused = false;
      sendResponse({ ok: true, status: "resumed" });
      return true;
    }

    if (message.type === "CMD_STOP") {
      shouldAbort = true;
      isRunning = false;
      sendResponse({ ok: true, status: "stopped" });
      return true;
    }
  });

  async function waitForSpinner(container = document) {
    let loops = 0;
    while (loops < 14) {
      const spinner = container.querySelector('[role="progressbar"], .progressbar-box');
      if (!spinner || !isVisible(spinner)) break;
      loops += 1;
      await sleep(200);
    }
  }

  function isEndOfFeed(idleScrollCount = 0) {
    const endBanner = document.querySelector(
      '[data-testid="end-of-feed"], .end-banner, [role="feed"] + div'
    );
    if (endBanner) {
      const txt = endBanner.textContent.trim();
      if (
        txt.includes("End of results") ||
        txt.includes("ไม่มีโพสต์เพิ่มเติม") ||
        txt.includes("สิ้นสุดผลลัพธ์") ||
        txt.includes("No more posts")
      ) {
        return true;
      }
    }
    const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
    if (nearBottom && idleScrollCount >= 5) {
      return true;
    }
    return false;
  }

  async function waitForCommentsReady(container, speed) {
    if (!container) return;
    const maxLoops = speed === "fast" ? 3 : 20;
    for (let i = 0; i < maxLoops; i++) {
      const hasAnyComment = Boolean(
        container.querySelector('.comment-item, .comment-node, a[href*="comment_id="]') ||
        container.querySelector('div[role="article"][aria-label*="ความคิดเห็น" i], div[role="article"][aria-label*="Comment" i]')
      );
      const spinner = container.querySelector('[role="progressbar"], .progressbar-box');
      if (hasAnyComment && (!spinner || !isVisible(spinner))) {
        await sleep(speed === "fast" ? 30 : 250);
        return;
      }
      await sleep(120);
    }
  }

  async function tryOpenPostComments(articleEl, speed, dialogsBefore) {
    // If fixture already renders structured .comment-item / .comment-node inline, keep inline
    if (articleEl.querySelectorAll(".comment-item, .comment-node").length > 0) {
      return null;
    }

    // Only click pure in-page UI buttons/controls — NEVER click <a> links that could navigate away from Facebook!
    const candidates = Array.from(articleEl.querySelectorAll('[role="button"], button, span:not(a span)')).filter((el) => {
      if (!isVisible(el)) return false;
      if (window.FbDomSelectors?.isSafeInPageClickTarget && !window.FbDomSelectors.isSafeInPageClickTarget(el)) {
        return false;
      }
      const txt = el.textContent?.trim() || "";
      const aria = el.getAttribute("aria-label")?.trim() || "";
      if (!txt && !aria) return false;

      // STRICT EXCLUSION: likes, reactions, shares, avatar stickers, emoji unless comment/answer count is present
      if (
        /ถูกใจ|like|แชร์|share|ความรู้สึก|สติกเกอร์|emoji|gif|อวาตาร์/i.test(aria) &&
        !/ความคิดเห็น\s*\d+|\d+\s*ความคิดเห็น|คำตอบ\s*\d+|\d+\s*คำตอบ/i.test(aria)
      ) {
        return false;
      }
      if (/^(?:แสดงความคิดเห็น|เขียนความคิดเห็น|write a comment|leave a comment|ถูกใจ|like|แชร์|share|ส่งข้อความ|send message)$/i.test(txt)) {
        return false;
      }

      const combined = `${txt} ${aria}`;
      return (
        combined.includes("ดูความคิดเห็นเพิ่มเติม") ||
        combined.includes("ดูความคิดเห็นทั้งหมด") ||
        combined.includes("ดูความคิดเห็นก่อนหน้า") ||
        combined.includes("ดูคำตอบเพิ่มเติม") ||
        combined.includes("ดูคำตอบก่อนหน้า") ||
        combined.includes("ดูคำตอบอีก") ||
        combined.includes("ดูคำตอบ") ||
        combined.includes("คำตอบเพิ่มเติม") ||
        combined.includes("View more comments") ||
        combined.includes("View all comments") ||
        combined.includes("View more answers") ||
        combined.includes("View all answers") ||
        /ดูอีก\s*\d+\s*(?:ความคิดเห็น|คำตอบ)/i.test(combined) ||
        /\d+\s*(?:ความคิดเห็น|comments?|คำตอบ|answers?)/i.test(combined) ||
        /(?:ความคิดเห็น|คำตอบ)\s*\d+/i.test(combined) ||
        /ดูความคิดเห็น|ดูคำตอบ/i.test(combined) ||
        /view\s+\d+\s+(?:comments?|answers?)/i.test(combined)
      );
    });

    const trigger =
      candidates.find((c) => /ดูความคิดเห็นเพิ่มเติม|ดูความคิดเห็นทั้งหมด|ดูคำตอบเพิ่มเติม|View more comments|View all comments/i.test((c.textContent || "") + " " + (c.getAttribute("aria-label") || ""))) ||
      candidates.find((c) => /\d+\s*(?:ความคิดเห็น|comments?|คำตอบ)|(?:ความคิดเห็น|คำตอบ)\s*\d+/i.test((c.textContent || "") + " " + (c.getAttribute("aria-label") || "")));

    // STRICT: Never fall back to candidates[0]! If no comment trigger exists, do not click any random button!
    if (!trigger) return null;

    try {
      const clickTarget = trigger.closest('[role="button"], button') || trigger;
      const anchor = clickTarget.closest("a[href]");
      if (anchor) {
        const rawHref = (anchor.getAttribute("href") || "").trim();
        if (rawHref && rawHref !== "#" && !rawHref.startsWith("javascript:")) {
          // It's a real navigation link! DO NOT CLICK!
          return null;
        }
      }
      clickTarget.click();
    } catch (e) {}

    // Wait calmly for Facebook post modal dialog or inline GraphQL comments to appear
    const waitLoops = speed === "fast" ? 5 : 22;
    for (let i = 0; i < waitLoops; i++) {
      await sleep(100);
      const modal = findNewlyOpenedDialog(dialogsBefore);
      if (modal) {
        await sleep(speed === "fast" ? 100 : 450);
        await waitForSpinner(modal);
        await waitForCommentsReady(modal, speed);
        return modal;
      }
    }

    await waitForSpinner(articleEl);
    await waitForCommentsReady(articleEl, speed);
    return findNewlyOpenedDialog(dialogsBefore);
  }

  async function closeAllNewDialogs(dialogsBefore, speed) {
    const closeWait = speed === "fast" ? 120 : 450;
    const clickedCloseBtns = new WeakSet();

    const openNewDialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(
      (dlg) => !dialogsBefore.has(dlg) && isVisible(dlg) && !isMessengerOrChatDialog(dlg)
    );
    if (openNewDialogs.length === 0) return;

    // Check if Facebook pushed the URL to a permalink modal
    const isPermalinkNow = /\/(?:permalink|posts|photo|videos|watch)\//i.test(window.location.pathname);

    for (const targetDlg of openNewDialogs) {
      let clickedClose = false;
      const closeBtn = targetDlg.querySelector(
        '[aria-label="Close"], [aria-label="ปิด"], [role="button"][aria-label*="close" i], [role="button"][aria-label*="ปิด" i]'
      );

      // Only click close button at most ONCE per dialog
      if (
        closeBtn &&
        !clickedCloseBtns.has(closeBtn) &&
        (!window.FbDomSelectors?.isSafeInPageClickTarget || window.FbDomSelectors.isSafeInPageClickTarget(closeBtn))
      ) {
        clickedCloseBtns.add(closeBtn);
        try {
          closeBtn.click();
          clickedClose = true;
        } catch (e) {}
      }

      await sleep(closeWait);

      // If dialog is still visible
      if (isVisible(targetDlg)) {
        const stillPermalink = /\/(?:permalink|posts|photo|videos|watch)\//i.test(window.location.pathname);
        if (!clickedClose && stillPermalink) {
          // Send Escape ONCE only if permalink is still active and close button was not clicked
          try {
            targetDlg.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })
            );
            targetDlg.dispatchEvent(
              new KeyboardEvent("keyup", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })
            );
            await sleep(closeWait);
          } catch (e) {}
        }

        // If STILL visible in DOM, physically dismiss via CSS without calling history.back() again!
        // This is critical: it prevents history.back() from popping past the group/feed page!
        if (isVisible(targetDlg)) {
          try {
            targetDlg.style.display = "none";
            targetDlg.setAttribute("aria-hidden", "true");
          } catch (e) {}
        }
      }
    }

    // Ensure body scroll is never locked by lingering Facebook modal backdrops
    try {
      if (document.body && document.body.style.overflow === "hidden") {
        document.body.style.overflow = "";
      }
    } catch (e) {}
  }

  async function focusPostSmoothly(articleEl, speed) {
    if (!articleEl) return;
    try {
      const rect = articleEl.getBoundingClientRect();
      // Align post top cleanly near top of viewport (~90px below Facebook navbar) without bouncing backwards past bottom threshold
      if (rect.top > window.innerHeight * 0.65 || (speed !== "fast" && rect.top < 60)) {
        const delta = rect.top - 90;
        if (Math.abs(delta) > 25) {
          window.scrollBy({ top: delta, behavior: speed === "fast" ? "auto" : "smooth" });
        }
      }
    } catch (e) {}
  }

  async function runScrapeLoop(config) {
    isRunning = true;
    shouldAbort = false;
    isPaused = false;
    extractedCount = 0;
    consecutiveOlderCount = 0;
    processedPostIds.clear();

    const stopMode = config.stopMode || "count";
    const targetCount = config.targetCount || 10;
    const speed = config.options?.scrollSpeed || "safe";
    const initialIsPermalink =
      /\/(?:permalink|posts|photo|videos|watch)\//i.test(window.location.pathname) ||
      /[?&](?:story_fbid|fbid)=/i.test(window.location.search);

    const initialPathname = window.location.pathname;
    const initialScopeSegment = initialPathname.split("/")[2] || initialPathname;

    const onPopState = () => {
      if (isRunning && initialPathname.includes("/groups/") && !window.location.pathname.includes(initialScopeSegment)) {
        shouldAbort = true;
        try {
          chrome.runtime.sendMessage({
            type: "SCRAPE_PROGRESS",
            logEntry: `⚠️ ตรวจพบเบราว์เซอร์เปลี่ยนเส้นทางออกนอกกลุ่ม ระบบหยุดการทำงานและเก็บข้อมูลปลอดภัย`,
          });
        } catch (e) {}
      }
    };
    window.addEventListener("popstate", onPopState);

    const pacing = {
      focusDelay: speed === "safe" ? 700 : speed === "slow" ? 500 : speed === "normal" ? 300 : 40,
      postDelay: speed === "safe" ? 2200 : speed === "slow" ? 1500 : speed === "normal" ? 800 : 120,
      scrollDelay: speed === "safe" ? 1100 : speed === "slow" ? 800 : speed === "normal" ? 500 : 200,
    };

    const startDate = config.dateRange?.startIso ? new Date(config.dateRange.startIso) : null;
    const endDate = config.dateRange?.endIso ? new Date(config.dateRange.endIso) : null;

    try {
      const pageCtx = window.FbDomSelectors.detectPageContext();
      await chrome.runtime.sendMessage({
        type: "CONTENT_READY",
        contextType: pageCtx.context_type,
        url: pageCtx.source_url,
        sourceTitle: pageCtx.source_title,
      });
    } catch (e) {}

    await chrome.runtime.sendMessage({
      type: "SCRAPE_PROGRESS",
      logEntry: `🚀 เริ่มโฟลว์ดึงข้อมูลทีละโพสต์ (โหมด: ${stopMode}, ความเร็ว: ${speed})`,
    });

    let idleScrollCount = 0;
    let loginRequired = false;
    let loopError = null;
    const processedElements = new WeakSet();

    try {
    while (isRunning && !shouldAbort) {
      while (isPaused && !shouldAbort) {
        await sleep(200);
      }
      if (shouldAbort) break;

      if (
        window.location.pathname.startsWith("/login") ||
        window.location.pathname.startsWith("/checkpoint") ||
        window.location.pathname.startsWith("/two_step_verification")
      ) {
        loginRequired = true;
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `🔒 Facebook ต้องการยืนยันตัวตน/เข้าสู่ระบบก่อนดึงข้อมูล (${window.location.pathname})`,
        });
        break;
      }

      const bodyTextSnapshot = document.body?.innerText || "";
      if (
        (bodyTextSnapshot.includes("เนื้อหานี้ไม่พร้อมใช้งานในขณะนี้") || bodyTextSnapshot.includes("This content isn't available right now")) &&
        window.FbDomSelectors.findPostElements().length === 0
      ) {
        loginRequired = true;
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `🛑 Facebook แสดงหน้า "เนื้อหานี้ไม่พร้อมใช้งานในขณะนี้" หยุดการทำงานอย่างปลอดภัย`,
        });
        break;
      }

      await waitForSpinner();

      const articles = window.FbDomSelectors.findPostElements();
      if (articles.length === 0 && document.querySelector('form[action*="/login"]')) {
        loginRequired = true;
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `🔒 พบหน้าจอเข้าสู่ระบบของ Facebook กรุณาล็อกอินก่อนเริ่มดึงข้อมูล`,
        });
        break;
      }

      // Locate ONLY the next single unprocessed post in DOM order
      let targetArticle = null;
      let targetPid = null;

      for (const article of articles) {
        if (processedElements.has(article)) continue;

        let pid = window.FbDomSelectors.extractPostIdFromElement?.(article);
        if (!pid) {
          pid = article.closest("[data-post-id]")?.dataset.postId;
          if (!pid) {
            const lk = article.querySelector(
              ".timestamp-link, a[href*='/posts/'], a[href*='/permalink/'], a[href*='story_fbid='], a[href*='fbid=']"
            );
            const m = lk?.href?.match(/\/(?:posts|permalink)\/([^\/?#]+)/);
            pid = m ? m[1] : null;
          }
        }

        if (pid && processedPostIds.has(String(pid).trim())) {
          processedElements.add(article);
          continue;
        }

        targetArticle = article;
        targetPid = pid;
        break;
      }

      // If no unprocessed post in current DOM view, smoothly scroll down to load more posts
      if (!targetArticle) {
        idleScrollCount += 1;
        if (stopMode === "end" && isEndOfFeed(idleScrollCount)) {
          await chrome.runtime.sendMessage({
            type: "SCRAPE_PROGRESS",
            logEntry: `🏁 ถึงจุดสิ้นสุดของฟีด (End of feed) ดึงได้ทั้งหมด ${extractedCount} โพสต์`,
          });
          break;
        }

        const maxIdle = 15;
        if (idleScrollCount >= maxIdle) {
          break;
        }

        const scrollDelta =
          speed === "safe" || speed === "slow"
            ? Math.min(360, Math.floor(window.innerHeight * 0.45))
            : Math.floor(window.innerHeight * 0.75);
        window.scrollBy({ top: scrollDelta, behavior: speed === "fast" ? "auto" : "smooth" });
        await sleep(pacing.scrollDelay);
        continue;
      }

      // Process this ONE post sequentially with Watchdog timeout protection
      idleScrollCount = 0;
      processedElements.add(targetArticle);
      const currentPostIndex = extractedCount + 1;
      const dialogsBefore = new Set(document.querySelectorAll('div[role="dialog"]'));

      const POST_WATCHDOG_MS = speed === "safe" || speed === "slow" ? 42000 : 25000;
      let watchdogTimer = null;

      try {
        await Promise.race([
          (async () => {
            // 1. Focus smoothly on this single post
            await focusPostSmoothly(targetArticle, speed);
            await sleep(pacing.focusDelay);

            await chrome.runtime.sendMessage({
              type: "SCRAPE_PROGRESS",
              logEntry: `🎯 [โพสต์ที่ #${currentPostIndex}] กำลังเปิดอ่านเนื้อหาและคอมเมนต์...`,
            });

            // 2. Expand "See more" text on post body
            await window.FbCommentExpander.expandSeeMore(targetArticle);

            // 3. Open post comments / modal if needed
            let openedModal = null;
            const isAlreadyInDialog = Boolean(targetArticle.closest('div[role="dialog"]'));
            if (config.toggles?.comments !== false && !isAlreadyInDialog) {
              openedModal = await tryOpenPostComments(targetArticle, speed, dialogsBefore);
            }

            let activeContainer = openedModal || targetArticle.closest('div[role="dialog"]') || targetArticle;
            if (openedModal) {
              await window.FbCommentExpander.expandSeeMore(openedModal);
            }

            // 4. Expand comments (All comments, modal scroll, pagination, replies)
            if (config.toggles?.comments !== false) {
              const updatedContainer = await window.FbCommentExpander.expandAllCommentsAndReplies(
                activeContainer,
                config,
                dialogsBefore
              );
              if (updatedContainer && updatedContainer !== activeContainer) {
                activeContainer = updatedContainer;
                openedModal = updatedContainer.matches?.('div[role="dialog"]') ? updatedContainer : openedModal;
              }
            }

            // Detect any dialog that opened during comment expansion
            if (!openedModal) {
              const midModal = findNewlyOpenedDialog(dialogsBefore);
              if (midModal) {
                openedModal = midModal;
                activeContainer = midModal;
                await window.FbCommentExpander.expandSeeMore(openedModal);
              }
            }

            // 5. Extract Core Post Record
            const postData = window.FbDomSelectors.extractPostRecord(
              targetArticle,
              currentPostIndex,
              config,
              targetPid ? graphqlCache[targetPid] : {},
              openedModal
            );
            const resolvedPid = postData.post_id;
            processedPostIds.add(resolvedPid);

            // 6. Date Range Filtering
            if (stopMode === "date_range" && postData.timestamp_iso) {
              const postDate = new Date(postData.timestamp_iso);
              if (startDate && postDate < startDate) {
                if (!postData.is_pinned) {
                  consecutiveOlderCount += 1;
                  if (consecutiveOlderCount >= 2) {
                    await chrome.runtime.sendMessage({
                      type: "SCRAPE_PROGRESS",
                      logEntry: `⏹️ พบโพสต์เกินช่วงเวลาต่อเนื่อง 2 โพสต์ หยุดการดึงตามเงื่อนไข`,
                    });
                    shouldAbort = true;
                  }
                }
                await closeAllNewDialogs(dialogsBefore, speed);
                return;
              } else {
                consecutiveOlderCount = 0;
              }

              if (endDate && postDate > endDate) {
                await closeAllNewDialogs(dialogsBefore, speed);
                return;
              }
            }

            // 7. Extract Comments FIRST while opened post modal is still open & intact
            let comments = [];
            if (config.toggles?.comments !== false) {
              comments = window.FbCommentExpander.extractComments(
                activeContainer,
                currentPostIndex,
                resolvedPid,
                config
              );
              if (comments.length === 0 && openedModal && activeContainer !== targetArticle) {
                comments = window.FbCommentExpander.extractComments(
                  targetArticle,
                  currentPostIndex,
                  resolvedPid,
                  config
                );
              }

              for (const cmt of comments) {
                if (cmt.media?.images?.length) {
                  for (let mIdx = 0; mIdx < cmt.media.images.length; mIdx++) {
                    try {
                      const fetchRes = await chrome.runtime.sendMessage({
                        type: "FETCH_MEDIA_ITEM",
                        mediaItem: cmt.media.images[mIdx],
                      });
                      if (fetchRes?.ok && fetchRes.mediaItem) {
                        cmt.media.images[mIdx] = fetchRes.mediaItem;
                      }
                    } catch (e) {}
                  }
                }
              }
            }

            // 8. Extract Media (images, lightbox +N, videos) across both opened container and article card
            const secondaryMediaEl = activeContainer !== targetArticle ? targetArticle : openedModal;
            const media = await window.FbMediaViewer.extractMedia(
              activeContainer,
              currentPostIndex,
              resolvedPid,
              config,
              graphqlCache,
              secondaryMediaEl
            );

            const stagedImages = [];
            for (const img of media.images) {
              try {
                const fetchRes = await chrome.runtime.sendMessage({
                  type: "FETCH_MEDIA_ITEM",
                  mediaItem: img,
                });
                if (fetchRes?.ok && fetchRes.mediaItem) {
                  stagedImages.push(fetchRes.mediaItem);
                } else {
                  stagedImages.push(img);
                }
              } catch (e) {
                stagedImages.push(img);
              }
            }

            const stagedVideos = [];
            for (const vid of media.videos) {
              if (vid.download_status === "downloaded") {
                try {
                  const fetchRes = await chrome.runtime.sendMessage({
                    type: "FETCH_MEDIA_ITEM",
                    mediaItem: vid,
                  });
                  if (fetchRes?.ok && fetchRes.mediaItem) {
                    stagedVideos.push(fetchRes.mediaItem);
                  } else {
                    stagedVideos.push(vid);
                  }
                } catch (e) {
                  stagedVideos.push(vid);
                }
              } else {
                stagedVideos.push(vid);
              }
            }

            // 9. Close ALL modals/dialogs opened during this post before moving to next post
            await closeAllNewDialogs(dialogsBefore, speed);

            // 10. Assemble & Save Full Post Record
            const postRecord = {
              ...postData,
              media: {
                images: stagedImages,
                videos: stagedVideos,
              },
              comments: comments,
            };

            extractedCount += 1;
            await chrome.runtime.sendMessage({
              type: "POST_EXTRACTED",
              postRecord,
            });

            await chrome.runtime.sendMessage({
              type: "SCRAPE_PROGRESS",
              logEntry: `✅ เก็บโพสต์ #${extractedCount} เสร็จแล้ว (${postRecord.author}) | คอมเมนต์: ${comments.length} | รูป: ${stagedImages.length} -> ปิดและไปโพสต์ถัดไป`,
            });
          })(),
          new Promise((_, reject) => {
            watchdogTimer = setTimeout(() => {
              reject(new Error("POST_WATCHDOG_TIMEOUT"));
            }, POST_WATCHDOG_MS);
          }),
        ]);
      } catch (postErr) {
        if (postErr?.message === "POST_WATCHDOG_TIMEOUT") {
          await chrome.runtime.sendMessage({
            type: "SCRAPE_PROGRESS",
            logEntry: `⚠️ [โพสต์ที่ #${currentPostIndex}] ใช้เวลาเกิน ${POST_WATCHDOG_MS / 1000}s ระบบตัดข้ามไปโพสต์ถัดไปเพื่อความต่อเนื่อง`,
          });
        } else {
          throw postErr;
        }
      } finally {
        if (watchdogTimer) clearTimeout(watchdogTimer);
        await closeAllNewDialogs(dialogsBefore, speed);
      }

      // 11. Check Target Count Stop or Permalink Stop
      if (initialIsPermalink) {
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `🎉 ดึงข้อมูลโพสต์เฉพาะลิงก์ (Permalink) เรียบร้อยสมบูรณ์แล้ว`,
        });
        shouldAbort = true;
        break;
      }

      if (stopMode === "count" && extractedCount >= targetCount) {
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `🎉 ดึงข้อมูลครบตามเป้าหมาย ${targetCount} โพสต์ เรียบร้อยแล้ว`,
        });
        shouldAbort = true;
        break;
      }

      // 12. Pacing pause with gentle human jitter ("ช้าๆ ทีละโพสต์") before locating next post
      const jitterMs = speed === "fast" ? 0 : Math.floor(Math.random() * 700);
      await sleep(pacing.postDelay + jitterMs);
    }
    } catch (err) {
      loopError = err?.message || String(err);
      try {
        await chrome.runtime.sendMessage({
          type: "SCRAPE_PROGRESS",
          logEntry: `❌ เกิดข้อผิดพลาดระหว่างดึงข้อมูล: ${loopError}`,
        });
      } catch {}
    }

    isRunning = false;
    window.removeEventListener("popstate", onPopState);
    const finishReason = loopError
      ? "error"
      : loginRequired
      ? "login_required"
      : stopMode === "count" && extractedCount >= targetCount
      ? "target_count_reached"
      : "completed";
    await chrome.runtime.sendMessage({
      type: "SCRAPE_FINISHED",
      reason: finishReason,
      ...(loopError ? { error: loopError } : {}),
    });
  }
})();
