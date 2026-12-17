import { randomBytes, createHash } from 'node:crypto';
import { InboxFault, providerJson } from './inbox-fault.ts';
import { z } from 'zod';

export type Client = {
  id: string;
  secret: string;
  email: string;
};

const clientSchema = z.object({
  id: z.string().min(1),
  secret: z.string().min(1),
  email: z.string().email(),
});

export function startGoogle(
  client: Client,
  redirect: string,
): { url: string; state: string; verifier: string } {
  clientSchema.parse(client);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', client.id);
  url.searchParams.set('redirect_uri', redirect);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'https://www.googleapis.com/auth/gmail.metadata');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('login_hint', client.email);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return { url: url.toString(), state, verifier };
}

export async function exchange(
  client: Client,
  redirect: string,
  verifier: string,
  code: string,
  send: typeof fetch = fetch,
): Promise<string> {
  clientSchema.parse(client);
  const body = new URLSearchParams({
    client_id: client.id,
    client_secret: client.secret,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirect,
  });

  const res = await send('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error('Token exchange failed');
  }

  const data = await providerJson(res);
  const tokenSchema = z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1),
    scope: z.string().min(1),
  });

  const grant = tokenSchema.safeParse(data);
  if (!grant.success) throw new InboxFault('grant');
  const parsed = grant.data;

  const scopes = parsed.scope.split(/[\s+]+/);
  if (scopes.length !== 1 || !scopes.includes('https://www.googleapis.com/auth/gmail.metadata')) {
    throw new InboxFault('grant');
  }

  await verifyProfileEmail(parsed.access_token, client.email, send);

  return parsed.refresh_token;
}

async function refreshAccess(client: Client, refresh: string, send: typeof fetch) {
  clientSchema.parse(client);
  if (!refresh || typeof refresh !== 'string') {
    throw new Error('Invalid refresh token');
  }

  const body = new URLSearchParams({
    client_id: client.id,
    client_secret: client.secret,
    refresh_token: refresh,
    grant_type: 'refresh_token',
  });

  const res = await send('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error('Token refresh failed');
  }

  const data = await providerJson(res);
  const refreshSchema = z.object({
    access_token: z.string().min(1),
  });
  const parsed = refreshSchema.parse(data);

  await verifyProfileEmail(parsed.access_token, client.email, send);

  return parsed.access_token;
}

export async function verifyGmail(client: Client, refresh: string, send: typeof fetch = fetch) {
  const access = await refreshAccess(client, refresh, send);
  const res = await send(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?labelIds=STARRED&maxResults=1&fields=resultSizeEstimate',
    {
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
      headers: { Authorization: 'Bearer ' + access },
    },
  );
  if (!res.ok) throw new InboxFault('configuration');
  z.object({ resultSizeEstimate: z.number().int().nonnegative() }).parse(await providerJson(res));
}

export async function readGmail(
  client: Client,
  refresh: string,
  send: typeof fetch = fetch,
): Promise<{ id: string; text: string }[]> {
  return (await gmailPage(client, refresh, send)).items;
}

export async function gmailPage(
  client: Client,
  refresh: string,
  send: typeof fetch,
  page = '',
  known?: (id: string) => boolean,
) {
  const access = await refreshAccess(client, refresh, send);
  const query = new URLSearchParams({ labelIds: 'STARRED', maxResults: '12' });
  if (page) query.set('pageToken', page);
  const listRes = await send('https://gmail.googleapis.com/gmail/v1/users/me/messages?' + query, {
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    headers: { Authorization: `Bearer ${access}` },
  }).catch((error) => {
    if (page && error instanceof InboxFault && error.kind === 'configuration') throw new InboxFault('page');
    throw error;
  });

  if (!listRes.ok) {
    throw new Error('Failed to list messages');
  }

  const listData = await providerJson(listRes);
  const listSchema = z.object({
    nextPageToken: z.string().max(4096).optional(),
    resultSizeEstimate: z.number().int().nonnegative().optional(),
    messages: z
      .array(
        z.object({
          id: z.string().min(1),
          threadId: z.string().min(1),
        }),
      )
      .max(12)
      .optional(),
  });

  const listParsed = listSchema.parse(listData);
  if (!listParsed.messages && listParsed.resultSizeEstimate !== 0) throw new InboxFault('configuration');
  const messages = listParsed.messages || [];
  const cursor = listParsed.nextPageToken ?? '';
  if (page && page === cursor) throw new InboxFault('page');
  const requested = new Set<string>();

  const results: { id: string; text: string }[] = [];

  for (const msg of messages) {
    const msgId = z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,120}$/)
      .parse(msg.id);
    if (known?.(msgId) || requested.has(msgId)) continue;
    requested.add(msgId);
    const msgRes = await send(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msgId}?format=metadata&metadataHeaders=Subject&fields=id,labelIds,payload(headers)`,
      {
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
        headers: { Authorization: `Bearer ${access}` },
      },
    );

    if (msgRes.status === 404) continue;
    if (!msgRes.ok) throw Error('Unable to fetch message metadata');

    const msgJson = await providerJson(msgRes);
    const msgSchema = z.object({
      id: z.string().min(1),
      labelIds: z.array(z.string()),
      payload: z
        .object({
          headers: z
            .array(
              z.object({
                name: z.string(),
                value: z.string().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    });

    const msgParsed = msgSchema.parse(msgJson);

    if (msgParsed.id !== msgId) throw Error('Unexpected message ID');
    if (!msgParsed.labelIds.includes('STARRED')) continue;

    const headers = msgParsed.payload?.headers || [];
    const subjectHeader = headers.find((h) => h.name.toLowerCase() === 'subject');
    const text = subjectHeader?.value?.trim() || '(No subject)';

    results.push({ id: msgId, text });
  }

  // Include known IDs in the fingerprint. Repeated polls skip their metadata.
  const recentDigest = page
    ? undefined
    : createHash('sha256')
        .update(JSON.stringify(messages.map((m) => m.id)))
        .digest('hex');
  return { items: results, cursor, recentDigest };
}

async function verifyProfileEmail(accessToken: string, expectedEmail: string, send: typeof fetch) {
  const profileRes = await send('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!profileRes.ok) {
    throw new Error('Failed to fetch user profile');
  }

  const profileData = await providerJson(profileRes);
  const profileSchema = z.object({
    emailAddress: z.string().email(),
  });
  const parsed = profileSchema.parse(profileData);

  if (parsed.emailAddress.toLowerCase() !== expectedEmail.toLowerCase()) {
    throw new InboxFault('mailbox');
  }
}
