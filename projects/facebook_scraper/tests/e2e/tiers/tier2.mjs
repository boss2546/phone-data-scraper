import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runScrapeFlow, withExtensionSession } from './common.mjs';

const ALL_TRUE_TOGGLES = {
  comments: true,
  nestedReplies: true,
  switchAllComments: true,
  images: true,
  openPhotoViewer: true,
  videos: true,
  downloadDirectVideos: true,
  links: true
};

const ALL_TRUE_OPTIONS = {
  authorInfo: true,
  exactTimestamps: true,
  engagementStats: true,
  postContextFlags: true,
  maxCommentsPerPost: 0,
  scrollSpeed: 'fast',
  deduplicateSession: true
};

const ZIP_ONLY_EXPORT = { images: false, videos: false, xlsx: false, json: false, zip: true };

export function getTier2Tests() {
  return [
    // F1 Boundary (5)
    {
      id: 'T2-F01-01',
      tier: 2,
      feature: 'F1',
      title: 'Non-Facebook URL disables Start or reports clear error without crash',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(`${server.localhostOrigin}/not-facebook`);
          const sp = await session.openSidePanel();
          const startBtn = sp.getByRole('button', { name: /^start|เริ่ม/i }).first();
          const enabled = await startBtn.isEnabled();
          if (enabled) {
            await startBtn.click();
            const snap = await session.getStorageSnapshot();
            const ui = await session.getUiTelemetry();
            assert.ok(snap.sessionState?.status !== 'running' || /facebook|invalid|tab/i.test(ui.statusText + ui.logText));
          } else {
            assert.equal(enabled, false);
          }
        }, { headed });
      }
    },
    {
      id: 'T2-F01-02',
      tier: 2,
      feature: 'F1',
      title: 'Group URL with sorting query params still detects group',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/?sorting_setting=CHRONOLOGICAL&hoisted_section_header_type=RECENT',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'group' },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'group');
      }
    },
    {
      id: 'T2-F01-03',
      tier: 2,
      feature: 'F1',
      title: 'Page URL with /posts/ subpath detects page',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/posts/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'page' },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'page');
      }
    },
    {
      id: 'T2-F01-04',
      tier: 2,
      feature: 'F1',
      title: 'Profile numeric ID with #about hash detects profile',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766#about',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'profile' },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'profile');
      }
    },
    {
      id: 'T2-F01-05',
      tier: 2,
      feature: 'F1',
      title: 'Navigating from Group to Page before Start re-detects Page context',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.openTargetPage(server.url('/TechPulseTH/'));
          await session.configureRun({ stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.equal(snap.sessionState.contextType, 'page');
        }, { headed });
      }
    },

    // F2 Boundary (5)
    {
      id: 'T2-F02-01',
      tier: 2,
      feature: 'F2',
      title: 'Virtualized DOM recycling retains Batch 1 posts scanned before unmount',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 10, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 10, maxPosts: 10 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(ids.includes('1001001') && ids.includes('1001002') && ids.includes('1001010'));
      }
    },
    {
      id: 'T2-F02-02',
      tier: 2,
      feature: 'F2',
      title: 'Scroll-up re-mount deduplicates already captured posts',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 8, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, deduplicateSession: true }, exports: ZIP_ONLY_EXPORT });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 45000);
          const ids = snap.scrapedPosts.map((p) => p.post_id);
          assert.equal(new Set(ids).size, 8);
        }, { headed });
      }
    },
    {
      id: 'T2-F02-03',
      tier: 2,
      feature: 'F2',
      title: 'deduplicateSession option persists and prevents duplicate post_id when true',
      run: async ({ server, headed }) => {
        const { snap } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, deduplicateSession: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.equal(snap.scrapeConfig.options.deduplicateSession, true);
      }
    },
    {
      id: 'T2-F02-04',
      tier: 2,
      feature: 'F2',
      title: 'Shared-post inner role="article" does not duplicate outer post count',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 9, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 9, maxPosts: 9 },
          headed
        });
        assert.ok(!verification.dataJson.posts.some((p) => String(p.text).includes('Shared inner article') && p.post_id !== '1001008'));
      }
    },
    {
      id: 'T2-F02-05',
      tier: 2,
      feature: 'F2',
      title: 'Long pfbid post_id/permalink generates safeId <= 32 [a-zA-Z0-9_] chars',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 9, toggles: { ...ALL_TRUE_TOGGLES, comments: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 9, maxPosts: 9 },
          headed
        });
        const p9 = verification.dataJson.posts[8];
        assert.match(String(p9.post_id || ''), /pfbid02xyz/);
        const img9 = verification.dataJson.media_manifest.find((m) => m.post_index === 9 && m.media_type === 'image');
        assert.ok(img9);
        const seg = img9.relative_path.split('/')[2];
        const safePart = seg.replace(/^post_\d{3}_/, '');
        assert.ok(safePart.length > 0 && safePart.length <= 32 && /^[a-zA-Z0-9_]+$/.test(safePart), `Invalid safeId: ${safePart}`);
      }
    },

    // F3 Boundary (5)
    {
      id: 'T2-F03-01',
      tier: 2,
      feature: 'F3',
      title: 'Expands See more inside both post and comments',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.match(verification.dataJson.posts[1].text, /official docs/);
        assert.match(verification.dataJson.posts[3].comments.map((c) => c.text).join(' '), /100%/);
      }
    },
    {
      id: 'T2-F03-02',
      tier: 2,
      feature: 'F3',
      title: 'Stuck/noop See more button on Post 1001010 times out gracefully without hanging',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 10, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 10, maxPosts: 10 },
          headed
        });
        assert.match(verification.dataJson.posts[9].text, /stuck\/noop See more/);
      }
    },
    {
      id: 'T2-F03-03',
      tier: 2,
      feature: 'F3',
      title: 'Literal See more inside <code> block is not treated as button',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 7, maxPosts: 7 },
          headed
        });
        assert.match(verification.dataJson.posts[6].text, /ทดสอบภาษาไทย/);
      }
    },
    {
      id: 'T2-F03-04',
      tier: 2,
      feature: 'F3',
      title: 'Multiple ดูเพิ่มเติม buttons in comment thread expand cleanly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const cText = verification.dataJson.posts[3].comments.map((c) => c.text).join(' ');
        assert.match(cText, /ทดสอบปุ่มดูเพิ่มเติมในคอมเมนต์/);
      }
    },
    {
      id: 'T2-F03-05',
      tier: 2,
      feature: 'F3',
      title: 'Wrapped l.facebook.com/l.php?u=... link extracted cleanly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, links: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.match(JSON.stringify(verification.dataJson.posts[1].links), /developer\.chrome\.com/);
      }
    },

    // F4 Boundary (5)
    {
      id: 'T2-F04-01',
      tier: 2,
      feature: 'F4',
      title: 'Text-only post produces empty images[] and videos[] without errors',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'count', targetCount: 1, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.posts[0].images.length, 0);
        assert.equal(verification.dataJson.posts[0].videos.length, 0);
      }
    },
    {
      id: 'T2-F04-02',
      tier: 2,
      feature: 'F4',
      title: 'Lightbox carousel loop detection stops after N unique photos',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectImages: true },
          headed
        });
        const p2Imgs = verification.dataJson.media_manifest.filter((m) => m.post_index === 2 && m.media_type === 'image');
        assert.equal(p2Imgs.length, 5);
      }
    },
    {
      id: 'T2-F04-03',
      tier: 2,
      feature: 'F4',
      title: 'Lightbox closes cleanly and restores feed interaction on Page',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 3);
      }
    },
    {
      id: 'T2-F04-04',
      tier: 2,
      feature: 'F4',
      title: 'Post with both 1 progressive MP4 and 1 MSE blob video classifies each accurately',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 11, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: true, downloadDirectVideos: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 11, maxPosts: 11 },
          headed
        });
        const p11Vids = verification.dataJson.media_manifest.filter((m) => m.post_index === 11 && m.media_type === 'video');
        assert.ok(p11Vids.some((v) => v.download_status === 'downloaded'));
        assert.ok(p11Vids.some((v) => v.download_status === 'stream_only_non_direct'));
      }
    },
    {
      id: 'T2-F04-05',
      tier: 2,
      feature: 'F4',
      title: 'Avatars, emoji.php, and rsrc.php never appear in media_manifest',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        for (const m of verification.dataJson.media_manifest) {
          assert.ok(!/avatar\.jpg|emoji\.php|rsrc\.php|p50x50/.test(m.source_url), `Noise leaked into media_manifest: ${m.source_url}`);
        }
      }
    },

    // F5 Boundary (5)
    {
      id: 'T2-F05-01',
      tier: 2,
      feature: 'F5',
      title: 'Post with 0 comments produces comments=[] without stall',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.deepEqual(verification.dataJson.posts[0].comments, []);
      }
    },
    {
      id: 'T2-F05-02',
      tier: 2,
      feature: 'F5',
      title: 'maxCommentsPerPost=0 extracts all 10 comments+replies on Post 1001004',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 0 }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.equal(verification.dataJson.posts[3].comments.length, 10);
      }
    },
    {
      id: 'T2-F05-03',
      tier: 2,
      feature: 'F5',
      title: 'Viral 120-comment post capped cleanly at maxCommentsPerPost=15',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 15 }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p6 = verification.dataJson.posts[5];
        assert.ok(p6.comments.length <= 15 && p6.comments.length > 0, `Expected <= 15 comments, got ${p6.comments.length}`);
      }
    },
    {
      id: 'T2-F05-04',
      tier: 2,
      feature: 'F5',
      title: 'nestedReplies=false captures only depth=0 comments',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false, nestedReplies: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        assert.ok(p4.comments.every((c) => c.depth === 0));
      }
    },
    {
      id: 'T2-F05-05',
      tier: 2,
      feature: 'F5',
      title: 'switchAllComments=false leaves Most relevant active',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false, switchAllComments: false, nestedReplies: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        assert.ok(p4.comments.length <= 4, `Expected Most relevant initial comments <= 4, got ${p4.comments.length}`);
      }
    },

    // F6 Boundary (5)
    {
      id: 'T2-F06-01',
      tier: 2,
      feature: 'F6',
      title: 'Empty feed terminates cleanly with 0 posts and valid export',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/emptygroup2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, minPosts: 0, maxPosts: 0 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 0);
      }
    },
    {
      id: 'T2-F06-02',
      tier: 2,
      feature: 'F6',
      title: 'Slow 2200ms progressbar spinner waited cleanly to collect Batch 2',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 4);
      }
    },
    {
      id: 'T2-F06-03',
      tier: 2,
      feature: 'F6',
      title: 'Stuck infinite spinner terminates via bounded retry without hanging',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/stuckspinner2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 2);
      }
    },
    {
      id: 'T2-F06-04',
      tier: 2,
      feature: 'F6',
      title: 'Short page without scrollbar ends cleanly after visible posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/shortpage2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 2);
      }
    },
    {
      id: 'T2-F06-05',
      tier: 2,
      feature: 'F6',
      title: 'Rapid scroll captures all 12 virtualized posts without skipping across batches',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 12);
      }
    },

    // F7 Boundary (5)
    {
      id: 'T2-F07-01',
      tier: 2,
      feature: 'F7',
      title: 'UI enforces targetCount >= 1 when 0 or negative is entered',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 0 });
          const val = await sp.getByRole('spinbutton', { name: /count|target|posts|จำนวน/i }).first().inputValue();
          if (Number(val) < 1) {
            const startBtn = sp.getByRole('button', { name: /^start|เริ่ม/i }).first();
            if (await startBtn.isEnabled()) {
              await startBtn.click();
              await new Promise((r) => setTimeout(r, 300));
              const snap = await session.getStorageSnapshot();
              assert.notEqual(snap.sessionState?.status, 'running');
            } else {
              assert.equal(await startBtn.isEnabled(), false);
            }
          } else {
            assert.ok(Number(val) >= 1);
          }
        }, { headed });
      }
    },
    {
      id: 'T2-F07-02',
      tier: 2,
      feature: 'F7',
      title: 'targetCount=999 on 12-post feed terminates cleanly at 12 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 999, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 12);
      }
    },
    {
      id: 'T2-F07-03',
      tier: 2,
      feature: 'F7',
      title: 'Count mode includes pinned post #1 and stops at targetCount=3',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.equal(verification.dataJson.posts[0].post_id, '1001001');
      }
    },
    {
      id: 'T2-F07-04',
      tier: 2,
      feature: 'F7',
      title: 'Changing targetCount from 10 to 2 uses updated value 2',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 10 });
          await session.configureRun({ stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false } });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.equal(snap.scrapedPosts.length, 2);
        }, { headed });
      }
    },
    {
      id: 'T2-F07-05',
      tier: 2,
      feature: 'F7',
      title: 'targetCount=1 stops immediately after post 1 without scanning post 2',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.posts[0].post_id, '1001001');
      }
    },

    // F8 Boundary (5)
    {
      id: 'T2-F08-01',
      tier: 2,
      feature: 'F8',
      title: 'Empty feed in end mode finishes with status=completed and 0 posts',
      run: async ({ server, headed }) => {
        const { snap } = await runScrapeFlow(server, {
          route: '/groups/emptygroup2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 0, maxPosts: 0 },
          headed
        });
        assert.equal(snap.sessionState.status, 'completed');
      }
    },
    {
      id: 'T2-F08-02',
      tier: 2,
      feature: 'F8',
      title: 'Feed without End of results banner stops via zero-new-post threshold',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/noendbanner2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 3);
      }
    },
    {
      id: 'T2-F08-03',
      tier: 2,
      feature: 'F8',
      title: 'Pause and Resume during end mode still collects all 6 Profile posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 700));
            await session.clickPause();
            await session.waitForStatus(['paused'], 10000);
            await session.clickResume();
          },
          verifyOpts: { expectJson: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 6);
      }
    },
    {
      id: 'T2-F08-04',
      tier: 2,
      feature: 'F8',
      title: 'end mode scrolls ProfileTimeline without [role="feed"]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 6);
      }
    },
    {
      id: 'T2-F08-05',
      tier: 2,
      feature: 'F8',
      title: 'end mode with comments/images/videos off scans all 12 skeletons rapidly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, noComments: true, noImages: true, noVideos: true, minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 12);
      }
    },

    // F9 Boundary (5)
    {
      id: 'T2-F09-01',
      tier: 2,
      feature: 'F9',
      title: 'Pinned 2025 post skipped without prematurely stopping date_range scan',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'date_range', dateRange: { startIso: '2026-11-20T00:00:00Z', upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(!ids.includes('1001001'));
        assert.ok(ids.includes('1001002') && ids.includes('1001003'));
      }
    },
    {
      id: 'T2-F09-02',
      tier: 2,
      feature: 'F9',
      title: 'Thai Buddhist-Era year 2569 converts to 2026 CE accurately',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'date_range', dateRange: { startIso: '2026-11-24T00:00:00Z', upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2 },
          headed
        });
        const p3 = verification.dataJson.posts.find((p) => p.post_id === '1001003');
        assert.ok(p3, 'BE 2569 post 1001003 must match 2026 date range');
      }
    },
    {
      id: 'T2-F09-03',
      tier: 2,
      feature: 'F9',
      title: 'Single bumped old post does not prematurely halt before 3 consecutive old posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/bumpedgroup2026/',
          config: { stopMode: 'date_range', dateRange: { startIso: '2026-11-20T00:00:00Z', upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.ok(verification.dataJson.posts.some((p) => p.post_id === '5005005'));
      }
    },
    {
      id: 'T2-F09-04',
      tier: 2,
      feature: 'F9',
      title: 'Inverted date range (startIso > endIso) blocked cleanly by validation',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-26T00:00:00Z', endIso: '2026-11-01T00:00:00Z', upToNow: false }
          });
          const startBtn = sp.getByRole('button', { name: /^start|เริ่ม/i }).first();
          if (await startBtn.isEnabled()) {
            await startBtn.click();
            await new Promise((r) => setTimeout(r, 400));
            const snap = await session.getStorageSnapshot();
            const ui = await session.getUiTelemetry();
            assert.ok(snap.sessionState?.status !== 'running' || /invalid|range|date|error/i.test(ui.statusText + ui.logText));
          } else {
            assert.equal(await startBtn.isEnabled(), false);
          }
        }, { headed });
      }
    },
    {
      id: 'T2-F09-05',
      tier: 2,
      feature: 'F9',
      title: 'Relative EN/TH boundary timestamps (เมื่อสักครู่, 15 นาที, เมื่อวานนี้) parse cleanly',
      run: async ({ server, headed }) => {
        const startIso = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'date_range', dateRange: { startIso, upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'page', minPosts: 4 },
          headed
        });
        assert.ok(verification.dataJson.posts.some((p) => p.post_id === '2002002'));
      }
    },

    // F10 Boundary (5)
    {
      id: 'T2-F10-01',
      tier: 2,
      feature: 'F10',
      title: 'All 4 scraping toggles false performs metadata/text-only scrape',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 4,
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: false, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: false },
            exports: ZIP_ONLY_EXPORT
          },
          verifyOpts: { expectJson: true, noComments: true, noImages: true, noVideos: true, noLinks: true, minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T2-F10-02',
      tier: 2,
      feature: 'F10',
      title: 'comments=false disables/skips nestedReplies and switchAllComments',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.ok(snap.scrapedPosts.every((p) => (p.comments || []).length === 0));
        }, { headed });
      }
    },
    {
      id: 'T2-F10-03',
      tier: 2,
      feature: 'F10',
      title: 'images=false never opens photo viewer modal',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, images: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.ok(snap.scrapedPosts.every((p) => (p.images || []).length === 0));
        }, { headed });
      }
    },
    {
      id: 'T2-F10-04',
      tier: 2,
      feature: 'F10',
      title: 'videos=false ignores both progressive MP4 and blob MSE videos',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, noVideos: true, minPosts: 5, maxPosts: 5 },
          headed
        });
      }
    },
    {
      id: 'T2-F10-05',
      tier: 2,
      feature: 'F10',
      title: 'Scraping toggles locked/disabled while session is running',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 10, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' } });
          await session.clickStart();
          await session.waitForStatus(['running'], 10000);
          const scrapeRegion = await session.getRegion(/extract|scraping|ดึงข้อมูล|เนื้อหา/i);
          const cmtBox = scrapeRegion.getByRole('checkbox', { name: /^comments|comments\s*&\s*replies|ความคิดเห็น/i }).first();
          const isDisabled = !(await cmtBox.isEnabled());
          await session.clickStop();
          await session.waitForStatus(['completed', 'stopped'], 15000);
          assert.equal(isDisabled, true);
        }, { headed });
      }
    },

    // F11 Boundary (5)
    {
      id: 'T2-F11-01',
      tier: 2,
      feature: 'F11',
      title: 'maxCommentsPerPost=5 caps 120-comment viral post at <= 5',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 5 }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(verification.dataJson.posts[5].comments.length <= 5);
      }
    },
    {
      id: 'T2-F11-02',
      tier: 2,
      feature: 'F11',
      title: 'scrollSpeed preset safe/normal/fast persists in chrome.storage.local',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/shortpage2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 1, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'normal' } });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 20000);
          assert.equal(snap.scrapeConfig.options.scrollSpeed, 'normal');
        }, { headed });
      }
    },
    {
      id: 'T2-F11-03',
      tier: 2,
      feature: 'F11',
      title: 'openPhotoViewer=false collects only visible feed thumbnails (<= 4 on album)',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p2Imgs = verification.dataJson.media_manifest.filter((m) => m.post_index === 2 && m.media_type === 'image');
        assert.ok(p2Imgs.length <= 4);
      }
    },
    {
      id: 'T2-F11-04',
      tier: 2,
      feature: 'F11',
      title: 'downloadDirectVideos=false records video URL with relative_path=null',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, downloadDirectVideos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const vid = verification.dataJson.media_manifest.find((m) => m.media_type === 'video');
        assert.ok(vid && vid.relative_path === null && vid.source_url);
      }
    },
    {
      id: 'T2-F11-05',
      tier: 2,
      feature: 'F11',
      title: 'All team metadata options false yields valid JSON and XLSX without error',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 2,
            toggles: { ...ALL_TRUE_TOGGLES, comments: false },
            options: { authorInfo: false, exactTimestamps: false, engagementStats: false, postContextFlags: false, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: ZIP_ONLY_EXPORT
          },
          verifyOpts: { expectJson: true, expectXlsx: true, minPosts: 2, maxPosts: 2 },
          headed
        });
      }
    },

    // F12 Boundary (5)
    {
      id: 'T2-F12-01',
      tier: 2,
      feature: 'F12',
      title: 'Zero export checkboxes selected disables Export or warns cleanly',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/shortpage2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 1, exports: { images: false, videos: false, xlsx: false, json: false, zip: false } });
          await session.clickStart();
          await session.waitForStatus(['completed'], 20000);
          const exportBtn = sp.getByRole('button', { name: /export|download|ส่งออก/i }).first();
          const enabled = await exportBtn.isEnabled();
          assert.equal(enabled, false);
        }, { headed });
      }
    },
    {
      id: 'T2-F12-02',
      tier: 2,
      feature: 'F12',
      title: 'All 5 export checkboxes selected generates ZIP + standalone JSON/XLSX/Images/Videos',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: true, videos: true, xlsx: true, json: true, zip: true } },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
        assert.ok(dl.zipPath && dl.jsonPath && dl.xlsxPath && dl.imageFiles.length > 0 && dl.videoFiles.length > 0);
      }
    },
    {
      id: 'T2-F12-03',
      tier: 2,
      feature: 'F12',
      title: 'Images export checked when 0 images scraped completes without crash',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: { images: true, videos: false, xlsx: false, json: true, zip: false } },
          verifyOpts: { expectJson: true, noImages: true },
          headed
        });
        assert.equal(dl.imageFiles.length, 0);
      }
    },
    {
      id: 'T2-F12-04',
      tier: 2,
      feature: 'F12',
      title: 'Videos export checked when only stream_only_non_direct exists writes 0 corrupt MP4s',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: { images: false, videos: true, xlsx: false, json: true, zip: false } },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(dl.videoFiles.length <= 1);
      }
    },
    {
      id: 'T2-F12-05',
      tier: 2,
      feature: 'F12',
      title: 'Export button disabled in idle state before any posts are scraped',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/shortpage2026/'));
          const sp = await session.openSidePanel();
          const exportBtn = sp.getByRole('button', { name: /export|download|ส่งออก/i }).first();
          assert.equal(await exportBtn.isEnabled(), false);
        }, { headed });
      }
    },

    // F13 Boundary (5)
    {
      id: 'T2-F13-01',
      tier: 2,
      feature: 'F13',
      title: 'Rapid double-click on Start starts only 1 session cleanly',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/shortpage2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 2 });
          const startBtn = sp.getByRole('button', { name: /^start|เริ่ม/i }).first();
          await startBtn.dblclick();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.equal(snap.scrapedPosts.length, 2);
        }, { headed });
      }
    },
    {
      id: 'T2-F13-02',
      tier: 2,
      feature: 'F13',
      title: 'Pause during album/comment scan and Resume completes without losing post index',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 800));
            await session.clickPause();
            await session.waitForStatus(['paused'], 10000);
            await session.clickResume();
          },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.deepEqual(verification.dataJson.posts.map((p) => p.post_index), [1, 2, 3, 4]);
      }
    },
    {
      id: 'T2-F13-03',
      tier: 2,
      feature: 'F13',
      title: 'Closing target Facebook tab mid-scrape transitions cleanly without hung SW',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'end', options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' } });
          await session.clickStart();
          await session.waitForStatus(['running'], 10000);
          await session.fbPage.close();
          const snap = await session.waitForStatus(['error', 'completed', 'stopped'], 20000);
          assert.ok(['error', 'completed', 'stopped'].includes(snap.sessionState.status));
        }, { headed });
      }
    },
    {
      id: 'T2-F13-04',
      tier: 2,
      feature: 'F13',
      title: 'Clear clicked after Stop empties scrapedPosts and resets status to idle',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'end', options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' } });
          await session.clickStart();
          await new Promise((r) => setTimeout(r, 700));
          await session.clickStop();
          await session.waitForStatus(['completed', 'stopped'], 15000);
          await session.clickClear();
          const snap = await session.waitForStatus(['idle'], 10000);
          assert.equal((snap.scrapedPosts || []).length, 0);
        }, { headed });
      }
    },
    {
      id: 'T2-F13-05',
      tier: 2,
      feature: 'F13',
      title: 'Reloading Side Panel mid-scrape re-hydrates live telemetry to completion',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' } });
          await session.clickStart();
          await session.waitForStatus(['running'], 10000);
          await session.reloadSidePanel();
          const snap = await session.waitForStatus(['completed'], 45000);
          assert.equal(snap.scrapedPosts.length, 6);
        }, { headed });
      }
    },

    // F14 Boundary (5)
    {
      id: 'T2-F14-01',
      tier: 2,
      feature: 'F14',
      title: 'Special-char long post_id sanitized to safeId <= 32 chars identically across outputs',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 9, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true },
          headed
        });
        const img9 = verification.dataJson.media_manifest.find((m) => m.post_index === 9 && m.media_type === 'image');
        assert.ok(img9, 'Expected image media item for post 9');
        const seg = img9.relative_path.split('/')[2];
        const safePart = seg.replace(/^post_\d{3}_/, '');
        assert.ok(safePart.length > 0 && safePart.length <= 32 && /^[a-zA-Z0-9_]+$/.test(safePart), `Invalid safeId: ${safePart}`);
      }
    },
    {
      id: 'T2-F14-02',
      tier: 2,
      feature: 'F14',
      title: 'Multiple images, comment images, and videos in same run never collide',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
        const rels = verification.dataJson.media_manifest.map((m) => m.relative_path).filter(Boolean);
        assert.equal(new Set(rels).size, rels.length);
      }
    },
    {
      id: 'T2-F14-03',
      tier: 2,
      feature: 'F14',
      title: 'HTTP 404 image recorded as failed while valid sibling image succeeds',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 8, toggles: { ...ALL_TRUE_TOGGLES, comments: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true },
          headed
        });
        const failed404 = verification.dataJson.media_manifest.find((m) => String(m.source_url).includes('404_missing.jpg'));
        assert.ok(failed404 && failed404.download_status === 'failed' && failed404.relative_path === null);
      }
    },
    {
      id: 'T2-F14-04',
      tier: 2,
      feature: 'F14',
      title: 'HTML login wall served at .mp4 URL rejected by MIME check without fake MP4',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 8, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        const htmlVid = verification.dataJson.media_manifest.find((m) => String(m.source_url).includes('html_wall.mp4'));
        assert.ok(htmlVid && htmlVid.download_status === 'failed' && htmlVid.relative_path === null);
      }
    },
    {
      id: 'T2-F14-05',
      tier: 2,
      feature: 'F14',
      title: 'IndexedDB binary staging handles multi-batch albums and videos without quota error',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
      }
    },

    // F15 Boundary (5)
    {
      id: 'T2-F15-01',
      tier: 2,
      feature: 'F15',
      title: 'JSON preserves Thai, Emoji, quotes, and special characters cleanly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.match(verification.dataJson.posts[6].text, /"quotes"/);
      }
    },
    {
      id: 'T2-F15-02',
      tier: 2,
      feature: 'F15',
      title: 'Empty feed generates valid JSON with empty posts[] and summary.total_posts === 0',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/emptygroup2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 0, maxPosts: 0 },
          headed
        });
        assert.equal(verification.dataJson.summary.total_posts, 0);
        assert.deepEqual(verification.dataJson.media_manifest, []);
      }
    },
    {
      id: 'T2-F15-03',
      tier: 2,
      feature: 'F15',
      title: 'Multi-level depth 0, 1, 2 comment tree validates parent_comment_id links',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(verification.dataJson.posts[3].comments.some((c) => c.depth === 2));
      }
    },
    {
      id: 'T2-F15-04',
      tier: 2,
      feature: 'F15',
      title: 'Cross-origin fbcdn.net URLs retained accurately in source_url',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(verification.dataJson.media_manifest.some((m) => m.source_url.startsWith('https://scontent.fbcdn.net')));
        assert.ok(verification.dataJson.media_manifest.some((m) => m.source_url.startsWith('https://video.fbcdn.net')));
      }
    },
    {
      id: 'T2-F15-05',
      tier: 2,
      feature: 'F15',
      title: 'scrape_config snapshot in data.json matches pre-start config',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, links: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.equal(verification.dataJson.scrape_config.stopMode, 'count');
        assert.equal(verification.dataJson.scrape_config.targetCount, 2);
        assert.equal(verification.dataJson.scrape_config.toggles.links, false);
      }
    },

    // F16 Boundary (5)
    {
      id: 'T2-F16-01',
      tier: 2,
      feature: 'F16',
      title: '>32,767-char Post 1001012 truncated cleanly to <= 32,767 chars in XLSX',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, minPosts: 12, maxPosts: 12 },
          headed
        });
      }
    },
    {
      id: 'T2-F16-02',
      tier: 2,
      feature: 'F16',
      title: 'XML-unsafe chars (& < > " \') survive XLSX XML escaping cleanly',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
      }
    },
    {
      id: 'T2-F16-03',
      tier: 2,
      feature: 'F16',
      title: 'Empty Comments & Media_Index still emit valid header rows in XLSX',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/emptygroup2026/',
          config: { stopMode: 'end', exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        assert.equal(verification.parsedSheets.Comments.length, 1);
        assert.equal(verification.parsedSheets.Media_Index.length, 1);
      }
    },
    {
      id: 'T2-F16-04',
      tier: 2,
      feature: 'F16',
      title: 'XLSX OOXML row/column indices stay strictly sequential over 100+ comment rows',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 0 }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        assert.ok(verification.parsedSheets.Comments.length > 100);
      }
    },
    {
      id: 'T2-F16-05',
      tier: 2,
      feature: 'F16',
      title: 'Leading formula character (=SUM(1,2)) stored safely as string cell in XLSX',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        const flat = verification.parsedSheets.Posts.flat().join(' ');
        assert.match(flat, /=SUM\(1,2\)/);
      }
    },

    // F17 Boundary (5)
    {
      id: 'T2-F17-01',
      tier: 2,
      feature: 'F17',
      title: 'UTF-8 content inside ZIP preserves CRC32 and exact encoding',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 2, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true },
          headed
        });
      }
    },
    {
      id: 'T2-F17-02',
      tier: 2,
      feature: 'F17',
      title: 'ZIP packaging multiple images and MP4 video has zero truncation',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
      }
    },
    {
      id: 'T2-F17-03',
      tier: 2,
      feature: 'F17',
      title: 'Re-exporting twice with different selections keeps staged media intact',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: false, videos: false, xlsx: false, json: true, zip: false } });
          await session.clickStart();
          await session.waitForStatus(['completed'], 30000);
          const dl1 = await session.triggerExportAndCollectDownloads(20000, { images: false, videos: false, xlsx: false, json: true, zip: false });
          assert.ok(dl1.jsonPath);

          await session.configureRun({ exports: ZIP_ONLY_EXPORT });
          const dl2 = await session.triggerExportAndCollectDownloads(20000, ZIP_ONLY_EXPORT);
          assert.ok(dl2.zipPath);
        }, { headed });
      }
    },
    {
      id: 'T2-F17-04',
      tier: 2,
      feature: 'F17',
      title: 'ZIP respects excluded optional files when xlsx=false, json=true, zip=true',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: true, videos: false, xlsx: false, json: true, zip: true } },
          verifyOpts: { expectJson: true, expectImages: true },
          headed
        });
        assert.ok(verification.dataJson);
      }
    },
    {
      id: 'T2-F17-05',
      tier: 2,
      feature: 'F17',
      title: 'Export after Pause -> Stop partial session packages partial posts cleanly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 10, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 700));
            await session.clickPause();
            await session.waitForStatus(['paused'], 10000);
            await session.clickStop();
          },
          verifyOpts: { expectJson: true, expectXlsx: true, minPosts: 1 },
          headed
        });
        assert.ok(verification.dataJson.posts.length >= 1 && verification.dataJson.posts.length < 10);
      }
    }
  ];
}
