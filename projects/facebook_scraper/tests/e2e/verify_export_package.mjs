import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getXmlDom, getZipJs } from './helpers/deps.mjs';

// Precompute IEEE 802.3 CRC32 table for ZIP entry integrity check
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseCellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref || '');
  if (!m) return null;
  return { col: colLettersToIndex(m[1]), row: Number(m[2]) };
}

function parseXmlDocument(xmlString, label, errors) {
  const { DOMParser } = getXmlDom();
  const parserErrors = [];
  const parser = new DOMParser({
    onError(level, msg) {
      if (level === 'error' || level === 'fatalError') {
        parserErrors.push(`${level}: ${msg}`);
      }
    }
  });
  const doc = parser.parseFromString(xmlString, 'text/xml');
  if (parserErrors.length > 0) {
    errors.push(`XML parse error in ${label}: ${parserErrors.join('; ')}`);
    return null;
  }
  return doc;
}

function extractTextContent(node) {
  if (!node) return '';
  let out = '';
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 3 || child.nodeType === 4) {
      out += child.nodeValue || '';
    } else if (child.nodeType === 1) {
      out += extractTextContent(child);
    }
  }
  return out;
}

function checkMagicBytes(buf, ext, relPath, errors) {
  if (!buf || buf.length === 0) {
    errors.push(`Empty binary file at ${relPath}`);
    return;
  }
  const headText = buf.subarray(0, Math.min(64, buf.length)).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<!doctype') || headText.startsWith('<html') || headText.startsWith('<head')) {
    errors.push(`HTML login/error page disguised as media at ${relPath}`);
    return;
  }

  const normalized = ext.toLowerCase();
  if (normalized === '.jpg' || normalized === '.jpeg') {
    if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      errors.push(`Invalid JPEG magic bytes at ${relPath}`);
    }
  } else if (normalized === '.png') {
    if (buf.length < 4 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      errors.push(`Invalid PNG magic bytes at ${relPath}`);
    }
  } else if (normalized === '.webp') {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      buf.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      errors.push(`Invalid WEBP magic bytes at ${relPath}`);
    }
  } else if (normalized === '.mp4') {
    if (buf.length < 8 || buf.subarray(4, 8).toString('ascii') !== 'ftyp') {
      errors.push(`Invalid MP4 (missing ftyp box) at ${relPath}`);
    }
  }
}

function walkFiles(dirPath, baseDir = dirPath, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, acc);
    } else if (entry.isFile()) {
      acc.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return acc;
}

