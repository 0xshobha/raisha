import { InboxFault } from '../src/inbox-fault.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agenda } from '../src/agenda.ts';
import { Connections } from '../src/connections.ts';
import { sendReply } from '../src/dm.ts';

test('reply opt-in, voice, isolation and lost receipts survive restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reply-'));
  const vault = new Connections(join(dir, 'vault'));
  vault.connect('telegram', { owner: '123', channel: '123', token: '123:example' }, '');
  let app = new Agenda(dir, vault, undefined, () => 10876);
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let items = [{ id: '1', text: 'Private task', sent: 9000 }];
  vault.poll = async () => ({ items, bound: 'one', cursor: '1' });
  const sent: string[] = [];
  let audioOk = false;
  vault.reply = async (_feed, _bound, text, audio) => {
    sent.push(text);
    audioOk ||= audio?.subarray(0, 4).toString() === 'OggS';
    if (sent.length === 2) throw Error('Lost response');
  };
  const enable = { action: 'replies', feed: 'telegram', enable: true };
  const run = () => app.apply({ action: 'routine', job: 'telegram', op: 'run' });
  await assert.rejects(app.apply(enable));
  await run();
  await app.apply(enable);
  await app.apply({ action: 'add', title: 'Other source' });
  items = [{ id: '2', text: '!voice', sent: 9500 }];
  await run();
  assert.equal(sent.length, 0);
  items = [
    { id: '3', text: '!voice', sent: 10000 },
    { id: '4', text: 'Second task', sent: 11111 },
  ];
  await run();
  assert.equal(audioOk, true);
  assert.match(sent[0], /Saved 1 task.*2 open/);
  assert.doesNotMatch(sent[0], /Private task|Second task|Other source/);
  items = [{ id: '5', text: '!help', sent: 12000 }];
  await run();
  assert.match(sent[1], /!voice/);
  assert.match(app.view().jobs.telegram.replyStatus!, /unconfirmed/);
  app.close();
  app = new Agenda(dir, vault, undefined, () => 13000);
  await run();
  assert.equal(app.view().tasks.length, 3);
  assert.equal(sent.length, 2);
  await app.apply({ ...enable, enable: false });
  items = [{ id: '6', text: 'Silent', sent: 15000 }];
  await run();
  assert.equal(sent.length, 2);
});
const tg = { owner: '123', channel: '123', token: '123:example' };
const dc = { owner: '123', channel: '456', token: 'samplebot' };
const sl = { owner: 'U123', channel: 'D123', token: 'xoxb-example' };
function queue(...data: unknown[]) {
  const calls: RequestInit[] = [];
  const send: typeof fetch = async (_url, init) => {
    calls.push(init!);
    return Response.json(data.shift());
  };
  return { send, calls };
}
test('Telegram voice requires a matching private receipt', async () => {
  const q = queue(
    { ok: true, result: { id: 123, is_bot: true } },
    { ok: true, result: { url: '' } },
    { ok: true, result: { message_id: 4, chat: { id: 124, type: 'private' }, voice: { file_id: 'x' } } },
  );
  await assert.rejects(sendReply('telegram', tg, 'Summary', Buffer.from('a'), q.send));
  assert.ok((q.calls[2].body as FormData).get('voice') instanceof Blob);
});
test('Discord refuses group conversations before sending', async () => {
  const q = queue({ bot: true }, { id: '456', type: 3, recipients: [{ id: '123' }] });
  await assert.rejects(sendReply('discord', dc, 'Summary', undefined, q.send));
  assert.equal(q.calls.length, 2);
});
test('Discord disables mentions and checks the audio attachment', async () => {
  const q = queue(
    { bot: true },
    { id: '456', type: 1, recipients: [{ id: '123' }] },
    { id: '12', channel_id: '456', attachments: [{ filename: 'briefing.ogg' }] },
  );
  await sendReply('discord', dc, 'Summary', Buffer.from('a'), q.send);
  assert.deepEqual(
    JSON.parse(String((q.calls[2].body as FormData).get('payload_json'))).allowed_mentions.parse,
    [],
  );
});
const slackBot = { ok: true, bot_id: 'B1' },
  dm = { ok: true, channel: { id: 'D123', user: 'U123', is_im: true } };
