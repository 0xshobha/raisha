import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDesktop, parsePair } from '../src/source-files.ts';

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
