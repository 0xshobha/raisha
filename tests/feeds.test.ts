import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startGoogle, exchange, readGmail, verifyGmail } from '../src/gmail.ts';
import { inboxTransport, InboxFault } from '../src/inbox-fault.ts';
import { readChat, verifyChat, findSlackDm, findTelegramOwner } from '../src/chat.ts';
import { Connections } from '../src/connections.ts';
import { parseList, advance, morning } from '../src/pace.ts';

function queue(...responses: unknown[]) {
  const calls: { url: string; body: string }[] = [];
  const send: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, 'error');
    assert.ok(init.signal);
    calls.push({ url: String(url), body: String(init?.body ?? '') });
    assert.ok(responses.length, 'Unexpected request');
    const reply = responses.shift();
    return reply instanceof Response ? reply : Response.json(reply);
  };
  return { calls, send };
}
const client = { id: 'test.apps.googleusercontent.com', secret: 'test-only', email: 'owner@example.com' };
const redirect = 'http://127.0.0.1:4173/connect/google';
const googleGrant = {
  scope: 'https://www.googleapis.com/auth/gmail.metadata',
  access_token: 'short',
  refresh_token: 'offline',
};
const me = { emailAddress: client.email };
test('Google limits grants to metadata, matches the account and binds the code to PKCE', async () => {
  const { url, state, verifier } = startGoogle(client, redirect);
  const p = new URL(url).searchParams;
  assert.equal(p.get('scope'), googleGrant.scope);
  assert.equal(p.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(p.get('state'), state);
  assert.ok(!url.includes(client.secret));
  const { calls, send } = queue(googleGrant, me);
  assert.equal(await exchange(client, redirect, verifier, 'test', send), 'offline');
  assert.equal(new URLSearchParams(calls[0].body).get('code_verifier'), verifier);
  await assert.rejects(
    exchange(
      client,
      redirect,
      verifier,
      'test',
      queue({ ...googleGrant, scope: googleGrant.scope + ' other' }, me).send,
    ),
  );
  await assert.rejects(
    exchange(
      client,
      redirect,
      verifier,
      'test',
      queue(googleGrant, { emailAddress: 'other@example.com' }).send,
    ),
  );
});
test('Gmail retains only the subject of still-starred messages and rejects a failed refresh', async () => {
  const row = {
    id: 'a',
    labelIds: ['STARRED'],
    snippet: 'never keep',
    payload: { headers: [{ name: 'Subject', value: 'Review release' }] },
  };
  const { send, calls } = queue(
    googleGrant,
    me,
    {
      messages: [
        { id: 'a', threadId: '1' },
        { id: 'b', threadId: '2' },
      ],
    },
    row,
    { ...row, id: 'b', labelIds: [] },
  );
  assert.deepEqual(await readGmail(client, 'offline', send), [{ id: 'a', text: 'Review release' }]);
  assert.ok(calls[2].url.includes('labelIds=STARRED'));
  assert.ok(calls[3].url.includes('format=metadata'));
  await assert.rejects(readGmail(client, 'offline', queue(new Response(null, { status: 401 })).send));
});
const tg = { channel: '17', owner: '17', token: '12345:dummy-only' };
const bot = { ok: true, result: { id: 12345, is_bot: true } };
const message = {
  chat: { type: 'private', id: 17 },
  from: { id: 17, is_bot: false },
  text: '<img> Untrusted',
  message_id: 35,
};
test('Telegram checks the sender separately from the bot and chat, then advances past ignored updates', async () => {
  const messages = [
    message,
    message,
    { ...message, chat: { id: 17, type: 'group' } },
    { ...message, from: { id: 18 } },
    { ...message, from: { id: 17, is_bot: true } },
  ];
  const { send, calls } = queue(bot, {
    ok: true,
    result: messages.map((m, i) => ({ update_id: i + 10, message: m })),
  });
  assert.deepEqual(await readChat('telegram', tg, '11', send), {
    items: [{ id: '11', text: message.text }],
    cursor: '15',
  });
  assert.ok(calls[1].url.endsWith('offset=11'));
  await assert.rejects(readChat('telegram', { ...tg, channel: '33' }, '', send));
  assert.equal(calls.length, 2);
});
test('Discord limits reads to the selected DM, excludes bots and preserves snowflake precision', async () => {
  const cfg = { token: 'test-only', owner: '17', channel: '77' };
  const channel = { id: '77', type: 1, recipients: [{ id: '17' }] };
  const msg = { id: '999999999999999999', author: { id: '17' }, channel_id: '77', content: 'Task' };
  const { send, calls } = queue(channel, [
    msg,
    { ...msg, id: '1000000000000000000', author: { id: '17', bot: true } },
  ]);
  const batch = await readChat('discord', cfg, '999999999999999998', send);
  assert.deepEqual(batch, { items: [{ id: msg.id, text: 'Task' }], cursor: '1000000000000000000' });
  assert.ok(calls.every((c) => !c.url.includes(cfg.token) && c.url.includes('/channels/77')));
  await assert.rejects(readChat('discord', cfg, '', queue({ ...channel, type: 0 }).send));
  await assert.rejects(readChat('discord', cfg, '', queue(channel, [{ ...msg, channel_id: '99' }]).send));
});
test('Discord catches up after the first poll finds an empty DM', async () => {
  const cfg = { token: 'test-only', owner: '17', channel: '77' };
  const channel = { id: cfg.channel, type: 1, recipients: [{ id: cfg.owner }] };
  const messages = Array.from({ length: 60 }, (_, i) => ({
    id: String(1000000000000000000n + BigInt(i)),
    author: { id: cfg.owner },
    channel_id: cfg.channel,
    content: 'Task ' + i,
  }));
  const { send, calls } = queue(
    channel,
    [],
    channel,
    messages.slice(0, 50).reverse(),
    channel,
    messages.slice(50).reverse(),
    channel,
    [],
  );
  const poll = (cursor: string) => readChat('discord', cfg, cursor, send);
  const empty = await poll('');
  assert.deepEqual(empty, { items: [], cursor: '0' });
  const first = await poll(empty.cursor);
  const last = await poll(first.cursor);
  assert.deepEqual(await poll(last.cursor), { items: [], cursor: messages[59].id });
  assert.deepEqual(
    calls.filter((c) => c.url.includes('/messages?')).map((c) => new URL(c.url).searchParams.get('after')),
    [null, '0', messages[49].id, messages[59].id],
  );
  assert.deepEqual(
    [...first.items, ...last.items].map((m) => m.id),
    messages.map((m) => m.id),
  );
});
test('Slack rejects unexpected channels and filters duplicate timestamps, bot messages and other senders', async () => {
  const cfg = { token: 'xoxb-test-only', owner: 'U99', channel: 'D42' };
  const channel = { id: 'D42', user: 'U99', is_im: true };
  const msg = { user: 'U99', type: 'message', text: 'Read', ts: '1000000000.000123' };
  const { send, calls } = queue(
    { ok: true, channel },
    {
      ok: true,
      messages: [
        msg,
        { ...msg, ts: '1000000000.000122' },
        { ...msg, bot_id: 'bot' },
        { ...msg, user: 'U88' },
      ],
    },
  );
  assert.deepEqual((await readChat('slack', cfg, '1000000000.000122', send)).items, [
    { id: msg.ts, text: 'Read' },
  ]);
  assert.ok(calls.every((c) => !c.url.includes(cfg.token) && c.url.includes('channel=D42')));
  await assert.rejects(
    readChat(
      'slack',
      cfg,
      '',
      queue({ ok: true, bot_id: 'B77' }, { ok: true, channel: { ...channel, user: 'U88' } }).send,
    ),
  );
});
test('credentials stay in private files, login state is single-use and pairing expires on lock', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-vault-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { send, calls } = queue(googleGrant, me);
  const c = new Connections(dir, send);
  assert.equal(c.pair('invalid'), false);
  const session = c.pair(readFileSync(join(dir, 'pair'), 'utf8'));
  assert.ok(session && c.authorized('raisha_owner=' + session));
  const url = new URL(c.connect('gmail', client, 'http://127.0.0.1:4173')!);
  const cb = new URL(redirect + '?code=test');
  await assert.rejects(c.finish(cb));
  assert.equal(calls.length, 0);
  cb.searchParams.set('state', url.searchParams.get('state')!);
  await c.finish(cb);
  assert.ok(c.status().gmail);
  assert.equal(statSync(join(dir, 'gmail')).mode & 0o777, 0o600);
  await assert.rejects(c.finish(cb));
  c.disconnect('gmail');
  assert.equal(c.status().gmail, false);
  c.lock();
  assert.ok(!c.authorized('raisha_owner=' + session));
});
test('India weekdays, missed intervals and checklist import', () => {
  const friday = Date.parse('2026-12-18T00:30:00+05:30');
  assert.equal(advance(friday, 'weekdays', friday), friday + 3 * 86400000);
  assert.equal(advance(friday, 'hourly', friday + 7200000), friday + 10800000);
  assert.equal(morning(friday), friday + 7.5 * 3600000);
  assert.deepEqual(parseList('- [x] Done\n- [ ] Read\n* Read\n2. Next'), ['Read', 'Next']);
  assert.throws(() => parseList('["good",false]'));
  assert.throws(() => parseList('["bad",]'));
});