test('Slack audio upload uses no bot header and shares only to verified DM', async () => {
  const q = queue(
    slackBot,
    dm,
    { ok: true, upload_url: 'https://files.slack.com/upload/v1/example', file_id: 'F1' },
    true,
    { ok: true, files: [{ id: 'F1' }] },
  );
  await sendReply('slack', sl, 'Summary', Buffer.from('a'), q.send);
  assert.deepEqual(q.calls[3].headers, {});
  assert.equal((q.calls[4].body as URLSearchParams).get('channel_id'), 'D123');
});
test('Slack rejects other upload hosts and mismatched message receipts', async () => {
  const q = queue(slackBot, dm, { ok: true, upload_url: 'https://example.org/upload/test', file_id: 'F1' });
  await assert.rejects(sendReply('slack', sl, 'Summary', Buffer.from('a'), q.send));
  assert.equal(q.calls.length, 3);
  await assert.rejects(
    sendReply(
      'slack',
      sl,
      'Summary',
      undefined,
      queue(slackBot, dm, { ok: true, channel: 'D456', ts: '1' }).send,
    ),
  );
});
test('turning off replies while verifying the recipient prevents the POST', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disable-'));
  let enabled = true,
    posts = 0;
  const vault = new Connections(join(dir, 'vault'), async (url, init) => {
    if (init?.method === 'POST') posts++;
    if (String(url).endsWith('/users/@me')) return Response.json({ bot: true });
    if (String(url).includes('/messages?')) return Response.json([]);
    enabled = false;
    return Response.json({ id: '456', type: 1, recipients: [{ id: '123' }] });
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  vault.connect('discord', dc, '');
  const { bound } = await vault.poll('discord');
  enabled = true;
  await assert.rejects(vault.reply('discord', bound, 'Summary', undefined, () => enabled));
  assert.equal(posts, 0);
});

test('DM reminders and versioned actions survive a restart without crossing accounts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dm-actions-'));
  const vault = new Connections(join(dir, 'vault'));
  vault.connect('telegram', tg, '');
  vault.connect('discord', dc, '');
  let now = Date.parse('2026-12-17T16:00:00Z');
  let app = new Agenda(dir, vault, undefined, () => now);
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let batch: { id: string; text: string; sent: number }[] = [];
  const replies: string[] = [];
  vault.poll = async (feed) => ({ items: batch, bound: feed, cursor: '42' });
  vault.reply = async (_feed, _bound, text) => {
    replies.push(text);
  };
  const run = (job = 'telegram') => app.apply({ action: 'routine', job, op: 'run' });
  for (const feed of ['telegram', 'discord']) {
    await run(feed);
    await app.apply({ action: 'replies', feed, enable: true });
  }
  let seq = 0;
  const send = async (text: string, job = 'telegram', sent = now) => {
    batch = [{ id: String(++seq), text, sent }];
    await run(job);
    return replies.at(-1)!;
  };
  const ref = (s: string) => {
    const match = /([a-f0-9]{8}) ·/.exec(s);
    assert.ok(match, s);
    return match[1];
  };
  const task = () => app.view().tasks[0];
  const sent = now + 1000.56;
  now += 120000;
  const first = await send('Remind me in 30 minutes to Review private invoices', 'telegram', sent);
  assert.equal(task().due, Math.trunc(sent) + 1800000);
  assert.equal(task().title, 'Review private invoices');
  assert.doesNotMatch(first, /private invoices/);
  const key = ref(first);
  app.close();
  app = new Agenda(dir, vault, undefined, () => now);
  await run();
  assert.equal(replies.length, 1);
  assert.match(await send('!done ' + key, 'discord'), /No matching/);
  assert.equal(task().completed, null);
  assert.equal(ref(await send('!tasks')), key);
  const star = ref(await send('!star ' + key));
  assert.notEqual(star, key);
  assert.equal(task().starred, true);
  assert.match(await send('!done ' + key), /No matching/);
  const next = ref(await send('!tomorrow ' + star));
  assert.equal(task().due, Date.parse('2026-12-18T08:00:00+05:30'));
  const later = ref(await send('!snooze ' + next));
  assert.equal(task().due, now + 3600000);
  const last = ref(await send('!unstar ' + later));
  assert.equal(task().starred, false);
  assert.match(await send('!done ' + last), /Completed/);
  assert.equal(task().completed, now);
  assert.equal(app.view().tasks.length, 1);
  assert.doesNotMatch(await send('!tasks'), / · /);
  assert.match(await send('!done bogus'), /!tasks/);
  assert.equal(app.view().tasks.length, 1);
  assert.match(await send('Remind me in 31 days to review'), /without a deadline/);
  assert.equal(task().due, null);
});

