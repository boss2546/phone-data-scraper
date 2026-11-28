import assert from 'node:assert/strict';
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
  scrollSpeed: 'normal',
  deduplicateSession: true
};

const ZIP_ONLY = { images: false, videos: false, xlsx: false, json: false, zip: true };

export function getTier4Tests() {
  return [
    {
      id: 'T4-RW-01',
      tier: 4,
      feature: 'RealWorld',
      title: 'Group Full Research Archive (Virtualization + Album + Video + Nested Comments -> .zip)',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 8,
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 25, scrollSpeed: 'fast' },
            exports: ZIP_ONLY
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'group', minPosts: 8, maxPosts: 8 },
          headed
        });
        const dj = verification.dataJson;
        assert.ok(dj.media_manifest.some((m) => m.parent_type === 'comment'));
        assert.ok(dj.media_manifest.some((m) => m.download_status === 'stream_only_non_direct'));
        assert.ok(dj.posts[3].comments.some((c) => c.depth >= 1));
      }
    },
    {
      id: 'T4-RW-02',
      tier: 4,
      feature: 'RealWorld',
      title: 'Group Date-Range Window with Pinned Old Post & Thai BE Timestamp -> .zip',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-18T00:00:00Z', upToNow: true },
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 20, scrollSpeed: 'fast' },
            exports: ZIP_ONLY
          },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'group', minPosts: 4 },
          headed
        });
        const ids = verification.dataJson.posts.map((p) => p.post_id);
        assert.ok(!ids.includes('1001001'), 'Pinned 2025 post must be excluded');
        assert.ok(ids.includes('1001003'), 'Thai BE 2569 post 1001003 must be included');
        assert.ok(!ids.includes('1001012'), 'Oct 2026 post must be excluded');
      }
    },
    {
      id: 'T4-RW-03',
      tier: 4,
      feature: 'RealWorld',
      title: 'Group Viral Thread Audit (120-comment cap + 404/HTML media error resilience -> .zip + json)',
      run: async ({ server, headed }) => {
        const { dl, verification } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 8,
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, maxCommentsPerPost: 20, scrollSpeed: 'fast' },
            exports: { images: true, videos: true, xlsx: true, json: true, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'group', minPosts: 8, maxPosts: 8 },
          headed
        });
        assert.ok(dl.zipPath && dl.jsonPath);
        const p6 = verification.dataJson.posts[5];
        assert.ok(p6.comments.length <= 20 && p6.comments.length > 0);
        const failed404 = verification.dataJson.media_manifest.find((m) => String(m.source_url).includes('404_missing.jpg'));
        const failedHtml = verification.dataJson.media_manifest.find((m) => String(m.source_url).includes('html_wall.mp4'));
        assert.equal(failed404?.download_status, 'failed');
        assert.equal(failedHtml?.download_status, 'failed');
      }
    },
    {
      id: 'T4-RW-04',
      tier: 4,
      feature: 'RealWorld',
      title: 'Page Tech News Full End-of-Feed Harvest -> .zip',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'end',
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' },
            exports: ZIP_ONLY
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'page', minPosts: 8, maxPosts: 8 },
          headed
        });
        assert.match(verification.dataJson.posts[1].text, /และการประมวลผลภาษาไทยอย่างแม่นยำ/);
        assert.ok(verification.dataJson.posts[1].comments.some((c) => c.depth >= 1));
      }
    },
    {
      id: 'T4-RW-05',
      tier: 4,
      feature: 'RealWorld',
      title: 'Page Metadata-Only Audit (No Media Files) -> data.json + workbook.xlsx',
      run: async ({ server, headed }) => {
        const { dl, verification } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'count',
            targetCount: 5,
            toggles: { ...ALL_TRUE_TOGGLES, images: false, openPhotoViewer: false, videos: false, downloadDirectVideos: false },
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' },
            exports: { images: false, videos: false, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, noImages: true, noVideos: true, context: 'page', minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.ok(dl.jsonPath && dl.xlsxPath && !dl.zipPath);
        assert.equal(verification.parsedSheets.Media_Index.length, 1);
      }
    },
    {
      id: 'T4-RW-06',
      tier: 4,
      feature: 'RealWorld',
      title: 'Numeric Profile ID Mixed-Media Export -> .zip',
      run: async ({ server, headed }) => {
        const { verification } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: {
            stopMode: 'count',
            targetCount: 5,
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' },
            exports: ZIP_ONLY
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'profile', minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.ok(verification.dataJson.media_manifest.some((m) => m.download_status === 'downloaded' && m.media_type === 'video'));
        assert.ok(verification.dataJson.media_manifest.some((m) => m.download_status === 'stream_only_non_direct'));
      }
    },
    {
      id: 'T4-RW-07',
      tier: 4,
      feature: 'RealWorld',
      title: 'Vanity Profile Timeline (No [role="feed"]) Pause/Resume -> .zip',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: {
            stopMode: 'end',
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'normal' },
            exports: ZIP_ONLY
          },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 800));
            await session.clickPause();
            await session.waitForStatus(['paused'], 10000);
            await session.clickResume();
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
      }
    },
    {
      id: 'T4-RW-08',
      tier: 4,
      feature: 'RealWorld',
      title: 'Multi-Batch Slow-Network Group Recovery -> .zip',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: {
            stopMode: 'end',
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'normal' },
            exports: ZIP_ONLY
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, context: 'group', minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T4-RW-09',
      tier: 4,
      feature: 'RealWorld',
      title: 'Standalone Individual Exports (Images + Videos + XLSX + JSON, No ZIP)',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 4,
            toggles: ALL_TRUE_TOGGLES,
            options: { ...ALL_TRUE_OPTIONS, scrollSpeed: 'fast' },
            exports: { images: true, videos: true, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'group', minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.ok(dl.jsonPath && dl.xlsxPath && dl.imageFiles.length > 0 && dl.videoFiles.length > 0);
        assert.equal(dl.zipPath, null);
      }
    },
    {
      id: 'T4-RW-10',
      tier: 4,
      feature: 'RealWorld',
      title: 'Sequential Multi-Context Session (Group -> Clear -> Page) with zero bleed',
      run: async ({ server, headed }) => {
        await withExtensionSession(async (session) => {
          // 1. Group scrape & export
          await session.openTargetPage(server.url('/groups/devthailand2026/'));
          await session.openSidePanel();
          await session.configureRun({ stopMode: 'count', targetCount: 2, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY });
          await session.clickStart();
          await session.waitForStatus(['completed'], 30000);
          const dl1 = await session.triggerExportAndCollectDownloads(20000, ZIP_ONLY);
          const v1 = await verifyExportPackage({ zipPath: dl1.zipPath, expectJson: true, expectXlsx: true, context: 'group', minPosts: 2, maxPosts: 2 });
          assert.equal(v1.ok, true, v1.errors.join(' | '));

          // 2. Clear & switch to Page
          await session.clickClear();
          await session.waitForStatus(['idle'], 10000);
          await session.openTargetPage(server.url('/TechPulseTH/'));
          await session.configureRun({ stopMode: 'count', targetCount: 3, toggles: { ...ALL_TRUE_TOGGLES, comments: false }, exports: ZIP_ONLY });
          await session.clickStart();
          await session.waitForStatus(['completed'], 30000);
          const dl2 = await session.triggerExportAndCollectDownloads(20000, ZIP_ONLY);
          const v2 = await verifyExportPackage({ zipPath: dl2.zipPath, expectJson: true, expectXlsx: true, context: 'page', minPosts: 3, maxPosts: 3 });
          assert.equal(v2.ok, true, v2.errors.join(' | '));

          // Zero bleed check
          const pageIds = v2.dataJson.posts.map((p) => p.post_id);
          assert.ok(!pageIds.includes('1001001') && !pageIds.includes('1001002'));
        }, { headed });
      }
    }
  ];
}
