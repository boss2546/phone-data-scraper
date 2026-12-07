#!/usr/bin/env node
'use strict';

const dgram = require('dgram');
const os = require('os');

const UDP_PORT = 14000;
const MULTICAST_GROUPS = [
  '225.10.67.39',
  '239.255.225.160',
  '239.255.225.150',
  '239.255.255.150',
  '239.2.3.1',
];
const MAGIC = Buffer.from([0x80, 0x00, 0x00, 0x00]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN_RE = /\x0a(.)([A-Za-z][A-Za-z0-9]{2,30}Domain)/;

const round = (v, digits = 2) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(digits)) : null);
const pick = (...vals) => {
  for (const v of vals) if (v !== undefined && v !== null) return v;
  return null;
};

function readVarint(buf, idx) {
  let val = 0n, shift = 0n;
  while (idx < buf.length && shift <= 63n) {
    const b = buf[idx++];
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [Number(val), idx];
    shift += 7n;
  }
  return [null, idx];
}

const MAX_MSG_BYTES = 32 * 1024 * 1024;

// 1) แยก Chunk หัว 80 00 00 00 (1 UDP อาจมี 1 หรือหลาย Chunk และรองรับไฟล์ >64KB)
function splitChunks(buf) {
  if (buf.length < 24 || buf.subarray(0, 20).every((b) => b === 0) || !buf.subarray(0, 4).equals(MAGIC)) {
    return [];
  }
  const firstMsgId = buf.subarray(8, 16);
  const starts = [0];
  for (let pos = buf.indexOf(MAGIC, 20); pos !== -1 && pos + 20 <= buf.length; pos = buf.indexOf(MAGIC, pos + 4)) {
    const ts = buf.readUInt32BE(pos + 4);
    const off = buf.readUInt32BE(pos + 16);
    const sameId = buf.subarray(pos + 8, pos + 16).equals(firstMsgId);
    const plausible = (ts >= 1500000000 && ts <= 2500000000) || (sameId && (off === 0 || off % 200 === 0));
    if (!plausible || off > MAX_MSG_BYTES) continue;
    if (off === 0 && (pos + 24 > buf.length || buf.readUInt32LE(pos + 20) < 20 || buf.readUInt32LE(pos + 20) > MAX_MSG_BYTES)) continue;
    starts.push(pos);
  }
  return starts.flatMap((pos, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : buf.length;
    if (pos + 20 > end) return [];
    const msgId = buf.subarray(pos + 8, pos + 16).toString('hex');
    const offset = buf.readUInt32BE(pos + 16);
    if (offset === 0) {
      if (pos + 24 > end) return [];
      const totalLen = buf.readUInt32LE(pos + 20);
      return totalLen >= 20 && totalLen <= MAX_MSG_BYTES ? [{ msgId, offset: 0, totalLen, data: buf.subarray(pos + 24, end) }] : [];
    }
    return [{ msgId, offset, totalLen: null, data: buf.subarray(pos + 20, end) }];
  });
}

// 2) ต่อ Chunk ตาม msgId (กฎ Wayren: offset=0 มี 4B total_len รวมอยู่ในก้อน 200B -> offset>0 ต้องลบ 4)
function createAssembler(ttlMs = 1800000) {
  const pending = new Map();
  return (chunks) => {
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.ts > ttlMs) pending.delete(k);

    for (const ch of chunks) {
      const entry = pending.get(ch.msgId) || { ts: now, totalLen: null, chunks: new Map() };
      entry.ts = now;
      if (ch.totalLen !== null) entry.totalLen = ch.totalLen;
      entry.chunks.set(ch.offset, ch.data);
      pending.set(ch.msgId, entry);

      if (!entry.totalLen || !entry.chunks.has(0)) continue;
      const ordered = [...entry.chunks.entries()]
        .map(([off, data]) => [off === 0 ? 0 : Math.max(0, off - 4), data])
        .sort((a, b) => a[0] - b[0]);

      let covered = 0;
      for (const [pOff, data] of ordered) {
        if (pOff > covered) { covered = -1; break; }
        covered = Math.max(covered, pOff + data.length);
      }
      if (covered < entry.totalLen) continue;

      const out = Buffer.alloc(entry.totalLen);
      for (const [pOff, data] of ordered) {
        if (pOff >= entry.totalLen) continue;
        const n = Math.min(data.length, entry.totalLen - pOff);
        data.copy(out, pOff, 0, n);
      }
      pending.delete(ch.msgId);
      return { payload: out, chunksCount: entry.chunks.size };
    }
    return null;
  };
}

