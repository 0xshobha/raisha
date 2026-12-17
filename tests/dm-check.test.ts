import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { target } from '../src/assignment.ts';
import { Agenda } from '../src/agenda.ts';
import { Connections } from '../src/connections.ts';

test('each bot checks only approved bytes once per fresh batch and sends counts without source data', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'checks-')),
    source = join(home, 'source');
  cpSync('sample', source, { recursive: true });
  process.env.RAISHA_TARGET = source;
  const vault = new Connections(join(home, 'vault'));
  const bots = ['telegram', 'discord', 'slack'] as const;
  for (const bot of bots)
    vault.connect(
      bot,
      bot === 'slack'
        ? { owner: 'U123', channel: 'D123', token: 'xoxb-example' }
        : {
            owner: '123',
            channel: bot === 'telegram' ? '123' : '456',
            token: bot === 'telegram' ? '123:example' : 'samplebot',
          },
      '',
    );
  let now = 10000000;
  let app = new Agenda(home, vault, undefined, () => now);
  t.after(() => {
    app.close();
    rmSync(home, { recursive: true, force: true });
    delete process.env.RAISHA_TARGET;
  });
  type Bot = (typeof bots)[number];
  let page: { text: string; id: string; sent: number }[] = [],
    seq = 0,
    account = 'owner';
  const replies: string[] = [];
  let audio = false;
  vault.poll = async (feed) => ({ bound: account + feed, cursor: '123', items: page });
  vault.reply = async (feed, bound, text, file, current) => {
    assert.equal(bound, account + feed);
    assert.ok(current());
    assert.doesNotMatch(text, /estimate|1800|\.mjs|secret|source data/);
    replies.push(text);
    audio = file?.subarray(0, 4).toString() === 'OggS';
  };
  const run = (job: Bot) => app.apply({ action: 'routine', job, op: 'run' });
  const send = async (feed: Bot, text: string, sent = now) => {
    page = [{ text, sent, id: String(++seq) }];
    await run(feed);
    return replies.at(-1)!;
  };
  const digest = target().digest;
  const grant = (feed: Bot) => ({ action: 'contractAccess', feed, digest });
  const enable = (feed: Bot) => app.apply({ action: 'replies', feed, enable: true });
  for (const feed of bots) {
    page = [];
    await run(feed);
    await assert.rejects(app.apply(grant(feed)));
    await enable(feed);
    assert.match(await send(feed, '!check'), /off for this DM/);
    await assert.rejects(app.apply({ ...grant(feed), digest: 'f'.repeat(64) }));
    await app.apply(grant(feed));
    const before = now;
    now += 2000;
    assert.match(await send(feed, '!check', before), /expired/);
    assert.match(await send(feed, '!check ../../secret'), /approved local check/);
    page = ['!check', '!voice check'].map((text) => ({ text, id: String(++seq), sent: now }));
    await run(feed);
    assert.match(replies.at(-1)!, /5 of 7 cases failed/);
    assert.ok(audio);
    const count = replies.length;
    app.close();
    app = new Agenda(home, vault, undefined, () => now);
    await run(feed);
    assert.equal(replies.length, count);
    assert.equal(
      app.view().history.filter((e) => e.kind === feed && e.detail.startsWith('Local check.')).length,
      1,
    );
  }
  assert.equal(app.view().tasks.length, 0);
  now += 901000;
  assert.match(await send('slack', '!check', now - 900001), /expired/);
  assert.match(await send('slack', '!check', now + 1), /expired/);
  await app.apply({ ...grant('telegram'), digest: null });
  assert.match(await send('telegram', '!check'), /off for this DM/);
  assert.match(await send('discord', '!check'), /5 of 7/);
  appendFileSync(join(source, 'contract.md'), 'secret');
  assert.match(await send('discord', '!check'), /unavailable/);
  assert.ok(!readdirSync(join(home, 'personal')).some((n) => n.startsWith('.check-')));
  await app.apply({ action: 'replies', feed: 'discord', enable: false });
  assert.equal(app.view().jobs.discord.contractAccess, undefined);
  account = 'changed';
  const prior = replies.length;
  await send('slack', '!check');
  assert.equal(replies.length, prior);
  assert.equal(app.view().jobs.slack.contractAccess, undefined);
});

test('Discord transport sends one count-only response for the owner and ignores other authors', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dm-roundtrip-'));
  let now = Date.now();
  const messages: {
    id: string;
    channel_id: string;
    author: { id: string; bot: boolean };
    content: string;
  }[] = [];
  const posted: string[] = [];
  const vault = new Connections(join(dir, 'vault'), async (url, init) => {
    if (String(url).endsWith('/users/@me')) return Response.json({ bot: true });
    if (String(url).includes('/messages?')) return Response.json(messages);
    if (init?.method === 'POST') {
      posted.push(JSON.parse(String((init.body as FormData).get('payload_json'))).content);
      return Response.json({ id: '999', channel_id: '456' });
    }
    return Response.json({ id: '456', type: 1, recipients: [{ id: '123' }] });
  });
  const feed = 'discord';
  vault.connect(feed, { owner: '123', channel: '456', token: 'samplebot' }, '');
  const app = new Agenda(dir, vault, undefined, () => now);
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const sync = () => app.apply({ action: 'routine', job: feed, op: 'run' });
  await sync();
  await app.apply({ action: 'replies', feed, enable: true });
  await app.apply({ action: 'contractAccess', feed, digest: target().digest });
  function add(id: string, bot = false) {
    now += 1000;
    messages.push({
      id: String(BigInt(now - 1420070400000) << 22n),
      channel_id: '456',
      author: { id, bot },
      content: '!check',
    });
  }
  add('999');
  add('123', true);
  await sync();
  assert.deepEqual(posted, []);
  add('123');
  await sync();
  await sync();
  assert.deepEqual(posted, ['Local check. 5 of 7 cases failed.']);
  assert.equal(app.view().jobs.discord.replyStatus, 'DM reply confirmed');
  assert.equal(app.view().tasks.length, 0);
});
