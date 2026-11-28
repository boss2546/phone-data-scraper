import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXTENSION_DIR, getPlaywright, getZipJs, resolveChromiumExecutable } from './deps.mjs';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function setCheckboxState(locator, desired) {
  const count = await locator.count();
  if (count === 0) return false;
  const el = locator.first();
  if (!(await el.isEnabled())) return false;
  const checked = await el.isChecked();
  if (checked !== Boolean(desired)) {
    await el.click();
  }
  return true;
}

async function classifyDownloadedFile(filePath, mime) {
  if (!filePath || !fs.existsSync(filePath)) return 'missing';
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    if (mime && mime.includes('spreadsheetml')) return 'xlsx';
    try {
      const { ZipReader, Uint8ArrayReader } = await getZipJs();
      const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(buf)));
      const entries = await reader.getEntries();
      await reader.close();
      const names = new Set(entries.map((e) => e.filename));
      if (names.has('[Content_Types].xml') && names.has('xl/workbook.xml')) {
        return 'xlsx';
      }
    } catch {
      // fall through to zip
    }
    return 'zip';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'mp4';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 64)).trimStart();
  if (head.startsWith('{') || head.startsWith('[')) return 'json';
  return 'unknown';
}

export async function launchExtensionSession(options = {}) {
  const extensionDir = options.extensionDir || EXTENSION_DIR;
  const manifestPath = path.join(extensionDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Extension manifest.json not found at ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sidePanelRelPath = manifest.side_panel?.default_path || 'sidepanel/sidepanel.html';

  const headed = options.headed ?? process.env.FB_E2E_HEADED === '1';
  const acceptDownloads = options.acceptDownloads ?? true;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-profile-'));
  const downloadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-dl-'));

  const { chromium } = await getPlaywright();
  const executablePath = resolveChromiumExecutable();

  const args = [
    ...(headed ? [] : ['--headless=new']),
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    '--host-resolver-rules=MAP *.facebook.com 127.0.0.1,MAP *.fbcdn.net 127.0.0.1,MAP *.fbsbx.com 127.0.0.1',
    '--ignore-certificate-errors',
    '--no-first-run',
    '--no-default-browser-check'
  ];

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    executablePath,
    acceptDownloads,
    downloadsPath: downloadsDir,
    viewport: { width: 1280, height: 900 },
    args
  });

  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  }
  const extensionId = new URL(sw.url()).hostname;

  let fbPage = context.pages()[0] || (await context.newPage());
  let sidePanelPage = null;

  async function openTargetPage(url) {
    if (fbPage.isClosed()) {
      fbPage = await context.newPage();
    }
    await fbPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await sleep(300);
    return fbPage;
  }

  async function getTargetTabId() {
    const currentUrl = fbPage.url();
    return sw.evaluate(async (urlStr) => {
      const tabs = await chrome.tabs.query({});
      const exact = tabs.find((t) => t.url === urlStr);
      if (exact) return exact.id;
      const fb = tabs.find((t) => t.url && t.url.includes('facebook.com'));
      return fb ? fb.id : tabs[0]?.id ?? null;
    }, currentUrl);
  }

  async function openSidePanel() {
    if (sidePanelPage && !sidePanelPage.isClosed()) {
      await sidePanelPage.bringToFront().catch(() => {});
      return sidePanelPage;
    }
    const tabId = await getTargetTabId();
    const spUrl = `chrome-extension://${extensionId}/${sidePanelRelPath}${tabId ? `?tabId=${tabId}` : ''}`;
    sidePanelPage = await context.newPage();
    await sidePanelPage.goto(spUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await sleep(250);
    return sidePanelPage;
  }

  async function closeSidePanel() {
    if (sidePanelPage && !sidePanelPage.isClosed()) {
      await sidePanelPage.close();
    }
    sidePanelPage = null;
  }

  async function reloadSidePanel() {
    if (!sidePanelPage || sidePanelPage.isClosed()) {
      return openSidePanel();
    }
    await sidePanelPage.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await sleep(250);
    return sidePanelPage;
  }

  async function getRegion(regex) {
    const sp = await openSidePanel();
    const grp = sp.getByRole('group', { name: regex });
    if ((await grp.count()) > 0) return grp.first();
    const region = sp.getByRole('region', { name: regex });
    if ((await region.count()) > 0) return region.first();
    return sp;
  }

  async function configureRun(cfg = {}) {
    const sp = await openSidePanel();

    // 1. Stop Mode
    if (cfg.stopMode) {
      const stopRegion = await getRegion(/stop|เงื่อนไขหยุด/i);
      const radioMap = {
        count: /count|post count|จำนวนโพสต์/i,
        end: /end of feed|until end|จนหมด/i,
        date_range: /date|range|ช่วงเวลา/i
      };
      const radio = stopRegion.getByRole('radio', { name: radioMap[cfg.stopMode] });
      if ((await radio.count()) > 0) {
        await radio.first().click();
      }
    }

    if (typeof cfg.targetCount === 'number') {
      const countInput = sp.getByRole('spinbutton', { name: /count|target|posts|จำนวน/i });
      if ((await countInput.count()) > 0) {
        await countInput.first().fill(String(cfg.targetCount));
        await countInput.first().dispatchEvent('change');
      }
    }

    if (cfg.dateRange) {
      const stopRegion = await getRegion(/stop|date|range|เงื่อนไขหยุด/i);
      if (cfg.dateRange.startIso) {
        const startInput = stopRegion.getByLabel(/start|from|ตั้งแต่/i);
        if ((await startInput.count()) > 0) {
          const val = formatDatetimeLocal(cfg.dateRange.startIso);
          await startInput.first().fill(val);
          await startInput.first().dispatchEvent('change');
        }
      }
      if (typeof cfg.dateRange.upToNow === 'boolean') {
        const nowBox = stopRegion.getByRole('checkbox', { name: /now|present|ปัจจุบัน/i });
        await setCheckboxState(nowBox, cfg.dateRange.upToNow);
      }
      if (cfg.dateRange.endIso) {
        const endInput = stopRegion.getByLabel(/^(end|to|until)\b|end\s*(date|time)|ถึง/i);
        if ((await endInput.count()) > 0 && (await endInput.first().isEnabled())) {
          const val = formatDatetimeLocal(cfg.dateRange.endIso);
          await endInput.first().fill(val);
          await endInput.first().dispatchEvent('change');
        }
      }
    }

    // 2. Scraping Toggles
    if (cfg.toggles) {
      const scrapeRegion = await getRegion(/extract|scraping|ดึงข้อมูล|เนื้อหา/i);
      const toggleLocators = [
        ['comments', /^comments|comments\s*&\s*replies|ความคิดเห็น/i],
        ['nestedReplies', /nested|replies|ตอบกลับ/i],
        ['switchAllComments', /all comments|คอมเมนต์ทั้งหมด/i],
        ['images', /^images|รูปภาพ/i],
        ['openPhotoViewer', /photo viewer|album|เปิดดูอัลบั้ม/i],
        ['videos', /^videos|วิดีโอ/i],
        ['downloadDirectVideos', /download.*video|ดาวน์โหลดวิดีโอ/i],
        ['links', /^links|ลิงก์/i]
      ];
      for (const [key, rx] of toggleLocators) {
        if (key in cfg.toggles) {
          await setCheckboxState(scrapeRegion.getByRole('checkbox', { name: rx }), cfg.toggles[key]);
        }
      }
    }

    // 3. Options / Metadata
    if (cfg.options) {
      const optRegion = await getRegion(/options|metadata|advanced|ตัวเลือก/i);
      const boolOptLocators = [
        ['authorInfo', /author/i],
        ['exactTimestamps', /exact.*time|timestamp/i],
        ['engagementStats', /engagement/i],
        ['postContextFlags', /context.*flag|pinned/i],
        ['deduplicateSession', /dedup/i]
      ];
      for (const [key, rx] of boolOptLocators) {
        if (key in cfg.options) {
          await setCheckboxState(optRegion.getByRole('checkbox', { name: rx }), cfg.options[key]);
        }
      }
      if ('maxCommentsPerPost' in cfg.options) {
        const maxCmtInput = optRegion.getByRole('spinbutton', { name: /max.*comment|comment.*cap/i });
        if ((await maxCmtInput.count()) > 0) {
          await maxCmtInput.first().fill(String(cfg.options.maxCommentsPerPost));
          await maxCmtInput.first().dispatchEvent('change');
        }
      }
      if (cfg.options.scrollSpeed) {
        const speedSelect = optRegion.getByRole('combobox', { name: /scroll.*speed|speed/i });
        if ((await speedSelect.count()) > 0) {
          await speedSelect.first().selectOption(cfg.options.scrollSpeed);
        }
      }
    }

    // 4. Export Checkboxes
    if (cfg.exports) {
      const exportRegion = await getRegion(/export|ส่งออก/i);
      const exportLocators = [
        ['images', /^images|รูปภาพ/i],
        ['videos', /^videos|วิดีโอ/i],
        ['xlsx', /excel|\.xlsx/i],
        ['json', /json|\.json/i],
        ['zip', /combined|all|\.zip/i]
      ];
      for (const [key, rx] of exportLocators) {
        if (key in cfg.exports) {
          await setCheckboxState(exportRegion.getByRole('checkbox', { name: rx }), cfg.exports[key]);
        }
      }
    }
  }

  async function clickButton(rx) {
    const sp = await openSidePanel();
    const btn = sp.getByRole('button', { name: rx }).first();
    await btn.click();
  }

  async function clickStart() {
    await clickButton(/^start|เริ่ม/i);
  }

  async function clickPause() {
    await clickButton(/^pause|พัก/i);
  }

  async function clickResume() {
    await clickButton(/^resume|ทำต่อ/i);
  }

  async function clickStop() {
    await clickButton(/^stop|หยุด/i);
  }

  async function clickClear() {
    await clickButton(/^clear|ล้าง/i);
  }

  async function getStorageSnapshot() {
    return sw.evaluate(async () => {
      return chrome.storage.local.get(['sessionState', 'scrapeConfig', 'scrapedPosts']);
    });
  }

  async function getUiTelemetry() {
    const sp = await openSidePanel();
    const statusLoc = sp.getByRole('status');
    const statusText = (await statusLoc.count()) > 0 ? await statusLoc.first().innerText() : '';
    const logLoc = sp.getByRole('log');
    const logText = (await logLoc.count()) > 0 ? await logLoc.first().innerText() : '';
    return { statusText: statusText.trim(), logText: logText.trim() };
  }

  async function waitForStatus(expectedStatuses, timeoutMs = 45000) {
    const targets = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const snap = await getStorageSnapshot();
      const st = snap.sessionState?.status;
      if (st && targets.includes(st)) {
        return snap;
      }
      await sleep(200);
    }
    const finalSnap = await getStorageSnapshot();
    throw new Error(
      `Timed out waiting for status [${targets.join(', ')}] after ${timeoutMs}ms (last status: ${finalSnap.sessionState?.status}, error: ${finalSnap.sessionState?.error || 'none'})`
    );
  }

  async function triggerExportAndCollectDownloads(timeoutOrOpts = 30000, expectedExportsArg = null) {
    const opts =
      typeof timeoutOrOpts === 'object' && timeoutOrOpts !== null
        ? timeoutOrOpts
        : { timeoutMs: timeoutOrOpts, expectedExports: expectedExportsArg };
    const timeoutMs = opts.timeoutMs ?? 30000;
    const expectedExports = opts.expectedExports ?? opts.exports ?? null;
    const settleMs = opts.settleMs ?? 800;

    const sp = await openSidePanel();
    const exportBtn = sp.getByRole('button', { name: /export|download|ส่งออก/i }).first();
    const beforeIds = await sw.evaluate(async () => {
      const all = await chrome.downloads.search({});
      return all.map((d) => d.id);
    });
    await exportBtn.click();

    const requiredKinds = [];
    if (expectedExports?.zip) requiredKinds.push('zip');
    if (expectedExports?.json) requiredKinds.push('json');
    if (expectedExports?.xlsx) requiredKinds.push('xlsx');

    const deadline = Date.now() + timeoutMs;
    const kindById = new Map();
    let items = [];
    let prevSignature = '';
    let lastActivityAt = Date.now();

    while (Date.now() < deadline) {
      items = await sw.evaluate(async (ignoreIds) => {
        const ignore = new Set(ignoreIds);
        const all = await chrome.downloads.search({});
        return all
          .filter((d) => !ignore.has(d.id))
          .map((d) => ({
            id: d.id,
            filename: d.filename,
            mime: d.mime,
            state: d.state,
            error: d.error || null,
            fileSize: d.fileSize,
            bytesReceived: d.bytesReceived,
            url: d.url
          }));
      }, beforeIds);

      const signature = items
        .map((d) => `${d.id}:${d.state}:${d.bytesReceived}:${d.filename}`)
        .join('|');
      if (signature !== prevSignature) {
        prevSignature = signature;
        lastActivityAt = Date.now();
      }

      for (const d of items) {
        if (d.state === 'complete' && !kindById.has(d.id)) {
          kindById.set(d.id, await classifyDownloadedFile(d.filename, d.mime));
        }
      }

      if (items.some((d) => d.state === 'interrupted')) {
        break;
      }

      const allTerminal = items.length > 0 && items.every((d) => d.state === 'complete' || d.state === 'interrupted');
      if (allTerminal) {
        const presentKinds = new Set(kindById.values());
        const missingRequired = requiredKinds.filter((k) => !presentKinds.has(k));
        const quietElapsed = Date.now() - lastActivityAt;

        if (missingRequired.length === 0 && quietElapsed >= settleMs) {
          break;
        }
      }

      await sleep(150);
    }

    if (items.length === 0) {
      throw new Error(`No chrome.downloads triggered within ${timeoutMs}ms after clicking Export`);
    }

    const interrupted = items.filter((d) => d.state === 'interrupted');
    if (interrupted.length > 0) {
      throw new Error(`Export download interrupted: ${JSON.stringify(interrupted)}`);
    }

    const stillInProgress = items.filter((d) => d.state === 'in_progress');
    if (stillInProgress.length > 0) {
      throw new Error(`Export download(s) still in_progress after ${timeoutMs}ms: ${JSON.stringify(stillInProgress)}`);
    }

    const presentKinds = new Set(kindById.values());
    const missingRequired = requiredKinds.filter((k) => !presentKinds.has(k));
    if (missingRequired.length > 0) {
      throw new Error(
        `Timed out waiting for expected export kinds [${missingRequired.join(', ')}] within ${timeoutMs}ms (collected: [${Array.from(presentKinds).join(', ')}])`
      );
    }

    const safeExportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-persisted-'));
    const result = {
      downloads: [],
      zipPath: null,
      jsonPath: null,
      xlsxPath: null,
      imageFiles: [],
      videoFiles: [],
      exportDir: safeExportDir
    };

    for (const d of items) {
      const kind = kindById.get(d.id) || (await classifyDownloadedFile(d.filename, d.mime));
      let safePath = d.filename;
      if (d.filename && fs.existsSync(d.filename)) {
        safePath = path.join(safeExportDir, path.basename(d.filename));
        fs.copyFileSync(d.filename, safePath);
      }
      const enriched = { ...d, filename: safePath, kind };
      result.downloads.push(enriched);
      if (kind === 'zip' && !result.zipPath) result.zipPath = safePath;
      else if (kind === 'json' && !result.jsonPath) result.jsonPath = safePath;
      else if (kind === 'xlsx' && !result.xlsxPath) result.xlsxPath = safePath;
      else if (kind === 'jpg' || kind === 'png') result.imageFiles.push(safePath);
      else if (kind === 'mp4') result.videoFiles.push(safePath);
    }

    return result;
  }

  async function close() {
    await context.close().catch(() => {});
    fs.rmSync(userDataDir, { recursive: true, force: true });
    // Keep downloadsDir in tmpdir until process exit so tests can read exported files
  }

  return {
    context,
    sw,
    extensionId,
    downloadsDir,
    userDataDir,
    get fbPage() {
      return fbPage;
    },
    get sidePanelPage() {
      return sidePanelPage;
    },
    openTargetPage,
    openSidePanel,
    closeSidePanel,
    reloadSidePanel,
    getRegion,
    configureRun,
    clickStart,
    clickPause,
    clickResume,
    clickStop,
    clickClear,
    getStorageSnapshot,
    getUiTelemetry,
    waitForStatus,
    triggerExportAndCollectDownloads,
    close
  };
}

export function formatDatetimeLocal(isoStr) {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(isoStr) && !/([zZ]|[+-]\d{2}:?\d{2})$/.test(isoStr)) {
    return isoStr.slice(0, 16);
  }
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date/time string for datetime-local: ${isoStr}`);
  }
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