test('a stopped worker reports an uncertain reply on restart and never resends the saved message', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reply-restart-'));
  const vault = new Connections(join(dir, 'vault'));
  vault.connect('telegram', tg, '');
  const make = () => new Agenda(dir, vault, undefined, () => 12000);
  let a = make();
  t.after(() => {
    a.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let page: { id: string; text: string; sent: number }[] = [];
  vault.poll = async () => ({ items: page, bound: 'telegram', cursor: '1' });
  const read = () => a.apply({ action: 'routine', job: 'telegram', op: 'run' });
  await read();
  await a.apply({ action: 'replies', feed: 'telegram', enable: true });
  page = [{ id: 'new', text: 'Review footage', sent: 13000 }];
  const started = Promise.withResolvers<void>();
  const delivery = Promise.withResolvers<void>();
  let calls = 0;
  vault.reply = async () => {
    calls++;
    started.resolve();
    await delivery.promise;
  };
  const previous = read();
  await started.promise;
  assert.match(a.view().jobs.telegram.replyStatus!, /pending/);
  a.close();
  a = make();
  delivery.resolve();
  await previous;
  const recovered = a.view().jobs.telegram;
  assert.match(recovered.replyStatus!, /unconfirmed/);
  assert.equal(recovered.replyId, undefined);
  await read();
  assert.equal(a.view().tasks.length, 1);
  assert.equal(calls, 1);
});

test('Telegram applies the oldest valid action first and clears a partial briefing only after catch-up', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'telegram-pages-'));
  const offsets: string[] = [];
  const row = (id: number, text: string) => ({
    update_id: id,
    message: {
      message_id: id,
      date: 12,
      chat: { id: 123, type: 'private' },
      from: { id: 123, is_bot: false },
      text,
    },
  });
  let page: unknown[] = [row(1, 'First')];
  const vault = new Connections(join(dir, 'vault'), async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('getMe'))
      return Response.json({ ok: true, result: { id: 123, is_bot: true } });
    assert.ok(url.pathname.endsWith('getUpdates'));
    offsets.push(url.searchParams.get('offset')!);
    return Response.json({ ok: true, result: page });
  });
  vault.connect('telegram', tg, '');
  const responses: string[] = [];
  vault.reply = async (_kind, _bound, text) => {
    responses.push(text);
  };
  const open = () => new Agenda(dir, vault, undefined, () => 11000);
  let app = open();
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const run = (job = 'telegram') => app.apply({ action: 'routine', job, op: 'run' });
  await run();
  await app.apply({ action: 'replies', feed: 'telegram', enable: true });
  page = [row(2, 'Private second task')];
  await run();
  const ref = responses[0].match(/([a-f0-9]{8}) ·/)![1];
  page = [
    row(4, '!done ' + ref),
    row(3, '!star ' + ref),
    ...Array.from({ length: 98 }, (_, i) => ({ update_id: 5 + i })),
  ];
  await run();
  assert.match(responses[1], /More messages may be waiting.*\nStarred[\s\S]*No matching/);
  assert.equal(app.view().tasks[0].starred, true);
  assert.equal(app.view().tasks[0].completed, null);
  app.close();
  app = open();
  await run('brief');
  assert.match(app.view().jobs.brief.result!, /Incomplete imports.*Telegram/);
  page = [row(103, '!brief')];
  await run();
  await run('brief');
  assert.doesNotMatch(app.view().jobs.brief.result!, /Incomplete imports/);
  assert.doesNotMatch(responses[2], /More messages|Private/);
  assert.deepEqual(offsets, ['0', '2', '3', '103']);
  assert.equal(responses.length, 3);
});

