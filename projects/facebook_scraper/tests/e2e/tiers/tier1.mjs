import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runScrapeFlow, withExtensionSession } from './common.mjs';
import { verifyExportPackage } from '../verify_export_package.mjs';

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

export function getTier1Tests() {
  return [
    // F1: Context Detection (5)
    {
      id: 'T1-F01-01',
      tier: 1,
      feature: 'F1',
      title: 'Group context detection and metadata',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'group', minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'group');
        assert.match(verification.dataJson.context.source_url, /\/groups\/devthailand2026/);
        assert.match(verification.dataJson.context.source_title, /Dev Thailand 2026/);
      }
    },
    {
      id: 'T1-F01-02',
      tier: 1,
      feature: 'F1',
      title: 'Page context detection and metadata',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'page', minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'page');
        assert.match(verification.dataJson.context.source_title, /TechPulse Thailand/);
      }
    },
    {
      id: 'T1-F01-03',
      tier: 1,
      feature: 'F1',
      title: 'Profile numeric ID context detection',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'profile', minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'profile');
        assert.match(verification.dataJson.context.source_url, /id=100099887766/);
      }
    },
    {
      id: 'T1-F01-04',
      tier: 1,
      feature: 'F1',
      title: 'Profile vanity URL context detection without [role="feed"]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'profile', minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.context.context_type, 'profile');
        assert.match(verification.dataJson.context.source_url, /\/somchai\.dev/);
      }
    },
    {
      id: 'T1-F01-05',
      tier: 1,
      feature: 'F1',
      title: 'XLSX Summary sheet matches data.json context',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'group' },
          headed
        });
        const summaryFlat = verification.parsedSheets.Summary.flat().join(' | ');
        assert.match(summaryFlat, /group/i);
        assert.match(summaryFlat, /Dev Thailand 2026/);
        assert.match(summaryFlat, /\/groups\/devthailand2026/);
      }
    },

    // F2: Sequential Post Scanner & Deduplication (5)
    {
      id: 'T1-F02-01',
      tier: 1,
      feature: 'F2',
      title: 'Sequential post_index 1..5 in top-to-bottom feed order',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 5, maxPosts: 5 },
          headed
        });
        const posts = verification.dataJson.posts;
        assert.deepEqual(posts.map((p) => p.post_index), [1, 2, 3, 4, 5]);
        assert.equal(posts[0].post_id, '1001001');
        assert.equal(posts[1].post_id, '1001002');
      }
    },
    {
      id: 'T1-F02-02',
      tier: 1,
      feature: 'F2',
      title: 'Nested comment role="article" nodes not promoted to posts[]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: ALL_TRUE_TOGGLES, options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 10 }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 5);
        for (const p of verification.dataJson.posts) {
          assert.ok(!String(p.post_id).startsWith('c_'), `Comment promoted as post: ${p.post_id}`);
        }
      }
    },
    {
      id: 'T1-F02-03',
      tier: 1,
      feature: 'F2',
      title: 'Unique canonical post_id and post_url on Page feed',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const ids = new Set(verification.dataJson.posts.map((p) => p.post_id));
        assert.equal(ids.size, 4);
        for (const p of verification.dataJson.posts) {
          assert.ok(p.post_url && p.post_url.includes('/TechPulseTH/'), `Invalid post_url: ${p.post_url}`);
        }
      }
    },
    {
      id: 'T1-F02-04',
      tier: 1,
      feature: 'F2',
      title: 'ProfileTimeline extraction without [role="feed"]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'profile', minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 3);
      }
    },
    {
      id: 'T1-F02-05',
      tier: 1,
      feature: 'F2',
      title: 'Hover-for-href timestamp reveals canonical permalink on Post 1001008',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 8, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 8, maxPosts: 8 },
          headed
        });
        const p8 = verification.dataJson.posts.find((p) => p.post_id === '1001008' || String(p.post_url).includes('1001008'));
        assert.ok(p8, 'Post 1001008 not found');
        assert.match(p8.post_url || '', /\/groups\/devthailand2026\/posts\/1001008/);
      }
    },

    // F3: "See More" Expansion (5)
    {
      id: 'T1-F03-01',
      tier: 1,
      feature: 'F3',
      title: 'English See more expansion on Group Post 1001002',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        const p2 = verification.dataJson.posts[1];
        assert.match(p2.text, /Check our release notes at https:\/\/nodejs\.org\/en\/blog/);
      }
    },
    {
      id: 'T1-F03-02',
      tier: 1,
      feature: 'F3',
      title: 'Thai ดูเพิ่มเติม expansion on Page Post 2002002',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        const p2 = verification.dataJson.posts[1];
        assert.match(p2.text, /และการประมวลผลภาษาไทยอย่างแม่นยำ/);
      }
    },
    {
      id: 'T1-F03-03',
      tier: 1,
      feature: 'F3',
      title: 'Hidden link behind See more extracted in links[]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, links: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        const linksStr = JSON.stringify(verification.dataJson.posts[1].links || []);
        assert.match(linksStr, /nodejs\.org\/en\/blog/);
      }
    },
    {
      id: 'T1-F03-04',
      tier: 1,
      feature: 'F3',
      title: 'Comment ดูเพิ่มเติม expansion on Group Post 1001004',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        const allText = (p4.comments || []).map((c) => c.text).join('\n');
        assert.match(allText, /จนครบถ้วนสมบูรณ์ 100%/);
      }
    },
    {
      id: 'T1-F03-05',
      tier: 1,
      feature: 'F3',
      title: 'Short untruncated post without See more extracts cleanly',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.match(verification.dataJson.posts[0].text, /Welcome to Dev Thailand 2026/);
      }
    },

    // F4: Media Viewer & Album Extraction (5)
    {
      id: 'T1-F04-01',
      tier: 1,
      feature: 'F4',
      title: 'Collects full-res scontent image and excludes avatar/emoji/rsrc noise',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectImages: true, minPosts: 1, maxPosts: 1 },
          headed
        });
        const imgs = verification.dataJson.media_manifest.filter((m) => m.media_type === 'image');
        assert.equal(imgs.length, 1);
        assert.match(imgs[0].source_url, /\/v\/img_01\.jpg/);
      }
    },
    {
      id: 'T1-F04-02',
      tier: 1,
      feature: 'F4',
      title: 'Opens +2 album lightbox and collects all 5 images',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectImages: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        const p2Imgs = verification.dataJson.media_manifest.filter((m) => m.post_index === 2 && m.media_type === 'image' && m.download_status === 'downloaded');
        assert.equal(p2Imgs.length, 5);
      }
    },
    {
      id: 'T1-F04-03',
      tier: 1,
      feature: 'F4',
      title: 'Traverses Thai-labeled lightbox (รูปภาพถัดไป / ปิด) on Page',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectImages: true, minPosts: 2, maxPosts: 2 },
          headed
        });
        const p2Imgs = verification.dataJson.media_manifest.filter((m) => m.post_index === 2 && m.media_type === 'image' && m.download_status === 'downloaded');
        assert.equal(p2Imgs.length, 5);
      }
    },
    {
      id: 'T1-F04-04',
      tier: 1,
      feature: 'F4',
      title: 'Resolves progressive MP4 via GraphQL/React despite blob: DOM src',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: true, downloadDirectVideos: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectVideos: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        const vids = verification.dataJson.media_manifest.filter((m) => m.media_type === 'video' && m.download_status === 'downloaded');
        assert.equal(vids.length, 1);
        assert.match(vids[0].source_url, /sample_hd\.mp4|sample_sd\.mp4/);
      }
    },
    {
      id: 'T1-F04-05',
      tier: 1,
      feature: 'F4',
      title: 'Detects MSE blob: stream-only video without crash',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: true, downloadDirectVideos: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 5, maxPosts: 5 },
          headed
        });
        const streamOnly = verification.dataJson.media_manifest.filter((m) => m.post_index === 5 && m.download_status === 'stream_only_non_direct');
        assert.equal(streamOnly.length, 1);
        assert.equal(streamOnly[0].relative_path, null);
      }
    },

    // F5: Comments & Nested Replies (5)
    {
      id: 'T1-F05-01',
      tier: 1,
      feature: 'F5',
      title: 'Switches Most relevant -> All comments and extracts top-level comments',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false, switchAllComments: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        const depth0 = p4.comments.filter((c) => c.depth === 0);
        assert.ok(depth0.length >= 5, `Expected >= 5 depth-0 comments, got ${depth0.length}`);
      }
    },
    {
      id: 'T1-F05-02',
      tier: 1,
      feature: 'F5',
      title: 'Clicks View more comments pagination and extracts unique comment_id',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        const depth0 = p4.comments.filter((c) => c.depth === 0);
        assert.equal(depth0.length, 7);
        assert.equal(new Set(p4.comments.map((c) => c.comment_id)).size, p4.comments.length);
      }
    },
    {
      id: 'T1-F05-03',
      tier: 1,
      feature: 'F5',
      title: 'Expands View 3 replies with parent_comment_id and depth >= 1',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false, nestedReplies: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        const replies = p4.comments.filter((c) => c.depth >= 1);
        assert.ok(replies.length >= 3, `Expected >= 3 replies, got ${replies.length}`);
        assert.ok(replies.some((r) => r.parent_comment_id));
      }
    },
    {
      id: 'T1-F05-04',
      tier: 1,
      feature: 'F5',
      title: 'Expands Thai nested replies (ดูการตอบกลับ 3 รายการ) on Page',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false, nestedReplies: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        const p2 = verification.dataJson.posts[1];
        const replies = p2.comments.filter((c) => c.depth >= 1);
        assert.ok(replies.length >= 2);
        assert.match(replies.map((r) => r.text).join(' '), /ขอบคุณ/);
      }
    },
    {
      id: 'T1-F05-05',
      tier: 1,
      feature: 'F5',
      title: 'Captures comment image in media_manifest and comment link',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectImages: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const cmtMedia = verification.dataJson.media_manifest.filter((m) => m.parent_type === 'comment' && m.comment_id);
        assert.ok(cmtMedia.length >= 1, 'Expected at least 1 comment image in media_manifest');
        const p4 = verification.dataJson.posts[3];
        const hasLink = p4.comments.some((c) => JSON.stringify(c.links || []).includes('example.org/docs'));
        assert.ok(hasLink, 'Expected comment external link');
      }
    },

    // F6: Auto-Scroll Engine (5)
    {
      id: 'T1-F06-01',
      tier: 1,
      feature: 'F6',
      title: 'Scrolls incrementally to load Batch 2 for count=8',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 8, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 8, maxPosts: 8 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 8);
      }
    },
    {
      id: 'T1-F06-02',
      tier: 1,
      feature: 'F6',
      title: 'Scrolls across all 3 batches (12 posts) in end mode without skipping',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 12);
      }
    },
    {
      id: 'T1-F06-03',
      tier: 1,
      feature: 'F6',
      title: 'Waits for 2200ms progressbar spinner on slownet2026',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 4);
      }
    },
    {
      id: 'T1-F06-04',
      tier: 1,
      feature: 'F6',
      title: 'Lightbox close preserves scroll and continues scanning Post 3+',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false, videos: false, openPhotoViewer: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.deepEqual(
          verification.dataJson.posts.map((p) => p.post_id),
          ['1001001', '1001002', '1001003', '1001004']
        );
      }
    },
    {
      id: 'T1-F06-05',
      tier: 1,
      feature: 'F6',
      title: 'scrollSpeed fast vs safe both complete multi-batch scan cleanly',
      run: async ({ server, headed }) => {
        const tFast0 = Date.now();
        await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const fastDur = Date.now() - tFast0;

        const tSafe0 = Date.now();
        await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        const safeDur = Date.now() - tSafe0;
        assert.ok(safeDur >= fastDur - 500, `Expected safe (${safeDur}ms) >= fast (${fastDur}ms)`);
      }
    },

    // F7: Stop Mode: Post Count (5)
    {
      id: 'T1-F07-01',
      tier: 1,
      feature: 'F7',
      title: 'count=1 stops at exactly 1 post',
      run: async ({ server, headed }) => {
        const { snap, verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 1, maxPosts: 1 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 1);
        assert.ok(snap.sessionState.stopReason);
      }
    },
    {
      id: 'T1-F07-02',
      tier: 1,
      feature: 'F7',
      title: 'count=3 stops at exactly 3 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 3);
      }
    },
    {
      id: 'T1-F07-03',
      tier: 1,
      feature: 'F7',
      title: 'count=7 crosses Batch 1 -> Batch 2 and stops at 7',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 7, maxPosts: 7 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 7);
      }
    },
    {
      id: 'T1-F07-04',
      tier: 1,
      feature: 'F7',
      title: 'Page feed count=5 stops at 5 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'page', minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 5);
      }
    },
    {
      id: 'T1-F07-05',
      tier: 1,
      feature: 'F7',
      title: 'Profile feed count=4 stops at 4 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'profile', minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 4);
      }
    },

    // F8: Stop Mode: End of Feed (5)
    {
      id: 'T1-F08-01',
      tier: 1,
      feature: 'F8',
      title: 'Group end mode collects all 12 posts and stops on End of results',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 12);
      }
    },
    {
      id: 'T1-F08-02',
      tier: 1,
      feature: 'F8',
      title: 'Page end mode collects all 8 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'page', minPosts: 8, maxPosts: 8 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 8);
      }
    },
    {
      id: 'T1-F08-03',
      tier: 1,
      feature: 'F8',
      title: 'Profile vanity end mode collects all 6 posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.equal(verification.dataJson.posts.length, 6);
      }
    },
    {
      id: 'T1-F08-04',
      tier: 1,
      feature: 'F8',
      title: 'Manual Stop override during end mode preserves scraped posts',
      run: async ({ server, headed }) => {
        const { snap } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'end', toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          exportAfter: false,
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 900));
            await session.clickStop();
          },
          headed
        });
        assert.ok(snap.scrapedPosts.length >= 1 && snap.scrapedPosts.length < 12);
      }
    },
    {
      id: 'T1-F08-05',
      tier: 1,
      feature: 'F8',
      title: 'Session status becomes completed and Export enabled after end mode',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/shortpage2026/'));
          const sp = await session.openSidePanel();
          await session.configureRun({ stopMode: 'end', exports: ZIP_ONLY_EXPORT });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 30000);
          assert.equal(snap.sessionState.status, 'completed');
          const exportBtn = sp.getByRole('button', { name: /export|download|ส่งออก/i }).first();
          assert.equal(await exportBtn.isEnabled(), true);
        }, { headed });
      }
    },

    // F9: Stop Mode: Date/Time Range (5)
    {
      id: 'T1-F09-01',
      tier: 1,
      feature: 'F9',
      title: 'Date range [start, now] includes only recent posts and excludes older posts',
      run: async ({ server, headed }) => {
        const startIso = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'date_range', dateRange: { startIso, upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 1 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(!ids.includes('1001001'), 'Pinned 2025 post should be excluded');
        assert.ok(!ids.includes('1001012'), 'Oct 2026 post should be excluded');
      }
    },
    {
      id: 'T1-F09-02',
      tier: 1,
      feature: 'F9',
      title: 'GraphQL creation_time captured for Group Post 1001003',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        const p3 = verification.dataJson.posts[2];
        assert.ok(p3.timestamp_iso && p3.timestamp_iso.startsWith('2026-11-25'), `Expected 2026-11-25 ISO, got ${p3.timestamp_iso}`);
      }
    },
    {
      id: 'T1-F09-03',
      tier: 1,
      feature: 'F9',
      title: 'Thai relative dates resolved inside date range on Page',
      run: async ({ server, headed }) => {
        const startIso = new Date(Date.now() - 3 * 86400 * 1000).toISOString();
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: { stopMode: 'date_range', dateRange: { startIso, upToNow: true }, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, context: 'page', minPosts: 4 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(ids.includes('2002002') && ids.includes('2002003') && ids.includes('2002004') && ids.includes('2002005'));
      }
    },
    {
      id: 'T1-F09-04',
      tier: 1,
      feature: 'F9',
      title: 'Explicit bounded endIso window excludes newer and older posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/bumpedgroup2026/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-23T00:00:00Z', endIso: '2026-11-25T23:59:59Z', upToNow: false },
            toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false },
            exports: ZIP_ONLY_EXPORT
          },
          verifyOpts: { expectJson: true, minPosts: 1 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(!ids.includes('5005002'), '2026-11-26 post newer than endIso should be excluded');
        assert.ok(ids.includes('5005003') || ids.includes('5005005'));
      }
    },
    {
      id: 'T1-F09-05',
      tier: 1,
      feature: 'F9',
      title: 'Stops automatically after consecutive older non-pinned posts',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/bumpedgroup2026/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-20T00:00:00Z', upToNow: true },
            toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false },
            exports: ZIP_ONLY_EXPORT
          },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        assert.deepEqual(
          verification.dataJson.posts.map((p) => p.post_id),
          ['5005002', '5005003', '5005005']
        );
      }
    },

    // F10: Scraping Toggles (5)
    {
      id: 'T1-F10-01',
      tier: 1,
      feature: 'F10',
      title: 'comments=false excludes all comments from JSON and XLSX',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, noComments: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.equal(verification.parsedSheets.Comments.length, 1);
      }
    },
    {
      id: 'T1-F10-02',
      tier: 1,
      feature: 'F10',
      title: 'images=false excludes all images from posts and media_manifest',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, noImages: true, minPosts: 3, maxPosts: 3 },
          headed
        });
      }
    },
    {
      id: 'T1-F10-03',
      tier: 1,
      feature: 'F10',
      title: 'videos=false excludes all videos from posts and media_manifest',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, noVideos: true, minPosts: 5, maxPosts: 5 },
          headed
        });
      }
    },
    {
      id: 'T1-F10-04',
      tier: 1,
      feature: 'F10',
      title: 'links=false excludes all links from posts and comments',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, links: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, noLinks: true, minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T1-F10-05',
      tier: 1,
      feature: 'F10',
      title: 'All 4 scraping toggles ON extracts comments, images, videos, and links',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.ok(verification.summary.comments > 0);
        assert.ok(verification.dataJson.posts.some((p) => (p.links || []).length > 0));
      }
    },

    // F11: Team Metadata & Control Options (5)
    {
      id: 'T1-F11-01',
      tier: 1,
      feature: 'F11',
      title: 'authorInfo=false omits author metadata while authorInfo=true includes it',
      run: async ({ server, headed }) => {
        const resOff = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, authorInfo: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOff = resOff.verification.dataJson.posts[0];
        assert.ok(!pOff.author_name && !pOff.author?.name, 'Expected author metadata omitted when authorInfo=false');

        const resOn = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, authorInfo: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOn = resOn.verification.dataJson.posts[0];
        assert.match(pOn.author_name || pOn.author?.name || '', /Somchai Admin/);
      }
    },
    {
      id: 'T1-F11-02',
      tier: 1,
      feature: 'F11',
      title: 'exactTimestamps=false omits normalized exact timestamp while true includes it',
      run: async ({ server, headed }) => {
        const resOff = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, exactTimestamps: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOff = resOff.verification.dataJson.posts[0];
        assert.equal(pOff.timestamp_iso ?? null, null);

        const resOn = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, exactTimestamps: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOn = resOn.verification.dataJson.posts[0];
        assert.ok(
          pOn.timestamp_iso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(pOn.timestamp_iso) && pOn.timestamp_iso.startsWith('2025-06-15'),
          `Expected normalized 2025-06-15 ISO timestamp when exactTimestamps=true, got ${pOn.timestamp_iso}`
        );
      }
    },
    {
      id: 'T1-F11-03',
      tier: 1,
      feature: 'F11',
      title: 'engagementStats=false omits engagement counts while true captures them',
      run: async ({ server, headed }) => {
        const resOff = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, engagementStats: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOff = resOff.verification.dataJson.posts[0];
        assert.ok(!pOff.engagement || pOff.engagement.reactions == null);

        const resOn = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, engagementStats: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const pOn = resOn.verification.dataJson.posts[0];
        assert.equal(pOn.engagement?.reactions, 42);
        assert.equal(pOn.engagement?.shares, 2);
      }
    },
    {
      id: 'T1-F11-04',
      tier: 1,
      feature: 'F11',
      title: 'postContextFlags=false omits is_pinned while true records it',
      run: async ({ server, headed }) => {
        const resOn = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, postContextFlags: true }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.equal(resOn.verification.dataJson.posts[0].is_pinned, true);

        const resOff = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, options: { ...ALL_TRUE_OPTIONS, postContextFlags: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.equal(resOff.verification.dataJson.posts[0].is_pinned ?? null, null);
      }
    },
    {
      id: 'T1-F11-05',
      tier: 1,
      feature: 'F11',
      title: 'openPhotoViewer=false skips album modal; downloadDirectVideos=false skips MP4 download',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 3,
            toggles: { ...ALL_TRUE_TOGGLES, comments: false, openPhotoViewer: false, downloadDirectVideos: false },
            exports: ZIP_ONLY_EXPORT
          },
          verifyOpts: { expectJson: true, minPosts: 3, maxPosts: 3 },
          headed
        });
        const p2Imgs = verification.dataJson.media_manifest.filter((m) => m.post_index === 2 && m.media_type === 'image');
        assert.ok(p2Imgs.length <= 4, `Expected <= 4 visible thumbnails without lightbox, got ${p2Imgs.length}`);
        const vids = verification.dataJson.media_manifest.filter((m) => m.media_type === 'video');
        assert.ok(vids.length >= 1);
        assert.equal(vids[0].relative_path, null);
      }
    },

    // F12: Export Checkboxes (5)
    {
      id: 'T1-F12-01',
      tier: 1,
      feature: 'F12',
      title: 'JSON only checked downloads data.json only',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: false, videos: false, xlsx: false, json: true, zip: false } },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(dl.jsonPath);
        assert.equal(dl.xlsxPath, null);
        assert.equal(dl.zipPath, null);
      }
    },
    {
      id: 'T1-F12-02',
      tier: 1,
      feature: 'F12',
      title: 'Excel only checked downloads workbook.xlsx only',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: false, videos: false, xlsx: true, json: false, zip: false } },
          verifyOpts: { expectXlsx: true },
          headed
        });
        assert.ok(dl.xlsxPath);
        assert.equal(dl.jsonPath, null);
        assert.equal(dl.zipPath, null);
      }
    },
    {
      id: 'T1-F12-03',
      tier: 1,
      feature: 'F12',
      title: 'Combined/All (.zip) only checked downloads ZIP containing JSON, XLSX, media',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
        assert.ok(dl.zipPath);
        assert.equal(dl.jsonPath, null);
      }
    },
    {
      id: 'T1-F12-04',
      tier: 1,
      feature: 'F12',
      title: 'Images + JSON checked downloads standalone JSON and image files, no videos',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: true, videos: false, xlsx: false, json: true, zip: false } },
          verifyOpts: { expectJson: true },
          headed
        });
        assert.ok(dl.jsonPath);
        assert.ok(dl.imageFiles.length >= 1);
        assert.equal(dl.videoFiles.length, 0);
        assert.equal(dl.zipPath, null);
      }
    },
    {
      id: 'T1-F12-05',
      tier: 1,
      feature: 'F12',
      title: 'Videos + Excel checked downloads standalone XLSX and MP4 video files',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: false, videos: true, xlsx: true, json: false, zip: false } },
          verifyOpts: { expectXlsx: true },
          headed
        });
        assert.ok(dl.xlsxPath);
        assert.ok(dl.videoFiles.length >= 1);
        assert.equal(dl.imageFiles.length, 0);
      }
    },

    // F13: Session Controls & Live Telemetry (5)
    {
      id: 'T1-F13-01',
      tier: 1,
      feature: 'F13',
      title: 'Start updates status badge, counters, and activity log live',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES });
          await session.clickStart();
          const snap = await session.waitForStatus(['completed'], 45000);
          const ui = await session.getUiTelemetry();
          assert.ok(ui.statusText.length > 0);
          assert.ok(ui.logText.length > 0 || (snap.sessionState.logs || []).length > 0);
        }, { headed });
      }
    },
    {
      id: 'T1-F13-02',
      tier: 1,
      feature: 'F13',
      title: 'Pause then Resume completes remaining posts cleanly',
      run: async ({ server, headed }) => {
        const { snap } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 6, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 700));
            await session.clickPause();
            const paused = await session.waitForStatus(['paused'], 10000);
            assert.equal(paused.sessionState.status, 'paused');
            await session.clickResume();
          },
          verifyOpts: { expectJson: true, minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.equal(snap.scrapedPosts.length, 6);
      }
    },
    {
      id: 'T1-F13-03',
      tier: 1,
      feature: 'F13',
      title: 'Stop mid-scrape retains partial scraped posts',
      run: async ({ server, headed }) => {
        const { snap } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 12, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'safe' }, exports: ZIP_ONLY_EXPORT },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 800));
            await session.clickStop();
          },
          exportAfter: false,
          headed
        });
        assert.ok(snap.scrapedPosts.length >= 1 && snap.scrapedPosts.length < 12);
      }
    },
    {
      id: 'T1-F13-04',
      tier: 1,
      feature: 'F13',
      title: 'Clear resets counters, posts, and returns status to idle',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 1 });
          await session.clickStart();
          await session.waitForStatus(['completed'], 30000);
          await session.clickClear();
          const snap = await session.waitForStatus(['idle'], 10000);
          assert.equal((snap.scrapedPosts || []).length, 0);
        }, { headed });
      }
    },
    {
      id: 'T1-F13-05',
      tier: 1,
      feature: 'F13',
      title: 'Closing and reopening Side Panel restores session state and config',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false } });
          await session.clickStart();
          await session.waitForStatus(['completed'], 30000);
          await session.closeSidePanel();
          await session.openSidePanel();
          const ui = await session.getUiTelemetry();
          assert.match(ui.statusText, /completed|done|เสร็จ/i);
        }, { headed });
      }
    },

    // F14: Deterministic Media & Path Linkage (5)
    {
      id: 'T1-F14-01',
      tier: 1,
      feature: 'F14',
      title: 'Post image deterministic relative path matches contract',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true },
          headed
        });
        const img = verification.dataJson.media_manifest.find((m) => m.media_type === 'image');
        assert.match(img.relative_path, /^media\/images\/post_001_1001001\/img_01\.jpg$/);
      }
    },
    {
      id: 'T1-F14-02',
      tier: 1,
      feature: 'F14',
      title: 'Comment image deterministic relative path with non-null comment_id',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true },
          headed
        });
        const cmtImg = verification.dataJson.media_manifest.find((m) => m.parent_type === 'comment' && m.media_type === 'image');
        assert.ok(cmtImg);
        assert.match(cmtImg.relative_path, /^media\/images\/post_004_1001004\/cmt_\d{3}_img_01\.png$/);
      }
    },
    {
      id: 'T1-F14-03',
      tier: 1,
      feature: 'F14',
      title: 'Post direct MP4 deterministic path with ftyp magic bytes',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectVideos: true },
          headed
        });
        const vid = verification.dataJson.media_manifest.find((m) => m.media_type === 'video' && m.download_status === 'downloaded');
        assert.match(vid.relative_path, /^media\/videos\/post_003_1001003\/vid_01\.mp4$/);
      }
    },
    {
      id: 'T1-F14-04',
      tier: 1,
      feature: 'F14',
      title: 'Non-direct blob video recorded with relative_path=null and reason',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 5, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        const streamItem = verification.dataJson.media_manifest.find((m) => m.download_status === 'stream_only_non_direct');
        assert.ok(streamItem);
        assert.equal(streamItem.relative_path, null);
        assert.ok(streamItem.source_url && streamItem.error_or_reason);
      }
    },
    {
      id: 'T1-F14-05',
      tier: 1,
      feature: 'F14',
      title: 'Cross-file media_id join parity between data.json and Media_Index',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
      }
    },

    // F15: AI-Agent JSON Builder (5)
    {
      id: 'T1-F15-01',
      tier: 1,
      feature: 'F15',
      title: 'data.json contains all required top-level schema keys',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        for (const k of ['schema_version', 'exported_at', 'context', 'scrape_config', 'summary', 'posts', 'media_manifest']) {
          assert.ok(k in verification.dataJson, `Missing ${k}`);
        }
      }
    },
    {
      id: 'T1-F15-02',
      tier: 1,
      feature: 'F15',
      title: 'summary counts match nested posts/comments/media totals',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: ALL_TRUE_TOGGLES, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
      }
    },
    {
      id: 'T1-F15-03',
      tier: 1,
      feature: 'F15',
      title: 'Nested posts[].comments[] tree fields validated',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p4 = verification.dataJson.posts[3];
        assert.ok(p4.comments.some((c) => c.depth === 0 && c.comment_id && c.text));
        assert.ok(p4.comments.some((c) => c.depth >= 1 && c.parent_comment_id));
      }
    },
    {
      id: 'T1-F15-04',
      tier: 1,
      feature: 'F15',
      title: 'External links & l.facebook.com wrapped URLs captured in links[]',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const linksStr = JSON.stringify(verification.dataJson.posts[1].links || []);
        assert.match(linksStr, /developer\.chrome\.com/);
      }
    },
    {
      id: 'T1-F15-05',
      tier: 1,
      feature: 'F15',
      title: 'UTF-8 Thai and Emoji preserved cleanly in data.json',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true },
          headed
        });
        const p7 = verification.dataJson.posts[6];
        assert.match(p7.text, /ทดสอบภาษาไทย 🚀🔥/);
      }
    },

    // F16: Excel Workbook (.xlsx) Builder (5)
    {
      id: 'T1-F16-01',
      tier: 1,
      feature: 'F16',
      title: 'workbook.xlsx is valid OOXML ZIP with Summary, Posts, Comments, Media_Index',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        assert.deepEqual(verification.summary.sheets.sort(), ['Comments', 'Media_Index', 'Posts', 'Summary']);
      }
    },
    {
      id: 'T1-F16-02',
      tier: 1,
      feature: 'F16',
      title: 'Posts sheet rows match data.json posts.length',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T1-F16-03',
      tier: 1,
      feature: 'F16',
      title: 'Comments sheet rows match total comments and replies',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 4, toggles: { ...ALL_TRUE_TOGGLES, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
      }
    },
    {
      id: 'T1-F16-04',
      tier: 1,
      feature: 'F16',
      title: 'Media_Index sheet contains exact linkage columns and rows',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
      }
    },
    {
      id: 'T1-F16-05',
      tier: 1,
      feature: 'F16',
      title: 'UTF-8 Thai/Emoji and XML special characters survive XLSX parsing',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 7, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false, videos: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
        const postsXmlText = verification.parsedSheets.Posts.flat().join(' ');
        assert.match(postsXmlText, /ทดสอบภาษาไทย 🚀🔥/);
        assert.match(postsXmlText, /<script>alert\(1\)<\/script>/);
      }
    },

    // F17: ZIP Packager & Individual Exports (5)
    {
      id: 'T1-F17-01',
      tier: 1,
      feature: 'F17',
      title: 'ZIP entries pass CRC32 and decompression',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 2, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true },
          headed
        });
      }
    },
    {
      id: 'T1-F17-02',
      tier: 1,
      feature: 'F17',
      title: 'ZIP contents include data.json, workbook.xlsx, and media/**',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY_EXPORT },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true },
          headed
        });
        assert.ok(verification.summary.zipEntries >= 4);
      }
    },
    {
      id: 'T1-F17-03',
      tier: 1,
      feature: 'F17',
      title: 'Standalone data.json download works when zip=false, json=true',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: { images: false, videos: false, xlsx: false, json: true, zip: false } },
          verifyOpts: { expectJson: true },
          headed
        });
        const parsed = JSON.parse(fs.readFileSync(dl.jsonPath, 'utf8'));
        assert.equal(parsed.posts.length, 1);
      }
    },
    {
      id: 'T1-F17-04',
      tier: 1,
      feature: 'F17',
      title: 'Standalone workbook.xlsx download works when zip=false, xlsx=true',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 1, toggles: { ...ALL_TRUE_TOGGLES, comments: false, images: false }, exports: { images: false, videos: false, xlsx: true, json: false, zip: false } },
          verifyOpts: { expectXlsx: true },
          headed
        });
        const check = await verifyExportPackage({ dirPath: dl.exportDir, xlsxPath: dl.xlsxPath, expectXlsx: true });
        assert.equal(check.ok, true);
      }
    },
    {
      id: 'T1-F17-05',
      tier: 1,
      feature: 'F17',
      title: 'Standalone image and video downloads succeed cleanly',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: { stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: { images: true, videos: true, xlsx: false, json: false, zip: false } },
          exportAfter: true,
          headed
        });
        assert.ok(dl.imageFiles.length >= 1);
        assert.ok(dl.videoFiles.length >= 1);
      }
    }
  ];
}
