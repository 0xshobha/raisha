import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { save, load, lock, type Shift } from '../src/store.ts';
import { create } from '../src/assignment.ts';
import { work } from '../src/engine.ts';
import { overview } from '../src/workspace.ts';

test('only regular build outputs enter the site snapshot', async (t) => {
  const { loadSite } = await import('../src/site.ts');
  const root = mkdtempSync(join(tmpdir(), 'raisha-site-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(loadSite(root).size, 0);
  const index = join(root, 'index.html'),
    assets = join(root, 'assets');
  writeFileSync(index, 'release');
  mkdirSync(assets);
  for (const name of ['bundle-a.js', 'font-1.woff2', 'index.css', 'test.js.map', 'metadata.json'])
    writeFileSync(join(assets, name), name);
  symlinkSync(index, join(assets, 'link.js'));
  const files = loadSite(root);
  assert.deepEqual([...files.keys()].sort(), [
    '/',
    '/assets/bundle-a.js',
    '/assets/font-1.woff2',
    '/assets/index.css',
    '/index.html',
  ]);
  assert.equal(files.get('/')?.data.toString(), 'release');
  assert.equal(files.get('/index.html')?.immutable, false);
  assert.equal(files.get('/assets/bundle-a.js')?.immutable, true);
  assert.equal(files.get('/assets/font-1.woff2')?.type, 'font/woff2');
  assert.match(files.get('/assets/index.css')!.type, /^text\/css/);
  const linked = join(root, 'linked');
  symlinkSync(root, linked);
  assert.equal(loadSite(linked).size, 0);
  writeFileSync(index, 'next version');
  assert.equal(files.get('/')?.data.toString(), 'release');
});

test('web controls enforce local origin, payload size and split multilingual notes', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'raisha-http-'));
  process.env.RAISHA_HOME = home;
  delete process.env.SONAR_PROJECT_KEY;
  delete process.env.RAISHA_TARGET;
  process.env.PORT = '4173';
  const { server } = await import('../src/server.ts');
  server.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  function send(method: string, pathname: string, body?: object, range?: string) {
    return new Promise<{ code: number; headers: import('node:http').IncomingHttpHeaders; data: Buffer }>(
      (resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            method,
            path: pathname,
            headers: {
              host: '127.0.0.1:4173',
              origin: 'http://127.0.0.1:4173',
              'Content-Type': 'application/json',
              ...(range ? { range } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (bytes) => chunks.push(bytes));
            res.on('end', () =>
              resolve({ code: res.statusCode!, headers: res.headers, data: Buffer.concat(chunks) }),
            );
          },
        );
        req.on('error', reject);
        req.end(body === undefined ? undefined : JSON.stringify(body));
      },
    );
  }
  function post(
    path: string,
    bytes: Buffer,
    origin = 'http://127.0.0.1:4173',
    host = '127.0.0.1:4173',
    type = 'application/json',
  ) {
    return new Promise<number>((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, method: 'POST', path, headers: { host, origin, 'Content-Type': type } },
        (res) => {
          res.resume();
          resolve(res.statusCode!);
        },
      );
      req.on('error', reject);
      req.write(bytes.subarray(0, 10));
      setImmediate(() => req.end(bytes.subarray(10)));
    });
  }
  const path = '/api/shifts',
    data = Buffer.from('{}');
  assert.equal(await post(path, data, 'https://example.org'), 403);
  assert.equal(
    await post('/api/agenda', Buffer.from('{"action":"read"}'), 'http://localhost:4173', 'localhost:4173'),
    200,
  );
  assert.equal(await post(path, data, 'http://localhost:4173'), 403);
  assert.equal(await post(path, data, 'http://127.0.0.1:4174'), 403);
  assert.equal((await send('GET', '//localhost:4173/api/health')).code, 400);
  assert.equal(await post(path, data, 'http://example.org', 'example.org'), 403);
  assert.equal(await post(path, data, undefined, undefined, 'text/plain'), 415);
  assert.equal(await post(path, Buffer.alloc(4100)), 413);
  assert.equal(await post(path, data), 400);
  const shift = await work(create({ mode: 'local', question: 'Check numeric values' }).id);
  await t.test('a request runs locally and returns contract failures without a model', async () => {
    const start = await send('POST', path, {
      mode: 'local',
      question: 'Check the time conversion for the sample',
    });
    assert.equal(start.code, 202);
    const { id } = JSON.parse(start.data.toString()) as Shift;
    const result = await send('GET', path + '/' + id);
    assert.equal(result.code, 200);
    assert.match(result.headers['cache-control'] ?? '', /no-store/);
    const completed = JSON.parse(result.data.toString()) as Shift;
    assert.equal(completed.webMode, 'local');
    assert.equal(completed.state, 'held');
    assert.equal(completed.baseline?.filter((r) => r.actual !== r.expected).length, 5);
    assert.equal((await send('GET', path)).code, 200);
    assert.equal((await send('POST', path + '/' + id + '/resume', {})).code, 409);
    assert.equal((await send('POST', path + '/' + id + '/cancel', {})).code, 409);
    assert.equal((await send('POST', path + '/' + id + '/restrict', {})).code, 409);
    assert.equal((await send('GET', path + '/' + id + '/voice')).code, 503);
  });
  await t.test('hold never resumes stale or locked work', async () => {
    const s = create({ mode: 'repair', question: 'Check the sample conversion' });
    const endpoint = path + '/' + s.id;
    const queued = load(s.id);
    const hold = async () => (await send('POST', endpoint + '/hold', {})).code;
    assert.equal(await hold(), 409);
    assert.deepEqual(load(s.id), queued);
    s.state = 'running';
    s.intent = true;
    save(s);
    const interrupted = load(s.id);
    assert.equal((await send('POST', endpoint + '/resume', {})).code, 409);
    const release = lock(s.id);
    try {
      assert.equal(await hold(), 409);
    } finally {
      release();
    }
    assert.deepEqual(load(s.id), interrupted);
    assert.equal(await hold(), 200);
    assert.equal(await hold(), 409);
    assert.equal(load(s.id).state, 'held');
    assert.deepEqual(
      load(s.id).events.map((e) => e.step),
      ['scope', 'held'],
    );
  });
  await t.test('private artifacts and unknown shifts stay inaccessible', async () => {
    for (const p of [
      '/.raisha/' + shift.id + '/shift.json',
      '/src/main.tsx',
      '/assets/../.env',
      '/runs/restart.md',
      path + '/0000000000000000',
    ]) {
      assert.equal((await send('GET', p)).code, 404);
    }
    assert.equal((await send('POST', path + '/' + shift.id + '/meta', { state: 'review' })).code, 400);
    assert.equal((await send('POST', path + '/0000000000000000/meta', { pinned: true })).code, 404);
    assert.equal(await post(path + '/0000000000000000/voice', data), 404);
    assert.equal(await post(path, Buffer.from('invalid')), 400);
  });
  await t.test('audio supports seeking, tail requests and invalid ranges', async () => {
    const sample = { ...shift, review: 'Only a controlled audio fixture' };
    save(sample);
    const endpoint = path + '/' + shift.id + '/voice';
    const audio = await send('GET', endpoint);
    assert.equal(audio.code, 200);
    assert.equal(audio.data.subarray(0, 4).toString(), 'OggS');
    assert.equal(audio.headers['content-type'], 'audio/ogg');
    const part = await send('GET', endpoint, undefined, 'bytes=2-9');
    assert.equal(part.code, 206);
    assert.deepEqual(part.data, audio.data.subarray(2, 10));
    const tail = await send('GET', endpoint, undefined, 'bytes=-6');
    assert.equal(tail.code, 206);
    assert.deepEqual(tail.data, audio.data.subarray(-6));
    assert.equal((await send('GET', endpoint, undefined, 'bytes=50-20')).code, 416);
    assert.equal((await send('GET', endpoint, undefined, 'bytes=9999999-')).code, 416);
    assert.equal((await send('POST', endpoint, { question: 'What changed?' })).code, 200);
    assert.equal((await send('POST', endpoint, { question: ' ' })).code, 400);
    assert.equal((await send('POST', endpoint, { question: 'a'.repeat(1100) })).code, 413);
  });
  const note = 'शोभा · जाँच';
  assert.equal(await post(path + '/' + shift.id + '/meta', Buffer.from(JSON.stringify({ note }))), 200);
  assert.equal(overview([shift], []).meta[shift.id].notes[0].text, note);
  assert.equal(await post(path + '/' + shift.id + '/keep', data), 409);
});
