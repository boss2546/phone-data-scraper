import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchExtensionSession } from '../helpers/extension-driver.mjs';
import { verifyExportPackage } from '../verify_export_package.mjs';

export async function withExtensionSession(fn, options = {}) {
  const session = await launchExtensionSession(options);
  try {
    return await fn(session);
  } finally {
    await session.close();
  }
}

export async function runScrapeFlow(server, { route, config, exportAfter = true, verifyOpts = {}, beforeWait = null, headed } = {}) {
  return withExtensionSession(
    async (session) => {
      await session.openTargetPage(server.url(route));
      await session.openSidePanel();
      if (config) {
        await session.configureRun(config);
      }
      await session.clickStart();
      if (beforeWait) {
        await beforeWait(session);
      }
      const snap = await session.waitForStatus(['completed', 'stopped', 'error'], 60000);
      assert.notEqual(
        snap.sessionState?.status,
        'error',
        `Scrape failed with error: ${snap.sessionState?.error || 'unknown'}`
      );

      let dl = null;
      let verification = null;
      if (exportAfter) {
        dl = await session.triggerExportAndCollectDownloads(30000, config?.exports || null);
        if (dl.zipPath) {
          verification = await verifyExportPackage({
            zipPath: dl.zipPath,
            ...verifyOpts
          });
        } else if (dl.jsonPath || dl.xlsxPath) {
          const standaloneMediaByRelPath = {};
          let skipImageDiskCheck = false;
          let skipVideoDiskCheck = false;

          if (dl.jsonPath) {
            const dj = JSON.parse(fs.readFileSync(dl.jsonPath, 'utf8'));
            const wantImg = Boolean(config?.exports?.images);
            const wantVid = Boolean(config?.exports?.videos);
            skipImageDiskCheck = !wantImg;
            skipVideoDiskCheck = !wantVid;
            const imgPool = [...dl.imageFiles];
            const vidPool = [...dl.videoFiles];
            for (const item of dj.media_manifest || []) {
              if (item.download_status !== 'downloaded' || !item.relative_path) continue;
              if (item.media_type === 'image' && wantImg && imgPool.length > 0) {
                const idx = imgPool.findIndex((p) => fs.statSync(p).size === item.byte_size);
                const chosen = idx >= 0 ? imgPool.splice(idx, 1)[0] : imgPool.shift();
                standaloneMediaByRelPath[item.relative_path] = chosen;
              } else if (item.media_type === 'video' && wantVid && vidPool.length > 0) {
                const idx = vidPool.findIndex((p) => fs.statSync(p).size === item.byte_size);
                const chosen = idx >= 0 ? vidPool.splice(idx, 1)[0] : vidPool.shift();
                standaloneMediaByRelPath[item.relative_path] = chosen;
              }
            }
          }

          verification = await verifyExportPackage({
            dirPath: dl.exportDir,
            jsonPath: dl.jsonPath,
            xlsxPath: dl.xlsxPath,
            standaloneMediaByRelPath,
            skipImageDiskCheck,
            skipVideoDiskCheck,
            ...verifyOpts
          });
        }
        if (verification) {
          assert.equal(
            verification.ok,
            true,
            `Export verification failed: ${verification.errors.join(' | ')}`
          );
        }
      }
      return { snap, dl, verification };
    },
    { headed }
  );
}

export function extractDataJsonFromZipResult(verification) {
  assert.ok(verification && verification.dataJson, 'Expected data.json inside export package');
  return verification.dataJson;
}

export function countAllComments(posts) {
  return (posts || []).reduce((sum, p) => sum + (Array.isArray(p.comments) ? p.comments.length : 0), 0);
}