test('invalid local keys and a revoked in-flight Google connection fail closed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'raisha-pair-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gate = Promise.withResolvers<void>();
  const { send } = queue(googleGrant, me);
  const vault = new Connections(dir, async (...args) => {
    await gate.promise;
    return send(...args);
  });
  const file = join(dir, 'pair');
  const valid = readFileSync(file, 'utf8');
  for (const bad of ['', 'short', 'a'.repeat(42)]) {
    writeFileSync(file, bad);
    assert.equal(vault.pair(bad), false);
  }
  writeFileSync(file, valid);
  assert.ok(vault.pair(valid));
  const url = new URL(vault.connect('gmail', client, new URL(redirect).origin)!);
  const callback = new URL(redirect + '?code=test');
  callback.searchParams.set('state', url.searchParams.get('state')!);
  const completing = vault.finish(callback);
  await assert.rejects(vault.finish(callback));
  vault.disconnect('gmail');
  gate.resolve();
  await assert.rejects(completing, /interrupted/);
  assert.equal(vault.status().gmail, false);
});
test('Slack imports a burst over successive polls before advancing its timestamp', async () => {
  const cfg = { token: 'xoxb-test-only', owner: 'U99', channel: 'D42' };
  const info = { ok: true, channel: { id: cfg.channel, user: cfg.owner, is_im: true } };
  const messages = (...times: number[]) =>
    times.map((t) => ({ ts: t + '.000000', type: 'message', user: cfg.owner, text: 'Task ' + t }));
  const first = { ok: true, messages: messages(19, 16), has_more: true };
  const { send, calls } = queue(
    info,
    first,
    info,
    { ok: true, messages: messages(14, 12) },
    { ok: true, bot_id: 'B77' },
    info,
    first,
  );
  const a = await readChat('slack', cfg, '10.000000', send);
  const b = await readChat('slack', cfg, a.cursor, send);
  assert.equal(new URL(calls[3].url).searchParams.get('oldest'), '10.000000');
  assert.equal(new URL(calls[3].url).searchParams.get('latest'), '16.000000');
  assert.deepEqual(
    [...b.items, ...a.items].map((m) => m.text),
    ['Task 12', 'Task 14', 'Task 16', 'Task 19'],
  );
  assert.equal(b.cursor, '19.000000');
  assert.equal((await readChat('slack', cfg, '', send)).cursor, '19.000000');
});

