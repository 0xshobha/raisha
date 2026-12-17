import { checkSlack, InboxFault, providerJson } from './inbox-fault.ts';
import { z } from 'zod';

const TelegramUpdateSchema = z.object({
  ok: z.literal(true),
  result: z.array(
    z.object({
      update_id: z.number().int().nonnegative().safe(),
      message: z
        .object({
          date: z.number().optional(),
          message_id: z.number().int().positive().safe(),
          chat: z.object({
            id: z.number(),
            type: z.string(),
          }),
          from: z
            .object({
              id: z.number(),
              is_bot: z.boolean().optional(),
            })
            .optional(),
          text: z.string().optional(),
          forward_origin: z.unknown().optional(),
        })
        .optional(),
    }),
  ),
});

const TelegramMeSchema = z.object({
  ok: z.literal(true),
  result: z.object({
    id: z.number(),
    is_bot: z.boolean(),
  }),
});

const DiscordChannelSchema = z.object({
  id: z.string(),
  type: z.number(),
  recipients: z
    .array(
      z.object({
        id: z.string(),
        bot: z.boolean().optional(),
      }),
    )
    .optional(),
});

const DiscordMessageSchema = z.array(
  z.object({
    id: z.string().regex(/^\d{1,22}$/),
    channel_id: z.string(),
    author: z.object({
      id: z.string(),
      bot: z.boolean().optional(),
    }),
    content: z.string(),
  }),
);

const SlackInfoSchema = z.object({
  ok: z.literal(true),
  channel: z.object({
    id: z.string(),
    is_im: z.boolean(),
    user: z.string(),
  }),
});

const SlackHistorySchema = z.object({
  has_more: z.boolean().optional(),
  response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
  ok: z.literal(true),
  messages: z.array(
    z.object({
      type: z.string().optional(),
      subtype: z.string().optional(),
      bot_id: z.string().optional(),
      user: z.string().optional(),
      text: z.string().optional(),
      ts: z.string().regex(/^\d{1,12}\.\d{6}$/),
    }),
  ),
});

export type ChatConfig = { token: string; owner: string; channel: string };
type Batch = { more?: boolean; items: { id: string; text: string; sent?: number }[]; cursor: string };
// Preserve exact ordering for Discord snowflakes and Slack microsecond timestamps.
function chronological(items: Batch['items']) {
  const value = (id: string) => BigInt(id.replace('.', ''));
  return items.sort((a, b) => Number(value(a.id) - value(b.id)));
}

export function validateChat(kind: 'telegram' | 'slack' | 'discord', cfg: ChatConfig) {
  validateToken(kind, cfg.token);
  if (kind === 'slack') {
    if (!/^D[A-Z0-9]{2,29}$/.test(cfg.channel) || !/^[UW][A-Z0-9]{2,29}$/.test(cfg.owner))
      throw Error('Invalid Slack DM');
  } else if (!/^[1-9][0-9]{0,21}$/.test(cfg.owner) || !/^[1-9][0-9]{0,21}$/.test(cfg.channel))
    throw Error('Invalid account');
  if (kind === 'telegram' && (cfg.channel !== cfg.owner || !Number.isSafeInteger(Number(cfg.owner))))
    throw Error('Invalid private chat');
}

type Chat = 'telegram' | 'discord' | 'slack';
function validateToken(kind: Chat, token: string) {
  if (kind === 'slack' && !token.startsWith('xoxb-')) throw new InboxFault('bot');
  if (!/^[A-Za-z0-9_:.=-]{8,500}$/.test(token) || (kind === 'telegram' && !/^\d+:[\w-]+$/.test(token)))
    throw new InboxFault('bot');
}
type Reader = (url: string, authorization?: string) => Promise<unknown>;
const slackApi = 'https://slack.com/api/';
const discordApi = 'https://discord.com/api/v10/';