export async function verifyXlsxBuffer(xlsxBuf, dataJson, errors) {
  const { ZipReader, Uint8ArrayReader, Uint8ArrayWriter, TextWriter } = await getZipJs();
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(xlsxBuf)));
  const entryMap = new Map();

  try {
    const entries = await reader.getEntries();
    for (const entry of entries) {
      if (!entry.directory) {
        const bytes = await entry.getData(new Uint8ArrayWriter());
        if (typeof entry.signature === 'number' && !(bytes.length === 0 && entry.signature === 0)) {
          const actualCrc = crc32(bytes);
          if (actualCrc !== (entry.signature >>> 0)) {
            errors.push(`XLSX internal CRC32 mismatch for ${entry.filename}`);
          }
        }
        entryMap.set(entry.filename, bytes);
      }
    }
  } catch (err) {
    errors.push(`Failed reading workbook.xlsx ZIP structure: ${err.message}`);
    await reader.close().catch(() => {});
    return null;
  }
  await reader.close();

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const getXmlText = (name) => {
    const b = entryMap.get(name);
    if (!b) return null;
    try {
      return decoder.decode(b);
    } catch {
      errors.push(`Invalid UTF-8 in XLSX entry ${name}`);
      return null;
    }
  };

  const contentTypesXml = getXmlText('[Content_Types].xml');
  if (!contentTypesXml) errors.push('XLSX missing [Content_Types].xml');
  else parseXmlDocument(contentTypesXml, '[Content_Types].xml', errors);

  const workbookXml = getXmlText('xl/workbook.xml');
  if (!workbookXml) {
    errors.push('XLSX missing xl/workbook.xml');
    return null;
  }
  const wbDoc = parseXmlDocument(workbookXml, 'xl/workbook.xml', errors);
  if (!wbDoc) return null;

  const relsXml = getXmlText('xl/_rels/workbook.xml.rels');
  const relTargetById = new Map();
  if (relsXml) {
    const relsDoc = parseXmlDocument(relsXml, 'xl/_rels/workbook.xml.rels', errors);
    if (relsDoc) {
      const relNodes = relsDoc.getElementsByTagName('Relationship');
      for (let i = 0; i < relNodes.length; i++) {
        const r = relNodes[i];
        const id = r.getAttribute('Id');
        const target = r.getAttribute('Target') || '';
        if (id) {
          const normalized = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
          relTargetById.set(id, normalized);
        }
      }
    }
  }

  // Optional sharedStrings.xml
  const sharedStrings = [];
  const ssXml = getXmlText('xl/sharedStrings.xml');
  if (ssXml) {
    const ssDoc = parseXmlDocument(ssXml, 'xl/sharedStrings.xml', errors);
    if (ssDoc) {
      const siNodes = ssDoc.getElementsByTagName('si');
      for (let i = 0; i < siNodes.length; i++) {
        sharedStrings.push(extractTextContent(siNodes[i]));
      }
    }
  }

  const sheetNodes = wbDoc.getElementsByTagName('sheet');
  const sheets = new Map();
  for (let i = 0; i < sheetNodes.length; i++) {
    const s = sheetNodes[i];
    const name = s.getAttribute('name');
    const rId = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const targetPath = (rId && relTargetById.get(rId)) || `xl/worksheets/sheet${i + 1}.xml`;
    if (name) {
      sheets.set(name, targetPath);
    }
  }

  const requiredSheets = ['Summary', 'Posts', 'Comments', 'Media_Index'];
  for (const reqSheet of requiredSheets) {
    if (!sheets.has(reqSheet)) {
      errors.push(`XLSX missing required sheet: ${reqSheet}`);
    }
  }

  const parsedSheets = {};
  for (const [sheetName, xmlPath] of sheets.entries()) {
    const xmlStr = getXmlText(xmlPath);
    if (!xmlStr) {
      errors.push(`XLSX missing worksheet XML ${xmlPath} for sheet ${sheetName}`);
      continue;
    }
    const doc = parseXmlDocument(xmlStr, xmlPath, errors);
    if (!doc) continue;

    const rows = [];
    const rowNodes = doc.getElementsByTagName('row');
    let prevRowNum = 0;
    for (let rIdx = 0; rIdx < rowNodes.length; rIdx++) {
      const rNode = rowNodes[rIdx];
      const rowNum = Number(rNode.getAttribute('r') || rIdx + 1);
      if (rowNum <= prevRowNum) {
        errors.push(`XLSX sheet ${sheetName} non-sequential row index ${rowNum} after ${prevRowNum}`);
      }
      prevRowNum = rowNum;

      const rowValues = [];
      const cNodes = rNode.getElementsByTagName('c');
      let prevCol = -1;
      for (let cIdx = 0; cIdx < cNodes.length; cIdx++) {
        const cNode = cNodes[cIdx];
        const ref = cNode.getAttribute('r');
        const parsedRef = parseCellRef(ref);
        const colIdx = parsedRef ? parsedRef.col : cIdx;
        if (parsedRef && parsedRef.row !== rowNum) {
          errors.push(`XLSX sheet ${sheetName} cell ${ref} row mismatch with row ${rowNum}`);
        }
        if (colIdx <= prevCol && parsedRef) {
          errors.push(`XLSX sheet ${sheetName} cell ${ref} out-of-order column`);
        }
        prevCol = colIdx;

        const cellType = cNode.getAttribute('t') || 'n';
        let val = '';
        if (cellType === 'inlineStr') {
          const isNode = cNode.getElementsByTagName('is')[0];
          val = extractTextContent(isNode);
        } else if (cellType === 's') {
          const vNode = cNode.getElementsByTagName('v')[0];
          const ssIdx = Number(extractTextContent(vNode));
          val = sharedStrings[ssIdx] ?? '';
        } else {
          const vNode = cNode.getElementsByTagName('v')[0];
          val = extractTextContent(vNode);
        }

        if (val.length > 32767) {
          errors.push(`XLSX cell ${sheetName}!${ref || cIdx} exceeds Excel 32,767 char limit (${val.length})`);
        }
        rowValues[colIdx] = val;
      }
      rows.push(rowValues);
    }
    parsedSheets[sheetName] = rows;
  }

  // Parity checks with data.json
  if (dataJson && parsedSheets.Posts && parsedSheets.Comments && parsedSheets.Media_Index) {
    const postsRows = Math.max(0, parsedSheets.Posts.length - 1);
    if (postsRows !== dataJson.posts.length) {
      errors.push(`XLSX Posts row count (${postsRows}) !== data.json posts.length (${dataJson.posts.length})`);
    }

    let expectedComments = 0;
    for (const p of dataJson.posts) {
      expectedComments += Array.isArray(p.comments) ? p.comments.length : 0;
    }
    const commentsRows = Math.max(0, parsedSheets.Comments.length - 1);
    if (commentsRows !== expectedComments) {
      errors.push(`XLSX Comments row count (${commentsRows}) !== data.json total comments (${expectedComments})`);
    }

    const mediaHeader = parsedSheets.Media_Index[0] || [];
    const mediaDataRows = parsedSheets.Media_Index.slice(1);
    if (mediaDataRows.length !== dataJson.media_manifest.length) {
      errors.push(
        `XLSX Media_Index row count (${mediaDataRows.length}) !== data.json media_manifest.length (${dataJson.media_manifest.length})`
      );
    }

    const colIdx = (name) => mediaHeader.findIndex((h) => String(h || '').trim().toLowerCase() === name);
    const idCol = colIdx('media_id');
    const relCol = colIdx('relative_path');
    const statusCol = colIdx('download_status');
    const srcCol = colIdx('source_url');

    if (idCol === -1 || relCol === -1 || statusCol === -1 || srcCol === -1) {
      errors.push(`XLSX Media_Index missing required columns (found: ${mediaHeader.join(', ')})`);
    } else {
      const xlsxByMediaId = new Map();
      for (const row of mediaDataRows) {
        const mid = row[idCol];
        if (mid) xlsxByMediaId.set(mid, row);
      }
      for (const item of dataJson.media_manifest) {
        const row = xlsxByMediaId.get(item.media_id);
        if (!row) {
          errors.push(`Media_Index missing media_id ${item.media_id}`);
          continue;
        }
        const rowRel = row[relCol] ?? '';
        const expectedRel = item.relative_path ?? '';
        if (rowRel !== expectedRel) {
          errors.push(`Media_Index relative_path mismatch for ${item.media_id}: "${rowRel}" !== "${expectedRel}"`);
        }
        if ((row[statusCol] ?? '') !== (item.download_status ?? '')) {
          errors.push(`Media_Index download_status mismatch for ${item.media_id}: "${row[statusCol]}" !== "${item.download_status}"`);
        }
        const rowSrc = row[srcCol] ?? '';
        const expectedSrc = item.source_url ?? '';
        if (rowSrc !== expectedSrc) {
          errors.push(`Media_Index source_url mismatch for ${item.media_id}: "${rowSrc}" !== "${expectedSrc}"`);
        }
      }
    }
  }

  return parsedSheets;
}

