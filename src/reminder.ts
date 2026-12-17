import { InboxFault } from './inbox-fault.ts';
import { validateChat, type ChatConfig } from './chat.ts';
import { z } from 'zod';

const SendMessageResponseSchema = z.object({
  ok: z.literal(true),
  result: z.object({
    message_id: z.number().int().positive().safe(),
    chat: z.object({
      id: z.number(),
      type: z.string(),
    }),
  }),
});

export async function remind(cfg: ChatConfig, count: number, send: typeof fetch = fetch): Promise<string> {
  try {
    if (!Number.isInteger(count) || count < 1 || count > 2000) {
      throw Error('Invalid count');
    }
    validateChat('telegram', cfg);

    const base = 'https://api.telegram.org/bot' + cfg.token + '/';
    const text =
      count === 1
        ? 'Raisha · 1 reminder is due. Open your local agenda.'
        : `Raisha · ${count} reminders are due. Open your local agenda.`;

    const res = await send(base + 'sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: Number(cfg.owner),
        text,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });

    if (!res.ok) {
      throw Error('Network response not ok');
    }

    const data = await res.json();
    const parsed = SendMessageResponseSchema.parse(data);

    if (parsed.result.chat.type !== 'private') {
      throw Error('Chat type is not private');
    }

    if (parsed.result.chat.id !== Number(cfg.owner)) {
      throw Error('Chat id mismatch');
    }

    return String(parsed.result.message_id);
  } catch (error) {
    if (error instanceof InboxFault && error.retryMs) throw error;
    throw Error('Failed to send reminder');
  }
}