// 3) เดินต้นไม้ Protobuf (Wire types: 0=varint, 1=double LE, 2=bytes/string, 5=float LE)
function walkProtobuf(buf, path = '', depth = 0, out = { uuids: [], labels: [], paths: {} }) {
  if (depth > 7) return out;
  for (let i = 0; i < buf.length;) {
    const [tag, ni] = readVarint(buf, i);
    if (!tag) break;
    const f = tag >> 3, wt = tag & 7;
    if (f === 0 || f > 200) break;
    const key = path ? `${path}.f${f}` : `f${f}`;
    i = ni;

    if (wt === 0) {
      const [val, i2] = readVarint(buf, i);
      if (val === null) break;
      out.paths[key] = val;
      i = i2;
    } else if (wt === 1) {
      if (i + 8 > buf.length) break;
      const val = buf.readDoubleLE(i);
      i += 8;
      if (Number.isFinite(val) && Math.abs(val) < 1e9) out.paths[key] = Number(val.toFixed(7));
    } else if (wt === 2) {
      const [len, i2] = readVarint(buf, i);
      if (len === null || len < 0 || i2 + len > buf.length) break;
      const sub = buf.subarray(i2, i2 + len);
      i = i2 + len;
      if (len > 0) {
        const txt = sub.toString('utf8');
        if (/^[\x20-\x7e\t\u0e00-\u0e7f]+$/.test(txt) && Buffer.from(txt, 'utf8').equals(sub)) {
          if (UUID_RE.test(txt)) out.uuids.push(txt.toLowerCase());
          else if (!txt.endsWith('Domain') && txt.length <= 256) out.labels.push(txt);
          out.paths[key] = txt;
          continue;
        }
        walkProtobuf(sub, key, depth + 1, out);
      }
    } else if (wt === 5) {
      if (i + 4 > buf.length) break;
      const val = buf.readFloatLE(i);
      i += 4;
      if (Number.isFinite(val) && Math.abs(val) < 1e9) out.paths[key] = Number(val.toFixed(6));
    } else break;
  }
  return out;
}

// 4) ถอด *Domain Payload -> Object ค่าจริงล้วน (null ถ้าไม่มีในแพ็กเก็ต)
function decodeDomainPayload(buf, chunksCount = 1) {
  const m = DOMAIN_RE.exec(buf.toString('latin1'));
  if (!m || m[1].charCodeAt(0) !== m[2].length) return null;

  let pb = buf.subarray(m.index);
  const tag2Pos = 2 + m[2].length;
  if (pb[tag2Pos] === 0x12) {
    const [bodyLen, bodyOff] = readVarint(pb, tag2Pos + 1);
    if (bodyLen !== null && bodyOff + bodyLen <= pb.length) pb = pb.subarray(0, bodyOff + bodyLen);
  }

  const out = walkProtobuf(pb);
  const domain = m[2];
  const p = out.paths;
  const isTrack = domain === 'TrackDomain' && out.uuids.length >= 2;

  const lat = typeof p['f2.f13.f5.f1'] === 'number' && Math.abs(p['f2.f13.f5.f1']) <= 85 ? round(p['f2.f13.f5.f1'], 6) : null;
  const lon = typeof p['f2.f13.f5.f2'] === 'number' && Math.abs(p['f2.f13.f5.f2']) <= 180 ? round(p['f2.f13.f5.f2'], 6) : null;

  const base = {
    domain,
    chunks: chunksCount,
    unitUuid: isTrack ? (p['f2.f13.f1.f1'] || out.uuids[1]) : (p['f2.f8.f1'] || p['f2.f9.f1'] || out.uuids[0] || null),
    callsign: isTrack ? (p['f2.f13.f2'] || p['f2.f13.f1.f2'] || null) : (p['f2.f9.f2'] || p['f2.f8.f2'] || null),
    remark: p['f2.f10'] || null,
    originatorUuid: isTrack ? (p['f2.f9.f1'] || out.uuids[0] || null) : undefined,
    originatorCallsign: isTrack ? (p['f2.f9.f2'] || null) : undefined,
    sidc: p['f2.f13.f3'] || p['f2.f27'] || undefined,
    lat: domain === 'BiometricsDataDomain' ? round(p['f2.f20'], 6) : lat,
    lon: domain === 'BiometricsDataDomain' ? round(p['f2.f21'], 6) : lon,
    altM: domain === 'BiometricsDataDomain' ? round(p['f2.f19']) : round(pick(p['f2.f13.f5.f4.f1'], p['f2.f13.f5.f3.f1'])),
    accuracyM: round(p['f2.f13.f5.f6.f2.f1']),
    speed: domain === 'BiometricsDataDomain' ? round(p['f2.f23']) : round(p['f2.f13.f6.f1']),
    bearingDeg: domain === 'BiometricsDataDomain' ? round(p['f2.f24']) : round(p['f2.f13.f9.f1']),
    updatedAtMs: pick(p['f2.f9.f4'], p['f2.f13.f1.f4'], p['f2.f6']),
  };
  if (domain === 'FreeTextDomain') base.messageText = pick(p['f2.f14']);
  if (domain === 'AlertDomain') base.alertSeverity = pick(p['f2.f9']);
  if (domain === 'BiometricsDataDomain') {
    base.unitUuid = pick(p['f2.f8'], base.unitUuid);
    base.heartRate = pick(p['f2.f10']);
    base.spo2 = pick(p['f2.f33']);
  }
  return base;
}

