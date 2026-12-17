import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve, isAbsolute } from 'node:path';
import { desktopId, pairKey } from './source-files.ts';
import { z } from 'zod';
import { type Feed, feeds } from './agenda-types.ts';
import { atomic } from './store.ts';
import { inboxTransport, InboxFault } from './inbox-fault.ts';
import { sendReply, type Bot } from './dm.ts';
import { remind } from './reminder.ts';
import { findSlackDm, findTelegramOwner, readChat, validateChat, verifyChat } from './chat.ts';
import { exchange, gmailPage, verifyGmail, startGoogle, type Client } from './gmail.ts';

const chat = z
  .object({ token: z.string().trim(), channel: z.string().trim(), owner: z.string().trim() })
  .strict();
const google = z
  .object({
    id: z.string().trim().max(240).regex(desktopId),
    secret: z.string().trim().min(8).max(300),
    email: z.string().trim().email().max(256),
  })
  .strict();
const grant = google.extend({ refresh: z.string().min(1) });
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const key = () => randomBytes(32).toString('base64url');
type Pending = {
  used?: boolean;
  renewing?: string;
  client: Client;
  verifier: string;
  state: string;
  redirect: string;
  until: number;
};

export class Connections {
  private pending?: Pending;
  private session = '';
  private expires = 0;
  private root?: string;
  constructor(
    dir = process.env.RAISHA_VAULT,
    private readonly send: typeof fetch = fetch,
  ) {
    if (!dir) return;
    if (!isAbsolute(dir)) throw Error('Choose an absolute private directory');
    mkdirSync(dir, { mode: 0o700, recursive: true });
    const root = realpathSync(dir),
      st = lstatSync(dir);
    if (
      !st.isDirectory() ||
      st.uid !== process.getuid?.() ||
      (st.mode & 0o077) !== 0 ||
      root === resolve('.') ||
      root.startsWith(resolve('.') + '/')
    )
      throw Error('Choose a private folder outside the checkout');
    this.root = root;
    if (!existsSync(join(root, 'pair')))
      writeFileSync(join(root, 'pair'), key() + '\n', { mode: 0o600, flag: 'wx' });
  }
  get available() {
    return !!this.root;
  }
  private file(name: Feed | 'pair' | 'desktop') {
    if (!this.root) throw Error('Private folder required');
    return join(this.root, name);
  }
  private read(name: Feed | 'pair' | 'desktop') {
    const file = this.file(name);
    const st = lstatSync(file);
    if (!st.isFile() || st.nlink !== 1 || st.uid !== process.getuid?.() || st.mode & 0o077)
      throw Error('Private file required');
    return readFileSync(file, 'utf8').trim();
  }
  pair(value: string) {
    const stored = this.read('pair'),
      entered = value.trim();
    if (!pairKey.test(stored) || !pairKey.test(entered)) return false;
    const a = Buffer.from(stored),
      b = Buffer.from(entered);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
    this.pending = undefined;
    this.session = key();
    this.expires = Date.now() + 86400000;
    return this.session;
  }
  authorized(cookie = '') {
    return (
      !!this.session &&
      Date.now() < this.expires &&
      cookie.split(';').some((p) => p.trim() === 'raisha_owner=' + this.session)
    );
  }
  lock() {
    this.session = '';
    this.pending = undefined;
  }
  status() {
    return Object.fromEntries(feeds.map((f) => [f, !!this.root && existsSync(this.file(f))])) as Record<
      Feed,
      boolean
    >;
  }
  get desktopSaved() {
    return this.available && existsSync(this.file('desktop'));
  }
  private begin(client: Client, origin: string, renewing?: string) {
    const redirect = origin + '/connect/google';
    const { url, verifier, state } = startGoogle(client, redirect);
    this.pending = { client, redirect, verifier, state, until: Date.now() + 600000, renewing };
    return url;
  }
  private retryGoogle(origin: string) {
    if (!this.status().gmail) return this.begin(google.parse(JSON.parse(this.read('desktop'))), origin);
    const raw = this.read('gmail');
    const { id, secret, email } = grant.parse(JSON.parse(raw));
    return this.begin({ id, secret, email }, origin, digest(raw));
  }
  connect(feed: Feed, config: unknown, origin: string) {
    if (
      feed === 'gmail' &&
      z
        .object({ saved: z.literal(true) })
        .strict()
        .safeParse(config).success
    )
      return this.retryGoogle(origin);
    if (!this.available || this.status()[feed]) throw Error('Cannot replace existing account');
    if (feed === 'gmail') {
      if (this.desktopSaved) throw new InboxFault('saved');
      const { remember, ...client } = google.extend({ remember: z.boolean().optional() }).parse(config);
      if (remember) atomic(this.file('desktop'), client);
      return this.begin(client, origin);
    }
    const cfg = chat.parse(config);
    validateChat(feed, cfg);
    atomic(this.file(feed), cfg);
  }
  async findSlack(token: string, owner?: string) {
    return findSlackDm(token, inboxTransport(this.send), owner);
  }
  async linkTelegram(config: unknown) {
    if (!this.session || Date.now() >= this.expires || this.status().telegram)
      throw new InboxFault('configuration');
    const session = this.session;
    const { token, phrase } = z
      .object({ token: z.string().trim(), phrase: z.string() })
      .strict()
      .parse(config);
    const cfg = await findTelegramOwner(token, phrase, inboxTransport(this.send));
    if (this.session !== session || Date.now() >= this.expires) throw new InboxFault('configuration');
    this.connect('telegram', cfg, '');
  }
  async finish(url: URL) {
    const p = this.pending;
    if (
      !p ||
      p.used ||
      p.until <= Date.now() ||
      p.redirect !== url.origin + url.pathname ||
      url.searchParams.get('state') !== p.state
    )
      throw Error('Expired connection');
    p.used = true;
    const code = url.searchParams.get('code');
    const problem = url.searchParams.get('error');
    if (problem === 'access_denied') throw new InboxFault('consent');
    if (problem === 'temporarily_unavailable' || problem === 'server_error')
      throw new InboxFault('temporary');
    if (problem || !code || code.length > 4096) throw new InboxFault('configuration');
    const session = this.session;
    const refresh = await exchange(p.client, p.redirect, p.verifier, code, inboxTransport(this.send));
    if (
      !session ||
      session !== this.session ||
      (p.renewing
        ? !this.status().gmail || digest(this.read('gmail')) !== p.renewing
        : this.status().gmail) ||
      this.pending !== p ||
      Date.now() >= Math.min(p.until, this.expires)
    )
      throw Error('Connection interrupted');
    this.pending = undefined;
    atomic(this.file('gmail'), { ...p.client, refresh });
    if (this.desktopSaved) unlinkSync(this.file('desktop'));
  }
  disconnect(feed: Feed) {
    if (feed === 'gmail') {
      this.pending = undefined;
      if (this.desktopSaved) unlinkSync(this.file('desktop'));
    }
    if (this.status()[feed]) unlinkSync(this.file(feed));
  }
  async reply(feed: Bot, bound: string, text: string, audio: Buffer | undefined, current: () => boolean) {
    const raw = this.read(feed);
    if (digest(feed + raw) !== bound) throw Error('Account changed');
    await sendReply(
      feed,
      chat.parse(JSON.parse(raw)),
      text,
      audio,
      inboxTransport((url, init) => {
        if (!current() || this.read(feed) !== raw) throw Error('Replies disabled');
        return this.send(url, init);
      }),
    );
  }
  async notify(bound: string, count: number) {
    const raw = this.read('telegram');
    if (digest('telegram' + raw) !== bound) throw Error('Account changed');
    return remind(chat.parse(JSON.parse(raw)), count, inboxTransport(this.send));
  }
  async verify(feed: Feed, signal: AbortSignal) {
    const send = inboxTransport(this.send, signal);
    const raw = this.read(feed);
    const cfg: unknown = JSON.parse(raw);
    if (feed === 'gmail') {
      const { refresh, ...client } = grant.parse(cfg);
      await verifyGmail(client, refresh, send);
    } else await verifyChat(feed, chat.parse(cfg), send);
    signal.throwIfAborted();
    if (this.read(feed) !== raw) throw Error('Account changed');
  }
  async poll(
    feed: Feed,
    previous?: { cursor: string; bound: string; draining?: boolean },
    signal?: AbortSignal,
    mail?: { older: boolean; known: (hash: string) => boolean },
  ) {
    const send = inboxTransport(this.send, signal);
    const raw = this.read(feed),
      cfg = JSON.parse(raw);
    const bound = digest(feed + raw);
    // An empty first Slack import still opens a window. Only a new binding uses the recent-page limit.
    const emptyCursor = feed === 'slack' ? '0.000000' : '';
    const cursor = previous?.bound === bound ? previous.cursor || emptyCursor : '';
    // A large saved window can take several passes. Recheck the live DM before using it.
    if (feed === 'slack' && previous?.bound === bound && previous.draining) {
      await verifyChat('slack', chat.parse(cfg), send);
      signal?.throwIfAborted();
      if (this.read(feed) !== raw) throw Error('Account changed');
      return { cursor, bound, items: [], more: false };
    }
    const scope =
      feed === 'gmail'
        ? cfg.email.toLowerCase()
        : [cfg.channel, cfg.owner, feed === 'telegram' ? cfg.token.split(':')[0] : ''].join('-');
    const fingerprint = (id: string) => digest(JSON.stringify([feed, scope, id]));
    if (mail?.older && (feed !== 'gmail' || !cursor)) throw new InboxFault('page');
    const result =
      feed === 'gmail'
        ? await gmailPage(
            google.parse({ id: cfg.id, secret: cfg.secret, email: cfg.email }),
            grant.parse(cfg).refresh,
            send,
            mail?.older ? cursor : '',
            (id) => !!mail?.known(fingerprint(id)),
          )
        : await readChat(feed, chat.parse(cfg), cursor, send);
    signal?.throwIfAborted();
    if (this.read(feed) !== raw) throw Error('Account changed');
    return {
      cursor: result.cursor,
      ...('recentDigest' in result ? { recentDigest: result.recentDigest } : {}),
      ...('more' in result && result.more ? { more: true } : {}),
      bound,
      items: result.items.map((m): { id: string; text: string; sent?: number } => ({
        id: fingerprint(m.id),
        text: m.text.trim().slice(0, 280),
        sent:
          feed === 'discord'
            ? Number(BigInt(m.id) >> 22n) + 1420070400000
            : feed === 'slack'
              ? Number(m.id) * 1000
              : 'sent' in m
                ? Number(m.sent)
                : 0,
      })),
    };
  }
}
