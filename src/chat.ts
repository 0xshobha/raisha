import { checkSlack, InboxFault } from './inbox-fault.ts';
import { z } from 'zod';

const TelegramUpdateSchema = z.object({
  ok: z.literal(true),
  result: z.array(
    z.object({
      update_id: z.number().int().nonnegative().safe(),
      message: z
        .object({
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
type Batch = { items: { id: string; text: string }[]; cursor: string };
export function validateChat(kind: 'telegram' | 'slack' | 'discord', cfg: ChatConfig) {
  if (!/^[A-Za-z0-9_:.=-]{8,500}$/.test(cfg.token)) throw Error('Check bot token');
  if (kind === 'slack') {
    if (!/^D[A-Z0-9]{2,29}$/.test(cfg.channel) || !/^[UW][A-Z0-9]{2,29}$/.test(cfg.owner))
      throw Error('Invalid Slack DM');
  } else if (!/^[1-9][0-9]{0,21}$/.test(cfg.owner) || !/^[1-9][0-9]{0,21}$/.test(cfg.channel))
    throw Error('Invalid account');
  if (
    kind === 'telegram' &&
    (cfg.channel !== cfg.owner ||
      !Number.isSafeInteger(Number(cfg.owner)) ||
      !/^\d+:[\w-]+$/.test(cfg.token))
  )
    throw Error('Invalid private chat');
}
export async function readChat(
  kind: 'telegram' | 'slack' | 'discord',
  cfg: ChatConfig,
  cursor: string,
  send: typeof fetch = fetch,
): Promise<Batch> {
  validateChat(kind, cfg);
  const { token, channel, owner } = cfg;
  async function read(url: string, authorization?: string) {
    const res = await send(url, {
      headers: authorization ? { Authorization: authorization } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw Error('Provider unavailable');
    const data = await res.json();
    if (kind === 'slack') checkSlack(data);
    return data;
  }
  const items: Batch['items'] = [];
  if (kind === 'telegram') {
    const base = 'https://api.telegram.org/bot' + token + '/';
    const me = TelegramMeSchema.parse(await read(base + 'getMe'));
    if (!me.result.is_bot || String(me.result.id) !== token.split(':')[0])
      throw Error('Bot identity mismatch');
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
        m.text?.trim()
      )
        items.push({ id: String(id), text: m.text });
    }
    // A first poll must prove the configured owner before acknowledging updates.
    if (!cursor && !items.length) throw new InboxFault('waiting');
    return { items, cursor: String(next) };
  }
  if (kind === 'discord') {
    const base = 'https://discord.com/api/v10/channels/' + channel;
    const auth = 'Bot ' + token;
    const dm = DiscordChannelSchema.parse(await read(base, auth));
    if (
      dm.id !== channel ||
      dm.type !== 1 ||
      dm.recipients?.length !== 1 ||
      dm.recipients[0].id !== owner ||
      dm.recipients[0].bot
    )
      throw Error('Unexpected Discord recipient');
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
    return { items, cursor: newest ? String(newest) : cursor };
  }
  return readSlack(cfg, cursor, read);
}

// Keep a stable timestamp window across polls. A Slack cursor can expire during backoff.
async function readSlack(
  { token, channel, owner }: ChatConfig,
  cursor: string,
  read: (url: string, authorization: string) => Promise<unknown>,
): Promise<Batch> {
  const api = 'https://slack.com/api/conversations.';
  const auth = 'Bearer ' + token;
  const { channel: dm } = SlackInfoSchema.parse(await read(api + 'info?channel=' + channel, auth));
  if (!dm.is_im || dm.id !== channel || dm.user !== owner) throw Error('Unexpected Slack DM');
  const [oldest, high, before] = cursor.split('|');
  const query = new URLSearchParams({ limit: '15', channel });
  if (oldest) query.set('oldest', oldest);
  if (before) query.set('latest', before);
  const history = SlackHistorySchema.parse(await read(api + 'history?' + query, auth));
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
  // Start with only the most recent page on first connection.
  if (oldest && (history.has_more || history.response_metadata?.next_cursor)) {
    if (!minimum || minimum === before) throw Error('Slack pagination stalled');
    return { items, cursor: [oldest, newest, minimum].join('|') };
  }
  return { items, cursor: newest };
}
