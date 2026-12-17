#!/usr/bin/env node
/**
 * A dependency-free static server (used by `npm start` and the browser
 * verification scripts).
 *
 * Build 46: the shipping app is `www/` (launcher + 2d/ + 3d/), while the 3D
 * game's own acceptance run plays the Three.js layer alone from `www3d/`.
 * `startServer(port, dir)` picks the folder; `npm start` serves the app.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.md': 'text/markdown; charset=utf-8',
};

export function startServer(port = 8899, dir = 'www') {
  const ROOT = path.resolve(REPO, dir);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let file = decodeURIComponent(url.pathname);
      if (file === '/' || file === '') file = '/index.html';
      const full = path.join(ROOT, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
      if (!full.startsWith(ROOT)) {
        res.writeHead(403).end('forbidden');
        return;
      }
      const data = await readFile(full);
      res.writeHead(200, {
        'content-type': TYPES[path.extname(full)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 8899);
  await startServer(port);
  console.log(`ICE WOLF on http://127.0.0.1:${port}/`);
}