test('provider retry timing is bounded, and Google access failures are distinct from quotas', async () => {
  const cases: [number, unknown, InboxFault['kind'], number][] = [
    [403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 'temporary', 0],
    [403, { error: { errors: [{ reason: 'permissionDenied' }] } }, 'access', 0],
    [400, { error: 'invalid_grant' }, 'access', 0],
    [401, {}, 'access', 0],
    [409, {}, 'configuration', 0],
    [429, { parameters: { retry_after: 3600 } }, 'temporary', 3600000],
    [429, { retry_after: 1.25 }, 'temporary', 1250],
    [429, { retry_after: '987654321' }, 'temporary', 86400000],
  ];
  for (const [status, body, kind, ms] of cases) {
    const read = inboxTransport(async () => Response.json(body, { status }));
    await assert.rejects(
      read('https://example.invalid'),
      (e) => e instanceof InboxFault && e.kind === kind && e.retryMs === ms,
    );
  }
  const response = await inboxTransport(async () => new Response(null, { status: 404 }))(
    'https://example.invalid',
  );
  assert.equal(response.status, 404);
});

const connectTimeout = () => new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT' } });

test('a Telegram connection timeout retries the same offset once within the original deadline', async () => {
  const updates: string[] = [];
  const deadlines: (AbortSignal | null | undefined)[] = [];
  const send = inboxTransport(async (input, init) => {
    if (String(input).endsWith('/getMe')) return Response.json(bot);
    updates.push(String(input));
    deadlines.push(init?.signal);
    if (updates.length === 1) throw connectTimeout();
    return Response.json({ ok: true, result: [{ update_id: 12, message }] });
  });
  const batch = await readChat('telegram', tg, '12', send);
  assert.equal(batch.items.length, 1);
  assert.equal(batch.cursor, '13');
  assert.equal(updates.length, 2);
  assert.ok(updates[0].endsWith('offset=12') && updates[0] === updates[1]);
  assert.ok(deadlines[0] && deadlines[0] === deadlines[1]);
});

