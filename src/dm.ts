import { verifyChat, type ChatConfig } from './chat.ts';
import { providerJson } from './inbox-fault.ts';
import { z } from 'zod';

export type Bot = 'telegram' | 'slack' | 'discord';
export type Reply = {
  example?: import('../service/examples.ts').ExampleId;
  text: string;
  speech: string;
  voice: boolean;
  checkSent?: number;
};
const slack = 'https://slack.com/api/';
function requireReceipt(ok: unknown): asserts ok {
  if (!ok) throw Error('Unconfirmed DM');
}
export async function sendReply(
  kind: Bot,
  cfg: ChatConfig,
  text: string,
  audio: Buffer | undefined,
  send: typeof fetch,
) {
  await verifyChat(kind, cfg, send);
  const { token, channel } = cfg;
  const blob = audio && new Blob([new Uint8Array(audio)], { type: 'audio/ogg' });
  const signal = AbortSignal.timeout(25000);
  async function post(url: string, body: BodyInit, headers: Record<string, string> = {}) {
    const res = await send(url, { method: 'POST', body, headers, signal, redirect: 'error' });
    requireReceipt(res.ok);
    return res;
  }
  const form = new FormData();
  if (kind === 'telegram') {
    form.set('chat_id', channel);
    form.set(blob ? 'caption' : 'text', text);
    if (blob) form.set('voice', blob, 'briefing.ogg');
    const data = await providerJson(
      await post('https://api.telegram.org/bot' + token + (blob ? '/sendVoice' : '/sendMessage'), form),
    );
    const { result } = z
      .object({
        ok: z.literal(true),
        result: z.object({
          message_id: z.number().int().positive(),
          chat: z.object({ id: z.literal(Number(channel)), type: z.literal('private') }),
          voice: z.object({ file_id: z.string().min(1) }).optional(),
        }),
      })
      .parse(data);
    requireReceipt(!blob || result.voice);
    return;
  }
  if (kind === 'discord') {
    form.set('payload_json', JSON.stringify({ content: text, allowed_mentions: { parse: [] } }));
    if (blob) form.set('files[0]', blob, 'briefing.ogg');
    const data = await providerJson(
      await post('https://discord.com/api/v10/channels/' + channel + '/messages', form, {
        Authorization: 'Bot ' + token,
      }),
    );
    const receipt = z
      .object({
        id: z.string().regex(/^\d+$/),
        channel_id: z.literal(channel),
        attachments: z.array(z.object({ filename: z.string() })).optional(),
      })
      .parse(data);
    requireReceipt(!blob || receipt.attachments?.some((a) => a.filename === 'briefing.ogg'));
    return;
  }
  const api = async (method: string, body: URLSearchParams) =>
    providerJson(await post(slack + method, body, { Authorization: 'Bearer ' + token }));
  if (!blob) {
    z.object({ ok: z.literal(true), channel: z.literal(channel), ts: z.string().min(1) }).parse(
      await api('chat.postMessage', new URLSearchParams({ channel, text, mrkdwn: 'false' })),
    );
    return;
  }
  const ticket = z
    .object({ ok: z.literal(true), upload_url: z.string(), file_id: z.string().min(1) })
    .parse(
      await api(
        'files.getUploadURLExternal',
        new URLSearchParams({ filename: 'briefing.ogg', length: String(blob.size) }),
      ),
    );
  const target = new URL(ticket.upload_url);
  requireReceipt(target.origin === 'https://files.slack.com' && target.pathname.startsWith('/upload/'));
  await post(target.href, blob);
  const done = await api(
    'files.completeUploadExternal',
    new URLSearchParams({
      files: JSON.stringify([{ id: ticket.file_id, title: 'Raisha briefing' }]),
      channel_id: channel,
      initial_comment: text,
    }),
  );
  z.object({ ok: z.literal(true), files: z.tuple([z.object({ id: z.literal(ticket.file_id) })]) }).parse(
    done,
  );
}
