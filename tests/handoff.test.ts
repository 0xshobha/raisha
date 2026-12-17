import { reviewCopy } from '../src/replay.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { folder, save } from '../src/store.ts';
import { create } from '../src/assignment.ts';
import { deliver } from '../src/delivery.ts';
import { answer, report } from '../src/evidence.ts';
import { briefing } from '../src/briefing.ts';
import { matchesCandidate, verifyCandidate } from '../src/candidate.ts';
import { patchDiff } from '../src/repair.ts';
import { measure, regression } from '../src/probe.ts';

process.env.RAISHA_HOME = mkdtempSync(join(tmpdir(), 'handoff-'));
delete process.env.RAISHA_TARGET;
test.after(() => rmSync(process.env.RAISHA_HOME!, { recursive: true, force: true }));
function held() {
  const s = create({ question: 'Private request text', mode: 'repair' });
  s.review = 'Untrusted model statement';
  s.decision = 'Needs review';
  s.state = 'held';
  s.baseline = measure('sample');
  save(s);
  return s;
}

test('the spoken handoff uses facts and excludes model speculation', () => {
  const text = briefing(held());
  assert.doesNotMatch(text, /Private|Untrusted/);
  assert.match(text, /1800 seconds/);
  assert.match(text, /2 of 7/);
});
test('Slack rejects public channels, confirms private channel once and stores no token', async () => {
  const s = held();
  process.env.SLACK_CHANNEL_ID = 'C123';
  process.env.SLACK_BOT_TOKEN = 'test-only';
  let calls = 0;
  const send: typeof fetch = async (url, opts) => {
    calls++;
    assert.equal(url, 'https://slack.com/api/chat.postMessage');
    assert.equal(opts?.redirect, 'error');
    assert.doesNotMatch(String(opts?.body), /Private|Untrusted/);
    return Response.json({ ok: true, ts: '55.1', channel: 'D123' });
  };
  await assert.rejects(deliver(s.id, 'slack', send));
  process.env.SLACK_CHANNEL_ID = 'D123';
  assert.equal(await deliver(s.id, 'slack', send), '55.1');
  assert.equal(await deliver(s.id, 'slack', send), '55.1');
  assert.equal(calls, 1);
  process.env.SLACK_CHANNEL_ID = 'D456';
  await assert.rejects(deliver(s.id, 'slack', send), /Destination or briefing changed/);
  process.env.SLACK_CHANNEL_ID = 'D123';
  s.decision = 'New measurements';
  save(s);
  await assert.rejects(deliver(s.id, 'slack', send), /Destination or briefing changed/);
  assert.equal(calls, 1);
  assert.doesNotMatch(readFileSync(join(folder(s.id), 'slack.json'), 'utf8'), /test-only/);
});
test('ambiguous delivery never replays the request', async () => {
  const s = held();
  process.env.SLACK_CHANNEL_ID = 'D123';
  process.env.SLACK_BOT_TOKEN = 'test-only';
  let calls = 0;
  const noReply: typeof fetch = async () => {
    calls++;
    throw new Error('offline');
  };
  await assert.rejects(deliver(s.id, 'slack', noReply), /uncertain/);
  await assert.rejects(deliver(s.id, 'slack', noReply), /uncertain/);
  assert.equal(calls, 1);
});
test('Telegram prepares an actual Ogg recording, checks recipient on simulated reply', async () => {
  const s = held();
  process.env.TELEGRAM_BOT_TOKEN = 'test-only';
  process.env.TELEGRAM_CHAT_ID = '123';
  const reply: typeof fetch = async (_, opts) => {
    const form = opts?.body as FormData;
    const bytes = await (form.get('voice') as Blob).arrayBuffer();
    assert.equal(Buffer.from(bytes).subarray(0, 4).toString(), 'OggS');
    assert.equal(form.get('chat_id'), '123');
    return Response.json({ ok: true, result: { message_id: 1, chat: { id: 999 } } });
  };
  await assert.rejects(deliver(s.id, 'telegram', reply), /validation/);
});
test('accepts only a direct child with exactly the reviewed change and test', async () => {
  const s = held();
  const base = join(folder(s.id), 'original'),
    dir = join(folder(s.id), 'candidate');
  cpSync(base, dir, { recursive: true });
  writeFileSync(join(dir, 'estimate.mjs'), 'export const estimateMinutes = x=>Math.ceil(x/60);\n');
  writeFileSync(
    join(dir, 'regression.test.mjs'),
    "import {estimateMinutes} from './estimate.mjs';import assert from 'node:assert/strict';assert.equal(estimateMinutes(60),1);\n",
  );
  s.patch = patchDiff(dir, base, s.source, 'regression.test.mjs');
  s.hash = createHash('sha256').update(s.patch).digest('hex');
  s.after = measure(dir);
  s.regression = regression(base, dir);
  s.revision = 'b'.repeat(40);
  s.owner = 'discard';
  const copy = reviewCopy(s);
  assert.equal(copy.owner, 'discard');
  assert.match(briefing(copy), /set the proposal aside/);
  assert.doesNotMatch(briefing(copy), /Keep the patch|owner can review/);
  assert.match(report(copy), /set the proposal aside/);
  assert.match(answer(copy, 'Was it merged?').message, /did not merge/);
  assert.match(briefing({ ...copy, owner: 'keep' }), /for local review/);
  assert.equal(copy.hash, s.hash);
  assert.deepEqual(copy.after, s.after);
  assert.doesNotMatch(JSON.stringify(copy), /Private request|Untrusted model|\/work\/|\/home\//);
  assert.throws(() => reviewCopy({ ...s, sample: false }));
  assert.throws(() => reviewCopy({ ...s, after: [] }), /could not be reproduced/);
  const sha = 'c'.repeat(40);
  const git = (...args: string[]) => {
    switch (args[0]) {
      case 'rev-list':
        return Buffer.from(sha + ' ' + s.revision);
      case 'diff':
        return Buffer.from('M\0sample/estimate.mjs\0A\0sample/regression.test.mjs\0');
      case 'ls-tree':
        return Buffer.from(
          readdirSync(args.at(-1)!.startsWith(sha) ? dir : base)
            .map((name) => '100644 blob ' + 'd'.repeat(40) + '\t' + name + '\0')
            .join(''),
        );
      case 'cat-file':
        return readFileSync(join(args[2].startsWith(sha) ? dir : base, args[2].split('/')[1]));
      default:
        throw new Error('unexpected git action');
    }
  };
  assert.equal(matchesCandidate(s, sha, git), true);
  assert.equal(matchesCandidate({ ...s, invalid: true }, sha, git), false);
  assert.equal(matchesCandidate({ ...s, after: s.after.slice(1) }, sha, git), false);
  assert.equal(
    matchesCandidate({ ...s, baseline: s.baseline?.slice(1), after: s.after.slice(1) }, sha, git),
    false,
  );
  assert.equal(matchesCandidate(s, s.revision, git), false);
  assert.equal(
    matchesCandidate(s, sha, (...args) => (args[0] === 'cat-file' ? Buffer.from('wrong') : git(...args))),
    false,
  );
  assert.equal(
    matchesCandidate(s, sha, (...args) => (args[0] === 'diff' ? Buffer.from('extra') : git(...args))),
    false,
  );
  save(s);
  const checked = await verifyCandidate(s.id, sha, 'owner/patch', git, async () => {
    for (const root of [base, dir]) writeFileSync(join(root, 'contract.md'), 'Changed while waiting');
    return { state: 'passed', reason: 'Controlled test response' };
  });
  assert.equal(checked.state, 'held');
  assert.equal(checked.invalid, true);
  assert.equal(checked.candidateGate, undefined);
});

test('changed snapshots and unresolved edits stop delivery before any send or receipt', async () => {
  let calls = 0;
  const send: typeof fetch = async () => {
    calls++;
    throw new Error('unexpected send');
  };
  for (const fault of ['original', 'invalid', 'intent', 'correction']) {
    const s = held();
    if (fault === 'original') writeFileSync(join(folder(s.id), 'original', s.source), 'changed');
    if (fault === 'invalid') s.invalid = true;
    if (fault === 'intent') s.intent = true;
    if (fault === 'correction')
      s.correction = { state: 'requested', firstHash: 'a'.repeat(64), misses: 1, red: true, green: false };
    save(s);
    for (const channel of ['slack', 'telegram'] as const) {
      await assert.rejects(deliver(s.id, channel, send), /No completed briefing/);
      assert.ok(!readdirSync(folder(s.id)).includes(channel + '.json'));
    }
  }
  assert.equal(calls, 0);
});

test('Telegram only confirms private voice receipts and never repeats an uncertain upload', async () => {
  process.env.TELEGRAM_BOT_TOKEN = 'test-only';
  process.env.TELEGRAM_CHAT_ID = '123';
  for (const type of ['private', 'group', 'missing']) {
    const s = held();
    let calls = 0;
    const send: typeof fetch = async () => {
      calls++;
      return Response.json({
        ok: true,
        result: {
          message_id: 9,
          chat: { id: 123, type: type === 'group' ? 'group' : 'private' },
          voice: type === 'missing' ? undefined : { file_id: 'audio' },
        },
      });
    };
    if (type === 'private') {
      assert.equal(await deliver(s.id, 'telegram', send), '9');
      assert.equal(await deliver(s.id, 'telegram', send), '9');
    } else {
      await assert.rejects(deliver(s.id, 'telegram', send), /validation/);
      await assert.rejects(deliver(s.id, 'telegram', send), /uncertain/);
    }
    assert.equal(calls, 1);
  }
});