test('connection timeouts stop after one retry and never replay a POST or a response', async () => {
  const url = 'https://example.invalid';
  let attempts = 0;
  const timeout = inboxTransport(async () => {
    attempts++;
    throw connectTimeout();
  });
  await assert.rejects(timeout(url), { kind: 'temporary' });
  assert.equal(attempts, 2);
  await assert.rejects(timeout(url, { method: 'POST', body: 'sample' }), { kind: 'temporary' });
  assert.equal(attempts, 3);
  const throttled = inboxTransport(async () => {
    attempts++;
    return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  });
  await assert.rejects(throttled(url), { kind: 'temporary', retryMs: 60000 });
  assert.equal(attempts, 4);
});

test('pausing a source cancels a pending connection retry', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const send = inboxTransport(async () => {
    attempts++;
    setImmediate(() => controller.abort());
    throw connectTimeout();
  }, controller.signal);
  await assert.rejects(send('https://example.invalid'), { name: 'AbortError' });
  assert.equal(attempts, 1);
});

test('Gmail checks the mailbox and list without requesting subject headers', async () => {
  const ok = queue(googleGrant, me, { resultSizeEstimate: 0 });
  await verifyGmail(client, 'offline', ok.send);
  const requested = new URL(ok.calls[2].url);
  assert.equal(requested.searchParams.get('fields'), 'resultSizeEstimate');
  assert.equal(requested.searchParams.get('labelIds'), 'STARRED');
  assert.equal(ok.calls.length, 3);
  await assert.rejects(
    verifyGmail(client, 'offline', queue(googleGrant, { emailAddress: 'wrong@example.com' }).send),
    { kind: 'mailbox' },
  );
  await assert.rejects(exchange(client, redirect, 'pkce', 'code', queue({ access_token: 'one' }).send), {
    kind: 'grant',
  });
  assert.deepEqual(
    await readGmail(client, 'offline', queue(googleGrant, me, { resultSizeEstimate: 0 }).send),
    [],
  );
  await assert.rejects(readGmail(client, 'offline', queue(googleGrant, me, { error: 'unexpected' }).send), {
    kind: 'configuration',
  });
});
test('Telegram checks the bot and webhook without reading or acknowledging updates', async () => {
  const hook = (url: string) => ({ ok: true, result: { url } });
  const ok = queue(bot, hook(''));
  await verifyChat('telegram', tg, ok.send);
  assert.deepEqual(
    ok.calls.map((c) => c.url.split('/').at(-1)),
    ['getMe', 'getWebhookInfo'],
  );
  await assert.rejects(verifyChat('telegram', tg, queue(bot, hook('https://example.org/secret')).send), {
    kind: 'webhook',
  });
  const result = Array.from({ length: 100 }, (_, update_id) => ({ update_id }));
  await assert.rejects(readChat('telegram', tg, '', queue(bot, { ok: true, result }).send), {
    kind: 'backlog',
  });
});
test('Slack checks a bot identity, granted scopes and a matching DM before reading history', async () => {
  const cfg = { token: 'xoxb-testing', channel: 'D55', owner: 'U42' };
  const bot = { ok: true, bot_id: 'B77' };
  const dm = { ok: true, channel: { id: 'D55', user: 'U42', is_im: true } };
  const ok = queue(bot, dm);
  await verifyChat('slack', cfg, ok.send);
  assert.deepEqual(
    ok.calls.map((c) => new URL(c.url).pathname),
    ['/api/auth.test', '/api/conversations.info'],
  );
  await assert.rejects(verifyChat('slack', { ...cfg, token: 'user-test' }, queue().send), { kind: 'bot' });
  await assert.rejects(verifyChat('slack', cfg, queue({ ok: true }).send), { kind: 'bot' });
  await assert.rejects(
    verifyChat('slack', cfg, queue(Response.json(bot, { headers: { 'x-oauth-scopes': 'im:read' } })).send),
    { kind: 'scopes' },
  );
  await assert.rejects(verifyChat('slack', cfg, queue(bot, { ok: false, error: 'missing_scope' }).send), {
    kind: 'scopes',
  });
  await assert.rejects(
    verifyChat('slack', cfg, queue(bot, { ok: true, channel: { ...dm.channel, user: 'U43' } }).send),
    { kind: 'recipient' },
  );
});
test('Discord verifies bot and one recipient without fetching any messages', async () => {
  const cfg = { token: 'test-only', channel: '55', owner: '42' };
  const dm = { id: cfg.channel, type: 1, recipients: [{ id: cfg.owner }] };
  const ok = queue({ bot: true }, dm);
  await verifyChat('discord', cfg, ok.send);
  assert.deepEqual(
    ok.calls.map((c) => new URL(c.url).pathname),
    ['/api/v10/users/@me', '/api/v10/channels/55'],
  );
  await assert.rejects(verifyChat('discord', cfg, queue({ bot: false }).send), { kind: 'bot' });
  await assert.rejects(verifyChat('discord', cfg, queue({ bot: true }, { ...dm, type: 3 }).send), {
    kind: 'recipient',
  });
});

