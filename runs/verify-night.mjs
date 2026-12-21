import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAudit } from '../src/audit.ts';
import { logName, previousLog, replayNight } from '../showcase/replay.ts';
import sample from '../src/sample-review.json' with { type: 'json' };

for (const name of [logName, previousLog]) {
  const bytes = readFileSync(new URL('../runs/verified/' + name, import.meta.url));
  const text = bytes.toString('utf8');
  const start = JSON.parse(text.split('\n', 1)[0]);
  assert.equal(start.hash, sample.shift.hash);
  assert.equal(start.id, sample.shift.id);
  assert.equal(start.baseRevision, sample.shift.revision);
  const audit = parseAudit(text, name, Date.now());
  assert.equal(audit?.status, 'complete');
  assert.ok(Date.parse(audit.last) - Date.parse(audit.started) >= 25200000);
  const result = await replayNight(Uint8Array.from(bytes).buffer, name);
  assert.deepEqual(
    [result.batches.length, result.original, result.proposed, audit.retries],
    [29, 8698, 0, name === logName ? 0 : 1],
  );
  console.log(
    audit.session,
    audit.started,
    audit.last,
    audit.tested,
    'inputs replayed,',
    result.proposed,
    'proposal errors. Cloud gate checked separately.',
  );
}