test('a throttled DM persists its cooldown without repeating a POST or losing the imported task', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reply-limit-'));
  let now = 10000,
    calls = 0,
    posts = 0,
    seq = 1;
  const vault = new Connections(join(dir, 'vault'), async (input, init) => {
    calls++;
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/getMe')) return Response.json({ ok: true, result: { id: 123, is_bot: true } });
    if (path.endsWith('/getWebhookInfo')) return Response.json({ ok: true, result: { url: '' } });
    if (path.endsWith('/getUpdates'))
      return Response.json({
        ok: true,
        result: [
          {
            update_id: seq,
            message: {
              message_id: seq,
              date: Math.floor(now / 1000),
              chat: { id: 123, type: 'private' },
              from: { id: 123, is_bot: false },
              text: 'Task ' + seq,
            },
          },
        ],
      });
    assert.equal(init?.method, 'POST');
    posts++;
    if (posts === 1)
      return Response.json(
        { parameters: { retry_after: 720 }, description: 'private-limit' },
        { status: 429 },
      );
    return Response.json({ ok: true, result: { message_id: 42, chat: { id: 123, type: 'private' } } });
  });
  vault.connect('telegram', tg, '');
  const open = () => new Agenda(dir, vault, undefined, () => now);
  let app = open();
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const run = () => app.apply({ action: 'routine', job: 'telegram', op: 'run' });
  await run();
  await app.apply({ action: 'replies', feed: 'telegram', enable: true });
  await app.apply({ action: 'routine', job: 'telegram', op: 'enable' });
  seq++;
  now += 1000;
  await app.tick();
  assert.equal(posts, 1);
  assert.equal(app.view().jobs.telegram.retryAt, now + 720000);
  assert.equal(app.view().jobs.telegram.failures, 0);
  assert.match(app.view().jobs.telegram.replyStatus!, /unconfirmed/);
  assert.doesNotMatch(JSON.stringify(app.view()), /private-limit/);
  const before = calls;
  app.close();
  app = open();
  now += 719999;
  await assert.rejects(run(), { kind: 'temporary', retryMs: 1 });
  assert.throws(() => app.startCheck('telegram'), { kind: 'temporary' });
  await app.tick();
  assert.equal(calls, before);
  now++;
  await app.tick();
  assert.ok(calls > before);
  assert.equal(posts, 1);
  assert.equal(app.view().tasks.length, 2);
  assert.equal(app.view().jobs.telegram.retryAt, undefined);
  seq++;
  now += 1000;
  await run();
  assert.equal(posts, 2);
  assert.equal(app.view().jobs.telegram.replyStatus, 'DM reply confirmed');
});

