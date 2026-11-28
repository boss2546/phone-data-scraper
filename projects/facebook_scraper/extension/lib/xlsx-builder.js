import { buildZipBytes } from "./zip-builder.js";

export const EXCEL_MAX_CELL_CHARS = 32767;
const TRUNCATION_SUFFIX = "...[TRUNCATED]";

export function sanitizeXmlText(value, maxChars = EXCEL_MAX_CELL_CHARS) {
  if (value === null || value === undefined) return "";
  let str = String(value);

  // Strip XML 1.0 illegal control characters (preserving \t, \n, \r) and FFFE/FFFF
  str = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "");

  // Replace lone UTF-16 surrogates with replacement character
  str = str.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "\uFFFD"
  );

  if (Number.isFinite(maxChars) && maxChars > 0 && str.length > maxChars) {
    if (maxChars <= TRUNCATION_SUFFIX.length) {
      return str.slice(0, maxChars);
    }
    let cut = maxChars - TRUNCATION_SUFFIX.length;
    if (cut > 0) {
      const lastCode = str.charCodeAt(cut - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        cut -= 1;
      }
    }
    return str.slice(0, cut) + TRUNCATION_SUFFIX;
  }

  return str;
}

export function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function colToLetter(colIndex1Based) {
  let n = Math.floor(Number(colIndex1Based));
  if (!Number.isFinite(n) || n < 1) {
    throw new RangeError(`colIndex1Based must be >= 1, got ${colIndex1Based}`);
  }
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function renderCell(ref, value, isHeader = false) {
  const styleIdx = isHeader ? 1 : 0;

  if (value === null || value === undefined || value === "") {
    return isHeader ? `<c r="${ref}" s="${styleIdx}"/>` : "";
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}" s="${styleIdx}"><v>${value}</v></c>`;
  }

  if (typeof value === "boolean") {
    return `<c r="${ref}" t="b" s="${styleIdx}"><v>${value ? 1 : 0}</v></c>`;
  }

  const clean = escapeXml(sanitizeXmlText(value));
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${clean}</t></is></c>`;
}

function renderWorksheetXml(sheet) {
  const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
  const colWidths = Array.isArray(sheet.colWidths) ? sheet.colWidths : [];

  const colsXml =
    colWidths.length > 0
      ? `<cols>${colWidths
          .map(
            (w, idx) =>
              `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
          )
          .join("")}</cols>`
      : "";

  const sheetViewsXml = sheet.freezeHeader
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  const rowXmlParts = [];
  for (let r = 0; r < rows.length; r++) {
    const rowNum = r + 1;
    const rowValues = Array.isArray(rows[r]) ? rows[r] : [];
    const isHeader = r === 0;
    const cellsXml = [];
    for (let c = 0; c < rowValues.length; c++) {
      const ref = `${colToLetter(c + 1)}${rowNum}`;
      const cellXml = renderCell(ref, rowValues[c], isHeader);
      if (cellXml) cellsXml.push(cellXml);
    }
    rowXmlParts.push(`<row r="${rowNum}">${cellsXml.join("")}</row>`);
  }

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetViewsXml +
    colsXml +
    `<sheetData>${rowXmlParts.join("")}</sheetData>` +
    `</worksheet>`
  );
}

function buildStylesXml() {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF5"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`
  );
}

function buildContentTypesXml(sheetCount) {
  const sheetOverrides = [];
  for (let i = 1; i <= sheetCount; i++) {
    sheetOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  }
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheetOverrides.join("") +
    `</Types>`
  );
}

function buildRootRelsXml() {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`
  );
}

function buildWorkbookXml(sheets) {
  const sheetNodes = sheets
    .map(
      (sheet, idx) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheetNodes}</sheets>` +
    `</workbook>`
  );
}