test('an interrupted response body can recover without replacing credentials', async () => {
  const body = new ReadableStream({
    start(ctrl) {
      ctrl.error(new DOMException('provider detail', 'TimeoutError'));
    },
  });
  await assert.rejects(verifyChat('telegram', tg, queue(new Response(body)).send), { kind: 'temporary' });
  await assert.rejects(verifyGmail(client, 'offline', queue(new Response('{')).send), {
    kind: 'configuration',
  });
});
test('the first Slack sync requires a bot before requesting a DM', async () => {
  const { send, calls } = queue({ ok: true, user_id: 'U21' });
  await assert.rejects(
    readChat('slack', { owner: 'U21', channel: 'D21', token: 'xoxb-example' }, '', send),
    { kind: 'bot' },
  );
  assert.equal(calls.length, 1);
});

test('Telegram setup finds one private human sender and leaves the update queue intact', async () => {
  const phrase = 'raisha-' + 'b'.repeat(32);
  const update = (id: number, text = phrase) => ({
    update_id: id,
    message: { ...message, chat: { type: 'private', id }, from: { id, is_bot: false }, text },
  });
  const own = update(17);
  const webhook = { ok: true, result: { url: '' } };
  const result = [
    update(11, 'another person'),
    { ...own, message: { ...own.message, forward_origin: { type: 'user' } } },
    { ...own, message: { ...own.message, chat: { type: 'group', id: 17 } } },
    { ...own, message: { ...own.message, from: { id: 17, is_bot: true } } },
  ];
  const find = (updates: unknown[]) =>
    findTelegramOwner(tg.token, phrase, queue(bot, webhook, { ok: true, result: updates }).send);
  await assert.rejects(find(result), { kind: 'phrase' });
  await assert.rejects(find([own, update(21)]), { kind: 'phrase' });
  assert.deepEqual(await find([update(17, '/start ' + phrase)]), tg);
  await assert.rejects(find([own, update(21, '/start ' + phrase)]), { kind: 'phrase' });
  await assert.rejects(find([update(17, '/start ' + phrase + ' extra')]), { kind: 'phrase' });
  const good = queue(bot, webhook, { ok: true, result: [...result, own] });
  assert.deepEqual(await findTelegramOwner(tg.token, phrase, good.send), tg);
  assert.equal(new URL(good.calls[2].url).searchParams.has('offset'), false);
  const messages = [own, update(17, '/start'), update(17, 'Review release')].map((u, i) => ({
    ...u,
    update_id: i + 101,
  }));
  const first = await readChat('telegram', tg, '', queue(bot, { ok: true, result: messages }).send);
  assert.deepEqual(first, { items: [{ id: '103', text: 'Review release' }], cursor: '104' });
});
test('Telegram setup commands never verify an inbox or turn into tasks', async () => {
  const phrase = 'raisha-' + 'c'.repeat(32);
  const commands = ['/start ' + phrase, '/start@my_bot', '  /start@my_bot ' + phrase + '  '];
  const poll = (cursor: string, texts: string[]) => {
    const result = texts.map((text, i) => ({ update_id: i + 201, message: { ...message, text } }));
    return readChat('telegram', tg, cursor, queue(bot, { ok: true, result }).send);
  };
  await assert.rejects(poll('', commands), { kind: 'waiting' });
  assert.deepEqual(await poll('201', commands), { items: [], cursor: '204' });
  assert.deepEqual(await poll('', [...commands, '/starter', 'Try /start']), {
    items: [
      { id: '204', text: '/starter' },
      { id: '205', text: 'Try /start' },
    ],
    cursor: '206',
  });
});
test('locking the vault during Telegram setup rejects the late match', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'link-private-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const phrase = 'raisha-' + 'a'.repeat(32);
  const { send } = queue(
    bot,
    { ok: true, result: { url: '' } },
    { ok: true, result: [{ update_id: 1, message: { ...message, text: phrase } }] },
  );
  const c = new Connections(dir, send);
  c.pair(readFileSync(join(dir, 'pair'), 'utf8'));
  const match = c.linkTelegram({ token: tg.token, phrase });
  c.lock();
  await assert.rejects(match);
  assert.equal(c.status().telegram, false);
});

