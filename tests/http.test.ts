import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { create } from '../src/assignment.ts';
import { work } from '../src/engine.ts';
import { overview } from '../src/workspace.ts';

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
  assert.equal(await post(path, data, 'http://example.org', 'example.org'), 403);
  assert.equal(await post(path, data, undefined, undefined, 'text/plain'), 415);
  assert.equal(await post(path, Buffer.alloc(4100)), 413);
  assert.equal(await post(path, data), 400);
  const shift = await work(create({ mode: 'local', question: 'Check numeric values' }).id);
  const note = 'शोभा · जाँच';
  assert.equal(await post(path + '/' + shift.id + '/meta', Buffer.from(JSON.stringify({ note }))), 200);
  assert.equal(overview([shift], []).meta[shift.id].notes[0].text, note);
  assert.equal(await post(path + '/' + shift.id + '/keep', data), 409);
});
