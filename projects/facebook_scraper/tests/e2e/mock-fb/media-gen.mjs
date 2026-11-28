import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bufferCache = new Map();

function colorFromSeed(seed) {
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  return `0x${hash.slice(0, 6)}`;
}

function sizeFromSeed(seed, base = 64) {
  const hash = crypto.createHash('sha256').update(seed).digest();
  const w = base + (hash[0] % 16) * 2;
  const h = base + (hash[1] % 16) * 2;
  return `${w}x${h}`;
}

export function getSyntheticImageBuffer(name, ext = 'jpg') {
  const normalizedExt = ext.toLowerCase().replace(/^\./, '');
  const cacheKey = `${normalizedExt}:${name}`;
  if (bufferCache.has(cacheKey)) {
    return bufferCache.get(cacheKey);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-img-'));
  const outFile = path.join(tmpDir, `out.${normalizedExt}`);
  const color = colorFromSeed(cacheKey);
  const size = sizeFromSeed(cacheKey, 64);

  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `color=c=${color}:s=${size}:d=1`,
        '-frames:v',
        '1',
        '-update',
        '1',
        outFile
      ],
      { stdio: 'pipe' }
    );
    const buf = fs.readFileSync(outFile);
    bufferCache.set(cacheKey, buf);
    return buf;
  } catch (err) {
    throw new Error(`ffmpeg failed generating ${cacheKey}: ${err.message}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function getSyntheticVideoBuffer(name = 'sample_hd.mp4', size = '128x72') {
  const cacheKey = `mp4:${name}:${size}`;
  if (bufferCache.has(cacheKey)) {
    return bufferCache.get(cacheKey);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-vid-'));
  const outFile = path.join(tmpDir, 'out.mp4');
  const color = colorFromSeed(cacheKey);

  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `color=c=${color}:s=${size}:d=1:r=10`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outFile
      ],
      { stdio: 'pipe' }
    );
    const buf = fs.readFileSync(outFile);
    bufferCache.set(cacheKey, buf);
    return buf;
  } catch (err) {
    throw new Error(`ffmpeg failed generating ${cacheKey}: ${err.message}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