test('a saved desktop client survives restart, checks mailbox on renewal and forgets the staged copy', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-client-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = new Connections(dir, queue().send);
  const key = readFileSync(join(dir, 'pair'), 'utf8');
  a.pair(key);
  const { origin } = new URL(redirect);
  a.connect('gmail', { ...client, remember: true }, origin);
  assert.equal(a.status().gmail, false);
  assert.equal(statSync(join(dir, 'desktop')).mode & 0o777, 0o600);
  const b = new Connections(
    dir,
    queue(
      googleGrant,
      me,
      googleGrant,
      { emailAddress: 'other@example.org' },
      { ...googleGrant, refresh_token: 'renewed' },
      me,
    ).send,
  );
  b.pair(key);
  assert.equal(b.desktopSaved, true);
  assert.throws(() => b.connect('gmail', client, origin), { kind: 'saved' });
  function resume() {
    const login = new URL(b.connect('gmail', { saved: true }, origin)!);
    assert.equal(login.searchParams.get('login_hint'), client.email);
    assert.equal(login.href.includes(client.secret), false);
    return b.finish(new URL(redirect + '?code=test&state=' + login.searchParams.get('state')));
  }
  await resume();
  assert.equal(b.desktopSaved, false);
  assert.equal(b.status().gmail, true);
  const token = () => JSON.parse(readFileSync(join(dir, 'gmail'), 'utf8')).refresh;
  await assert.rejects(resume(), { kind: 'mailbox' });
  assert.equal(token(), googleGrant.refresh_token);
  await resume();
  assert.equal(token(), 'renewed');
  b.disconnect('gmail');
  assert.throws(() => b.connect('gmail', { saved: true }, origin));
  b.connect('gmail', { ...client, remember: true }, origin);
  b.disconnect('gmail');
  assert.equal(b.desktopSaved, false);
});

