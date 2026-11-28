import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { E2E_DIR, getPlaywright, getZipJs, resolveChromiumExecutable } from './helpers/deps.mjs';
import { formatDatetimeLocal, launchExtensionSession } from './helpers/extension-driver.mjs';
import { getSyntheticImageBuffer, getSyntheticVideoBuffer } from './mock-fb/media-gen.mjs';
import { startMockFbServer } from './mock-fb/server.mjs';
import { crc32, verifyExportPackage } from './verify_export_package.mjs';

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colName(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildSheetXml(rows) {
  const rowXmls = rows
    .map((cols, rIdx) => {
      const rNum = rIdx + 1;
      const cells = cols
        .map((val, cIdx) => {
          const ref = `${colName(cIdx)}${rNum}`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXmls}</sheetData></worksheet>`;
}

async function buildSyntheticXlsx(sheetsObj) {
  const { ZipWriter, Uint8ArrayWriter, TextReader } = await getZipJs();
  const writer = new ZipWriter(new Uint8ArrayWriter());
  const sheetNames = Object.keys(sheetsObj);

  const overrides = sheetNames
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');
  await writer.add(
    '[Content_Types].xml',
    new TextReader(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${overrides}
</Types>`
    )
  );

  await writer.add(
    '_rels/.rels',
    new TextReader(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
    )
  );

  const wbSheetsXml = sheetNames
    .map((name, i) => `<sheet name="${xmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');
  await writer.add(
    'xl/workbook.xml',
    new TextReader(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${wbSheetsXml}</sheets>
</workbook>`
    )
  );

  const wbRelsXml = sheetNames
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');
  await writer.add(
    'xl/_rels/workbook.xml.rels',
    new TextReader(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsXml}
</Relationships>`
    )
  );

  for (let i = 0; i < sheetNames.length; i++) {
    await writer.add(`xl/worksheets/sheet${i + 1}.xml`, new TextReader(buildSheetXml(sheetsObj[sheetNames[i]])));
  }

  return writer.close();
}

async function buildSyntheticZip(entries) {
  const { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader, TextReader } = await getZipJs();
  const writer = new ZipWriter(new Uint8ArrayWriter());
  for (const [name, content] of Object.entries(entries)) {
    if (typeof content === 'string') {
      await writer.add(name, new TextReader(content));
    } else {
      await writer.add(name, new Uint8ArrayReader(new Uint8Array(content)));
    }
  }
  return writer.close();
}

async function checkMockServerAndDisposableExtension(server) {
  console.log('1) Checking Mock Server + SAN TLS + Chromium + Disposable MV3 Extension...');
  const tmpExtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-disposable-ext-'));

  try {
    fs.writeFileSync(
      path.join(tmpExtDir, 'manifest.json'),
      JSON.stringify(
        {
          manifest_version: 3,
          name: 'E2E SelfCheck Disposable Ext',
          version: '0.0.1',
          permissions: ['storage', 'downloads'],
          host_permissions: ['https://*.facebook.com/*', 'https://*.fbcdn.net/*', 'https://*.fbsbx.com/*'],
          background: { service_worker: 'sw.js', type: 'module' },
          side_panel: { default_path: 'panel.html' },
          content_scripts: [
            { matches: ['https://*.facebook.com/*'], js: ['main.js'], world: 'MAIN', run_at: 'document_start' },
            { matches: ['https://*.facebook.com/*'], js: ['isolated.js'], world: 'ISOLATED', run_at: 'document_idle' }
          ]
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(tmpExtDir, 'main.js'),
      `document.documentElement.dataset.e2eMain = 'ok'; window.__e2eMainHook = true;`
    );
    fs.writeFileSync(
      path.join(tmpExtDir, 'isolated.js'),
      `document.documentElement.dataset.e2eIsolated = 'ok'; chrome.runtime.sendMessage({ type: 'PING', url: location.href });`
    );
    fs.writeFileSync(
      path.join(tmpExtDir, 'sw.js'),
      `chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg.type === 'PING') {
          chrome.storage.local.set({ lastPing: msg.url });
          sendResponse({ ok: true });
          return false;
        }
        if (msg.type === 'FETCH_IMG') {
          fetch(msg.url).then(async (r) => {
            const buf = new Uint8Array(await r.arrayBuffer());
            sendResponse({ ok: r.ok, status: r.status, ct: r.headers.get('content-type'), bytes: buf.length, head: Array.from(buf.slice(0, 3)) });
          }).catch((e) => sendResponse({ ok: false, error: e.message }));
          return true;
        }
        if (msg.type === 'TEST_DL') {
          const b64 = btoa('{"selfCheck":true}');
          chrome.downloads.download({ url: 'data:application/json;base64,' + b64, filename: 'sub/test.json', saveAs: false }, (id) => sendResponse({ id }));
          return true;
        }
        if (msg.type === 'TEST_MULTI_DL') {
          const jsonB64 = btoa('{"multi":true}');
          chrome.downloads.download({ url: 'data:application/json;base64,' + jsonB64, filename: 'multi/data.json', saveAs: false });
          setTimeout(() => {
            chrome.downloads.download({ url: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' + msg.xlsxB64, filename: 'multi/workbook.xlsx', saveAs: false });
          }, 250);
          setTimeout(() => {
            chrome.downloads.download({ url: 'data:application/zip;base64,' + msg.zipB64, filename: 'multi/bundle.zip', saveAs: false });
          }, 550);
          sendResponse({ started: true });
          return false;
        }
        if (msg.type === 'TEST_BURST_DL') {
          const jsonB64 = btoa('{"burst":true}');
          chrome.downloads.download({ url: 'data:application/json;base64,' + jsonB64, filename: 'burst/data.json', saveAs: false });
          setTimeout(() => {
            chrome.downloads.download({ url: 'data:image/jpeg;base64,' + msg.jpgB64, filename: 'burst/img_01.jpg', saveAs: false });
          }, 300);
          sendResponse({ started: true });
          return false;
        }
      });`
    );
    const sampleXlsxBytes = await buildSyntheticXlsx({ Summary: [['k', 'v']], Posts: [['id']], Comments: [['id']], Media_Index: [['id']] });
    const sampleZipBytes = await buildSyntheticZip({ 'data.json': '{"ok":true}' });
    const sampleJpgBytes = getSyntheticImageBuffer('selfcheck_dl.jpg', 'jpg');
    const sampleXlsxB64 = Buffer.from(sampleXlsxBytes).toString('base64');
    const sampleZipB64 = Buffer.from(sampleZipBytes).toString('base64');
    const sampleJpgB64 = Buffer.from(sampleJpgBytes).toString('base64');

    fs.writeFileSync(
      path.join(tmpExtDir, 'panel.html'),
      `<!DOCTYPE html><html><body>
        <h1>SelfCheck Panel</h1>
        <div role="group" aria-label="Stop">
          <label>Stop mode <input id="stopModeInput" type="text" value="date_range"/></label>
          <label>Start date <input id="startDateInput" type="datetime-local"/></label>
          <label>End date <input id="endDateInput" type="datetime-local"/></label>
        </div>
        <button id="exportBtn" type="button">Export</button>
        <script type="module" src="panel.js"></script>
      </body></html>`
    );
    fs.writeFileSync(
      path.join(tmpExtDir, 'panel.js'),
      `window.__panelLoaded = true;
       window.__dlMode = 'TEST_MULTI_DL';
       window.__dlPayloads = ${JSON.stringify({ xlsxB64: sampleXlsxB64, zipB64: sampleZipB64, jpgB64: sampleJpgB64 })};
       document.getElementById('exportBtn').addEventListener('click', () => {
         chrome.runtime.sendMessage({ type: window.__dlMode, ...window.__dlPayloads });
       });`
    );

    const session = await launchExtensionSession({ extensionDir: tmpExtDir, headed: false, acceptDownloads: true });
    try {
      const fbPage = await session.openTargetPage(server.url('/groups/devthailand2026/'));
      await new Promise((r) => setTimeout(r, 400));

      const markers = await fbPage.evaluate(() => ({
        mainAttr: document.documentElement.dataset.e2eMain,
        isolatedAttr: document.documentElement.dataset.e2eIsolated
      }));
      assert.equal(markers.mainAttr, 'ok', 'MAIN world content script did not inject');
      assert.equal(markers.isolatedAttr, 'ok', 'ISOLATED world content script did not inject');

      // Verify page-origin fetch to scontent.fbcdn.net fails CORS
      const pageCors = await fbPage.evaluate(async (url) => {
        try {
          await fetch(url);
          return { blocked: false };
        } catch (err) {
          return { blocked: true, msg: err.message };
        }
      }, `${server.imgOrigin}/v/img_01.jpg`);
      assert.equal(pageCors.blocked, true, 'Page-origin fetch to scontent.fbcdn.net should be blocked by CORS');

      // Verify extension-origin fetch succeeds via host_permissions
      const sp = await session.openSidePanel();
      const panelCheck = await sp.evaluate(async (url) => {
        const res = await fetch(url);
        const buf = new Uint8Array(await res.arrayBuffer());
        return { ok: res.ok, status: res.status, ct: res.headers.get('content-type'), bytes: buf.length, head: Array.from(buf.slice(0, 3)) };
      }, `${server.imgOrigin}/v/img_01.jpg`);
      assert.equal(panelCheck.ok, true);
      assert.deepEqual(panelCheck.head, [0xff, 0xd8, 0xff]);

      // Verify chrome.downloads UUID capture
      const dlStart = Date.now() - 50;
      await sp.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: 'TEST_DL' }, resolve)));
      await new Promise((r) => setTimeout(r, 600));
      const dlItems = await session.sw.evaluate(async (since) => {
        const all = await chrome.downloads.search({});
        return all.filter((d) => Date.parse(d.startTime) >= since).map((d) => ({ state: d.state, filename: d.filename, fileSize: d.fileSize }));
      }, dlStart);
      assert.equal(dlItems.length, 1);
      assert.equal(dlItems[0].state, 'complete');
      assert.ok(fs.existsSync(dlItems[0].filename), `Downloaded UUID file missing: ${dlItems[0].filename}`);

      // Verify staggered multi-download collection (explicit expectedExports: json + xlsx@250ms + zip@550ms)
      const dlMulti = await session.triggerExportAndCollectDownloads(15000, { json: true, xlsx: true, zip: true });
      assert.ok(dlMulti.jsonPath, 'Expected jsonPath in staggered multi-download');
      assert.ok(dlMulti.xlsxPath, 'Expected xlsxPath in staggered multi-download');
      assert.ok(dlMulti.zipPath, 'Expected zipPath in staggered multi-download');
      assert.equal(dlMulti.downloads.length, 3);

      // Verify quiet settle window (800ms) collects staggered burst even when expectedExports is omitted
      await sp.evaluate(() => {
        window.__dlMode = 'TEST_BURST_DL';
      });
      const dlBurst = await session.triggerExportAndCollectDownloads(15000);
      assert.ok(dlBurst.jsonPath, 'Expected jsonPath in burst download');
      assert.equal(dlBurst.imageFiles.length, 1, 'Expected staggered jpg collected within 800ms settle window');

      // Verify configureRun dateRange writes local wall-clock time to End date (not Stop mode)
      await session.configureRun({ dateRange: { startIso: '2026-11-23T00:00:00Z', endIso: '2026-11-24T00:00:00Z' } });
      const dateInputs = await sp.evaluate(() => ({
        stopMode: document.getElementById('stopModeInput').value,
        startVal: document.getElementById('startDateInput').value,
        endVal: document.getElementById('endDateInput').value
      }));
      assert.equal(dateInputs.stopMode, 'date_range', 'Stop mode input must not be overwritten by End date locator');
      assert.equal(dateInputs.startVal, formatDatetimeLocal('2026-11-23T00:00:00Z'));
      assert.equal(dateInputs.endVal, formatDatetimeLocal('2026-11-24T00:00:00Z'));

      console.log('   PASS: TLS SAN + MAIN/ISOLATED injection + CORS isolation + staggered multi-downloads + dateRange verified.');
    } finally {
      await session.close();
    }
  } finally {
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
  }
}

async function checkFixturesBehavior(server) {
  console.log('2) Checking Mock Facebook Fixtures Behavioral Accuracy...');
  const { chromium } = await getPlaywright();
  const executablePath = resolveChromiumExecutable();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-fixcheck-'));

  const context = await chromium.launchPersistentContext(tmpDir, {
    headless: false,
    executablePath,
    args: [
      '--headless=new',
      '--host-resolver-rules=MAP *.facebook.com 127.0.0.1,MAP *.fbcdn.net 127.0.0.1',
      '--ignore-certificate-errors'
    ]
  });

  try {
    const page = context.pages()[0] || (await context.newPage());

    // 2a. Group feed interactions
    await page.goto(server.url('/groups/devthailand2026/'), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.post-card[data-post-id="1001001"]');
    assert.ok(server.stats.graphqlRequests > 0, 'Expected /api/graphql/ Relay request on load');

    // React props check on Post 1001003
    const hasReactProps = await page.evaluate(() => {
      const p3 = document.querySelector('.post-card[data-post-id="1001003"] .video-box');
      return Boolean(p3 && p3['__reactProps$mock']?.videoData?.browser_native_hd_url);
    });
    assert.equal(hasReactProps, true, 'Missing __reactProps$mock on Post 1001003 video');

    // See more click on Post 1001002
    const p2SeeMore = page.locator('.post-card[data-post-id="1001002"] [role="button"]', { hasText: 'See more' });
    await p2SeeMore.click();
    await page.locator('.post-card[data-post-id="1001002"]').getByRole('link', { name: 'https://nodejs.org/en/blog' }).waitFor();

    // +2 album lightbox
    await page.locator('.post-card[data-post-id="1001002"] .plus-overlay').click();
    await page.locator('[role="dialog"]').waitFor();
    assert.match(await page.locator('[role="dialog"]').innerText(), /4 \/ 5|1 \/ 5/);
    await page.getByRole('button', { name: 'Next photo' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    assert.equal(await page.locator('[role="dialog"]').count(), 0);

    // Comment sort, pagination, nested replies on Post 1001004
    await page.locator('.post-card[data-post-id="1001004"] .sort-trigger').click();
    await page.locator('.post-card[data-post-id="1001004"] [role="menuitem"]', { hasText: 'All comments' }).click();
    await page.locator('.post-card[data-post-id="1001004"]', { hasText: 'Fifth top-level comment' }).waitFor();
    await page.locator('.post-card[data-post-id="1001004"] [role="button"]', { hasText: 'View more comments' }).click();
    await page.locator('.post-card[data-post-id="1001004"]', { hasText: 'Seventh comment' }).waitFor();
    await page.locator('.post-card[data-post-id="1001004"] [role="button"]', { hasText: 'View 3 replies' }).click();
    await page.locator('.post-card[data-post-id="1001004"] [aria-label^="Reply by"]', { hasText: 'Depth 2 nested reply' }).waitFor();

    // Virtualized DOM recycling on scroll down & remount on scroll up
    await page.evaluate(() => window.scrollTo(0, 3200));
    await new Promise((r) => setTimeout(r, 400));
    const recycledCount = await page.locator('[data-virtualized-recycled="true"]').count();
    assert.ok(recycledCount >= 1, 'Expected virtualized DOM recycling on scroll down');
    await page.locator('.post-card[data-post-id="1001008"]').waitFor();

    // Hover-for-href on Post 1001008
    const tsLink = page.locator('.post-card[data-post-id="1001008"] a.timestamp-link');
    assert.equal(await tsLink.getAttribute('href'), '#');
    await tsLink.hover();
    assert.match(await tsLink.getAttribute('href'), /\/groups\/devthailand2026\/posts\/1001008\//);
    await page.locator('.post-card[data-post-id="1001008"] [role="tooltip"]').waitFor();

    // Scroll further down to Batch 3 -> verify >32-char special-char pfbid post_id
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('.post-card[data-post-id="pfbid02xyz!@#mock1001009longid1234567890"]').waitFor({ timeout: 3000 });

    // Scroll back to top -> Post 1001001 remounts
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.locator('.post-card[data-post-id="1001001"][role="article"]').count(), 1);

    // 2b. Page route (/TechPulseTH/)
    await page.goto(server.url('/TechPulseTH/'), { waitUntil: 'domcontentloaded' });
    await page.locator('.post-card[data-post-id="2002002"] [role="button"]', { hasText: 'ดูเพิ่มเติม' }).click();
    await page.locator('.post-card[data-post-id="2002002"]', { hasText: 'และการประมวลผลภาษาไทยอย่างแม่นยำ' }).waitFor();

    // 2c. Profile vanity (/somchai.dev) omits [role="feed"]
    await page.goto(server.url('/somchai.dev'), { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('[role="feed"]').count(), 0);
    assert.equal(await page.locator('[data-pagelet="ProfileTimeline"] .post-card[role="article"]').count(), 3);

    // 2d. Profile ID (/profile.php?id=100099887766)
    await page.goto(server.url('/profile.php?id=100099887766'), { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('[role="feed"] .post-card[role="article"]').count(), 3);

    // 2e. Empty group
    await page.goto(server.url('/groups/emptygroup2026/'), { waitUntil: 'domcontentloaded' });
    await page.getByText('No posts in this group').waitFor();

    // 2f. Slownet 2200ms progressbar -> Batch 2
    await page.goto(server.url('/groups/slownet2026/'), { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('[role="progressbar"]').waitFor({ timeout: 2000 });
    await page.locator('.post-card[data-post-id="4004004"]').waitFor({ timeout: 5000 });

    // 2g. Bumped group
    await page.goto(server.url('/groups/bumpedgroup2026/'), { waitUntil: 'domcontentloaded' });
    await page.locator('.post-card[data-post-id="5005004"]').waitFor();

    console.log('   PASS: All 6+ Mock Facebook routes & interactive behaviors verified.');
  } finally {
    await context.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function checkExportValidatorPositiveAndNegative() {
  console.log('3) Checking verify_export_package.mjs Positive & Negative Self-Tests...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-valtest-'));

  try {
    const imgBuf = getSyntheticImageBuffer('selfcheck_img.jpg', 'jpg');
    const vidBuf = getSyntheticVideoBuffer('selfcheck_vid.mp4', '64x64');

    const imgRel = 'media/images/post_001_1001001/img_01.jpg';
    const vidRel = 'media/videos/post_002_1001003/vid_01.mp4';

    const baseJson = {
      schema_version: '1.0.0',
      exported_at: '2026-11-27T00:00:00.000Z',
      context: { context_type: 'group', source_url: 'https://www.facebook.com/groups/devthailand2026/', source_title: 'Dev Thailand 2026' },
      scrape_config: { stopMode: 'count', targetCount: 2, options: { deduplicateSession: true } },
      summary: { total_posts: 2, total_comments: 2, total_images: 1, total_videos: 2 },
      posts: [
        {
          post_index: 1,
          post_id: '1001001',
          post_url: 'https://www.facebook.com/groups/devthailand2026/posts/1001001/',
          text: 'ทดสอบภาษาไทย 🚀 & <tag>',
          images: [imgRel],
          videos: [],
          links: [],
          comments: [
            { comment_id: 'c1', parent_comment_id: null, depth: 0, author: 'Alice', text: 'Hi' },
            { comment_id: 'c2', parent_comment_id: 'c1', depth: 1, author: 'Bob', text: 'Reply' }
          ]
        },
        {
          post_index: 2,
          post_id: '1001003',
          post_url: 'https://www.facebook.com/groups/devthailand2026/posts/1001003/',
          text: 'Video post',
          images: [],
          videos: [vidRel],
          links: [],
          comments: []
        }
      ],
      media_manifest: [
        {
          media_id: 'p001_img01',
          media_type: 'image',
          parent_type: 'post',
          post_index: 1,
          post_id: '1001001',
          comment_id: null,
          source_url: 'https://scontent.fbcdn.net/v/img_01.jpg',
          stream_url: null,
          relative_path: imgRel,
          download_status: 'downloaded',
          error_or_reason: null,
          mime_type: 'image/jpeg',
          byte_size: imgBuf.length
        },
        {
          media_id: 'p002_vid01',
          media_type: 'video',
          parent_type: 'post',
          post_index: 2,
          post_id: '1001003',
          comment_id: null,
          source_url: 'https://video.fbcdn.net/v/sample_hd.mp4',
          stream_url: null,
          relative_path: vidRel,
          download_status: 'downloaded',
          error_or_reason: null,
          mime_type: 'video/mp4',
          byte_size: vidBuf.length
        },
        {
          media_id: 'p002_vid02',
          media_type: 'video',
          parent_type: 'post',
          post_index: 2,
          post_id: '1001003',
          comment_id: null,
          source_url: 'https://www.facebook.com/groups/devthailand2026/posts/1001003/',
          stream_url: 'blob:https://www.facebook.com/mse',
          relative_path: null,
          download_status: 'stream_only_non_direct',
          error_or_reason: 'Non-direct MSE/HLS/DASH stream',
          mime_type: null,
          byte_size: 0
        }
      ]
    };

    const makeSheets = (post1Text = 'ทดสอบภาษาไทย 🚀 & <tag>', mediaRel1 = imgRel) => ({
      Summary: [['Key', 'Value'], ['context_type', 'group'], ['total_posts', '2']],
      Posts: [['post_index', 'post_id', 'text'], ['1', '1001001', post1Text], ['2', '1001003', 'Video post']],
      Comments: [['post_id', 'comment_id', 'parent_comment_id', 'depth', 'text'], ['1001001', 'c1', '', '0', 'Hi'], ['1001001', 'c2', 'c1', '1', 'Reply']],
      Media_Index: [
        ['media_id', 'post_id', 'comment_id', 'relative_path', 'download_status', 'source_url'],
        ['p001_img01', '1001001', '', mediaRel1, 'downloaded', 'https://scontent.fbcdn.net/v/img_01.jpg'],
        ['p002_vid01', '1001003', '', vidRel, 'downloaded', 'https://video.fbcdn.net/v/sample_hd.mp4'],
        ['p002_vid02', '1001003', '', '', 'stream_only_non_direct', 'https://www.facebook.com/groups/devthailand2026/posts/1001003/']
      ]
    });

    // Positive Test
    const validXlsx = await buildSyntheticXlsx(makeSheets());
    const validZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson, null, 2),
      'workbook.xlsx': validXlsx,
      [imgRel]: imgBuf,
      [vidRel]: vidBuf
    });
    const validPath = path.join(tmpDir, 'valid.zip');
    fs.writeFileSync(validPath, validZip);
    const posRes = await verifyExportPackage({ zipPath: validPath, expectJson: true, expectXlsx: true, expectImages: true, expectVideos: true, context: 'group' });
    assert.equal(posRes.ok, true, `Positive check failed: ${posRes.errors.join('; ')}`);

    // Negative 1: Missing media file
    const negMissingZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson),
      'workbook.xlsx': validXlsx,
      [vidRel]: vidBuf
    });
    const negMissingPath = path.join(tmpDir, 'neg_missing.zip');
    fs.writeFileSync(negMissingPath, negMissingZip);
    const negMissingRes = await verifyExportPackage({ zipPath: negMissingPath, expectJson: true, expectXlsx: true });
    assert.equal(negMissingRes.ok, false);
    assert.match(negMissingRes.errors.join('\n'), /Missing downloaded media file/);

    // Negative 2: HTML disguised as MP4
    const htmlFake = Buffer.from('<!DOCTYPE html><html><body>Login</body></html>');
    const jsonHtml = structuredClone(baseJson);
    jsonHtml.media_manifest[1].byte_size = htmlFake.length;
    const negHtmlZip = await buildSyntheticZip({
      'data.json': JSON.stringify(jsonHtml),
      'workbook.xlsx': validXlsx,
      [imgRel]: imgBuf,
      [vidRel]: htmlFake
    });
    const negHtmlPath = path.join(tmpDir, 'neg_html.zip');
    fs.writeFileSync(negHtmlPath, negHtmlZip);
    const negHtmlRes = await verifyExportPackage({ zipPath: negHtmlPath, expectJson: true, expectXlsx: true });
    assert.equal(negHtmlRes.ok, false);
    assert.match(negHtmlRes.errors.join('\n'), /HTML login\/error page disguised as media/);

    // Negative 3: >32,767-char XLSX cell
    const overXlsx = await buildSyntheticXlsx(makeSheets('A'.repeat(32768), imgRel));
    const negCellZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson),
      'workbook.xlsx': overXlsx,
      [imgRel]: imgBuf,
      [vidRel]: vidBuf
    });
    const negCellPath = path.join(tmpDir, 'neg_cell.zip');
    fs.writeFileSync(negCellPath, negCellZip);
    const negCellRes = await verifyExportPackage({ zipPath: negCellPath, expectJson: true, expectXlsx: true });
    assert.equal(negCellRes.ok, false);
    assert.match(negCellRes.errors.join('\n'), /exceeds Excel 32,767 char limit/);

    // Negative 4: Media_Index path mismatch
    const mismatchXlsx = await buildSyntheticXlsx(makeSheets('ok', 'media/images/wrong_path/img_01.jpg'));
    const negMismatchZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson),
      'workbook.xlsx': mismatchXlsx,
      [imgRel]: imgBuf,
      [vidRel]: vidBuf
    });
    const negMismatchPath = path.join(tmpDir, 'neg_mismatch.zip');
    fs.writeFileSync(negMismatchPath, negMismatchZip);
    const negMismatchRes = await verifyExportPackage({ zipPath: negMismatchPath, expectJson: true, expectXlsx: true });
    assert.equal(negMismatchRes.ok, false);
    assert.match(negMismatchRes.errors.join('\n'), /Media_Index relative_path mismatch/);

    // Negative 5: Orphan file under media/
    const negOrphanZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson),
      'workbook.xlsx': validXlsx,
      [imgRel]: imgBuf,
      [vidRel]: vidBuf,
      'media/images/post_001_1001001/orphan.jpg': imgBuf
    });
    const negOrphanPath = path.join(tmpDir, 'neg_orphan.zip');
    fs.writeFileSync(negOrphanPath, negOrphanZip);
    const negOrphanRes = await verifyExportPackage({ zipPath: negOrphanPath, expectJson: true, expectXlsx: true });
    assert.equal(negOrphanRes.ok, false);
    assert.match(negOrphanRes.errors.join('\n'), /Orphan media file found/);

    // Negative 6: stream_only_non_direct with byte_size > 0
    const jsonBadStreamSize = structuredClone(baseJson);
    jsonBadStreamSize.media_manifest[2].byte_size = 2048;
    const negStreamSizeZip = await buildSyntheticZip({
      'data.json': JSON.stringify(jsonBadStreamSize),
      'workbook.xlsx': validXlsx,
      [imgRel]: imgBuf,
      [vidRel]: vidBuf
    });
    const negStreamSizePath = path.join(tmpDir, 'neg_stream_size.zip');
    fs.writeFileSync(negStreamSizePath, negStreamSizeZip);
    const negStreamSizeRes = await verifyExportPackage({ zipPath: negStreamSizePath, expectJson: true, expectXlsx: true });
    assert.equal(negStreamSizeRes.ok, false);
    assert.match(negStreamSizeRes.errors.join('\n'), /must have byte_size === 0 or null/);

    // Negative 7: Zeroed CRC32 (0x00000000) on non-empty ZIP entry (data.json)
    const zeroCrcBuf = Buffer.from(validZip);
    const dataJsonCrc = crc32(Buffer.from(JSON.stringify(baseJson, null, 2)));
    const crcBytes = Buffer.alloc(4);
    crcBytes.writeUInt32LE(dataJsonCrc, 0);
    let patchedCrcCount = 0;
    let searchIdx = 0;
    while (true) {
      const hit = zeroCrcBuf.indexOf(crcBytes, searchIdx);
      if (hit === -1) break;
      zeroCrcBuf.writeUInt32LE(0, hit);
      patchedCrcCount++;
      searchIdx = hit + 4;
    }
    assert.ok(patchedCrcCount >= 2, `Expected to zero CRC32 in local + central headers, patched ${patchedCrcCount}`);
    const negZeroCrcPath = path.join(tmpDir, 'neg_zero_crc.zip');
    fs.writeFileSync(negZeroCrcPath, zeroCrcBuf);
    const negZeroCrcRes = await verifyExportPackage({ zipPath: negZeroCrcPath, expectJson: true, expectXlsx: true });
    assert.equal(negZeroCrcRes.ok, false);
    assert.match(negZeroCrcRes.errors.join('\n'), /ZIP CRC32 mismatch on data\.json/);

    // Negative 8: Comment-level images & videos under --no-images / --no-videos
    const jsonCmtMediaLeak = structuredClone(baseJson);
    jsonCmtMediaLeak.posts[0].images = [];
    jsonCmtMediaLeak.posts[1].videos = [];
    jsonCmtMediaLeak.posts[0].comments[0].images = ['https://scontent.fbcdn.net/v/cmt_leak.jpg'];
    jsonCmtMediaLeak.posts[0].comments[0].videos = ['https://video.fbcdn.net/v/cmt_leak.mp4'];
    jsonCmtMediaLeak.media_manifest = [];
    const noMediaSheets = {
      Summary: [['Key', 'Value'], ['context_type', 'group'], ['total_posts', '2']],
      Posts: [['post_index', 'post_id', 'text'], ['1', '1001001', 'text'], ['2', '1001003', 'text']],
      Comments: [['post_id', 'comment_id', 'parent_comment_id', 'depth', 'text'], ['1001001', 'c1', '', '0', 'Hi'], ['1001001', 'c2', 'c1', '1', 'Reply']],
      Media_Index: [['media_id', 'post_id', 'comment_id', 'relative_path', 'download_status', 'source_url']]
    };
    const negCmtLeakZip = await buildSyntheticZip({
      'data.json': JSON.stringify(jsonCmtMediaLeak),
      'workbook.xlsx': await buildSyntheticXlsx(noMediaSheets)
    });
    const negCmtLeakPath = path.join(tmpDir, 'neg_cmt_leak.zip');
    fs.writeFileSync(negCmtLeakPath, negCmtLeakZip);
    const negCmtImgRes = await verifyExportPackage({ zipPath: negCmtLeakPath, expectJson: true, expectXlsx: true, noImages: true });
    assert.equal(negCmtImgRes.ok, false);
    assert.match(negCmtImgRes.errors.join('\n'), /--no-images violated: comment c1/);
    const negCmtVidRes = await verifyExportPackage({ zipPath: negCmtLeakPath, expectJson: true, expectXlsx: true, noVideos: true });
    assert.equal(negCmtVidRes.ok, false);
    assert.match(negCmtVidRes.errors.join('\n'), /--no-videos violated: comment c1/);

    // Negative 9: Media_Index source_url parity mismatch
    const badSrcSheets = makeSheets();
    badSrcSheets.Media_Index[1][5] = 'https://scontent.fbcdn.net/v/WRONG_SRC.jpg';
    const negBadSrcZip = await buildSyntheticZip({
      'data.json': JSON.stringify(baseJson),
      'workbook.xlsx': await buildSyntheticXlsx(badSrcSheets),
      [imgRel]: imgBuf,
      [vidRel]: vidBuf
    });
    const negBadSrcPath = path.join(tmpDir, 'neg_bad_src.zip');
    fs.writeFileSync(negBadSrcPath, negBadSrcZip);
    const negBadSrcRes = await verifyExportPackage({ zipPath: negBadSrcPath, expectJson: true, expectXlsx: true });
    assert.equal(negBadSrcRes.ok, false);
    assert.match(negBadSrcRes.errors.join('\n'), /Media_Index source_url mismatch/);

    // CLI --json check on valid ZIP
    const cliJsonOut = execFileSync(
      process.execPath,
      [path.join(E2E_DIR, 'verify_export_package.mjs'), '--zip', validPath, '--json'],
      { encoding: 'utf8' }
    );
    const parsedCli = JSON.parse(cliJsonOut);
    assert.equal(parsedCli.ok, true, 'verify_export_package.mjs --json must exit 0 and return ok: true');

    console.log('   PASS: Validator passed synthetic package (+ --json CLI) and rejected all 9 negative corruption cases.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function checkMatrixAndRecordingScript(skipScreenCheck = false) {
  console.log('4) Checking 4-Tier Matrix Integrity & record_evidence.sh...');
  const listOut = execFileSync(process.execPath, [path.join(E2E_DIR, 'run_e2e.mjs'), '--list'], { encoding: 'utf8' });
  const m = /Tier 1=(\d+), Tier 2=(\d+), Tier 3=(\d+), Tier 4=(\d+), Total=(\d+)/.exec(listOut);
  assert.ok(m, `Could not parse run_e2e.mjs --list summary:\n${listOut}`);
  const [, t1, t2, t3, t4, total] = m.map(Number);
  assert.ok(t1 >= 85, `Expected Tier 1 >= 85, got ${t1}`);
  assert.ok(t2 >= 85, `Expected Tier 2 >= 85, got ${t2}`);
  assert.ok(t3 >= 18, `Expected Tier 3 >= 18, got ${t3}`);
  assert.ok(t4 >= 10, `Expected Tier 4 >= 10, got ${t4}`);
  assert.ok(total >= 198, `Expected Total >= 198, got ${total}`);

  const allListOut = execFileSync(process.execPath, [path.join(E2E_DIR, 'run_e2e.mjs'), '--all', '--list'], { encoding: 'utf8' });
  assert.match(allListOut, /Tier 1=85, Tier 2=85, Tier 3=18, Tier 4=10, Total=198/, 'run_e2e.mjs --all --list must enumerate all 198 tests');

  for (let i = 1; i <= 17; i++) {
    const fTag = `F${String(i).padStart(2, '0')}`;
    assert.match(listOut, new RegExp(`T1-${fTag}-01`), `Missing Tier 1 coverage for ${fTag}`);
    assert.match(listOut, new RegExp(`T2-${fTag}-01`), `Missing Tier 2 coverage for ${fTag}`);
  }

  const recScript = path.join(E2E_DIR, 'record_evidence.sh');
  execFileSync('bash', ['-n', recScript], { stdio: 'pipe' });
  if (skipScreenCheck) {
    for (const tool of ['screencapture', 'ffmpeg', 'ffprobe']) {
      execFileSync('which', [tool], { stdio: 'pipe' });
    }
    console.log('   [SKIPPED via --skip-screen-check] live screencapture probe (bash -n & tool binaries verified).');
    console.log(`   PASS: Matrix (${t1}/${t2}/${t3}/${t4}, Total=${total}) & --all --list verified.`);
  } else {
    const recOut = execFileSync(recScript, ['--check'], { encoding: 'utf8' });
    assert.match(recOut, /RECORD_CHECK_OK/);
    console.log(`   PASS: Matrix (${t1}/${t2}/${t3}/${t4}, Total=${total}), --all --list & record_evidence.sh --check verified.`);
  }
}

function checkDriverHelpers() {
  console.log('5) Checking formatDatetimeLocal timezone handling...');
  const utcIso = '2026-11-23T00:00:00Z';
  const d = new Date(utcIso);
  const pad = (n) => String(n).padStart(2, '0');
  const expectedLocal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const actualLocal = formatDatetimeLocal(utcIso);
  assert.equal(actualLocal, expectedLocal, `Expected local wall-clock ${expectedLocal}, got ${actualLocal}`);
  if (d.getTimezoneOffset() !== 0) {
    assert.notEqual(actualLocal, '2026-11-23T00:00', 'UTC Z string must not strip Z without local timezone shift');
  }
  // Round-trip check: parsing formatted local time back as Date yields original UTC minute
  assert.equal(new Date(actualLocal).toISOString().slice(0, 16), utcIso.slice(0, 16));

  // Explicit offset string
  assert.equal(
    new Date(formatDatetimeLocal('2026-11-23T02:00:00+02:00')).toISOString().slice(0, 16),
    '2026-11-23T00:00'
  );

  // Timezone-naive strings pass through untouched
  assert.equal(formatDatetimeLocal('2026-11-23T14:30'), '2026-11-23T14:30');
  assert.equal(formatDatetimeLocal('2026-11-23T14:30:45'), '2026-11-23T14:30');
  console.log(`   PASS: formatDatetimeLocal("${utcIso}") -> "${actualLocal}" (tzOffset=${d.getTimezoneOffset()}min).`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--help') || args.has('-h')) {
    console.log('Usage: node self_check.mjs [--skip-screen-check]');
    process.exit(0);
  }
  for (const arg of args) {
    if (arg !== '--skip-screen-check') {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }
  const skipScreenCheck = args.has('--skip-screen-check');

  checkDriverHelpers();
  const server = await startMockFbServer();
  try {
    await checkMockServerAndDisposableExtension(server);
    await checkFixturesBehavior(server);
  } finally {
    await server.stop();
  }
  await checkExportValidatorPositiveAndNegative();
  checkMatrixAndRecordingScript(skipScreenCheck);
  console.log(
    skipScreenCheck
      ? '\nSELF-CHECKS PASSED (live screencapture probe skipped via --skip-screen-check).'
      : '\nALL SELF-CHECKS PASSED SUCCESSFULLY.'
  );
}

main().catch((err) => {
  console.error(`\nSELF-CHECK FAILED:\n${err.stack || err.message}`);
  process.exit(1);
});