test('late Slack limits respect opt-out and never delay a replacement account', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reply-late-'));
  const vault = new Connections(join(dir, 'vault'));
  vault.connect('slack', sl, '');
  let now = 12000;
  const app = new Agenda(dir, vault, undefined, () => now);
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const read = () => app.apply({ action: 'routine', job: 'slack', op: 'run' });
  const toggle = (enable: boolean) => app.apply({ action: 'replies', feed: 'slack', enable });
  let seq = 0;
  vault.poll = async () => ({
    items: [{ id: String(++seq), text: 'Task', sent: now }],
    bound: 'first',
    cursor: '1',
  });
  await read();
  for (const disconnect of [false, true]) {
    await toggle(true);
    const started = Promise.withResolvers<void>();
    const response = Promise.withResolvers<void>();
    vault.reply = () => {
      started.resolve();
      return response.promise;
    };
    const pending = read();
    await started.promise;
    if (disconnect) app.disconnect('slack');
    else await toggle(false);
    response.reject(new InboxFault('temporary', 60000));
    await pending;
    assert.equal(app.view().jobs.slack.retryAt, disconnect ? undefined : now + 60000);
    assert.equal(app.view().jobs.slack.replyStatus, undefined);
    now += 61000;
  }
});

for (const feed of ['telegram', 'slack', 'discord'] as const) {
  test(
    feed + ' schedules from send time, skips weekends and preserves the original time after a snooze',
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'dm-repeat-'));
      const vault = new Connections(join(dir, 'vault'));
      vault.connect(feed, { telegram: tg, slack: sl, discord: dc }[feed], '');
      const ist = (date: string) => Date.parse('2026-12-' + date + ':00+05:30');
      let now = ist('18T08:00'),
        id = 0;
      const open = () => new Agenda(dir, vault, undefined, () => now);
      let app = open();
      t.after(() => {
        app.close();
        rmSync(dir, { recursive: true, force: true });
      });
      let items: { id: string; text: string; sent: number }[] = [];
      vault.poll = async () => ({ items, bound: feed, cursor: String(id) });
      const replies: string[] = [];
      vault.reply = async (_feed, _bound, text) => {
        replies.push(text);
      };
      const run = () => app.apply({ action: 'routine', job: feed, op: 'run' });
      const send = async (text: string, sent = now) => {
        items = [{ id: String(++id), text, sent }];
        await run();
        return replies.at(-1)!;
      };
      const ref = (s: string) => s.match(/[a-f0-9]{8} ·/)![0].slice(0, 8);
      await run();
      await app.apply({ action: 'replies', feed, enable: true });
      now = ist('22T10:00');
      const saved = await send('Remind me every weekday at 09:00 to review private queue', ist('18T09:00'));
      assert.match(saved, /weekdays/);
      assert.equal(app.view().tasks[0].due, ist('21T09:00'));
      assert.equal(app.view().tasks[0].title, 'review private queue');
      assert.equal(app.view().alerts.enabled, false);
      const later = await send('!snooze ' + ref(saved));
      app.close();
      app = open();
      await run();
      assert.equal(replies.length, 2);
      assert.equal(app.view().tasks[0].due, ist('22T11:00'));
      now = ist('22T11:05');
      assert.match(await send('!done ' + ref(later)), /Next occurrence/);
      assert.equal(app.view().tasks[0].due, ist('23T09:00'));
      assert.equal(app.view().tasks[0].scheduledDue, undefined);
      assert.match(await send('!done ' + ref(later)), /No matching/);
      assert.match(await send('Remind me every day at 18:30 to check private queue'), /daily/);
      assert.equal(app.view().tasks[0].due, ist('22T18:30'));
      assert.match(await send('Remind me every day at 24:01 to check private queue'), /without a deadline/);
      assert.equal(app.view().tasks[0].due, null);
      assert.equal(app.view().tasks[0].repeat, 'once');
      assert.doesNotMatch(replies.join(' '), /private queue/);
    },
  );
}

