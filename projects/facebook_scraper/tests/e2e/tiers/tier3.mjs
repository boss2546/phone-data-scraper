import assert from 'node:assert/strict';
import { runScrapeFlow } from './common.mjs';

export function getTier3Tests() {
  return [
    {
      id: 'T3-PW-01',
      tier: 3,
      feature: 'Pairwise',
      title: 'group + count=3 + all toggles ON + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 3,
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'group', minPosts: 3, maxPosts: 3 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-02',
      tier: 3,
      feature: 'Pairwise',
      title: 'group + end + comments(cap=10,no-replies) + images(no-viewer) + links + json+xlsx',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'end',
            toggles: { comments: true, nestedReplies: false, switchAllComments: false, images: true, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: false, postContextFlags: true, maxCommentsPerPost: 10, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, noVideos: true, context: 'group', minPosts: 12, maxPosts: 12 },
          headed
        });
        assert.ok(dl.jsonPath && dl.xlsxPath && !dl.zipPath);
      }
    },
    {
      id: 'T3-PW-03',
      tier: 3,
      feature: 'Pairwise',
      title: 'group + date_range(10d) + comments+videos(no-images,no-links) + zip+json',
      run: async ({ server, headed }) => {
        const startIso = new Date(Date.now() - 10 * 86400 * 1000).toISOString();
        const { dl } = await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso, upToNow: true },
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: false, openPhotoViewer: false, videos: true, downloadDirectVideos: true, links: false },
            options: { authorInfo: false, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 25, scrollSpeed: 'safe', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: true, zip: true }
          },
          verifyOpts: { expectJson: true, noImages: true, noLinks: true, context: 'group', minPosts: 1 },
          headed
        });
        assert.ok(dl.zipPath && dl.jsonPath);
      }
    },
    {
      id: 'T3-PW-04',
      tier: 3,
      feature: 'Pairwise',
      title: 'page + count=4 + images+videos(url-only)+links(no-comments) + images+json',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'count',
            targetCount: 4,
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: false, links: true },
            options: { authorInfo: true, exactTimestamps: false, engagementStats: true, postContextFlags: false, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: true, videos: false, xlsx: false, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, noComments: true, context: 'page', minPosts: 4, maxPosts: 4 },
          headed
        });
        assert.ok(dl.jsonPath && dl.imageFiles.length >= 1);
      }
    },
    {
      id: 'T3-PW-05',
      tier: 3,
      feature: 'Pairwise',
      title: 'page + end + all toggles ON(cap=50) + all 5 exports checked',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'end',
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 50, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: true, videos: true, xlsx: true, json: true, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'page', minPosts: 8, maxPosts: 8 },
          headed
        });
        assert.ok(dl.zipPath && dl.jsonPath && dl.xlsxPath && dl.imageFiles.length > 0 && dl.videoFiles.length > 0);
      }
    },
    {
      id: 'T3-PW-06',
      tier: 3,
      feature: 'Pairwise',
      title: 'page + date_range(bounded endIso) + comments+images(no-viewer) + xlsx only',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-14T00:00:00Z', endIso: '2026-11-21T23:59:59Z', upToNow: false },
            toggles: { comments: true, nestedReplies: false, switchAllComments: true, images: true, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: false },
            options: { authorInfo: false, exactTimestamps: true, engagementStats: false, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: false },
            exports: { images: false, videos: false, xlsx: true, json: false, zip: false }
          },
          verifyOpts: { expectXlsx: true },
          headed
        });
        assert.ok(dl.xlsxPath && !dl.jsonPath && !dl.zipPath);
      }
    },
    {
      id: 'T3-PW-07',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_id + count=3 + toggles(T/T/F/T/T/T/T/T) + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: {
            stopMode: 'count',
            targetCount: 3,
            toggles: { comments: true, nestedReplies: true, switchAllComments: false, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, context: 'profile', minPosts: 3, maxPosts: 3 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-08',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_id + end + videos only + videos+json',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: {
            stopMode: 'end',
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: false, openPhotoViewer: false, videos: true, downloadDirectVideos: true, links: false },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: false, postContextFlags: false, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: true, xlsx: false, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, noComments: true, noImages: true, noLinks: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.ok(dl.jsonPath && dl.videoFiles.length >= 1);
      }
    },
    {
      id: 'T3-PW-09',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_id + date_range(TH BE) + comments+images(no-viewer)+links + images+xlsx',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-23T00:00:00Z', upToNow: true },
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 15, scrollSpeed: 'safe', deduplicateSession: true },
            exports: { images: true, videos: false, xlsx: true, json: false, zip: false }
          },
          verifyOpts: { expectXlsx: true },
          headed
        });
        assert.ok(dl.xlsxPath && dl.imageFiles.length >= 1);
      }
    },
    {
      id: 'T3-PW-10',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_vanity + count=4 + all toggles ON + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: {
            stopMode: 'count',
            targetCount: 4,
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'profile', minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-11',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_vanity + end + comments(cap=5)+links + metadata OFF + json only',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: {
            stopMode: 'end',
            toggles: { comments: true, nestedReplies: false, switchAllComments: false, images: false, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: true },
            options: { authorInfo: false, exactTimestamps: false, engagementStats: false, postContextFlags: false, maxCommentsPerPost: 5, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, noImages: true, noVideos: true, context: 'profile', minPosts: 6, maxPosts: 6 },
          headed
        });
        assert.ok(dl.jsonPath && !dl.zipPath && !dl.xlsxPath);
      }
    },
    {
      id: 'T3-PW-12',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_vanity + date_range + images+videos(url-only) + xlsx+json',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/somchai.dev',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-21T00:00:00Z', upToNow: true },
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: false, links: false },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, noComments: true, noLinks: true, context: 'profile', minPosts: 3 },
          headed
        });
        assert.ok(dl.jsonPath && dl.xlsxPath);
      }
    },
    {
      id: 'T3-PW-13',
      tier: 3,
      feature: 'Pairwise',
      title: 'group slownet + end + comments+images+links + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/slownet2026/',
          config: {
            stopMode: 'end',
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: false, downloadDirectVideos: false, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, noVideos: true, context: 'group', minPosts: 4, maxPosts: 4 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-14',
      tier: 3,
      feature: 'Pairwise',
      title: 'group bumped + date_range + images only + json+xlsx',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/bumpedgroup2026/',
          config: {
            stopMode: 'date_range',
            dateRange: { startIso: '2026-11-20T00:00:00Z', upToNow: true },
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: true, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: false },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: false, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, noComments: true, noVideos: true, noLinks: true, context: 'group', minPosts: 3, maxPosts: 3 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-15',
      tier: 3,
      feature: 'Pairwise',
      title: 'group empty + end + all toggles ON + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/emptygroup2026/',
          config: {
            stopMode: 'end',
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'group', minPosts: 0, maxPosts: 0 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-16',
      tier: 3,
      feature: 'Pairwise',
      title: 'page + count=2 + text only (all toggles/options OFF) + xlsx only',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/TechPulseTH/',
          config: {
            stopMode: 'count',
            targetCount: 2,
            toggles: { comments: false, nestedReplies: false, switchAllComments: false, images: false, openPhotoViewer: false, videos: false, downloadDirectVideos: false, links: false },
            options: { authorInfo: false, exactTimestamps: false, engagementStats: false, postContextFlags: false, maxCommentsPerPost: 0, scrollSpeed: 'fast', deduplicateSession: false },
            exports: { images: false, videos: false, xlsx: true, json: false, zip: false }
          },
          verifyOpts: { expectXlsx: true },
          headed
        });
        assert.ok(dl.xlsxPath && !dl.jsonPath);
      }
    },
    {
      id: 'T3-PW-17',
      tier: 3,
      feature: 'Pairwise',
      title: 'group + count=6 (Pause+Resume) + all toggles ON(cap=20) + zip only',
      run: async ({ server, headed }) => {
        await runScrapeFlow(server, {
          route: '/groups/devthailand2026/',
          config: {
            stopMode: 'count',
            targetCount: 6,
            toggles: { comments: true, nestedReplies: true, switchAllComments: true, images: true, openPhotoViewer: true, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 20, scrollSpeed: 'fast', deduplicateSession: true },
            exports: { images: false, videos: false, xlsx: false, json: false, zip: true }
          },
          beforeWait: async (session) => {
            await new Promise((r) => setTimeout(r, 700));
            await session.clickPause();
            await session.waitForStatus(['paused'], 10000);
            await session.clickResume();
          },
          verifyOpts: { expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'group', minPosts: 6, maxPosts: 6 },
          headed
        });
      }
    },
    {
      id: 'T3-PW-18',
      tier: 3,
      feature: 'Pairwise',
      title: 'profile_id + count=5 (openViewer=F, dlVid=T) + images+videos+xlsx+json',
      run: async ({ server, headed }) => {
        const { dl } = await runScrapeFlow(server, {
          route: '/profile.php?id=100099887766',
          config: {
            stopMode: 'count',
            targetCount: 5,
            toggles: { comments: true, nestedReplies: false, switchAllComments: false, images: true, openPhotoViewer: false, videos: true, downloadDirectVideos: true, links: true },
            options: { authorInfo: true, exactTimestamps: true, engagementStats: true, postContextFlags: true, maxCommentsPerPost: 0, scrollSpeed: 'normal', deduplicateSession: true },
            exports: { images: true, videos: true, xlsx: true, json: true, zip: false }
          },
          verifyOpts: { expectJson: true, expectXlsx: true, context: 'profile', minPosts: 5, maxPosts: 5 },
          headed
        });
        assert.ok(dl.jsonPath && dl.xlsxPath && dl.imageFiles.length > 0 && dl.videoFiles.length > 0);
      }
    }
  ];
}
