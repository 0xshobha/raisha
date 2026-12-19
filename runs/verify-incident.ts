import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import assert from 'node:assert/strict';
import { checkRevision } from '../src/revision-check.ts';

const before = '046b6e1906f466fc010d89cf6e5874b61a71d73f';
const after = 'b8596cb90b229624d6d5bc27d9f023773b1b431e';
const session = 'e63a014e34a755ff';
const last = '2026-12-18T17:53:37.214Z';
const stop = '2026-12-18T18:29:00.382Z';
const gap = Date.parse(stop) - Date.parse(last);
const probe = `
import {readFileSync} from 'node:fs';
import {parseAudit} from './src/audit.ts';
const {status,reason,passes,tested,last}=parseAudit(readFileSync('input.txt','utf8'),'e63a014e34a755ff.jsonl',Date.parse('2026-12-18T18:30:00Z'));
console.log(JSON.stringify({status,reason,passes,tested,last}));
`;

function fixture() {
  const header = { session, id: '6f1cbc38f8171bd4', pass: 0, elapsedMs: 0, at: last };
  return [
    {
      ...header,
      event: 'start',
      intervalMs: 900000,
      baseRevision: 'f'.repeat(40),
      hash: 'a'.repeat(64),
      digest: 'b'.repeat(64),
    },
    { ...header, at: stop, event: 'interrupted', elapsedMs: gap },
  ]
    .map((r) => JSON.stringify(r) + '\n')
    .join('');
}
function original() {
  const text = readFileSync('runs/' + session + '.jsonl', 'utf8');
  assert.equal(
    createHash('sha256').update(text).digest('hex'),
    '44fecd92eeb55c4062e636b685c260be8f8d7bb477e8cc6788ea933556ab9fed',
  );
  return text;
}
const recorded = process.argv[2] === '--original';
if (process.argv.length !== (recorded ? 3 : 2)) throw Error('Expected no arguments or --original');
const input = recorded ? original() : fixture();
const schema = z.object({
  status: z.literal('interrupted'),
  reason: z.string(),
  passes: z.literal(recorded ? 18 : 0),
  tested: z.literal(recorded ? 5400 : 0),
  last: z.literal(last),
});
function run(sha: string) {
  const { result, ...source } = checkRevision('.', sha, ['src/audit.ts', 'src/audit-limit.ts'], probe, input);
  const row = schema.parse(result);
  return { ...source, ...row };
}
const old = run(before),
  fixed = run(after);
assert.equal(old.reason, 'Invalid event, session, batch number or elapsed clock');
assert.equal(
  fixed.reason,
  'No events for ' +
    (gap / 60000).toFixed(2) +
    ' minutes before ' +
    stop +
    '. The limit is 20 minutes. Only earlier reviews count.',
);
console.log(
  JSON.stringify(
    {
      case: recorded ? 'Original interrupted log' : 'Minimal regression fixture using recorded timestamps',
      gapMs: gap,
      old,
      fixed,
    },
    null,
    2,
  ),
);