// Exercise both adapters and the durable agenda without using a real bot token.
for (const feed of ['telegram', 'discord', 'slack'] as const) {
  test(
    feed + ' pages recurring tasks through provider messages and stops one series after restart',
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'chat-pages-'));
      let now = Date.parse('2026-12-18T08:00:00+05:30'),
        seq = 0;
      let rows: { id: number; ts: number; text: string }[] = [];
      const replies: string[] = [];
      const vault = new Connections(join(dir, 'vault'), async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (init?.method === 'POST') {
          const body = init.body as URLSearchParams | FormData;
          if (feed === 'discord') {
            replies.push(JSON.parse(String(body.get('payload_json'))).content);
            return Response.json({ id: '987', channel_id: dc.channel });
          }
          replies.push(String(body.get('text')));
          return Response.json(
            feed === 'slack'
              ? { ok: true, channel: sl.channel, ts: '42.000000' }
              : { ok: true, result: { message_id: 42, chat: { id: 123, type: 'private' } } },
          );
        }
        if (path.endsWith('/getMe')) return Response.json({ ok: true, result: { id: 123, is_bot: true } });
        if (path.endsWith('/getWebhookInfo')) return Response.json({ ok: true, result: { url: '' } });
        if (path.endsWith('/getUpdates'))
          return Response.json({
            ok: true,
            result: rows.map(({ id, ts, text }) => ({
              update_id: id,
              message: {
                message_id: id,
                date: ts / 1000,
                chat: { id: 123, type: 'private' },
                from: { id: 123 },
                text,
              },
            })),
          });
        if (path.endsWith('/auth.test')) return Response.json(slackBot);
        if (path.endsWith('/conversations.info')) return Response.json(dm);
        if (path.endsWith('/conversations.history'))
          return Response.json({
            ok: true,
            messages: rows
              .map(({ ts, text }) => ({ type: 'message', ts: ts / 1000 + '.123456', user: sl.owner, text }))
              .reverse(),
          });
        if (path.endsWith('/users/@me')) return Response.json({ bot: true });
        if (path.endsWith('/channels/456'))
          return Response.json({ id: dc.channel, type: 1, recipients: [{ id: dc.owner }] });
        assert.ok(path.endsWith('/messages'));
        return Response.json(
          rows
            .map(({ ts, text }) => ({
              id: String(BigInt(ts - 1420070400000) << 22n),
              channel_id: dc.channel,
              author: { id: dc.owner },
              content: text,
            }))
            .reverse(),
        );
      });
      vault.connect(feed, { telegram: tg, discord: dc, slack: sl }[feed], '');
      const open = () => new Agenda(dir, vault, undefined, () => now);
      let app = open();
      t.after(() => {
        app.close();
        rmSync(dir, { recursive: true, force: true });
      });
      const poll = () => app.apply({ action: 'routine', job: feed, op: 'run' });
      const send = async (...msgs: string[]) => {
        rows = msgs.map((text) => ({ id: ++seq, ts: (now += 1000), text }));
        const before = replies.length;
        await poll();
        assert.equal(replies.length, before + 1);
        assert.equal(app.view().jobs[feed].replyStatus, 'DM reply confirmed');
        return replies.at(-1)!;
      };
      rows = [{ id: ++seq, ts: now, text: 'Private initial item' }];
      await poll();
      await app.apply({ action: 'replies', feed, enable: true });
      await app.apply({ action: 'add', title: 'Private web reminder', due: now, repeat: 'daily' });
      const entries = Array.from(
        { length: 7 },
        (_, i) => 'Remind me every weekday at ' + (10 + i) + ':00 to review private ' + i,
      );
      await send(...entries);
      now += 3 * 3600000;
      const first = await send('!tasks repeat');
      assert.match(first, /Page 1 of 2 · Next !tasks repeat 2/);
      assert.equal(first.match(/weekdays/g)?.length, 5);
      const second = await send('!tasks repeat 2');
      assert.equal(second.match(/weekdays/g)?.length, 2);
      assert.doesNotMatch(second, /daily/);
      assert.equal((await send('!tasks due')).match(/weekdays/g)?.length, 2);
      assert.match(await send('!tasks starred'), /No matching/);
      assert.match(await send('!tasks 0'), /Use !tasks/);
      const ref = (s: string) => s.match(/[a-f0-9]{8} ·/)![0].slice(0, 8);
      const moved = ref(await send('!snooze ' + ref(second)));
      const deadline = now + 3600000;
      app.close();
      app = open();
      const stopped = await send('!once ' + moved);
      assert.match(stopped, /Repeat stopped/);
      const task = app.view().tasks.find((x) => x.title === 'review private 5')!;
      assert.equal(task.due, deadline);
      assert.equal(task.repeat, 'once');
      assert.equal(task.scheduledDue, undefined);
      assert.match(await send('!once ' + moved), /No matching/);
      assert.match(await send('!done ' + ref(stopped)), /Completed/);
      assert.equal((await send('!tasks repeat 2')).match(/weekdays/g)?.length, 1);
      assert.doesNotMatch(replies.join(' '), /private/i);
      assert.equal(app.view().tasks.length, 9);
    },
  );
}

