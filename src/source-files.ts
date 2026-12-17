// Read only the fields Raisha needs. The OAuth endpoints always come from the server.
export const desktopId = /^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/;
export const pairKey = /^[\w-]{43}$/;

export function parseDesktop(text: string) {
  const invalid = 'Choose a Google OAuth JSON file for a Desktop app.';
  if (text.length > 16384) throw Error(invalid);
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw Error(invalid);
  }
  const { client_id: id, client_secret: secret } = document?.installed ?? {};
  if (
    typeof id !== 'string' ||
    id.length > 240 ||
    !desktopId.test(id) ||
    typeof secret !== 'string' ||
    secret.trim().length < 8 ||
    secret.length > 300
  )
    throw Error(invalid);
  return { id, secret };
}

export function parsePair(name: string, text: string) {
  const key = text.trim();
  if (name !== 'pair' || text.length > 64 || !pairKey.test(key))
    throw Error('Choose the pair file from your private vault.');
  return key;
}

export function parseDiscordChannel(text: string) {
  const value = text.trim();
  if (/^[1-9]\d{0,21}$/.test(value)) return value;
  // A copied message link ends in the message ID. The channel ID follows @me.
  return (
    /^https:\/\/discord\.com\/channels\/@me\/([1-9]\d{0,21})(?:\/[1-9]\d{0,21})?\/?$/.exec(value)?.[1] ?? ''
  );
}