function buildWorkbookRelsXml(sheetCount) {
  const rels = [];
  for (let i = 1; i <= sheetCount; i++) {
    rels.push(
      `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`
    );
  }
  rels.push(
    `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    rels.join("") +
    `</Relationships>`
  );
}

export function buildWorkbookParts(exportData = {}) {
  const context = exportData.context || {};
  const config = exportData.scrape_config || {};
  const summary = exportData.summary || {};
  const posts = Array.isArray(exportData.posts) ? exportData.posts : [];
  const mediaManifest = Array.isArray(exportData.media_manifest) ? exportData.media_manifest : [];

  const summaryRows = [
    ["Metric", "Value"],
    ["schema_version", String(exportData.schema_version ?? "1.0.0")],
    ["exported_at", String(exportData.exported_at ?? "")],
    ["context_type", String(context.context_type ?? "")],
    ["source_url", String(context.source_url ?? "")],
    ["source_title", String(context.source_title ?? "")],
    ["stop_mode", String(config.stopMode ?? "")],
    ["stop_reason", String(summary.stop_reason ?? "")],
    ["started_at", String(summary.started_at ?? "")],
    ["finished_at", String(summary.finished_at ?? "")],
    ["total_posts", Number(summary.total_posts ?? posts.length)],
    ["total_comments", Number(summary.total_comments ?? 0)],
    ["total_links", Number(summary.total_links ?? 0)],
    ["total_media_items", Number(summary.total_media_items ?? mediaManifest.length)],
    ["images_downloaded", Number(summary.images_downloaded ?? 0)],
    ["videos_downloaded", Number(summary.videos_downloaded ?? 0)],
    ["stream_only_non_direct", Number(summary.stream_only_non_direct ?? 0)],
    ["media_failed", Number(summary.media_failed ?? 0)],
    ["toggles_comments", Boolean(config.toggles?.comments)],
    ["toggles_images", Boolean(config.toggles?.images)],
    ["toggles_videos", Boolean(config.toggles?.videos)],
    ["toggles_links", Boolean(config.toggles?.links)],
  ];

  const postRows = [
    [
      "post_index",
      "post_key",
      "post_id",
      "post_url",
      "context_type",
      "is_pinned",
      "is_sponsored",
      "author_name",
      "author_url",
      "created_at_iso",
      "created_at_raw",
      "text",
      "links_json",
      "reactions_count",
      "comments_count",
      "shares_count",
      "extracted_comments_count",
      "images_count",
      "videos_count",
      "image_relative_paths",
      "video_relative_paths",
      "video_stream_urls",
    ],
  ];

  const commentRows = [
    [
      "post_index",
      "post_key",
      "post_id",
      "comment_index",
      "comment_id",
      "parent_comment_id",
      "depth",
      "author_name",
      "author_url",
      "created_at_iso",
      "created_at_raw",
      "text",
      "links_json",
      "reactions_count",
      "media_relative_paths",
      "media_source_urls",
    ],
  ];

  for (const post of posts) {
    const postImages = Array.isArray(post.media?.images) ? post.media.images : [];
    const postVideos = Array.isArray(post.media?.videos) ? post.media.videos : [];
    const postComments = Array.isArray(post.comments) ? post.comments : [];
    const postLinks = Array.isArray(post.links) ? post.links : [];

    postRows.push([
      Number(post.post_index ?? 0),
      String(post.post_key ?? ""),
      String(post.post_id ?? ""),
      String(post.post_url ?? ""),
      String(post.context_type ?? ""),
      Boolean(post.is_pinned),
      Boolean(post.is_sponsored),
      String(post.author?.name ?? ""),
      String(post.author?.url ?? ""),
      String(post.timestamps?.created_at_iso ?? ""),
      String(post.timestamps?.created_at_raw ?? ""),
      String(post.text ?? ""),
      JSON.stringify(postLinks),
      post.engagement?.reactions ?? null,
      post.engagement?.comments ?? null,
      post.engagement?.shares ?? null,
      postComments.length,
      postImages.length,
      postVideos.length,
      postImages
        .map((m) => m.relative_path)
        .filter(Boolean)
        .join("; "),
      postVideos
        .map((m) => m.relative_path)
        .filter(Boolean)
        .join("; "),
      postVideos
        .map((m) => m.stream_url || (m.download_status === "stream_only_non_direct" ? m.source_url : null))
        .filter(Boolean)
        .join("; "),
    ]);

    for (let idx = 0; idx < postComments.length; idx++) {
      const cmt = postComments[idx];
      const cmtIndex = cmt.comment_index ?? idx + 1;
      const cmtImages = Array.isArray(cmt.media?.images) ? cmt.media.images : [];
      const cmtVideos = Array.isArray(cmt.media?.videos) ? cmt.media.videos : [];
      const cmtMedia = [...cmtImages, ...cmtVideos];

      commentRows.push([
        Number(post.post_index ?? 0),
        String(post.post_key ?? ""),
        String(post.post_id ?? ""),
        Number(cmtIndex),
        String(cmt.comment_id ?? ""),
        cmt.parent_comment_id !== null && cmt.parent_comment_id !== undefined
          ? String(cmt.parent_comment_id)
          : "",
        Number(cmt.depth ?? 0),
        String(cmt.author?.name ?? ""),
        String(cmt.author?.url ?? ""),
        String(cmt.timestamps?.created_at_iso ?? ""),
        String(cmt.timestamps?.created_at_raw ?? ""),
        String(cmt.text ?? ""),
        JSON.stringify(Array.isArray(cmt.links) ? cmt.links : []),
        cmt.reactions_count ?? 0,
        cmtMedia
          .map((m) => m.relative_path)
          .filter(Boolean)
          .join("; "),
        cmtMedia
          .map((m) => m.source_url || m.stream_url)
          .filter(Boolean)
          .join("; "),
      ]);
    }
  }

  const mediaRows = [
    [
      "media_id",
      "media_type",
      "parent_type",
      "post_index",
      "post_key",
      "post_id",
      "comment_index",
      "comment_id",
      "relative_path",
      "download_status",
      "source_url",
      "stream_url",
      "mime_type",
      "byte_size",
      "error_or_reason",
    ],
  ];

  for (const item of mediaManifest) {
    mediaRows.push([
      String(item.media_id ?? ""),
      String(item.media_type ?? ""),
      String(item.parent_type ?? ""),
      item.post_index ?? null,
      String(item.post_key ?? ""),
      String(item.post_id ?? ""),
      item.comment_index ?? null,
      item.comment_id !== null && item.comment_id !== undefined ? String(item.comment_id) : "",
      item.relative_path ?? "",
      String(item.download_status ?? ""),
      String(item.source_url ?? ""),
      String(item.stream_url ?? ""),
      String(item.mime_type ?? ""),
      item.byte_size ?? 0,
      String(item.error_or_reason ?? ""),
    ]);
  }

  const sheets = [
    {
      name: "Summary",
      rows: summaryRows,
      colWidths: [28, 64],
      freezeHeader: false,
    },
    {
      name: "Posts",
      rows: postRows,
      colWidths: [12, 28, 22, 42, 14, 10, 12, 24, 34, 24, 20, 60, 40, 14, 14, 14, 16, 12, 12, 48, 48, 48],
      freezeHeader: true,
    },
    {
      name: "Comments",
      rows: commentRows,
      colWidths: [12, 28, 22, 14, 22, 22, 10, 24, 34, 24, 20, 60, 40, 14, 48, 48],
      freezeHeader: true,
    },
    {
      name: "Media_Index",
      rows: mediaRows,
      colWidths: [20, 12, 12, 12, 28, 22, 14, 22, 54, 24, 54, 48, 20, 14, 36],
      freezeHeader: true,
    },
  ];

  const files = [
    { path: "[Content_Types].xml", data: buildContentTypesXml(sheets.length) },
    { path: "_rels/.rels", data: buildRootRelsXml() },
    { path: "xl/workbook.xml", data: buildWorkbookXml(sheets) },
    { path: "xl/_rels/workbook.xml.rels", data: buildWorkbookRelsXml(sheets.length) },
    { path: "xl/styles.xml", data: buildStylesXml() },
    ...sheets.map((sheet, idx) => ({
      path: `xl/worksheets/sheet${idx + 1}.xml`,
      data: renderWorksheetXml(sheet),
    })),
  ];

  return { sheets, files };
}

export async function buildXlsxBytes(exportData) {
  const { files } = buildWorkbookParts(exportData);
  return buildZipBytes(files);
}

export async function buildXlsxBlob(exportData) {
  const bytes = await buildXlsxBytes(exportData);
  return new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
