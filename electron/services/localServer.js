/**
 * electron/services/localServer.js
 *
 * Serves the built renderer (the `dist/` folder produced by
 * `vite build`) over a real http://127.0.0.1 origin in production,
 * instead of loading it via the file:// protocol.
 *
 * Why this exists: YouTube's embedded player (and many other embeds)
 * reject file:// origins outright — that's what causes "Error 153 /
 * Video player configuration error" in the packaged app even though
 * the same video previews fine in `npm run dev` (where the window
 * loads http://localhost:5173 from Vite).
 *
 * This has zero extra npm dependencies — just Node's built-in
 * http/fs/path modules — so nothing needs reinstalling.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Starts a local static file server rooted at `rootDir`.
 * Resolves with the chosen port once the server is listening.
 *
 * @param {string} rootDir - absolute path to the built `dist` folder
 * @returns {Promise<{ port: number, close: () => void }>}
 */
function startLocalServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        let urlPath = decodeURIComponent(req.url.split('?')[0]);
        if (urlPath === '/') urlPath = '/index.html';

        // Resolve against rootDir and make sure we never escape it
        // (basic path-traversal guard).
        const filePath = path.normalize(path.join(rootDir, urlPath));
        if (!filePath.startsWith(path.normalize(rootDir))) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        fs.readFile(filePath, (err, data) => {
          if (err) {
            // SPA fallback: unknown routes serve index.html so client-side
            // routing (if any) keeps working, matching Vite dev behavior.
            const indexPath = path.join(rootDir, 'index.html');
            fs.readFile(indexPath, (err2, indexData) => {
              if (err2) {
                res.writeHead(404);
                res.end('Not found');
                return;
              }
              res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
              res.end(indexData);
            });
            return;
          }

          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          });
          res.end(data);
        });
      } catch (e) {
        res.writeHead(500);
        res.end('Internal server error');
      }
    });

    server.on('error', reject);

    // Port 0 = let the OS pick a free port.
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        close: () => server.close(),
      });
    });
  });
}

module.exports = { startLocalServer };
