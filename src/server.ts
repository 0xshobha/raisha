import { canDecide, editMeta, overview, checked } from './workspace.ts';
import { restrict } from './permission.ts';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { create } from './assignment.ts';
import { type Shift, list, load, lock, record } from './store.ts';
import { work, resetFailure } from './engine.ts';
import { voice } from './voice.ts';

const PORT = Number(process.env.PORT || 4173);
const activeWorkers = new Map<string, AbortController>();

function sendJson(res: ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
  });
  res.end(body);
}

function sendError(res: ServerResponse, status: number, message: string) {
  sendJson(res, status, { error: message });
}

function launch(id: string) {
  const controller = new AbortController();
  activeWorkers.set(id, controller);
  void work(id, controller.signal)
    .catch(() => console.warn('Cannot acquire shift', id))
    .finally(() => activeWorkers.delete(id));
}

export const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  try {
    const host = req.headers.host;
    if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden Host');
      return;
    }

    const url = new URL(req.url || '/', `http://${host}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';

    if (method === 'POST') {
      if (req.headers.origin !== `http://${host}`) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden Same-Origin');
        return;
      }

      const contentType = req.headers['content-type'] || '';
      if (contentType.split(';')[0].trim() !== 'application/json') {
        res.writeHead(415, { 'Content-Type': 'text/plain' });
        res.end('Unsupported Media Type');
        return;
      }
    }

    if (method === 'GET' && pathname === '/api/shifts') {
      return sendJson(res, 200, overview(list(), [...activeWorkers.keys()]));
    }

    if (method === 'POST' && pathname === '/api/shifts') {
      req.setEncoding('utf8');
      let bodyStr = '';
      let bodyBytes = 0;
      for await (const chunk of req) {
        bodyBytes += Buffer.byteLength(chunk);
        if (bodyBytes > 4096) {
          sendError(res, 413, 'Payload Too Large');
          return;
        }
        bodyStr += chunk.toString();
      }

      let jsonBody: unknown = {};
      if (bodyStr.trim()) {
        try {
          jsonBody = JSON.parse(bodyStr);
        } catch {
          sendError(res, 400, 'Bad Request');
          return;
        }
      }

      if (activeWorkers.size >= 1) {
        sendError(res, 429, 'Too Many Active Shifts');
        return;
      }

      let shift: Shift;
      try {
        shift = create(jsonBody);
      } catch {
        sendError(
          res,
          400,
          'Check the request, issue link and authorized files. A changed target needs a fresh assignment.',
        );
        return;
      }

      launch(shift.id);

      sendJson(res, 202, shift);
      return;
    }

    const shiftGetMatch = pathname.match(/^\/api\/shifts\/([0-9a-f]{16})$/);
    if (method === 'GET' && shiftGetMatch) {
      const id = shiftGetMatch[1];
      try {
        const s = load(id);
        sendJson(res, 200, checked(s));
      } catch {
        sendError(res, 404, 'Not Found');
      }
      return;
    }

    const voiceMatch = pathname.match(/^\/api\/shifts\/([0-9a-f]{16})\/voice$/);
    if ((method === 'GET' || method === 'POST') && voiceMatch) {
      const id = voiceMatch[1];
      let s: Shift;
      try {
        s = load(id);
      } catch {
        sendError(res, 404, 'Not Found');
        return;
      }

      try {
        let question: string | undefined;
        if (method === 'POST') {
          let body = '';
          req.setEncoding('utf8');
          for await (const part of req) {
            body += part;
            if (Buffer.byteLength(body) > 1024) return sendError(res, 413, 'Question too long');
          }
          try {
            question = JSON.parse(body).question;
          } catch {
            return sendError(res, 400, 'Invalid question');
          }
          if (typeof question !== 'string' || !question.trim() || question.length > 180)
            return sendError(res, 400, 'Invalid question');
        }
        const audioBuf = await voice(s, question);
        const range = req.headers.range;
        const match = range && /^bytes=(\d+)-(\d*)$/.exec(range);
        const start = match ? Number(match[1]) : 0;
        const end = Math.min(
          match && match[2] ? Number(match[2]) : audioBuf.length - 1,
          audioBuf.length - 1,
        );
        if (start > end) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + audioBuf.length });
          return res.end();
        }
        if (match) res.setHeader('Content-Range', `bytes ${start}-${end}/${audioBuf.length}`);
        res.writeHead(match ? 206 : 200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': 'audio/ogg',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy':
            "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
          'X-Frame-Options': 'DENY',
        });
        res.end(audioBuf.subarray(start, end + 1));
      } catch {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('Voice Generation Unavailable');
      }
      return;
    }

    const actionMatch = pathname.match(
      /^\/api\/shifts\/([0-9a-f]{16})\/(keep|discard|cancel|resume|restrict|meta)$/,
    );
    if (method === 'POST' && actionMatch) {
      const id = actionMatch[1];
      const action = actionMatch[2];
      req.setEncoding('utf8');

      let bodyStr = '';
      let bodyBytes = 0;
      for await (const chunk of req) {
        bodyBytes += Buffer.byteLength(chunk);
        if (bodyBytes > 4096) {
          sendError(res, 413, 'Payload Too Large');
          return;
        }
        bodyStr += chunk.toString();
      }

      if (bodyStr.trim()) {
        try {
          JSON.parse(bodyStr);
        } catch {
          sendError(res, 400, 'Bad Request');
          return;
        }
      }

      let s: Shift;
      try {
        s = load(id);
      } catch {
        return sendError(res, 404, 'Unknown shift');
      }
      if (action === 'meta') {
        try {
          return sendJson(res, 200, editMeta(id, JSON.parse(bodyStr)));
        } catch {
          return sendError(res, 400, 'Check the note, title or shift state.');
        }
      }
      if (action === 'restrict') {
        if (!activeWorkers.has(id)) return sendError(res, 409, 'Worker inactive');
        try {
          restrict(id);
        } catch {
          return sendError(res, 409, 'Repair already started or withdrawn');
        }
        return sendJson(res, 202, { status: 'requested' });
      }
      if (action === 'cancel') {
        const controller = activeWorkers.get(id);
        if (!controller) return sendError(res, 409, 'No active worker');
        controller.abort();
        return sendJson(res, 202, s);
      }
      if (action === 'resume') {
        if (!['queued', 'running', 'failed'].includes(s.state) || activeWorkers.size)
          return sendError(res, 409, 'Worker unavailable');
        if (s.state === 'failed') resetFailure(id);
        launch(id);
        return sendJson(res, 202, s);
      }
      if (action === 'keep' || action === 'discard') {
        if (!['held', 'review'].includes(s.state) || !s.patch || s.owner)
          return sendError(res, 409, 'No pending decision');
        const release = lock(id);
        try {
          s = load(id);
          if (!canDecide(s))
            return sendError(res, 409, 'Review cannot be updated. Check the source and evidence.');
          s.owner = action;
          record(s, 'owner', action === 'keep' ? 'Kept for review' : 'Set aside');
          return sendJson(res, 200, s);
        } finally {
          release();
        }
      }
      return sendError(res, 400, 'Unknown action');
    }

    // Static file serving for dist/index.html and dist/assets/
    if (method === 'GET') {
      let filePath = '';
      if (pathname === '/' || pathname === '/index.html') {
        filePath = 'dist/index.html';
      } else if (/^\/assets\/[\w-]+\.(css|js|woff2)$/.test(pathname)) {
        filePath = `dist${pathname}`;
      }

      if (filePath) {
        try {
          const fs = await import('node:fs/promises');
          const fileStat = await fs.stat(filePath);
          if (fileStat.isFile()) {
            const data = await fs.readFile(filePath);
            let mime = 'application/octet-stream';
            if (filePath.endsWith('.woff2')) mime = 'font/woff2';
            else if (filePath.endsWith('.html')) mime = 'text/html; charset=utf-8';
            else if (filePath.endsWith('.js')) mime = 'application/javascript; charset=utf-8';
            else if (filePath.endsWith('.css')) mime = 'text/css; charset=utf-8';
            else if (filePath.endsWith('.svg')) mime = 'image/svg+xml';

            res.writeHead(200, {
              'Content-Type': mime,
              'Cache-Control': filePath.includes('/assets/')
                ? 'public, max-age=31536000, immutable'
                : 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
              'Content-Security-Policy':
                "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
              'X-Frame-Options': 'DENY',
            });
            res.end(data);
            return;
          }
        } catch {
          // fall through to 404
        }
      }

      sendError(res, 404, 'Not Found');
      return;
    }

    sendError(res, 404, 'Not Found');
  } catch {
    sendError(res, 500, 'Internal Server Error');
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Server listening on http://127.0.0.1:${PORT}`);
  });
}