function reader(kind: Chat, send: typeof fetch): Reader {
  return async (url, authorization) => {
    const res = await send(url, {
      headers: authorization ? { Authorization: authorization } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new InboxFault('configuration');
    const data = await providerJson(res);
    if (kind === 'slack') {
      checkSlack(data);
      const scopes = res.headers
        .get('x-oauth-scopes')
        ?.split(',')
        .map((v) => v.trim());
      if (scopes && (!scopes.includes('im:read') || !scopes.includes('im:history')))
        throw new InboxFault('scopes');
    }
    return data;
  };
}
async function telegramBot(token: string, read: Reader) {
  const base = 'https://api.telegram.org/bot' + token + '/';
  const me = TelegramMeSchema.parse(await read(base + 'getMe'));
  if (!me.result.is_bot || String(me.result.id) !== token.split(':')[0]) throw new InboxFault('bot');
  return base;
}
async function discordDm({ channel, owner, token }: ChatConfig, read: Reader) {
  const base = discordApi + 'channels/' + channel;
  const dm = DiscordChannelSchema.parse(await read(base, 'Bot ' + token));
  if (
    dm.id !== channel ||
    dm.type !== 1 ||
    dm.recipients?.length !== 1 ||
    dm.recipients[0].id !== owner ||
    dm.recipients[0].bot
  )
    throw new InboxFault('recipient');
  return base;
}
async function slackBot(token: string, read: Reader) {
  const auth = z
    .object({ ok: z.literal(true), bot_id: z.string().min(1) })
    .safeParse(await read(slackApi + 'auth.test', 'Bearer ' + token));
  if (!auth.success) throw new InboxFault('bot');
}
export async function findSlackDm(token: string, send: typeof fetch = fetch, owner?: string) {
  if (owner && !/^[UW][A-Z0-9]{2,29}$/.test(owner)) throw new InboxFault('recipient');
  validateToken('slack', token);
  const read = reader('slack', send);
  await slackBot(token, read);
  const list = z
    .object({
      ok: z.literal(true),
      channels: z.array(
        z.object({
          id: z.string(),
          is_im: z.boolean(),
          user: z.string(),
          is_ext_shared: z.boolean().optional(),
          is_user_deleted: z.boolean().optional(),
        }),
      ),
      response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
    })
    .parse(await read(slackApi + 'conversations.list?types=im&limit=100', 'Bearer ' + token));
  const matching = owner ? list.channels.filter((dm) => dm.user === owner) : list.channels;
  if (list.response_metadata?.next_cursor || matching.length > 1) throw new InboxFault('ambiguous');
  const [dm] = matching;
  if (!dm) throw new InboxFault('nochat');
  if (!dm.is_im || dm.is_ext_shared || dm.is_user_deleted) throw new InboxFault('recipient');
  const cfg = { token, owner: dm.user, channel: dm.id };
  validateChat('slack', cfg);
  await slackDm(cfg, read, false);
  return { owner: cfg.owner, channel: cfg.channel };
}

async function slackDm({ channel, owner, token }: ChatConfig, read: Reader, checkBot: boolean) {
  if (checkBot) await slackBot(token, read);
  const { channel: dm } = SlackInfoSchema.parse(
    await read(slackApi + 'conversations.info?channel=' + channel, 'Bearer ' + token),
  );
  if (!dm.is_im || dm.id !== channel || dm.user !== owner) throw new InboxFault('recipient');
}

// A check never calls getUpdates or reads a conversation's history.
export async function verifyChat(kind: Chat, cfg: ChatConfig, send: typeof fetch = fetch) {
  validateChat(kind, cfg);
  const read = reader(kind, send);
  if (kind === 'telegram') {
    await pollingBot(cfg.token, read);
    return;
  }
  if (kind === 'discord') {
    const account = z
      .object({ bot: z.literal(true) })
      .safeParse(await read(discordApi + 'users/@me', 'Bot ' + cfg.token));
    if (!account.success) throw new InboxFault('bot');
    await discordDm(cfg, read);
    return;
  }
  await slackDm(cfg, read, true);
}

async function pollingBot(token: string, read: Reader) {
  const base = await telegramBot(token, read);
  const info = z
    .object({ ok: z.literal(true), result: z.object({ url: z.string() }) })
    .parse(await read(base + 'getWebhookInfo'));
  if (info.result.url) throw new InboxFault('webhook');
  return base;
}

const pairingPhrase = /^raisha-[0-9a-f]{32}$/;
function isTelegramTask(text: string) {
  const value = text.trim();
  return value && !pairingPhrase.test(value) && !/^\/start(?:@\w+)?(?:\s|$)/i.test(value);
}

export async function findTelegramOwner(
  token: string,
  phrase: string,
  send: typeof fetch = fetch,
): Promise<ChatConfig> {
  validateToken('telegram', token);
  if (!pairingPhrase.test(phrase)) throw new InboxFault('phrase');
  const read = reader('telegram', send);
  const base = await pollingBot(token, read);
  // Leaving out offset keeps every update available for the first explicit import.
  const { result } = TelegramUpdateSchema.parse(await read(base + 'getUpdates?limit=100&timeout=0'));
  const owners = new Set<string>();
  for (const { message: m } of result) {
    const text = m?.text?.trim();
    if (
      m?.chat.type === 'private' &&
      m.from?.is_bot === false &&
      m.from.id === m.chat.id &&
      m.forward_origin === undefined &&
      (text === phrase || text === '/start ' + phrase)
    )
      owners.add(String(m.from.id));
  }
  if (!owners.size && result.length === 100) throw new InboxFault('backlog');
  if (owners.size !== 1) throw new InboxFault('phrase');
  const [owner] = owners;
  const cfg = { token, owner, channel: owner };
  validateChat('telegram', cfg);
  return cfg;
}

export async function readChat(
  kind: Chat,
  cfg: ChatConfig,
  cursor: string,
  send: typeof fetch = fetch,
): Promise<Batch> {
  validateChat(kind, cfg);
  const { token, channel, owner } = cfg;
  const read = reader(kind, send);
  const items: Batch['items'] = [];
  if (kind === 'telegram') {
    const base = await telegramBot(token, read);
    const offset = cursor ? Number(cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Invalid offset');
    const list = TelegramUpdateSchema.parse(
      await read(base + 'getUpdates?limit=100&timeout=0&offset=' + offset),
    );
    let next = offset;
    for (const { message: m, update_id: id } of list.result) {
      if (id < offset) continue;
      next = Math.max(next, id + 1);
      if (
        m?.chat.type === 'private' &&
        String(m.chat.id) === channel &&
        m.from &&
        !m.from.is_bot &&
        String(m.from.id) === owner &&
        m.text &&
        isTelegramTask(m.text)
      )
        items.push({
          id: String(id),
          text: m.text,
          ...(m.date && !m.forward_origin ? { sent: m.date * 1000 } : {}),
        });
    }
    // A first poll must prove the configured owner before acknowledging updates.
    if (!cursor && !items.length) throw new InboxFault(list.result.length === 100 ? 'backlog' : 'waiting');
    return {
      items: chronological(items),
      cursor: String(next),
      ...(list.result.length === 100 ? { more: true } : {}),
    };
  }
  if (kind === 'discord') {
    const base = await discordDm(cfg, read);
    const auth = 'Bot ' + token;
    const oldest = BigInt(cursor || 0);
    const list = DiscordMessageSchema.parse(
      await read(base + '/messages?limit=50' + (cursor ? '&after=' + oldest : ''), auth),
    );
    let newest = oldest;
    for (const m of list) {
      if (m.channel_id !== channel) throw Error('Unexpected channel');
      const id = BigInt(m.id);
      if (id <= oldest) continue;
      if (id > newest) newest = id;
      if (m.author.id === owner && !m.author.bot && m.content.trim())
        items.push({ id: m.id, text: m.content });
    }

    // Only the first read requests recent history. An empty first page still starts forward paging.
    return {
      items: chronological(items),
      cursor: String(newest),
      ...(cursor && list.length === 50 ? { more: true } : {}),
    };
  }
  return readSlack(cfg, cursor, read);
}

// Keep a stable timestamp window across polls. A Slack cursor can expire during backoff.
async function readSlack(cfg: ChatConfig, cursor: string, read: Reader): Promise<Batch> {
  await slackDm(cfg, read, !cursor);
  const { token, channel, owner } = cfg;
  const auth = 'Bearer ' + token;
  // Older installs stored a zero marker for an empty first page. It is not a Slack timestamp.
  const [oldest, high, before] = (cursor === '0.000000' ? '' : cursor).split('|');
  const query = new URLSearchParams({ limit: '15', channel });
  if (oldest) query.set('oldest', oldest);
  if (before) query.set('latest', before);
  const history = SlackHistorySchema.parse(await read(slackApi + 'conversations.history?' + query, auth));
  const stamp = (ts: string) => BigInt(ts.replace('.', '') || 0);
  let newest = high || oldest || '0.000000',
    minimum = before;
  const items: Batch['items'] = [];
  for (const m of history.messages) {
    if (stamp(m.ts) <= stamp(oldest) || (before && stamp(m.ts) >= stamp(before))) continue;
    if (stamp(m.ts) > stamp(newest)) newest = m.ts;
    if (!minimum || stamp(m.ts) < stamp(minimum)) minimum = m.ts;
    if (m.user === owner && !m.bot_id && !m.subtype && m.type === 'message' && m.text?.trim())
      items.push({ id: m.ts, text: m.text });
  }
  chronological(items);
  // Start with only the most recent page on first connection.
  if (cursor && (history.has_more || history.response_metadata?.next_cursor)) {
    if (!minimum || minimum === before) throw Error('Slack pagination stalled');
    return { items, more: true, cursor: [oldest, newest, minimum].join('|') };
  }
  return { items, cursor: newest === '0.000000' ? '' : newest };
}
