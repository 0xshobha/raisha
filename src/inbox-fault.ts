import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
const messages = {
  page: 'Gmail could not continue this page. Choose Import now to refresh the starred list.',
  temporary: 'The provider is temporarily unavailable.',
  access: 'Access was denied. Check permissions or reconnect the account.',
  configuration: 'Check the account and channel settings before retrying.',
  webhook: 'Telegram needs a dedicated bot without a webhook or another polling client.',
  phrase: 'Send the code shown below directly to your dedicated bot from one private chat, then try again.',
  backlog:
    'The first 100 Telegram updates have no task from this account. Use a new dedicated bot. No updates were acknowledged.',
  recipient: 'The selected DM does not match your account. Check the member and channel IDs.',
  bot: 'Use the token from a dedicated bot account.',
  ambiguous:
    'Several conversations are possible. Enter your member ID and search again, or fill both IDs manually.',
  nochat: 'No Slack DM found. Open Raisha in Slack, send it a task and try again.',
  scopes: 'Reinstall the Slack bot with im:read and im:history, then reconnect.',
  mailbox: 'Sign in to the same mailbox you entered in Raisha.',
  saved: 'Resume the saved Google sign-in or remove that client first.',
  grant: 'Google did not grant offline metadata access. Check the desktop client and try again.',
  consent: 'Google sign-in was cancelled. You can start again when ready.',
  waiting:
    'Waiting for a private message. Send the bot a task from your own account, check the numeric ID and import again.',
};
export class InboxFault extends Error {
  constructor(
    readonly kind: keyof typeof messages,
    readonly retryMs = 0,
  ) {
    super(messages[kind]);
    this.name = 'InboxFault';
  }
}

function parseRetryAfter(headerValue: string | null): number {
  if (!headerValue) return 0;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.ceil(seconds * 1000), 86400000);
  }
  const parsedDate = Date.parse(headerValue);
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - Date.now();
    if (diff > 0) {
      return Math.min(diff, 86400000);
    }
  }
  return 0;
}

const cooldown = z.union([z.number().finite().nonnegative(), z.string().regex(/^\d+(\.\d+)?$/)]);
const faultSchema = z.object({
  retry_after: cooldown.optional(),
  parameters: z.object({ retry_after: cooldown.optional() }).optional(),
  error: z
    .union([z.string(), z.object({ errors: z.array(z.object({ reason: z.string() })).optional() })])
    .optional(),
});
export async function providerJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new InboxFault('configuration');
    throw new InboxFault('temporary');
  }
}
async function failedResponse(res: Response): Promise<never> {
  const status = res.status;
  if (status === 409)
    throw new InboxFault(res.url.startsWith('https://api.telegram.org/') ? 'webhook' : 'configuration');
  const fault = faultSchema.safeParse(await res.json().catch(() => null)).data;
  const error = fault?.error;
  const wait = Math.max(
    parseRetryAfter(res.headers.get('retry-after')),
    parseRetryAfter(String(fault?.retry_after ?? fault?.parameters?.retry_after ?? '')),
  );
  const quota =
    typeof error === 'object' &&
    error.errors?.some(
      ({ reason }) => reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded',
    );
  if (quota || [408, 425, 429].includes(status) || status >= 500) throw new InboxFault('temporary', wait);
  if (status === 401 || status === 403 || error === 'invalid_grant' || error === 'invalid_client')
    throw new InboxFault('access');
  throw new InboxFault('configuration');
}
export function checkSlack(data: unknown) {
  const failure = z.object({ ok: z.literal(false), error: z.string() }).safeParse(data);
  if (!failure.success) return;
  const code = failure.data.error;
  if (['ratelimited', 'internal_error', 'request_timeout', 'service_unavailable'].includes(code))
    throw new InboxFault('temporary');
  if (code === 'missing_scope') throw new InboxFault('scopes');
  if (
    [
      'invalid_auth',
      'not_authed',
      'account_inactive',
      'token_revoked',
      'token_expired',
      'not_allowed_token_type',
      'org_login_required',
    ].includes(code)
  )
    throw new InboxFault('access');
  throw new InboxFault('configuration');
}
const timeoutCause = z.object({ code: z.literal('ETIMEDOUT') });
async function sendWithReadRetry(
  send: typeof fetch,
  input: Parameters<typeof fetch>[0],
  init: RequestInit,
) {
  try {
    return await send(input, init);
  } catch (error) {
    if (
      !(error instanceof TypeError) ||
      !timeoutCause.safeParse(error.cause).success ||
      typeof input !== 'string' ||
      (init.method ?? 'GET') !== 'GET' ||
      init.body != null
    )
      throw error;
    // Retain the request's original deadline and the worker's cancellation signal.
    await delay(400, undefined, { signal: init.signal ?? undefined });
    return send(input, init);
  }
}

export function inboxTransport(send: typeof fetch, signal?: AbortSignal): typeof fetch {
  return async (input, init) => {
    signal?.throwIfAborted();
    const active =
      signal && init?.signal ? AbortSignal.any([signal, init.signal]) : (signal ?? init?.signal);
    let res: Response;
    try {
      res = await sendWithReadRetry(send, input, { ...init, signal: active });
    } catch {
      signal?.throwIfAborted();
      throw new InboxFault('temporary');
    }
    if (!res.ok && res.status !== 404) return failedResponse(res);
    return res;
  };
}