export function validateDataJson(data, options, errors) {
  const requiredKeys = ['schema_version', 'exported_at', 'context', 'scrape_config', 'summary', 'posts', 'media_manifest'];
  for (const key of requiredKeys) {
    if (!(key in data)) {
      errors.push(`data.json missing top-level key: ${key}`);
    }
  }
  if (!Array.isArray(data.posts)) {
    errors.push('data.json posts must be an array');
    return;
  }
  if (!Array.isArray(data.media_manifest)) {
    errors.push('data.json media_manifest must be an array');
    return;
  }

  if (options.context && data.context?.context_type !== options.context) {
    errors.push(`Context mismatch: expected "${options.context}", got "${data.context?.context_type}"`);
  }

  if (typeof options.minPosts === 'number' && data.posts.length < options.minPosts) {
    errors.push(`Post count ${data.posts.length} < minPosts ${options.minPosts}`);
  }
  if (typeof options.maxPosts === 'number' && data.posts.length > options.maxPosts) {
    errors.push(`Post count ${data.posts.length} > maxPosts ${options.maxPosts}`);
  }

  if (data.summary?.total_posts !== data.posts.length) {
    errors.push(`summary.total_posts (${data.summary?.total_posts}) !== posts.length (${data.posts.length})`);
  }

  const seenPostIds = new Set();
  const dedupEnabled = data.scrape_config?.options?.deduplicateSession !== false;
  let totalComments = 0;

  for (const post of data.posts) {
    if (!post.post_id) {
      errors.push(`Post at index ${post.post_index} missing post_id`);
    } else if (dedupEnabled) {
      if (seenPostIds.has(post.post_id)) {
        errors.push(`Duplicate post_id found in posts[]: ${post.post_id}`);
      }
      seenPostIds.add(post.post_id);
    }

    const comments = Array.isArray(post.comments) ? post.comments : [];
    totalComments += comments.length;
    if (options.noComments && comments.length > 0) {
      errors.push(`--no-comments violated: post ${post.post_id} has ${comments.length} comments`);
    }

    const commentIds = new Set(comments.map((c) => c.comment_id).filter(Boolean));
    for (const c of comments) {
      if (!c.comment_id) {
        errors.push(`Comment in post ${post.post_id} missing comment_id`);
      }
      if (typeof c.depth !== 'number' || c.depth < 0) {
        errors.push(`Comment ${c.comment_id} in post ${post.post_id} has invalid depth: ${c.depth}`);
      }
      if (c.depth > 0 && (!c.parent_comment_id || !commentIds.has(c.parent_comment_id))) {
        errors.push(`Comment ${c.comment_id} (depth ${c.depth}) has unresolved parent_comment_id: ${c.parent_comment_id}`);
      }
      if (options.noLinks && Array.isArray(c.links) && c.links.length > 0) {
        errors.push(`--no-links violated: comment ${c.comment_id} has links`);
      }
      const cmtImagesCount =
        (Array.isArray(c.media?.images) ? c.media.images.length : 0) +
        (Array.isArray(c.images) ? c.images.length : 0);
      if (options.noImages && cmtImagesCount > 0) {
        errors.push(`--no-images violated: comment ${c.comment_id} has ${cmtImagesCount} images`);
      }
      const cmtVideosCount =
        (Array.isArray(c.media?.videos) ? c.media.videos.length : 0) +
        (Array.isArray(c.videos) ? c.videos.length : 0);
      if (options.noVideos && cmtVideosCount > 0) {
        errors.push(`--no-videos violated: comment ${c.comment_id} has ${cmtVideosCount} videos`);
      }
    }

    if (options.noLinks && Array.isArray(post.links) && post.links.length > 0) {
      errors.push(`--no-links violated: post ${post.post_id} has ${post.links.length} links`);
    }
    const postImagesCount =
      (Array.isArray(post.media?.images) ? post.media.images.length : 0) +
      (Array.isArray(post.images) ? post.images.length : 0);
    if (options.noImages && postImagesCount > 0) {
      errors.push(`--no-images violated: post ${post.post_id} has ${postImagesCount} images`);
    }
    const postVideosCount =
      (Array.isArray(post.media?.videos) ? post.media.videos.length : 0) +
      (Array.isArray(post.videos) ? post.videos.length : 0);
    if (options.noVideos && postVideosCount > 0) {
      errors.push(`--no-videos violated: post ${post.post_id} has ${postVideosCount} videos`);
    }
  }

  if (typeof data.summary?.total_comments === 'number' && data.summary.total_comments !== totalComments) {
    errors.push(`summary.total_comments (${data.summary.total_comments}) !== actual comments (${totalComments})`);
  }

  if (options.noImages) {
    const imgItems = data.media_manifest.filter((m) => m.media_type === 'image');
    if (imgItems.length > 0) {
      errors.push(`--no-images violated: media_manifest contains ${imgItems.length} image items`);
    }
  }
  if (options.noVideos) {
    const vidItems = data.media_manifest.filter((m) => m.media_type === 'video');
    if (vidItems.length > 0) {
      errors.push(`--no-videos violated: media_manifest contains ${vidItems.length} video items`);
    }
  }
}

