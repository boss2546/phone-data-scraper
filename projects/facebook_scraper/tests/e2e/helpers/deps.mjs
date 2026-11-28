import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const E2E_DIR = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(E2E_DIR, '../..');
export const EXTENSION_DIR = path.join(PROJECT_ROOT, 'extension');
export const REA_NODE_MODULES = '/Users/meuu/Desktop/รวมโปรเจ็ค/แซนบล็อกดึงข้อมูล/projects/rea_reverse_engineering/node_modules';

function assertPathExists(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Missing ${label} at: ${targetPath}`);
  }
}

let cachedPlaywright = null;
export async function getPlaywright() {
  if (cachedPlaywright) return cachedPlaywright;
  const pwPath = path.join(REA_NODE_MODULES, 'playwright-core', 'index.mjs');
  assertPathExists(pwPath, 'playwright-core/index.mjs');
  cachedPlaywright = await import(pathToFileURL(pwPath).href);
  return cachedPlaywright;
}

let cachedZipJs = null;
export async function getZipJs() {
  if (cachedZipJs) return cachedZipJs;
  const zipPath = path.join(REA_NODE_MODULES, '@zip.js/zip.js', 'index.js');
  assertPathExists(zipPath, '@zip.js/zip.js/index.js');
  cachedZipJs = await import(pathToFileURL(zipPath).href);
  return cachedZipJs;
}

let cachedXmlDom = null;
export function getXmlDom() {
  if (cachedXmlDom) return cachedXmlDom;
  const req = createRequire(import.meta.url);
  const xmlDomPath = path.join(REA_NODE_MODULES, '@xmldom/xmldom');
  assertPathExists(xmlDomPath, '@xmldom/xmldom');
  cachedXmlDom = req(xmlDomPath);
  return cachedXmlDom;
}

export function resolveChromiumExecutable() {
  if (process.env.FB_E2E_CHROME_PATH && fs.existsSync(process.env.FB_E2E_CHROME_PATH)) {
    return process.env.FB_E2E_CHROME_PATH;
  }

  const preferred = path.join(
    os.homedir(),
    'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
  );
  if (fs.existsSync(preferred)) {
    return preferred;
  }

  const cacheRoot = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  if (fs.existsSync(cacheRoot)) {
    const entries = fs
      .readdirSync(cacheRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('chromium-'))
      .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));

    for (const entry of entries) {
      const candidates = [
        path.join(cacheRoot, entry.name, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(cacheRoot, entry.name, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
        path.join(cacheRoot, entry.name, 'chrome-linux/chrome')
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  throw new Error('Could not locate Playwright Chromium executable in ~/Library/Caches/ms-playwright/');
}