for (const [feed, action] of [
  ['telegram', 'done'],
  ['discord', 'snooze'],
  ['slack', 'tomorrow'],
] as const) {
  test(
    feed + ' commits pending DM actions before reminder counts across workers and restart',
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'dm-before-alert-'));
      const vault = new Connections(join(dir, 'vault'));
      vault.connect('telegram', tg, '');
      if (feed !== 'telegram') vault.connect(feed, feed === 'discord' ? dc : sl, '');
      let now = Date.parse('2026-12-18T09:00:00+05:30');
      const open = () => new Agenda(dir, vault, undefined, () => now);
      const a = open(),
        b = open();
      let closed = false;
      t.after(() => {
        if (!closed) {
          a.close();
          b.close();
        }
        rmSync(dir, { recursive: true, force: true });
      });
      const run = (job: string, op = 'run') => a.apply({ action: 'routine', job, op });
      const pending = Promise.withResolvers<void>();
      let seq = 0,
        ref = '';
      const alerts: number[] = [];
      const replies: string[] = [];
      vault.notify = async (_, count) => {
        alerts.push(count);
        return '1';
      };
      vault.reply = async (_feed, _bound, text) => {
        replies.push(text);
      };
      vault.poll = async (kind) => {
        if (seq === 2) await pending.promise;
        const text = ['Connect', 'Remind me in 1 minute to review', '!' + action + ' ' + ref][seq];
        return { bound: kind, cursor: String(seq), items: [{ id: kind + seq, text, sent: now }] };
      };
      await run('telegram');
      if (feed !== 'telegram') await run(feed);
      await a.apply({ action: 'alerts', enable: true });
      await a.apply({ action: 'replies', feed, enable: true });
      seq = 1;
      now += 1000;
      await run(feed);
      ref = replies[0].match(/([a-f0-9]{8}) ·/)![1];
      await a.apply({ action: 'add', title: 'Still due', due: now + 60000 });
      await run(feed, 'enable');
      seq = 2;
      now += 61000;
      const tick = a.tick();
      try {
        await b.tick();
        assert.deepEqual(alerts, []);
      } finally {
        pending.resolve();
        await tick;
      }
      assert.deepEqual(alerts, [1]);
      assert.equal(a.view().tasks.find((t) => t.title === 'review')?.notified, false);
      a.close();
      b.close();
      closed = true;
      const restarted = open();
      try {
        await restarted.apply({ action: 'routine', job: feed, op: 'run' });
        await restarted.tick();
        assert.deepEqual(alerts, [1]);
        assert.equal(replies.length, 2);
        assert.equal(restarted.view().tasks.filter((t) => t.title === 'review').length, 1);
      } finally {
        restarted.close();
      }
    },
  );
}