test('Slack discovery only suggests a unique, direct and independently checked conversation', async () => {
  const auth = { ok: true, bot_id: 'B42' };
  const channel = { id: 'D77', is_im: true, user: 'U43' };
  const list = { ok: true, channels: [channel] };
  const token = 'xoxb-test-only';
  const good = queue(auth, list, { ok: true, channel });
  assert.deepEqual(await findSlackDm(token, good.send), { owner: 'U43', channel: 'D77' });
  assert.equal(new URL(good.calls[1].url).searchParams.get('types'), 'im');
  assert.ok(good.calls.every((r) => !r.url.includes('history') && !r.url.includes(token)));
  for (const [values, kind] of [
    [[], 'nochat'],
    [[channel, channel], 'ambiguous'],
    [[{ ...channel, is_ext_shared: true }], 'recipient'],
    [[{ ...channel, is_im: false }], 'recipient'],
  ] as const)
    await assert.rejects(findSlackDm(token, queue(auth, { ok: true, channels: values }).send), { kind });
  await assert.rejects(
    findSlackDm(token, queue(auth, { ...list, response_metadata: { next_cursor: 'page' } }).send),
    { kind: 'ambiguous' },
  );
  await assert.rejects(
    findSlackDm(token, queue(auth, list, { ok: true, channel: { ...channel, user: 'U44' } }).send),
    { kind: 'recipient' },
  );
});

test('Slack discovery narrows multiple DMs only when the known member is an exact match', async () => {
  const auth = { ok: true, bot_id: 'B72' };
  const channel = { id: 'D77', user: 'U412', is_im: true };
  const list = { ok: true, channels: [{ ...channel, id: 'D18', user: 'U41' }, channel] };
  const token = 'xoxb-test-only';
  const send = () => queue(auth, list, { ok: true, channel }).send;
  assert.deepEqual(await findSlackDm(token, send(), 'U412'), { channel: 'D77', owner: 'U412' });
  await assert.rejects(findSlackDm(token, send(), 'U413'), { kind: 'nochat' });
  await assert.rejects(findSlackDm(token, send(), 'U41'), { kind: 'recipient' });
});

test('an empty Slack DM never sends a placeholder timestamp to the history API', async () => {
  const cfg = { token: 'xoxb-test-only', owner: 'U42', channel: 'D42' };
  const info = { ok: true, channel: { id: 'D42', user: 'U42', is_im: true } };
  const auth = { ok: true, bot_id: 'B42' };
  const empty = { ok: true, messages: [] };
  const first = { ts: '1234567890.100000', type: 'message', user: 'U42', text: 'Prepare notes' };
  const { send, calls } = queue(
    auth,
    info,
    empty,
    info,
    empty,
    auth,
    info,
    { ok: true, messages: [first] },
    info,
    empty,
  );
  const batch = await readChat('slack', cfg, '', send);
  assert.equal(batch.cursor, '');
  const recovered = await readChat('slack', cfg, '0.000000', send);
  assert.equal(recovered.cursor, '');
  const next = await readChat('slack', cfg, recovered.cursor, send);
  assert.equal(next.items[0].text, first.text);
  assert.equal(next.cursor, first.ts);
  assert.equal((await readChat('slack', cfg, next.cursor, send)).cursor, first.ts);
  const stamps = calls
    .filter((c) => c.url.includes('conversations.history'))
    .map((c) => new URL(c.url).searchParams.get('oldest'));
  assert.deepEqual(stamps, [null, null, null, first.ts]);
  await assert.rejects(
    readChat('slack', cfg, first.ts, queue(info, { ok: false, error: 'invalid_ts_oldest' }).send),
    { kind: 'configuration' },
  );
});

test('full Telegram and Discord pages preserve numeric order and flag possible remaining messages', async () => {
  const result = Array.from({ length: 100 }, (_, i) => ({ update_id: 109 - i, message }));
  const telegram = await readChat('telegram', tg, '10', queue(bot, { ok: true, result }).send);
  assert.equal(telegram.items[0].id, '10');
  assert.equal(telegram.cursor, '110');
  assert.equal(telegram.more, true);
  const cfg = { token: 'test-only', owner: '17', channel: '77' };
  const channel = { id: cfg.channel, type: 1, recipients: [{ id: cfg.owner }] };
  const base = 999999999999999999n;
  const messages = Array.from({ length: 50 }, (_, i) => ({
    id: String(base + BigInt(i)),
    channel_id: '77',
    author: { id: '17' },
    content: 'message',
  }));
  const page = await readChat('discord', cfg, String(base - 1n), queue(channel, messages).send);
  assert.deepEqual(
    page.items.map((m) => m.id),
    messages.map((m) => m.id),
  );
  assert.equal(page.more, true);
  assert.equal(page.cursor, messages[49].id);
});

