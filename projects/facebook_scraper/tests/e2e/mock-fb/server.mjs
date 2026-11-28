import https from 'node:https';
import path from 'node:path';
import { generateMockFbCert } from './cert.mjs';
import { buildRoutesCatalog, renderFixtureHtml } from './fixtures.mjs';
import { getSyntheticImageBuffer, getSyntheticVideoBuffer } from './media-gen.mjs';

export async function startMockFbServer() {
  const certObj = generateMockFbCert();
  let port = 0;
  let catalog = null;
  const sockets = new Set();
  const requestStats = {
    graphqlRequests: 0,
    mediaRequests: [],
    pageRequests: []
  };

  const server = https.createServer(
    {
      key: certObj.key,
      cert: certObj.cert
    },
    async (req, res) => {
      try {
        const hostHeader = (req.headers.host || 'www.facebook.com').split(':')[0].toLowerCase();
        const url = new URL(req.url || '/', `https://${hostHeader}:${port}`);
        const pathname = url.pathname;

        // 1. Cross-origin media servers (NO Access-Control-Allow-Origin!)
        if (
          hostHeader.includes('fbcdn.net') ||
          pathname.startsWith('/v/') ||
          pathname.startsWith('/t39.')
        ) {
          requestStats.mediaRequests.push({ host: hostHeader, path: pathname });

          if (pathname === '/v/404_missing.jpg') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
          }

          if (pathname === '/v/html_wall.mp4') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!DOCTYPE html><html><head><title>Log in</title></head><body>Login required</body></html>');
            return;
          }

          if (pathname.endsWith('.m3u8')) {
            res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
            res.end('#EXTM3U\n#EXT-X-VERSION:3\n');
            return;
          }

          if (pathname.endsWith('.mpd')) {
            res.writeHead(200, { 'Content-Type': 'application/dash+xml' });
            res.end('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>');
            return;
          }

          if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) {
            const buf = getSyntheticImageBuffer(path.basename(pathname), 'jpg');
            res.writeHead(200, {
              'Content-Type': 'image/jpeg',
              'Content-Length': String(buf.length),
              'Cache-Control': 'no-store'
            });
            res.end(buf);
            return;
          }

          if (pathname.endsWith('.png')) {
            const buf = getSyntheticImageBuffer(path.basename(pathname), 'png');
            res.writeHead(200, {
              'Content-Type': 'image/png',
              'Content-Length': String(buf.length),
              'Cache-Control': 'no-store'
            });
            res.end(buf);
            return;
          }

          if (pathname.endsWith('.mp4')) {
            const name = path.basename(pathname);
            const buf = getSyntheticVideoBuffer(name, name.includes('hd') ? '128x72' : '64x64');
            const range = req.headers.range;
            if (range) {
              const m = /^bytes=(\d+)-(\d*)$/.exec(range);
              if (m) {
                const start = Number(m[1]);
                const end = m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
                const chunk = buf.subarray(start, end + 1);
                res.writeHead(206, {
                  'Content-Type': 'video/mp4',
                  'Accept-Ranges': 'bytes',
                  'Content-Range': `bytes ${start}-${end}/${buf.length}`,
                  'Content-Length': String(chunk.length)
                });
                res.end(chunk);
                return;
              }
            }
            res.writeHead(200, {
              'Content-Type': 'video/mp4',
              'Accept-Ranges': 'bytes',
              'Content-Length': String(buf.length),
              'Cache-Control': 'no-store'
            });
            res.end(buf);
            return;
          }
        }

        // 2. Non-Facebook endpoint (for T2-F01-01)
        if (pathname === '/not-facebook') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<!DOCTYPE html><html><head><title>Not Facebook</title></head><body><h1>External Site</h1></body></html>');
          return;
        }

        // 3. Mock static UI emoji/rsrc icons on www.facebook.com
        if (pathname.startsWith('/images/emoji.php') || pathname.startsWith('/rsrc.php')) {
          const buf = getSyntheticImageBuffer(pathname, 'png');
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': String(buf.length)
          });
          res.end(buf);
          return;
        }

        // 4. Relay /api/graphql/ endpoint
        if (pathname === '/api/graphql/' && req.method === 'POST') {
          requestStats.graphqlRequests += 1;
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let parsed = {};
          try {
            parsed = JSON.parse(rawBody || '{}');
          } catch {
            parsed = {};
          }
          const payload = parsed.mockPayload || { data: {} };
          const jsonStr = JSON.stringify(payload);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': String(Buffer.byteLength(jsonStr))
          });
          res.end(jsonStr);
          return;
        }

        // 5. HTML context pages
        requestStats.pageRequests.push(pathname + url.search);
        const routeKey = resolveRouteKey(pathname);
        if (routeKey && catalog[routeKey]) {
          const html = renderFixtureHtml(catalog[routeKey]);
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(html);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Mock FB Route Not Found: ${pathname}`);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Mock FB Server Error: ${err.message}`);
      }
    }
  );

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      port = addr.port;
      catalog = buildRoutesCatalog(port);
      resolve();
    });
  });

  return {
    port,
    fbOrigin: `https://www.facebook.com:${port}`,
    imgOrigin: `https://scontent.fbcdn.net:${port}`,
    vidOrigin: `https://video.fbcdn.net:${port}`,
    localhostOrigin: `https://localhost:${port}`,
    stats: requestStats,
    url(routePath) {
      return `https://www.facebook.com:${port}${routePath.startsWith('/') ? '' : '/'}${routePath}`;
    },
    async stop() {
      for (const s of sockets) {
        try {
          s.destroy();
        } catch {}
      }
      await new Promise((resolve) => server.close(() => resolve()));
      certObj.cleanup();
    }
  };
}

function resolveRouteKey(pathname) {
  if (pathname === '/groups/devthailand2026' || pathname === '/groups/devthailand2026/') return '/groups/devthailand2026/';
  if (pathname === '/TechPulseTH' || pathname === '/TechPulseTH/' || pathname === '/TechPulseTH/posts' || pathname === '/TechPulseTH/posts/') {
    return '/TechPulseTH/';
  }
  if (pathname === '/profile.php') return '/profile.php';
  if (pathname === '/somchai.dev' || pathname === '/somchai.dev/') return '/somchai.dev';
  if (pathname === '/groups/emptygroup2026' || pathname === '/groups/emptygroup2026/') return '/groups/emptygroup2026/';
  if (pathname === '/groups/slownet2026' || pathname === '/groups/slownet2026/') return '/groups/slownet2026/';
  if (pathname === '/groups/bumpedgroup2026' || pathname === '/groups/bumpedgroup2026/') return '/groups/bumpedgroup2026/';
  if (pathname === '/groups/stuckspinner2026' || pathname === '/groups/stuckspinner2026/') return '/groups/stuckspinner2026/';
  if (pathname === '/groups/shortpage2026' || pathname === '/groups/shortpage2026/') return '/groups/shortpage2026/';
  if (pathname === '/groups/noendbanner2026' || pathname === '/groups/noendbanner2026/') return '/groups/noendbanner2026/';
  return null;
}
