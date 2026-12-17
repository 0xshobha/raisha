import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDesktop, parseDiscordChannel, parsePair } from '../src/source-files.ts';

test('Google Desktop exports contribute only their two credentials', () => {
  const installed = {
    client_id: 'desktop-id.apps.googleusercontent.com',
    client_secret: 'test-only',
    token_uri: 'https://example.invalid',
  };
  assert.deepEqual(parseDesktop(JSON.stringify({ installed })), {
    id: installed.client_id,
    secret: installed.client_secret,
  });
  for (const bad of [
    'bad test-only',
    JSON.stringify({ web: installed }),
    JSON.stringify({ installed: { ...installed, client_id: installed.client_id + '.example.org' } }),
    JSON.stringify({ installed: { ...installed, client_secret: 1 } }),
    JSON.stringify({ installed, extra: 'a'.repeat(16400) }),
  ])
    assert.throws(() => parseDesktop(bad), {
      message: 'Choose a Google OAuth JSON file for a Desktop app.',
    });
});
test('the pairing file accepts the vault newline but refuses other names or a partial key', () => {
  const key = 'A'.repeat(43);
  assert.equal(parsePair('pair', key + '\n'), key);
  assert.throws(() => parsePair('other', key));
  for (const text of [key.slice(1), key + 'A', key.slice(1) + '+', key + '\n' + key])
    assert.throws(() => parsePair('pair', text));
});

test('Discord DM and message links yield only the channel ID, without rounding', () => {
  const id = '1234567890123456789';
  const dm = 'https://discord.com/channels/@me/' + id;
  for (const input of [id, dm, dm + '/', dm + '/1234567890123456790', dm + '/44/'])
    assert.equal(parseDiscordChannel('  ' + input + '  '), id);
});
test('Discord refuses server links, other origins and ambiguous channel IDs', () => {
  const dm = 'https://discord.com/channels/@me/17';
  for (const input of [
    '',
    '0',
    '00017',
    '9'.repeat(23),
    dm.replace('@me', '18'),
    dm.replace('discord.com', 'discord.com.example.org'),
    dm.replace('https:', 'http:'),
    dm + '?task=1',
    dm + '/0',
    dm + '/18/19',
    dm + '#message',
  ])
    assert.equal(parseDiscordChannel(input), '');
});
