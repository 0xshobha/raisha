import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Audit } from './audit.ts';

// Only classify a structured provider error from the failed agent's own checkpoint.
// Never return the raw provider message, its links or any workflow inputs.
export function dailyLimit(home: string, audit: Audit): number | undefined {
  const step = audit.failedStep;
  if (!step || audit.status !== 'interrupted') return;
  const shift = join(home, audit.id);
  const batch = join(shift, audit.session + '-' + audit.passes);
  const file = join(batch, 'checkpoint.json');
  try {
    if (!lstatSync(shift).isDirectory() || !lstatSync(batch).isDirectory()) return;
    const st = lstatSync(file);
    if (!st.isFile() || st.nlink !== 1 || st.size > 256 * 1024 || st.uid !== process.getuid?.()) return;
    const cp = JSON.parse(readFileSync(file, 'utf8'));
    const failed = cp.state?.steps?.at(-1);
    const at = Date.parse(cp.createdAt);
    if (
      cp.phase !== 'failed' ||
      failed?.status !== 'failed' ||
      failed.kind !== 'agent' ||
      failed.nodeId !== step ||
      !Number.isFinite(at) ||
      Math.abs(at - Date.parse(audit.last)) > 5000 ||
      typeof failed.error !== 'string'
    )
      return;
    return quotaRetryAt(failed.error, at);
  } catch {
    // A portable log may have no private checkpoint.
  }
}

export function quotaRetryAt(reason: unknown, at: number): number | undefined {
  if (typeof reason !== 'string' || reason.length > 256 * 1024) return;
  try {
    const match = /^Model provider google:[\w.-]+ failed: 429 (\[[\s\S]+\])$/.exec(reason);
    if (!match) return;
    const error = JSON.parse(match[1])[0]?.error;
    if (error?.code !== 429 || error.status !== 'RESOURCE_EXHAUSTED' || !Array.isArray(error.details))
      return;
    let daily = false,
      delay = 0;
    for (const d of error.details) {
      if (d?.['@type'] === 'type.googleapis.com/google.rpc.QuotaFailure' && Array.isArray(d.violations))
        daily ||= d.violations.some(
          (v: { quotaId?: unknown }) =>
            typeof v?.quotaId === 'string' && v.quotaId.includes('RequestsPerDay'),
        );
      if (
        d?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo' &&
        typeof d.retryDelay === 'string' &&
        /^\d{1,5}(?:\.\d+)?s$/.test(d.retryDelay)
      )
        delay = Math.max(delay, Number(d.retryDelay.slice(0, -1)));
    }
    if (daily && delay > 0 && delay <= 86400) return Math.ceil((at + delay * 1000) / 60000) * 60000;
  } catch {
    // Unstructured failures carry no usable retry time.
  }
}
