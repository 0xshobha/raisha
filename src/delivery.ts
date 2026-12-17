import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { lock, load, folder, atomic, record } from './store.ts';
import { assertBriefable, voice } from './voice.ts';
import { briefing } from './briefing.ts';

export async function deliver(
  id: string,
  channel: 'telegram' | 'slack',
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const release = lock(id);
  try {
    const s = load(id);
    if (!s || s.id !== id) {
      throw new Error('Invalid state for delivery');
    }

    assertBriefable(s);
    const textBriefing = briefing(s);
    const receiptFolder = folder(id);
    const receiptPath = `${receiptFolder}/${channel}.json`;

    const recipient = channel === 'slack' ? process.env.SLACK_CHANNEL_ID : process.env.TELEGRAM_CHAT_ID;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([channel, recipient, textBriefing]))
      .digest('hex');
    if (existsSync(receiptPath)) {
      const existingReceipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
      if (existingReceipt?.fingerprint !== fingerprint)
        throw new Error('Destination or briefing changed. Review the previous delivery first.');
      if (typeof existingReceipt?.messageId === 'string' && existingReceipt.messageId) {
        return existingReceipt.messageId;
      }
      throw new Error('Previous delivery uncertain; manual reconciliation required');
    }

    if (channel === 'telegram') {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      const chatIdStr = process.env.TELEGRAM_CHAT_ID;
      if (!token || !chatIdStr) {
        throw new Error('Telegram credentials missing');
      }
      const chatId = Number(chatIdStr);
      if (!Number.isSafeInteger(chatId) || !/^\d+$/.test(chatIdStr) || chatId <= 0) {
        throw new Error('Invalid Telegram chat ID');
      }

      const audioBuffer = await voice(s);
      assertBriefable(s);
      const audioBlob = new Blob([new Uint8Array(audioBuffer)], { type: 'audio/ogg' });

      const form = new FormData();
      form.append('chat_id', chatId.toString());
      form.append('voice', audioBlob, 'briefing.ogg');
      form.append('caption', `${s.id}\n\n${textBriefing}`);

      atomic(receiptPath, { status: 'sending', at: new Date().toISOString(), channel, fingerprint });

      let response: Response;
      try {
        response = await fetcher(`https://api.telegram.org/bot${token}/sendVoice`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(20000),
          redirect: 'error',
        });
      } catch {
        throw new Error('Delivery uncertain. Inspect the destination before any new attempt.');
      }
      if (!response.ok) {
        throw new Error(`Telegram API error: ${response.status}`);
      }

      const data = await response.json();
      if (
        data.ok !== true ||
        !data.result ||
        !Number.isSafeInteger(data.result.message_id) ||
        data.result.message_id < 1 ||
        !data.result.chat ||
        data.result.chat.id !== chatId ||
        data.result.chat.type !== 'private' ||
        typeof data.result.voice?.file_id !== 'string' ||
        !data.result.voice.file_id.trim()
      ) {
        throw new Error('Telegram response validation failed');
      }

      const messageId = data.result.message_id.toString();
      const timestamp = Date.now();

      atomic(receiptPath, { messageId, timestamp, channel, fingerprint });
      record(s, 'delivery', channel);
      return messageId;
    } else if (channel === 'slack') {
      const token = process.env.SLACK_BOT_TOKEN;
      const channelId = process.env.SLACK_CHANNEL_ID;
      if (!token || !channelId) {
        throw new Error('Slack credentials missing');
      }
      if (!/^D[A-Z0-9]+$/.test(channelId)) {
        throw new Error('Invalid Slack DM channel ID');
      }

      const payload = {
        channel: channelId,
        text: `${s.id}\n\n${textBriefing}`,
        mrkdwn: false,
        unfurl_links: false,
      };

      atomic(receiptPath, { status: 'sending', at: new Date().toISOString(), channel, fingerprint });

      let response: Response;
      try {
        response = await fetcher('https://slack.com/api/chat.postMessage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(20000),
          redirect: 'error',
        });
      } catch {
        throw new Error('Delivery uncertain. Inspect the destination before any new attempt.');
      }
      if (!response.ok) {
        throw new Error(`Slack API error: ${response.status}`);
      }

      const data = await response.json();
      if (
        data.ok !== true ||
        typeof data.ts !== 'string' ||
        !/^\d+\.\d+$/.test(data.ts) ||
        data.channel !== channelId
      ) {
        throw new Error('Slack response validation failed');
      }

      const messageId = data.ts;
      const timestamp = Date.now();

      atomic(receiptPath, { messageId, timestamp, channel, fingerprint });
      record(s, 'delivery', channel);
      return messageId;
    } else {
      throw new Error(`Unknown channel: ${channel}`);
    }
  } finally {
    release();
  }
}