function decodeWayrenPacket(rawBuf, assemble = createAssembler()) {
  if (rawBuf.length >= 24 && rawBuf.subarray(0, 20).every((b) => b === 0)) {
    return { type: 'SyncControl', size: rawBuf.length };
  }
  const chunks = splitChunks(rawBuf);
  if (chunks.length) {
    const assembled = assemble(chunks);
    if (!assembled) return { type: 'FragmentPending', msgId: chunks[0].msgId, size: rawBuf.length };
    const decoded = decodeDomainPayload(assembled.payload, assembled.chunksCount);
    if (decoded) return { type: 'Domain', ...decoded };
  }
  const direct = decodeDomainPayload(rawBuf, 1);
  return direct ? { type: 'Domain', ...direct } : { type: 'Unknown', size: rawBuf.length };
}

// 5) ตัวรับ UDP:14000 เรียลไทม์ + แสดงทั้ง RAW และ DECODED (JS Object) บน Terminal
function formatRawPreview(msg, maxBytes = 64) {
  const slice = msg.subarray(0, maxBytes);
  const hex = [...slice].map((b) => b.toString(16).padStart(2, '0')).join(' ') + (msg.length > maxBytes ? ' ...' : '');
  const ascii = [...slice].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
  return { sizeBytes: msg.length, hexPreview: hex, asciiPreview: ascii };
}

function startLiveListener() {
  const assemble = createAssembler();
  const joinedIfaces = new Set();
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let seq = 0;
  let syncCount = 0;
  let lastHeartbeatAt = 0;

  const refreshMulticast = () => {
    for (const addrs of Object.values(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family !== 'IPv4' || a.internal) continue;
        for (const group of MULTICAST_GROUPS) {
          const key = `${group}@${a.address}`;
          if (joinedIfaces.has(key)) continue;
          try {
            sock.addMembership(group, a.address);
            joinedIfaces.add(key);
            console.log(`[NET] Joined ${group}:${UDP_PORT} on ${a.address}`);
          } catch {}
        }
      }
    }
  };

  sock.on('error', (err) => console.error(`[ERR] UDP:${UDP_PORT} -> ${err.message}`));

  sock.on('message', (msg, rinfo) => {
    seq += 1;
    const res = decodeWayrenPacket(msg, assemble);
    const ts = new Date().toLocaleTimeString('th-TH', { hour12: false });

    if (res.type === 'SyncControl') {
      syncCount += 1;
      const now = Date.now();
      if (syncCount === 1 || now - lastHeartbeatAt >= 5000) {
        lastHeartbeatAt = now;
        console.log(`[${ts}] #${seq} ${rinfo.address}:${rinfo.port} (${msg.length}B) | [SYNC BEACON x${syncCount}]`);
      }
      return;
    }

    const raw = formatRawPreview(msg);
    console.log('='.repeat(72));
    console.log(`[${ts}] #${seq} FROM ${rinfo.address}:${rinfo.port} (${msg.length} bytes)`);
    console.log('  1) RAW     :', JSON.stringify(raw));
    console.log('  2) DECODED :', JSON.stringify(res, null, 2));
  });

  sock.bind(UDP_PORT, '0.0.0.0', () => {
    console.log(`Listening Wayren UDP:${UDP_PORT} on ${os.platform()} (${os.arch()}) ... (Ctrl+C to stop)`);
    refreshMulticast();
    setInterval(refreshMulticast, 3000).unref();
  });
}

if (require.main === module) startLiveListener();
module.exports = { decodeWayrenPacket, createAssembler, splitChunks, walkProtobuf };
