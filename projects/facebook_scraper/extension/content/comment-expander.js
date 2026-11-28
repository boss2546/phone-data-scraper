/**
 * Facebook Scraper Studio - Comment & Text Expander
 * Auto-expands "See more", switches to "All comments", scrolls modal containers,
 * and reliably extracts comments & replies for both mock and live Facebook DOMs.
 */
(() => {
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    return Boolean(el && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0));
  }

  function isSafeClickTarget(el) {
    if (!el || !isVisible(el)) return false;
    if (window.FbDomSelectors?.isSafeInPageClickTarget) {
      return window.FbDomSelectors.isSafeInPageClickTarget(el);
    }
    const anchor = el.closest("a[href]");
    if (!anchor) return true;
    const rawHref = (anchor.getAttribute("href") || "").trim();
    return !rawHref || rawHref === "#" || rawHref.startsWith("javascript:");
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

  function findNewlyOpenedModal(beforeSet) {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(
      (dlg) => !beforeSet.has(dlg) && isVisible(dlg) && !isMessengerOrChatDialog(dlg)
    );
    if (dialogs.length === 0) return null;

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

  async function waitForInnerSpinner(containerEl, maxWaitMs = 2000) {
    if (!containerEl) return;
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      const spinner = containerEl.querySelector('[role="progressbar"], .progressbar-box');
      if (!spinner || !isVisible(spinner)) break;
      await sleep(150);
    }
  }

  function scrollInsideModalContainer(containerEl) {
    if (!containerEl) return false;
    const isDialog = containerEl.matches?.('div[role="dialog"]') || Boolean(containerEl.closest?.('div[role="dialog"]'));
    if (!isDialog) return false;

    let scrolled = false;
    const parentDlg = containerEl.closest ? containerEl.closest('div[role="dialog"]') : null;
    const candidateSet = new Set([
      containerEl,
      ...(parentDlg ? [parentDlg] : []),
      ...Array.from(containerEl.children || [])
    ]);

    // Fast targeted lookup for scroll containers to prevent layout thrashing across thousands of divs
    const scrollNodes = containerEl.querySelectorAll?.('[role="feed"], [tabindex="-1"], [data-visualcompletion]') || [];
    for (let i = 0; i < Math.min(scrollNodes.length, 12); i++) {
      candidateSet.add(scrollNodes[i]);
    }

    for (const el of candidateSet) {
      if (!el || typeof el.getBoundingClientRect !== "function") continue;
      const sh = el.scrollHeight;
      const ch = el.clientHeight;
      if (sh > ch + 24) {
        const beforeTop = el.scrollTop;
        el.scrollTop = Math.min(sh, beforeTop + Math.max(300, Math.floor(ch * 0.75)));
        if (el.scrollTop > beforeTop) {
          scrolled = true;
        }
      }
    }
    return scrolled;
  }

  function canonicalizeClickableTargets(elements) {
    // Normalize child spans onto their enclosing button/role="button" so WeakMap tracking and clicks target one real control
    const unique = [];
    const seen = new Set();
    for (const el of elements) {
      const canonical = el.closest('[role="button"], button, .comment-btn, .replies-btn, .see-more-btn') || el;
      if (!seen.has(canonical)) {
        seen.add(canonical);
        unique.push(canonical);
      }
    }
    return unique;
  }

  function dedupClickableTargets(elements) {
    // Keep only the primary clickable control (avoid matching both <div role="button"> and its inner <span> children!)
    const canonicalized = canonicalizeClickableTargets(elements);
    return canonicalized.filter((el) => {
      return !canonicalized.some((other) => other !== el && other.contains(el));
    });
  }

  async function expandSeeMore(containerEl) {
    if (!containerEl) return;
    const rawBtns = Array.from(
      containerEl.querySelectorAll('.see-more-btn, [role="button"], button, span:not(a span)')
    ).filter((el) => {
      const txt = el.textContent?.trim();
      return (txt === "See more" || txt === "ดูเพิ่มเติม") && isSafeClickTarget(el);
    });
    const seeMoreBtns = dedupClickableTargets(rawBtns);

    for (const btn of seeMoreBtns) {
      try {
        btn.click();
        await sleep(80);
      } catch (e) {}
    }
  }

  async function switchAllComments(containerEl, isFast = false, beforeDialogs = null) {
    if (!containerEl) return containerEl;
    const sortTrigger = Array.from(
      containerEl.querySelectorAll('.sort-trigger, [role="button"][aria-haspopup="menu"], [role="button"]')
    ).find((b) => {
      if (!isSafeClickTarget(b)) return false;
      const txt = b.textContent?.trim() || "";
      return (
        txt.includes("Most relevant") ||
        txt.includes("เกี่ยวข้องมากที่สุด") ||
        txt.includes("Top comments") ||
        txt.includes("ความคิดเห็นยอดนิยม") ||
        txt.includes("ใหม่ล่าสุด")
      ) && !txt.includes("All comments") && !txt.includes("คอมเมนต์ทั้งหมด") && !txt.includes("ความคิดเห็นทั้งหมด");
    });
    if (!sortTrigger) return containerEl;

    const currentText = sortTrigger.textContent.trim();
    if (
      currentText.includes("All comments") ||
      currentText.includes("คอมเมนต์ทั้งหมด") ||
      currentText.includes("ความคิดเห็นทั้งหมด")
    ) {
      return containerEl;
    }

    try {
      sortTrigger.click();
      await sleep(isFast ? 150 : 450);

      // Query strictly inside menu / listbox / dialog option controls (NEVER global span across page!)
      const sortOption = Array.from(
        document.querySelectorAll(
          '.sort-option, [role="menuitem"], [role="menuitemradio"], [role="option"], [role="menu"] [role="button"], [role="listbox"] [role="option"], div[role="button"]'
        )
      ).find((el) => {
        if (!isSafeClickTarget(el)) return false;
        const txt = el.textContent?.trim() || "";
        const aria = el.getAttribute("aria-label")?.trim() || "";
        const combined = `${txt} ${aria}`;
        return (
          combined.includes("All comments") ||
          combined.includes("ความคิดเห็นทั้งหมด") ||
          combined.includes("คอมเมนต์ทั้งหมด")
        );
      });

      if (sortOption) {
        sortOption.click();
        await sleep(isFast ? 200 : 800);
        if (beforeDialogs) {
          const newModal = findNewlyOpenedModal(beforeDialogs);
          if (newModal && newModal !== containerEl) {
            containerEl = newModal;
          }
        }
        await waitForInnerSpinner(containerEl, isFast ? 500 : 2500);
      }
    } catch (e) {}
    return containerEl;
  }

  async function expandAllCommentsAndReplies(containerEl, config = {}, knownDialogs = null) {
    if (!containerEl) return containerEl;
    let activeContainer = containerEl;
    const maxComments = config.options?.maxCommentsPerPost || 0;
    const shouldSwitchAll = config.toggles?.switchAllComments !== false;
    const shouldExpandReplies = config.toggles?.nestedReplies !== false;
    const isFast = config.options?.scrollSpeed === "fast";
    const isSlowOrSafe = config.options?.scrollSpeed === "safe" || config.options?.scrollSpeed === "slow";
    const beforeDialogs = knownDialogs || new Set(document.querySelectorAll('div[role="dialog"]'));

    if (shouldSwitchAll) {
      activeContainer = await switchAllComments(activeContainer, isFast, beforeDialogs);
    }

    // 1. Pagination & Modal Scrolling: View more comments
    let paginationLoops = 0;
    let idleModalScrolls = 0;
    const clickedPaginationCount = new WeakMap();
    const maxPagination = isFast ? 15 : 20;
    while (paginationLoops < maxPagination) {
      paginationLoops += 1;
      const countNow = (
        activeContainer.querySelectorAll(".comment-item, .comment-node").length ||
        activeContainer.querySelectorAll('a[href*="/posts/"][href*="comment_id="], a[href*="/permalink/"][href*="comment_id="]').length ||
        activeContainer.querySelectorAll('div[role="article"][aria-label*="ความคิดเห็น" i], div[role="article"][aria-label*="Comment" i], div[role="article"][aria-label*="ตอบกลับ" i], ul > li').length
      );
      if (maxComments > 0 && countNow >= maxComments) break;

      const rawMoreBtns = Array.from(
        activeContainer.querySelectorAll('.comment-btn, [role="button"], button, span:not(a span)')
      ).filter((b) => {
        if (!isSafeClickTarget(b)) return false;
        const txt = b.textContent?.trim() || "";
        const aria = b.getAttribute("aria-label")?.trim() || "";
        const combined = `${txt} ${aria}`;
        if (!combined || combined.length > 120) return false;
        if (/ถูกใจ|like|แชร์|share|ความรู้สึก|สติกเกอร์|emoji|gif|อวาตาร์/i.test(aria) && !/ความคิดเห็น|คำตอบ/i.test(aria)) {
          return false;
        }
        // Exclude post engagement bar counter and comment input box triggers
        if (/แสดงความคิดเห็นต่อโพสต์|comment on post/i.test(aria)) return false;
        if (/^\s*\d+\s*(?:ความคิดเห็น|comments?)\s*$/i.test(txt)) return false;

        return (
          combined.includes("View more comments") ||
          combined.includes("ดูความคิดเห็นเพิ่มเติม") ||
          combined.includes("ดูความคิดเห็นก่อนหน้า") ||
          combined.includes("ดูคำตอบเพิ่มเติม") ||
          combined.includes("ดูคำตอบก่อนหน้า") ||
          combined.includes("ดูคำตอบอีก") ||
          combined.includes("ดูคำตอบทั้งหมด") ||
          combined.includes("คำตอบเพิ่มเติม") ||
          combined.includes("View previous comments") ||
          combined.includes("View more answers") ||
          combined.includes("View all answers") ||
          combined.includes("ดูความคิดเห็นอีก") ||
          combined.includes("ดูความคิดเห็นทั้งหมด") ||
          /ดูอีก\s*\d+\s*(?:ความคิดเห็น|คำตอบ)/i.test(combined) ||
          /(?:ดู|view|more)\s*(?:อีก)?\s*\d+\s*(?:ความคิดเห็น|คำตอบ|comments?|answers?)/i.test(combined) ||
          /(?:ความคิดเห็น|คำตอบ)\s*(?:ก่อนหน้า|เพิ่มเติม|ทั้งหมด)/i.test(combined) ||
          /view\s+\d+\s+more\s+(?:comments?|answers?)/i.test(combined) ||
          /view\s+all\s+(?:comments?|answers?)/i.test(combined) ||
          /view\s+more\s+(?:comments?|answers?)/i.test(combined)
        ) && !combined.match(/replies/i) && !combined.match(/ตอบกลับ/i);
      });
      const moreBtn = dedupClickableTargets(rawMoreBtns).find(
        (b) => (clickedPaginationCount.get(b) || 0) < 8
      );

      if (moreBtn) {
        const count = clickedPaginationCount.get(moreBtn) || 0;
        clickedPaginationCount.set(moreBtn, count + 1);
        try {
          moreBtn.click();
        } catch (e) {}
        await sleep(isFast ? 200 : isSlowOrSafe ? 1150 + Math.floor(Math.random() * 450) : 600);

        const newModal = findNewlyOpenedModal(beforeDialogs);
        if (newModal && newModal !== activeContainer) {
          activeContainer = newModal;
          await sleep(isFast ? 200 : isSlowOrSafe ? 950 : 550);
        }

        await waitForInnerSpinner(activeContainer, isFast ? 500 : 2500);
        scrollInsideModalContainer(activeContainer);
        idleModalScrolls = 0;
      } else {
        const didScroll = !isFast && idleModalScrolls < 3 && scrollInsideModalContainer(activeContainer);
        if (!didScroll) break;
        idleModalScrolls += 1;
        await sleep(isSlowOrSafe ? 850 : 500);
        await waitForInnerSpinner(activeContainer, 1500);
      }
    }

    // 2. Nested Replies (deduplicated & never re-click same unchanged button!)
    if (shouldExpandReplies) {
      let replyLoops = 0;
      const clickedReplyCount = new WeakMap();
      const maxReplies = isFast ? 5 : 4;
      while (replyLoops < maxReplies) {
        replyLoops += 1;
        const rawReplyBtns = Array.from(
          activeContainer.querySelectorAll('.comment-btn, .replies-btn, [role="button"], button, span:not(a span)')
        ).filter((b) => {
          if (!isSafeClickTarget(b)) return false;
          const txt = b.textContent?.trim() || "";
          const aria = b.getAttribute("aria-label")?.trim() || "";
          const combined = `${txt} ${aria}`;
          if (!combined || combined.length > 120) return false;
          return (
            combined.match(/View\s+\d+\s+replies/i) ||
            combined.match(/ดูการตอบกลับ/i) ||
            combined.includes("View replies") ||
            combined.match(/ตอบกลับอีก/i) ||
            combined.match(/\d+\s*repl(?:y|ies)/i) ||
            combined.match(/\d+\s*การตอบกลับ/i)
          );
        });
        const replyBtns = dedupClickableTargets(rawReplyBtns).filter(
          (b) => (clickedReplyCount.get(b) || 0) < 4
        );

        if (replyBtns.length === 0) break;
        let clickedAny = false;
        let switchedToNewModal = false;
        for (const rBtn of replyBtns) {
          const c = clickedReplyCount.get(rBtn) || 0;
          clickedReplyCount.set(rBtn, c + 1);
          try {
            rBtn.click();
            clickedAny = true;
            await sleep(isFast ? 100 : isSlowOrSafe ? 850 + Math.floor(Math.random() * 400) : 350);
            const newModal = findNewlyOpenedModal(beforeDialogs);
            if (newModal && newModal !== activeContainer) {
              activeContainer = newModal;
              switchedToNewModal = true;
              await waitForInnerSpinner(activeContainer, isFast ? 300 : 1500);
              break;
            }
          } catch (e) {}
        }
        if (!clickedAny) break;
        if (!switchedToNewModal) {
          await waitForInnerSpinner(activeContainer, isFast ? 300 : 1200);
        }
      }
    }

    // 3. Comment "See more" text expansion
    const rawCommentSeeMore = Array.from(
      activeContainer.querySelectorAll(
        ".comment-item .see-more-btn, .comment-node .see-more-btn, .comment-item [role='button'], ul [role='button'], [role='article'] [role='button']"
      )
    ).filter((b) => {
      const txt = b.textContent?.trim() || "";
      return (txt === "See more" || txt === "ดูเพิ่มเติม") && isSafeClickTarget(b);
    });
    const commentSeeMore = dedupClickableTargets(rawCommentSeeMore);
    for (const b of commentSeeMore) {
      try {
        b.click();
        await sleep(40);
      } catch (e) {}
    }

    return activeContainer;
  }

  function extractRealCommentText(cNode, authorAnchor, childNodesToExclude = []) {
    const explicitTextEl = cNode.querySelector(".comment-text");
    if (explicitTextEl) {
      const clone = explicitTextEl.cloneNode(true);
      clone.querySelectorAll("button, [role='button'], .comment-btn").forEach((b) => b.remove());
      return (clone.innerText || clone.textContent || "").trim();
    }

    const authorName = authorAnchor ? authorAnchor.textContent.trim() : "";

    // Prefer live dir="auto" text bubbles strictly belonging to this comment (not nested child replies or author link)
    const dirAutos = Array.from(cNode.querySelectorAll('div[dir="auto"], span[dir="auto"]')).filter((el) => {
      if (childNodesToExclude.some((rn) => rn.contains(el))) return false;
      const innerArt = el.closest("div[role='article']");
      if (innerArt && innerArt !== cNode && cNode.contains(innerArt)) return false;
      if (el.closest('button, [role="button"], time, form, [contenteditable="true"], [role="toolbar"]')) return false;
      const t = el.textContent.trim();
      if (!t) return false;
      if (authorName && t === authorName) return false;
      const insideAuthorLink = el.closest("a[role='link'], strong, h3, h4");
      if (insideAuthorLink && insideAuthorLink.textContent.trim() === t) return false;
      if (/^(?:ถูกใจ|ตอบกลับ|แชร์|แก้ไข|ซ่อน|ลบ|Like|Reply|Share)$/i.test(t)) return false;
      return true;
    });

    if (dirAutos.length > 0) {
      const uniqueParts = [];
      for (const el of dirAutos) {
        if (dirAutos.some((other) => other !== el && other.contains(el))) continue;
        const txt = (el.innerText || el.textContent || "").trim();
        if (txt && txt !== authorName && !uniqueParts.includes(txt)) {
          uniqueParts.push(txt);
        }
      }
      if (uniqueParts.length > 0) return uniqueParts.join("\n").trim();
    }

    const nodeClone = cNode.cloneNode(true);
    nodeClone
      .querySelectorAll("div[role='article'], ul, form, [contenteditable='true'], [role='toolbar'], button, [role='button'], .comment-btn, a[href*='comment_id='], a[role='link'], time")
      .forEach((b) => b.remove());
    return (nodeClone.innerText || nodeClone.textContent || "").trim();
  }

  function decodeFbCommentToken(rawToken) {
    if (!rawToken) return null;
    if (/^\d+$/.test(rawToken)) return rawToken;
    try {
      const decoded = atob(decodeURIComponent(rawToken));
      // e.g. "comment:2377421743005459_2377677806313186" or "reply_comment:..."
      const parts = decoded.split("_");
      const last = parts[parts.length - 1];
      if (/^\d+$/.test(last)) return last;
    } catch {}
    return rawToken;
  }

  function parseCommentIdsFromHref(href) {
    try {
      const u = new URL(href, window.location.origin);
      return {
        replyId: decodeFbCommentToken(u.searchParams.get("reply_comment_id")),
        commentId: decodeFbCommentToken(u.searchParams.get("comment_id")),
      };
    } catch {
      const rM = String(href).match(/reply_comment_id=([^&#]+)/);
      const cM = String(href).match(/(?:^|[?&])comment_id=([^&#]+)/);
      return {
        replyId: rM ? decodeFbCommentToken(rM[1]) : null,
        commentId: cM ? decodeFbCommentToken(cM[1]) : null,
      };
    }
  }

  function countDistinctCommentIds(el) {
    const ids = new Set();
    el.querySelectorAll('a[href*="comment_id="]').forEach((a) => {
      const { replyId, commentId } = parseCommentIdsFromHref(a.href);
      const id = replyId || commentId;
      if (id) ids.add(id);
    });
    return ids.size;
  }

  function discoverCommentsByLinks(containerEl) {
    const items = [];
    const seenCanonicalIds = new Set();
    const rawLinks = Array.from(containerEl.querySelectorAll('a[href*="comment_id="]'));
    // Prioritize actual comment timestamp/permalink anchors (/posts/ or /permalink/) over base64 author profile links
    const links = rawLinks.sort((a, b) => {
      const aTs = /\/(?:posts|permalink)\//.test(a.href || "") ? 0 : 1;
      const bTs = /\/(?:posts|permalink)\//.test(b.href || "") ? 0 : 1;
      return aTs - bTs;
    });

    for (const link of links) {
      if (link.closest('form, [contenteditable="true"]')) continue;
      const { replyId, commentId } = parseCommentIdsFromHref(link.href);
      const canonicalId = replyId || commentId;
      if (!canonicalId || seenCanonicalIds.has(canonicalId)) continue;
      seenCanonicalIds.add(canonicalId);

      // Walk UP from comment timestamp link until hitting its dedicated comment container
      let cur = link.parentElement;
      let chosen = null;
      while (cur && cur !== containerEl) {
        if (
          cur.matches?.('.post-body, [data-ad-preview="message"], [data-ad-comet-preview="message"], [data-testid="post_message"]')
        ) {
          break;
        }
        const distinctIds = countDistinctCommentIds(cur);
        if (distinctIds > 1 && chosen) {
          break; // Reached wrapper around multiple comments/replies; keep previous single-comment node!
        }
        if (cur.matches?.('div[role="article"]') && cur !== containerEl) {
          chosen = cur;
          break;
        }
        const hasAuthor = cur.querySelector('a[role="link"], strong, a[href*="/user/"], a[href*="profile.php"]');
        const hasContent = cur.querySelector('div[dir="auto"], span[dir="auto"], img[src*="scontent"]');
        if (hasAuthor || hasContent) {
          chosen = cur;
        }
        cur = cur.parentElement;
      }

      if (chosen) {
        const isTs = /\/(?:posts|permalink)\//.test(link.href || "");
        items.push({
          node: chosen,
          commentId: canonicalId,
          depth: replyId ? 1 : 0,
          parentHint: replyId ? commentId : null,
          timeLink: isTs ? link : null,
        });
      }
    }
    return items;
  }

  function extractComments(containerEl, postIndex, postId, config = {}) {
    if (!containerEl || config.toggles?.comments === false) {
      return [];
    }

    const comments = [];
    const seenCommentIds = new Set();
    const maxComments = config.options?.maxCommentsPerPost || 0;

    // Layer 1: Fixture classes (.comment-item / .comment-node)
    let discovered = Array.from(containerEl.querySelectorAll(".comment-item, .comment-node")).map((node) => ({
      node,
      commentId: node.dataset.commentId || node.id || null,
      depth: node.dataset.depth !== undefined ? parseInt(node.dataset.depth, 10) : (node.classList.contains("comment-reply") ? 1 : 0),
      parentHint: null,
      timeLink: null,
    }));

    // Layer 2: Real Facebook reliable anchor-upward discovery via a[href*="comment_id="]
    if (discovered.length === 0) {
      discovered = discoverCommentsByLinks(containerEl);
    }

    // Layer 3: Real Facebook div[role="article"] comment containers
    if (discovered.length === 0) {
      const articleCandidates = Array.from(
        containerEl.querySelectorAll(
          'div[role="article"][aria-label*="ความคิดเห็น" i], div[role="article"][aria-label*="Comment" i], div[role="article"][aria-label*="ตอบกลับ" i], div[role="article"][aria-label*="Reply" i]'
        )
      );
      for (const el of articleCandidates) {
        if (el === containerEl) continue;
        if (el.matches('.post-body, [data-testid="post_message"]')) continue;
        const hasAuthor = el.querySelector('a[role="link"], strong, a[href*="/user/"], a[href*="profile.php"]');
        const hasDirAuto = el.querySelector('div[dir="auto"], span[dir="auto"], .comment-text');
        if (hasAuthor || hasDirAuto) {
          discovered.push({ node: el, commentId: null, depth: null, parentHint: null, timeLink: null });
        }
      }
    }

    // Layer 4: ul > li and bubble fallbacks
    if (discovered.length === 0) {
      const liCandidates = Array.from(containerEl.querySelectorAll("ul > li"));
      for (const el of liCandidates) {
        if (el === containerEl) continue;
        if (el.closest('nav, [role="menu"], [role="toolbar"]')) continue;
        const hasAuthor = el.querySelector('a[role="link"], strong, a[href*="/user/"], a[href*="profile.php"]');
        const hasDirAuto = el.querySelector('div[dir="auto"], span[dir="auto"]');
        if (hasAuthor && hasDirAuto && !el.closest('.see-more-btn, button, [role="button"]')) {
          discovered.push({ node: el, commentId: null, depth: null, parentHint: null, timeLink: null });
        }
      }
    }

    for (let cIdx = 0; cIdx < discovered.length; cIdx++) {
      if (maxComments > 0 && comments.length >= maxComments) break;

      const entry = discovered[cIdx];
      const cNode = entry.node;
      const commentId = entry.commentId || cNode.dataset?.commentId || cNode.id || `c_${postId}_${cIdx + 1}`;
      if (seenCommentIds.has(String(commentId))) continue;
      seenCommentIds.add(String(commentId));

      let depth = entry.depth !== null && entry.depth !== undefined ? entry.depth : 0;
      if (entry.depth === null || entry.depth === undefined) {
        if (
          cNode.closest("ul ul") ||
          cNode.parentElement?.closest('div[role="article"][aria-label*="ความคิดเห็น" i], div[role="article"][aria-label*="Comment" i]') ||
          /ตอบกลับ|reply/i.test(cNode.getAttribute?.("aria-label") || "")
        ) {
          depth = 1;
        }
      }

      let parentCommentId = entry.parentHint || null;
      if (depth > 0 && !parentCommentId) {
        const parentNode = cNode.parentElement?.closest(".comment-item, .comment-node, div[role='article'][aria-label*='ความคิดเห็น' i], div[role='article'][aria-label*='Comment' i], li");
        parentCommentId = parentNode && parentNode !== containerEl ? (parentNode.dataset?.commentId || parentNode.id) : null;
        if (!parentCommentId && cIdx > 0) {
          for (let pIdx = cIdx - 1; pIdx >= 0; pIdx--) {
            const pEntry = discovered[pIdx];
            const pDepth = pEntry.depth ?? (pEntry.node.classList?.contains("comment-reply") ? 1 : 0);
            if (pDepth < depth) {
              parentCommentId = pEntry.commentId || pEntry.node.dataset?.commentId || pEntry.node.id || `c_${postId}_${pIdx + 1}`;
              break;
            }
          }
        }
      }

      const childReplyNodes = discovered
        .filter((d) => d.node !== cNode && cNode.contains(d.node))
        .map((d) => d.node);

      // Author & Content (handle live FB author links carrying base64 ?comment_id= AND exclude timestamp links)
      const isTimestampLink = (a) => Boolean(a.href && (/\/(?:posts|permalink)\//.test(a.href) && /comment_id=\d+/.test(a.href)));
      const authorEl =
        cNode.querySelector(".comment-author") ||
        Array.from(
          cNode.querySelectorAll("a[href*='/user/'], a[href*='profile.php'], a[role='link'], a, strong")
        ).find((el) => {
          if (childReplyNodes.some((rn) => rn.contains(el))) return false;
          if (el === entry.timeLink) return false;
          const a = el.closest("a");
          if (a && (isTimestampLink(a) || a.getAttribute("href") === "#")) return false;
          const txt = el.textContent ? el.textContent.trim() : "";
          return txt.length > 0 && !/^(?:\d+\s*(?:นาที|ชม\.|ชั่วโมง|วัน|สัปดาห์)|เมื่อสักครู่|ถูกใจ|ตอบกลับ|แชร์|Like|Reply|Share)$/i.test(txt);
        });
      const author = authorEl ? authorEl.textContent.trim() : "Commenter";
      const authorAnchor = authorEl?.closest("a") || authorEl;
      const authorUrl = authorAnchor && authorAnchor.href ? authorAnchor.href : null;

      const text = extractRealCommentText(cNode, authorAnchor, childReplyNodes);

      const timeEl =
        entry.timeLink ||
        cNode.querySelector(".comment-timestamp, time, .sub-meta, a[href*='comment_id='], a[role='link'] > abbr, a[role='link'] > span");
      const timestamp = timeEl ? (timeEl.getAttribute("aria-label") || timeEl.textContent.trim()) : "";

      // Comment photo / media
      const cImg = cNode.querySelector("img[alt*='Comment' i], .comment-photo img, img.comment-photo, img[src*='scontent']");
      const commentMedia = { images: [], videos: [] };
      if (config.toggles?.images !== false && cImg && cImg.src && !childReplyNodes.some((rn) => rn.contains(cImg))) {
        commentMedia.images.push({
          media_id: `p${String(postIndex).padStart(3, "0")}_c${String(cIdx + 1).padStart(3, "0")}_img01`,
          media_type: "image",
          parent_type: "comment",
          post_id: String(postId),
          post_index: postIndex,
          comment_id: String(commentId),
          comment_index: cIdx + 1,
          source_url: cImg.src,
          download_status: "downloaded",
        });
      }

      // Links in comment (exclude child replies & own author/timestamp links)
      const commentLinks = [];
      if (config.toggles?.links !== false) {
        cNode.querySelectorAll("a").forEach((a) => {
          if (childReplyNodes.some((rn) => rn.contains(a))) return;
          if (a.href && !a.href.startsWith("javascript:") && a !== authorAnchor && a !== entry.timeLink) {
            commentLinks.push({ url: a.href, text: a.textContent.trim() || a.href });
          }
        });
      }

      comments.push({
        comment_id: String(commentId),
        comment_index: cIdx + 1,
        author: config.options?.authorInfo !== false ? author : null,
        author_url: config.options?.authorInfo !== false ? authorUrl : null,
        timestamp: timestamp,
        text: text,
        depth: depth,
        parent_comment_id: parentCommentId ? String(parentCommentId) : null,
        media: commentMedia,
        links: commentLinks,
      });
    }

    return comments;
  }

  window.FbCommentExpander = {
    expandSeeMore,
    switchAllComments,
    expandAllCommentsAndReplies,
    extractComments,
  };
})();
