const textEncoder = new TextEncoder();

const PRECOMPRESSED_EXT_RE = /\.(?:jpe?g|png|gif|webp|avif|heic|mp4|m4v|mov|webm|zip|gz)$/i;

let crcTable = null;

function getCrcTable() {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crcTable = table;
  return crcTable;
}

export function crc32(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError("crc32 expects a Uint8Array");
  }
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function toDosDateTime(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const validDate = Number.isNaN(date.getTime()) ? new Date(Date.UTC(2026, 0, 1)) : date;
  const year = Math.min(2107, Math.max(1980, validDate.getUTCFullYear()));
  const month = validDate.getUTCMonth() + 1;
  const day = validDate.getUTCDate();
  const hours = validDate.getUTCHours();
  const minutes = validDate.getUTCMinutes();
  const seconds = validDate.getUTCSeconds();

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function normalizeZipPath(rawPath) {
  if (typeof rawPath !== "string") {
    throw new TypeError("ZIP entry path must be a string");
  }
  const cleaned = rawPath.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+/g, "/");
  if (!cleaned) {
    throw new Error("ZIP entry path cannot be empty");
  }
  const segments = cleaned.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error(`Invalid ZIP entry path segment in '${rawPath}'`);
    }
  }
  return segments.join("/");
}

async function toUint8Array(data) {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (data && typeof data.arrayBuffer === "function") {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (typeof data === "string") {
    return textEncoder.encode(data);
  }
  throw new TypeError("Unsupported ZIP entry data type");
}

async function compressEntry(path, rawBytes, options = {}) {
  if (
    options.compress === false ||
    rawBytes.length === 0 ||
    PRECOMPRESSED_EXT_RE.test(path) ||
    typeof globalThis.CompressionStream !== "function"
  ) {
    return { method: 0, payload: rawBytes };
  }

  try {
    const cs = new globalThis.CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    const readPromise = new Response(cs.readable).arrayBuffer();
    await writer.write(rawBytes);
    await writer.close();
    const compressed = new Uint8Array(await readPromise);
    if (compressed.length > 0 && compressed.length < rawBytes.length) {
      return { method: 8, payload: compressed };
    }
  } catch {
    // Fallback cleanly to STORE
  }
  return { method: 0, payload: rawBytes };
}

export class ZipBuilder {
  constructor() {
    this.entries = [];
    this.seenPaths = new Set();
  }

  addFile(rawPath, data, options = {}) {
    const path = normalizeZipPath(rawPath);
    if (this.seenPaths.has(path)) {
      throw new Error(`Duplicate ZIP entry path: ${path}`);
    }
    this.seenPaths.add(path);
    this.entries.push({
      path,
      data,
      compress: options.compress,
      mtime: options.mtime || new Date(),
    });
    return this;
  }

  async _buildChunks() {
    if (this.entries.length > 0xffff) {
      throw new Error(`ZIP32 entry count limit exceeded (${this.entries.length} > 65535)`);
    }

    const bodyChunks = [];
    const centralChunks = [];
    let offset = 0;
    let cdSize = 0;

    for (const entry of this.entries) {
      const rawBytes = await toUint8Array(entry.data);
      const nameBytes = textEncoder.encode(entry.path);
      const crc = crc32(rawBytes);
      const { dosTime, dosDate } = toDosDateTime(entry.mtime);
      const { method, payload } = await compressEntry(entry.path, rawBytes, {
        compress: entry.compress,
      });

      if (offset + 30 + nameBytes.length + payload.length > 0xffffffff) {
        throw new Error("ZIP32 4 GiB archive size limit exceeded");
      }

      // Local File Header (30 + filename)
      const lfh = new Uint8Array(30 + nameBytes.length);
      const lfhView = new DataView(lfh.buffer);
      lfhView.setUint32(0, 0x04034b50, true);
      lfhView.setUint16(4, 20, true);
      lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lfhView.setUint16(8, method, true);
      lfhView.setUint16(10, dosTime, true);
      lfhView.setUint16(12, dosDate, true);
      lfhView.setUint32(14, crc, true);
      lfhView.setUint32(18, payload.length, true);
      lfhView.setUint32(22, rawBytes.length, true);
      lfhView.setUint16(26, nameBytes.length, true);
      lfhView.setUint16(28, 0, true);
      lfh.set(nameBytes, 30);

      bodyChunks.push(lfh);
      if (payload.length > 0) {
        bodyChunks.push(payload);
      }

      // Central Directory Header (46 + filename)
      const cdh = new Uint8Array(46 + nameBytes.length);
      const cdhView = new DataView(cdh.buffer);
      cdhView.setUint32(0, 0x02014b50, true);
      cdhView.setUint16(4, 0x0314, true); // Unix + PKZIP 2.0
      cdhView.setUint16(6, 20, true);
      cdhView.setUint16(8, 0x0800, true); // UTF-8 filename flag
      cdhView.setUint16(10, method, true);
      cdhView.setUint16(12, dosTime, true);
      cdhView.setUint16(14, dosDate, true);
      cdhView.setUint32(16, crc, true);
      cdhView.setUint32(20, payload.length, true);
      cdhView.setUint32(24, rawBytes.length, true);
      cdhView.setUint16(28, nameBytes.length, true);
      cdhView.setUint16(30, 0, true);
      cdhView.setUint16(32, 0, true);
      cdhView.setUint16(34, 0, true);
      cdhView.setUint16(36, 0, true);
      cdhView.setUint32(38, (0o100644 << 16) >>> 0, true);
      cdhView.setUint32(42, offset, true);
      cdh.set(nameBytes, 46);

      centralChunks.push(cdh);
      cdSize += cdh.length;
      offset += lfh.length + payload.length;
    }

    if (offset + cdSize > 0xffffffff) {
      throw new Error("ZIP32 4 GiB central directory offset limit exceeded");
    }

    // End of Central Directory (22 bytes)
    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(4, 0, true);
    eocdView.setUint16(6, 0, true);
    eocdView.setUint16(8, this.entries.length, true);
    eocdView.setUint16(10, this.entries.length, true);
    eocdView.setUint32(12, cdSize, true);
    eocdView.setUint32(16, offset, true);
    eocdView.setUint16(20, 0, true);

    return [...bodyChunks, ...centralChunks, eocd];
  }

  async buildBytes() {
    const chunks = await this._buildChunks();
    const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
    const out = new Uint8Array(totalLength);
    let pos = 0;
    for (const chunk of chunks) {
      out.set(chunk, pos);
      pos += chunk.length;
    }
    return out;
  }

  async buildBlob() {
    const chunks = await this._buildChunks();
    return new Blob(chunks, { type: "application/zip" });
  }
}

export async function buildZipBytes(entries = [], options = {}) {
  const builder = new ZipBuilder();
  for (const entry of entries) {
    builder.addFile(entry.path, entry.data, {
      compress: entry.compress ?? options.compress,
      mtime: entry.mtime ?? options.mtime,
    });
  }
  return builder.buildBytes();
}

export async function buildZip(entries = [], options = {}) {
  const builder = new ZipBuilder();
  for (const entry of entries) {
    builder.addFile(entry.path, entry.data, {
      compress: entry.compress ?? options.compress,
      mtime: entry.mtime ?? options.mtime,
    });
  }
  return builder.buildBlob();
}
