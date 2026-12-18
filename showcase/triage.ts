type Outcome = 'pass' | 'fail';
export function triage(csv: string) {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2 || lines.length > 50) throw new Error('Use 2–50 attempts.');
  const groups = new Map<string, Map<string, Outcome>>();
  for (const [i, line] of lines.entries()) {
    const [revision, name, id, status, ...extra] = line.split(',').map((v) => v.trim());
    if (
      !/^[0-9a-f]{7,40}$/.test(revision) ||
      ![name, id].every((v) => v && /^[\w.-]{1,48}$/.test(v)) ||
      extra.length ||
      (status !== 'pass' && status !== 'fail')
    )
      throw new Error('Check row ' + (i + 1) + '. Use revision, test, attempt, pass or fail.');
    const key = revision + ' · ' + name;
    const attempts = groups.get(key) ?? new Map<string, Outcome>();
    if (attempts.has(id)) throw new Error('Duplicate attempt on row ' + (i + 1) + '.');
    attempts.set(id, status);
    groups.set(key, attempts);
  }
  return Array.from(groups, ([key, attempts]) => {
    const failed = Array.from(attempts.values()).filter((v) => v === 'fail').length;
    const passed = attempts.size - failed;
    let decision = 'No failure observed';
    if (failed && passed) decision = 'Inconsistent · compare logs and environment';
    else if (failed)
      decision = failed === 1 ? 'One failure · rerun' : 'Repeated failure · investigate regression';
    return { key, failed, passed, decision };
  });
}
