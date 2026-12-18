import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../service/check.ts';
import { examples } from '../service/examples.ts';
import { ChatBatch } from '../src/dm-tasks.ts';
import { recordedExample } from '../src/voice.ts';
import { spawnSync } from 'node:child_process';
test('four example outcomes include a disambiguating case and a rejected rule', () => {
  const [delivery, retry, billing, pages] = examples.map((e) => check(e.csv));
  assert.equal(delivery.formula, 'Math.ceil(input / 60)');
  assert.equal(retry.formula, 'input * 1000');
  assert.match(billing.message, /2 rules.*50/);
  assert.equal(
    check(examples[2].csv.replace('201,2,201', '50,0,50\n201,2,201')).formula,
    'Math.floor(input / 100)',
  );
  assert.match(pages.message, /Held.*predicted 0 instead of 1/);
  for (const item of [pages, billing]) assert.equal(item.source, undefined);
  for (const original of [true, false]) {
    const r: import('node:child_process').SpawnSyncReturns<string> = spawnSync(
      process.execPath,
      ['--input-type=module', '-', ...(original ? ['--original'] : [])],
      {
        input: retry.source,
        encoding: 'utf8',
        env: {},
      },
    );
    assert.equal(r.status, original ? 1 : 0);
  }
});
test('opted-in bot examples return the recorded voice for the selected case', async () => {
  for (const e of examples) {
    const chat = new ChatBatch([], 100, false);
    assert.equal(chat.accept({ text: '!example ' + e.id, sent: 101 }, assert.fail), undefined);
    const reply = chat.summary(200, 0);
    assert.ok(reply && reply.voice && reply.example);
    assert.equal(reply.example, e.id);
    assert.equal(reply.speech, e.speech);
    const data = await recordedExample(reply.example);
    assert.equal(data.subarray(0, 4).toString(), 'OggS');
    assert.equal(
      spawnSync('/usr/bin/ffmpeg', ['-v', 'error', '-xerror', '-i', 'pipe:0', '-f', 'null', '-'], {
        input: data,
      }).status,
      0,
    );
  }
});
test('mixed task input never becomes recorded speech', async () => {
  const chat = new ChatBatch([], 100, false);
  chat.accept({ text: '!example pages', sent: 50 }, assert.fail);
  assert.equal(chat.summary(100, 0), undefined);
  chat.accept({ text: '!example retry', sent: 120 }, assert.fail);
  chat.accept({ text: '!voice plan', sent: 121 }, assert.fail);
  const reply = chat.summary(200, 0);
  assert.equal(reply?.example, undefined);
  assert.match(reply!.text, /API retries/);
  assert.match(reply!.speech, /tracking/);
  await assert.rejects(recordedExample('unknown' as never));
});