export async function verifyExportPackage(options) {
  const errors = [];
  let workDir = options.dirPath ? path.resolve(options.dirPath) : null;
  let tempExtractDir = null;
  const zipEntriesInfo = [];

  try {
    if (options.zipPath) {
      const absZip = path.resolve(options.zipPath);
      if (!fs.existsSync(absZip)) {
        return { ok: false, errors: [`ZIP file does not exist: ${absZip}`], summary: null };
      }

      if (options.extractTo) {
        workDir = path.resolve(options.extractTo);
        fs.mkdirSync(workDir, { recursive: true });
      } else {
        tempExtractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-verify-zip-'));
        workDir = tempExtractDir;
      }

      const zipBuf = fs.readFileSync(absZip);
      const { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } = await getZipJs();
      const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(zipBuf)));

      try {
        const entries = await reader.getEntries();
        if (entries.length === 0) {
          errors.push('ZIP archive contains 0 entries');
        }
        for (const entry of entries) {
          const safeRel = entry.filename.replace(/^\/+/, '');
          const destPath = path.resolve(workDir, safeRel);
          if (!destPath.startsWith(workDir + path.sep) && destPath !== workDir) {
            errors.push(`ZIP path traversal attempt: ${entry.filename}`);
            continue;
          }
          if (entry.directory) {
            fs.mkdirSync(destPath, { recursive: true });
          } else {
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            const bytes = await entry.getData(new Uint8ArrayWriter());
            if (typeof entry.signature === 'number' && !(bytes.length === 0 && entry.signature === 0)) {
              const actualCrc = crc32(bytes);
              if (actualCrc !== (entry.signature >>> 0)) {
                errors.push(`ZIP CRC32 mismatch on ${entry.filename}: expected ${entry.signature >>> 0}, got ${actualCrc}`);
              }
            }
            fs.writeFileSync(destPath, bytes);
            zipEntriesInfo.push({ filename: safeRel, bytes: bytes.length });
          }
        }
      } catch (err) {
        errors.push(`ZIP decompression failed: ${err.message}`);
      } finally {
        await reader.close().catch(() => {});
      }
    }

    if (!workDir || !fs.existsSync(workDir)) {
      return { ok: false, errors: [`Export directory not found: ${workDir}`], summary: null };
    }

    // Locate data.json and workbook.xlsx (either exact name or mapped standalone names)
    const jsonPath = options.jsonPath ? path.resolve(options.jsonPath) : path.join(workDir, 'data.json');
    const xlsxPath = options.xlsxPath ? path.resolve(options.xlsxPath) : path.join(workDir, 'workbook.xlsx');

    let dataJson = null;
    if (fs.existsSync(jsonPath)) {
      const rawJson = fs.readFileSync(jsonPath, 'utf8');
      if (rawJson.includes('\uFFFD')) {
        errors.push('data.json contains UTF-8 replacement character \\uFFFD');
      }
      try {
        dataJson = JSON.parse(rawJson);
      } catch (err) {
        errors.push(`data.json invalid JSON: ${err.message}`);
      }
      if (dataJson) {
        validateDataJson(dataJson, options, errors);
      }
    } else if (options.expectJson) {
      errors.push(`Expected data.json not found at ${jsonPath}`);
    }

    let parsedSheets = null;
    if (fs.existsSync(xlsxPath)) {
      const xlsxBuf = fs.readFileSync(xlsxPath);
      parsedSheets = await verifyXlsxBuffer(xlsxBuf, dataJson, errors);
    } else if (options.expectXlsx) {
      errors.push(`Expected workbook.xlsx not found at ${xlsxPath}`);
    }

    // Validate 1:1 media linkage & magic bytes
    const downloadedRelativePaths = new Set();
    let downloadedImagesCount = 0;
    let downloadedVideosCount = 0;
    let streamOnlyCount = 0;

    if (dataJson && Array.isArray(dataJson.media_manifest)) {
      const pathPattern = /^media\/(images|videos)\/post_\d{3,}_[a-zA-Z0-9_]+\/(img_\d{2,}|cmt_\d{3,}_img_\d{2,}|vid_\d{2,}|cmt_\d{3,}_vid_\d{2,})\.[a-z0-9]+$/;
      const checkMediaDisk = !options.skipMediaDiskCheck;
      const checkImagesDisk = checkMediaDisk && !options.skipImageDiskCheck;
      const checkVideosDisk = checkMediaDisk && !options.skipVideoDiskCheck;

      for (const item of dataJson.media_manifest) {
        if (item.download_status === 'downloaded') {
          if (!item.relative_path || typeof item.relative_path !== 'string') {
            errors.push(`MediaItem ${item.media_id} downloaded but relative_path is null/empty`);
            continue;
          }
          if (!pathPattern.test(item.relative_path)) {
            errors.push(`MediaItem ${item.media_id} relative_path violates deterministic contract: ${item.relative_path}`);
          }
          downloadedRelativePaths.add(item.relative_path);

          const shouldCheckItemDisk =
            (item.media_type === 'image' && checkImagesDisk) ||
            (item.media_type === 'video' && checkVideosDisk) ||
            (item.media_type !== 'image' && item.media_type !== 'video' && checkMediaDisk);

          if (shouldCheckItemDisk) {
            const diskFile =
              (options.standaloneMediaByRelPath && options.standaloneMediaByRelPath[item.relative_path]) ||
              path.join(workDir, item.relative_path);

            if (!fs.existsSync(diskFile)) {
              errors.push(`Missing downloaded media file for ${item.media_id}: expected ${item.relative_path}`);
              continue;
            }

            const buf = fs.readFileSync(diskFile);
            if (typeof item.byte_size === 'number' && item.byte_size > 0 && buf.length !== item.byte_size) {
              errors.push(`Byte size mismatch for ${item.relative_path}: manifest=${item.byte_size}, disk=${buf.length}`);
            }
            checkMagicBytes(buf, path.extname(item.relative_path), item.relative_path, errors);
          }

          if (item.media_type === 'image') downloadedImagesCount++;
          if (item.media_type === 'video') downloadedVideosCount++;
        } else if (item.download_status === 'stream_only_non_direct') {
          streamOnlyCount++;
          if (item.relative_path !== null) {
            errors.push(`Stream-only MediaItem ${item.media_id} must have relative_path === null, got ${item.relative_path}`);
          }
          if (typeof item.byte_size === 'number') {
            if (!Number.isFinite(item.byte_size) || item.byte_size !== 0) {
              errors.push(`Stream-only MediaItem ${item.media_id} must have byte_size === 0 or null, got ${item.byte_size}`);
            }
          } else if (item.byte_size !== undefined && item.byte_size !== null) {
            errors.push(`Stream-only MediaItem ${item.media_id} has invalid byte_size: ${item.byte_size}`);
          }
          if (!item.source_url) {
            errors.push(`Stream-only MediaItem ${item.media_id} missing source_url`);
          }
          if (!item.error_or_reason) {
            errors.push(`Stream-only MediaItem ${item.media_id} missing error_or_reason`);
          }
        } else if (
          item.download_status === 'failed' ||
          item.download_status === 'excluded_by_toggle' ||
          item.download_status === 'excluded_by_export_filter' ||
          item.download_status === 'url_only'
        ) {
          if (item.relative_path !== null) {
            errors.push(`Non-downloaded MediaItem ${item.media_id} (${item.download_status}) must have relative_path === null`);
          }
        } else {
          errors.push(`Unknown download_status "${item.download_status}" for ${item.media_id}`);
        }
      }

      // Check zero orphan files inside workDir/media/** (when media dir exists, e.g. inside ZIP)
      const mediaRoot = path.join(workDir, 'media');
      if (fs.existsSync(mediaRoot)) {
        const actualFiles = walkFiles(mediaRoot, workDir);
        for (const rel of actualFiles) {
          if (!downloadedRelativePaths.has(rel)) {
            errors.push(`Orphan media file found on disk not referenced in media_manifest: ${rel}`);
          }
        }
      }
    }

    if (options.expectImages && downloadedImagesCount === 0) {
      errors.push('Expected downloaded images (--expect-images), found 0');
    }
    if (options.expectVideos && downloadedVideosCount === 0) {
      errors.push('Expected downloaded videos (--expect-videos), found 0');
    }

    const summary = {
      posts: dataJson ? dataJson.posts.length : null,
      comments: dataJson
        ? dataJson.posts.reduce((acc, p) => acc + (Array.isArray(p.comments) ? p.comments.length : 0), 0)
        : null,
      mediaManifestCount: dataJson ? dataJson.media_manifest.length : null,
      downloadedImages: downloadedImagesCount,
      downloadedVideos: downloadedVideosCount,
      streamOnlyVideos: streamOnlyCount,
      sheets: parsedSheets ? Object.keys(parsedSheets) : null,
      zipEntries: zipEntriesInfo.length || null
    };

    return {
      ok: errors.length === 0,
      errors,
      summary,
      dataJson,
      parsedSheets
    };
  } finally {
    if (tempExtractDir) {
      fs.rmSync(tempExtractDir, { recursive: true, force: true });
    }
  }
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--zip') opts.zipPath = argv[++i];
    else if (arg === '--dir') opts.dirPath = argv[++i];
    else if (arg === '--extract-to') opts.extractTo = argv[++i];
    else if (arg === '--expect-json') opts.expectJson = true;
    else if (arg === '--expect-xlsx') opts.expectXlsx = true;
    else if (arg === '--expect-images') opts.expectImages = true;
    else if (arg === '--expect-videos') opts.expectVideos = true;
    else if (arg === '--min-posts') opts.minPosts = Number(argv[++i]);
    else if (arg === '--max-posts') opts.maxPosts = Number(argv[++i]);
    else if (arg === '--context') opts.context = argv[++i];
    else if (arg === '--no-comments') opts.noComments = true;
    else if (arg === '--no-images') opts.noImages = true;
    else if (arg === '--no-videos') opts.noVideos = true;
    else if (arg === '--no-links') opts.noLinks = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`Unknown CLI flag: ${arg}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help || (!opts.zipPath && !opts.dirPath)) {
      console.log(
        'Usage: node verify_export_package.mjs (--zip <file.zip> | --dir <dir>) [--expect-json] [--expect-xlsx] [--expect-images] [--expect-videos] [--min-posts N] [--max-posts N] [--context group|page|profile] [--no-comments] [--no-images] [--no-videos] [--no-links] [--extract-to <dir>] [--json]'
      );
      process.exit(opts.help ? 0 : 1);
    }
    const result = await verifyExportPackage(opts);
    console.log(JSON.stringify({ ok: result.ok, summary: result.summary, errors: result.errors }, null, 2));
    process.exit(result.ok ? 0 : 1);
  } catch (err) {
    console.error(JSON.stringify({ ok: false, errors: [err.message] }, null, 2));
    process.exit(1);
  }
}
