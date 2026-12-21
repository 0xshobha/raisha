import { pathToFileURL } from 'node:url';
import { createServer, type ServerResponse, type IncomingMessage } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { qualityReader } from './quality.ts';
import { check } from './check.ts';
const types: Record<string, string> = {
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
};
async function review(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json');
  function send(code: number, value: object) {
    res.writeHead(code).end(JSON.stringify(value));
  }
  if (req.method !== 'POST') return send(405, { message: 'Use POST.' });
  if (req.headers['content-type'] !== 'text/csv') return send(415, { message: 'Use CSV.' });
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 2048) return send(413, { message: 'Limit input to 2 KB.' });
    chunks.push(chunk);
  }
  try {
    send(200, check(Buffer.concat(chunks).toString()));
  } catch (err) {
    send(400, { message: err instanceof Error ? err.message : 'Invalid rows.' });
  }
}
const publicFiles = new Set([
  '/8b5fb3686288f6ed.jsonl',
  '/8ac33d6dbd9cfda0.jsonl',
  '/index.html',
  '/review.html',
  '/raisha.svg',
  '/courier.webp',
  '/hello.webp',
  '/brief.mp3',
  '/voices/delivery.ogg',
  '/voices/billing.ogg',
  '/voices/retry.ogg',
  '/voices/pages.ogg',
]);
function published(path: string) {
  return (
    publicFiles.has(path) ||
    /^\/assets\/(?:index-[\w-]+\.(?:js|css)|(?:inter|fraunces)-latin-wght-normal-[\w-]+\.woff2)$/.test(path)
  );
}
export function site(root: URL, quality = qualityReader()) {
  const assets = new Map<string, Buffer>();
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !Object.hasOwn(types, extname(file.name))) continue;
    const url = pathToFileURL(file.parentPath + '/' + file.name);
    const path = '/' + url.href.slice(root.href.length);
    if (url.href.startsWith(root.href) && published(path)) assets.set(path, readFileSync(url));
  }
  return createServer({ requestTimeout: 10000, headersTimeout: 8000 }, (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' https://api.github.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    const path = req.url?.split('?')[0] || '/';
    if (path === '/api/check') return void review(req, res).catch(() => res.destroy());
    if (path === '/api/quality') {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'GET') return void res.writeHead(405).end();
      return void quality().then(
        (data) => res.end(JSON.stringify(data)),
        () =>
          res
            .writeHead(503)
            .end(JSON.stringify({ message: 'Analysis unavailable. Check again in 30 seconds.' })),
      );
    }
    const key = path === '/' ? '/index.html' : path;
    const data = assets.get(key);
    if (key === '/review.html')
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'");
    if (!data || !['GET', 'HEAD'].includes(req.method || '')) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[extname(key)] }).end(data);
  });
}
if (import.meta.main)
  site(new URL('../showcase/dist/', import.meta.url)).listen(
    Number(process.env.PORT || 47895),
    process.env.PORT ? '0.0.0.0' : '127.0.0.1',
  );