test('Gmail resumes a stable older page but restarts paging when a burst displaces recent stars', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'stars-window-'));
  const { Agenda } = await import('../src/agenda.ts');
  let now = Date.parse('2026-12-18T08:00:00+05:30');
  let generation = 'old';
  let throttle = false;
  const requests: string[] = [],
    subjects: string[] = [];
  const initial = Array.from({ length: 30 }, (_, i) => 'old-' + i);
  const added = Array.from({ length: 15 }, (_, i) => 'new-' + i);
  const vault = new Connections(join(dir, 'vault'), async (input) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname.endsWith('/token')) return Response.json(googleGrant);
    if (pathname.endsWith('/profile')) return Response.json(me);
    if (pathname.endsWith('/messages')) {
      assert.equal(searchParams.get('maxResults'), '12');
      assert.equal(searchParams.get('labelIds'), 'STARRED');
      const page = searchParams.get('pageToken') ?? generation + ':0';
      requests.push(page);
      if (throttle) return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
      const [window, offset] = page.split(':');
      const start = Number(offset);
      const ids = window === 'old' ? initial : [...added, ...initial];
      const messages = ids.slice(start, start + 12).map((id) => ({ id, threadId: id }));
      return Response.json({
        messages,
        nextPageToken: start + 12 < ids.length ? window + ':' + (start + 12) : undefined,
      });
    }
    assert.equal(searchParams.get('format'), 'metadata');
    assert.equal(searchParams.get('metadataHeaders'), 'Subject');
    const id = pathname.split('/').at(-1)!;
    subjects.push(id);
    return Response.json({
      id,
      labelIds: ['STARRED'],
      payload: { headers: [{ name: 'Subject', value: id === 'old-0' ? '   ' : 'Task ' + id }] },
    });
  });
  assert.ok(vault.pair(readFileSync(join(dir, 'vault', 'pair'), 'utf8')));
  const url = new URL(vault.connect('gmail', client, new URL(redirect).origin)!);
  const cb = new URL(redirect + '?code=test');
  cb.searchParams.set('state', url.searchParams.get('state')!);
  await vault.finish(cb);
  const open = () => new Agenda(dir, vault, undefined, () => now);
  let a = open();
  t.after(() => {
    a.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const older = async () => {
    a.startImport('gmail', true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(a.view().jobs.gmail.lease, undefined);
    assert.equal(a.view().jobs.gmail.error, undefined);
  };
  await a.apply({ action: 'routine', job: 'gmail', op: 'enable' });
  await a.tick();
  await older();
  assert.equal(subjects.length, 24);
  now += 15 * 60000;
  await a.tick();
  assert.deepEqual(requests, ['old:0', 'old:12', 'old:0']);
  generation = 'burst';
  now += 12 * 3600000;
  await a.tick();
  assert.equal(subjects.length, 36);
  assert.match(a.view().jobs.gmail.result!, /More starred mail/);
  assert.equal(requests.at(-1), 'burst:0');
  const scheduled = a.view().jobs.gmail.next;
  now += 60000;
  throttle = true;
  a.startImport('gmail', true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.view().jobs.gmail.retryAt, now + 120000);
  assert.equal(a.view().jobs.gmail.next, scheduled);
  assert.equal(a.view().tasks.length, 36);
  throttle = false;
  a.close();
  a = open();
  assert.throws(() => a.startImport('gmail', true), { kind: 'temporary' });
  now += 120000;
  await older();
  assert.equal(requests.at(-1), 'burst:12');
  assert.equal(subjects.length, 39);
  now += 12 * 60000;
  assert.equal(scheduled, now);
  await a.tick();
  await older();
  assert.equal(requests.at(-1), 'burst:24');
  await older();
  assert.equal(requests.at(-1), 'burst:36');
  assert.equal(a.view(true).olderGmail, false);
  assert.equal(subjects.length, 45);
  assert.equal(new Set(subjects).size, 45);
  assert.equal(a.view().tasks.length, 45);
  assert.equal(a.view().tasks.filter((t) => t.title === '(No subject)').length, 1);
  assert.doesNotMatch(a.view().jobs.gmail.result!, /More starred mail/);
  assert.doesNotMatch(JSON.stringify(a.view(true)), /burst:|old:|recentDigest/);
});
