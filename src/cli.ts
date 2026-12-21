import { writeFileSync } from 'node:fs';
import { findings, sourceScope, assignFinding } from './findings.ts';
import { replay } from './replay.ts';
import { briefing } from './briefing.ts';
import { deliver } from './delivery.ts';
import { exportPatch, preflight, verifyCandidate } from './candidate.ts';
import { create, target } from './assignment.ts';
import { work, resetFailure } from './engine.ts';
import { list, load } from './store.ts';
import { draftRequest, issueDesk, IssueError, originRepo } from './github.ts';
import { gateTarget, reviewGate } from './review-gate.ts';
import { watch } from './watch.ts';

const [command, arg, ...words] = process.argv.slice(2);
async function startShift() {
  if (command === 'finding' && arg && words.length === 1) return assignFinding(arg, words[0]);
  if (command === 'resume') return load(arg);
  const [mode, ...brief] = command === 'issue' ? words : [arg, ...words];
  const correctOnce = brief[0] === '--correct-once';
  const question = brief.slice(correctOnce ? 1 : 0).join(' ');
  if (command === 'run') return create({ mode, question }, correctOnce);
  if (command !== 'issue') throw new Error('Unknown command');
  const desk = await issueDesk(await originRepo());
  const request = await desk.assignment(arg, mode, question);
  return create(request, correctOnce);
}
async function main() {
  if (command === 'maintain' && arg && words.length === 1) {
    const { maintain } = await import('./maintenance-runner.ts');
    const report = await maintain(arg, words[0]);
    console.log(JSON.stringify(report, null, 2));
    if (report.decision === 'HOLD') process.exitCode = 2;
    return;
  }
  if (command === 'findings' && !arg) {
    console.log(JSON.stringify(await findings(sourceScope()), null, 2));
    return;
  }
  if (
    command === 'verify-audit' &&
    arg &&
    (words.length === 1 || (words.length === 2 && words[1] === '--html'))
  ) {
    const { replayEvidence } = await import('./verify-audit.ts');
    const evidence = replayEvidence(arg, words[0]);
    const { report } = evidence;
    if (words.length === 2) {
      const { auditReport } = await import('./audit-report.tsx');
      console.log(auditReport(evidence));
    } else console.log(JSON.stringify(report, null, 2));
    if (!report.complete) process.exitCode = 2;
    else if (report.candidateMisses) process.exitCode = 1;
    return;
  }
  if (command === 'backup' || command === 'restore' || command === 'verify-backup') {
    if (!arg || !arg.endsWith('.raisha') || words.length !== (command === 'restore' ? 2 : 1))
      throw Error('Invalid arguments');
    const { backup, restore, verifyBackup } = await import('./backup.ts');
    if (command === 'verify-backup') {
      const count = verifyBackup(arg, words[0]);
      console.log(
        'Agenda verified in memory.',
        count,
        count === 1 ? 'task.' : 'tasks.',
        'No recovery folder created.',
      );
      return;
    }
    const count = command === 'backup' ? backup(arg, words[0]) : restore(arg, words[0], words[1]);
    console.log(
      command === 'backup'
        ? 'Encrypted agenda saved and verified. Store the recovery key separately.'
        : 'Agenda restored to a new home. Pair the browser before use. All routines are paused.',
      count,
      count === 1 ? 'task.' : 'tasks.',
    );
    return;
  }
  if (command === 'export' && arg && words.length === 1 && words[0].endsWith('.html')) {
    const saved = await replay(arg);
    writeFileSync(words[0], saved, { flag: 'wx', mode: 0o600, flush: true });
    console.log('Created a saved review. Inspect the full sample diff before sharing.');
    return;
  }
  if (
    command === 'deliver' &&
    arg &&
    (words[0] === 'telegram' || words[0] === 'slack') &&
    words[1] === '--send'
  ) {
    await deliver(arg, words[0]);
    console.log('Delivery confirmed. Receipt saved locally.');
    return;
  }
  if (command === 'patch' && arg && words.length === 1 && words[0].endsWith('.patch')) {
    const { patch, report } = exportPatch(arg);
    writeFileSync(words[0], patch, { flag: 'wx', mode: 0o600, flush: true });
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  if (command === 'preflight' && arg && words.length === 1) {
    console.log(JSON.stringify(preflight(arg, words[0]), null, 2));
    return;
  }
  if (command === 'draft' && arg && words.length === 3) {
    const [sha, branch, approval] = words;
    const repo = await originRepo();
    if (approval !== '--approve-draft=' + repo + '@' + sha || load(arg).owner !== 'keep')
      throw new IssueError('Keep the proposal and confirm its repository and SHA.');
    const checked = await verifyCandidate(arg, sha, branch);
    console.log(await draftRequest(repo, checked, branch, sha, approval));
    return;
  }
  if (command === 'gate' && arg && words.length === 2) {
    const shift = await verifyCandidate(arg, words[0], words[1]);
    console.log(shift.decision);
    if (shift.state !== 'review') process.exitCode = 1;
    return;
  }
  if (command === 'review-gate' && arg && words.length === 2) {
    const result = await reviewGate(arg, gateTarget(words[0], words[1]));
    console.log(JSON.stringify(result, null, 2));
    if (result.decision === 'HOLD') process.exitCode = 1;
    return;
  }
  if (command === 'watch' && arg && (words.length === 0 || words.length === 2))
    return watch(arg, words.length ? gateTarget(words[0], words[1]) : undefined);
  if (command === 'show' && arg) return console.log(JSON.stringify(load(arg), null, 2));
  if ((command === 'issues' || command === 'triage') && !arg) {
    const desk = await issueDesk(await originRepo());
    const result = command === 'issues' ? await desk.list() : await desk.triage(list(), target().digest);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const s = await startShift();
  if (command === 'resume' && (s.state === 'failed' || s.state === 'paused')) resetFailure(s.id);
  console.log('Shift', s.id);
  const result = await work(s.id);
  console.log(result.state, briefing(result), result.failure ?? '');
  if (result.state === 'failed') process.exitCode = 1;
}
main().catch((error) => {
  if (command === 'verify-audit')
    console.error(
      'Could not reproduce audit evidence. For the December 20 sample, run pnpm judge to fetch the pinned proposal. Otherwise check the log, Git revision, proposal and sandbox.',
    );
  else if (command === 'backup' || command === 'restore' || command === 'verify-backup')
    console.error(
      'Agenda operation failed. Check private paths, key, archive integrity and unused destination. See README.',
    );
  else if (error instanceof IssueError) console.error(error.message);
  else if (command === 'patch')
    console.error(
      'Patch export failed. Use a reviewed proposal with passing local checks, its Git repository and a new .patch filename.',
    );
  else if (command === 'preflight' || command === 'gate' || command === 'review-gate')
    console.error(
      'Could not verify the proposal. Check the shift ID, target, parent commit, exact file changes and sandbox tests.',
    );
  else console.error('Check the shift state, contract folder and arguments. See README for usage.');
  process.exitCode = 1;
});
