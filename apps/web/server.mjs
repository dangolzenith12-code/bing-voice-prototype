import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
const port = Number(process.env.PORT ?? 3000);
const host = '0.0.0.0';
const apiProxyTarget = process.env.API_PROXY_TARGET || process.env.API_INTERNAL_URL || '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'bing-web' }));
    return;
  }

  // Forward /api requests to backend API container when configured
  if (apiProxyTarget && (urlPath === '/api' || urlPath.startsWith('/api/'))) {
    try {
      const targetUrl = new URL(req.url, apiProxyTarget);
      const clientHeaders = { ...req.headers };
      delete clientHeaders.host;
      clientHeaders['x-forwarded-host'] = req.headers.host || '';
      clientHeaders['x-forwarded-proto'] = req.headers['x-forwarded-proto'] || 'http';

      const proxyReq = http.request(
        targetUrl,
        {
          method: req.method,
          headers: {
            ...clientHeaders,
            host: targetUrl.host,
          },
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
          proxyRes.pipe(res);
        },
      );

      proxyReq.on('error', (err) => {
        console.error('API proxy error:', err.message);
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              code: 'BAD_GATEWAY',
              message: 'Unable to reach backend API service',
            },
          }),
        );
      });

      req.pipe(proxyReq);
      return;
    } catch (err) {
      console.error('Proxy routing error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({ error: { code: 'PROXY_ERROR', message: 'Proxy configuration error' } }),
      );
      return;
    }
  }

  const normalized = path.posix.normalize(urlPath).replace(/^\/+/, '');
  const candidate = path.resolve(distDir, normalized || 'index.html');
  const isInsideDist = candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`);
  const filePath =
    isInsideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(distDir, 'index.html');

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  const cacheControl =
    filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable';

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, host, () => {
  console.log(`BinG web server listening at http://${host}:${port}`);
  if (apiProxyTarget) {
    console.log(`Forwarding /api requests to ${apiProxyTarget}`);
  }
});
