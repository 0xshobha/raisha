import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueDesk, repository } from '../src/github.ts';
import { create } from '../src/assignment.ts';
import { work } from '../src/engine.ts';

const repo = 'owner/example';
const account = { login: 'Owner' };
const issue = {
  number: 42,
  html_url: 'https://github.com/' + repo + '/issues/42',
  state: 'open',
  labels: [{ name: 'bug' }],
  title: 'untrusted',
  body: 'untrusted',
};
const limits = (remaining: number) => ({
  resources: { core: { limit: 5000, remaining, reset: 1800000000 } },
});
test('issue intake binds a GitHub checkout to its signed-in owner', async () => {
  for (const remote of [
    'https://github.com/owner/example.git',
    'https://owner@github.com/owner/example',
    'git@github.com:owner/example.git',
  ])
    assert.equal(repository(remote), repo);
  for (const remote of [
    'https://github.com.example.org/owner/example',
    'https://github.com/owner/..',
    'https://github.com/owner/example?token',
    'https://user:password@github.com/owner/example',
  ])
    assert.throws(() => repository(remote));
  let calls = 0;
  await assert.rejects(
    issueDesk(repo, async () => {
      calls++;
      return { login: 'other' };
    }),
    /owns/,
  );
  assert.equal(calls, 1);
});
test('issue list excludes pull requests and free text and respects an empty quota', async () => {
  const paths: string[] = [];
  const desk = await issueDesk(repo, async (path) => {
    paths.push(path);
    if (path === 'user') return account;
    if (path === 'rate_limit') return limits(5);
    return [issue, { ...issue, pull_request: {} }];
  });
  const page = await desk.list();
  assert.deepEqual(page.issues, [{ number: 42, url: issue.html_url, category: 'bug' }]);
  assert.equal(paths.at(-1), 'repos/owner/example/issues?state=open&per_page=30');
  const empty = await issueDesk(repo, async (path) => (path === 'user' ? account : limits(0)));
  await assert.rejects(empty.list(), /exhausted/);
});
test('issue selection rejects closed, mismatched, unsafe and non-issue requests', async () => {
  for (const data of [
    { ...issue, state: 'closed' },
    { ...issue, pull_request: {} },
    { ...issue, html_url: 'https://github.com/other/example/issues/42' },
    issue,
  ]) {
    const desk = await issueDesk(repo, async (path) => (path === 'user' ? account : data));
    await assert.rejects(desk.assignment(data === issue ? '43' : '42', 'local', 'Check units'));
  }
  const desk = await issueDesk(repo, async (path) => {
    assert.equal(path, 'user');
    return account;
  });
  for (const value of ['0', '1/../../x', '42?', '-1'])
    await assert.rejects(desk.assignment(value, 'repair', 'Check units'));
  await assert.rejects(desk.assignment('42', 'merge', 'Check units'));
});
test('a selected issue becomes a measured local shift without passing issue text to the crew', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'issue-check-'));
  process.env.RAISHA_HOME = home;
  delete process.env.RAISHA_TARGET;
  delete process.env.SONAR_PROJECT_KEY;
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const desk = await issueDesk(repo, async (path) => (path === 'user' ? account : issue));
  const shift = create(await desk.assignment('42', 'local', 'Check the travel time units'));
  const result = await work(shift.id);
  assert.equal(result.issue, issue.html_url);
  assert.equal(result.title, 'Issue #42 · bug');
  assert.equal(result.baseline?.filter((row) => row.actual !== row.expected).length, 5);
  assert.doesNotMatch(JSON.stringify(result), /untrusted/);
  assert.equal(result.patch, undefined);
});

function ticket(number: number, title: string, ...labels: string[]) {
  return {
    ...issue,
    number,
    html_url: 'https://github.com/' + repo + '/issues/' + number,
    title,
    labels: labels.map((name) => ({ name })),
  };
}
const pr = { pull_request: {} };
test('triage skips PR-only pages, merges moving results and flags duplicate titles without printing them', async () => {
  const urls: string[] = [];
  const pages = [
    Array(30).fill(pr),
    [
      ticket(9, 'Private   title', 'P1'),
      ticket(8, 'untrusted', 'blocked', 'urgent'),
      ...Array(28).fill(pr),
    ],
    [
      ticket(9, 'Private   title', 'P1'),
      ticket(6, 'ＰＲＩＶＡＴＥ title', 'bug', 'priority: high'),
      ticket(10, 'Other', 'documentation', 'P0'),
      ticket(7, '', 'enhancement'),
      ticket(2, '', 'bug'),
      ticket(3, 'short', 'p3'),
    ],
  ];
  const desk = await issueDesk(repo, async (path) => {
    if (path === 'user') return account;
    if (path === 'rate_limit') return limits(10);
    urls.push(path);
    return pages.shift();
  });
  const result = await desk.triage(
    [
      { id: 'new', state: 'held', issue: ticket(9, '').html_url, digest: 'old' },
      { id: 'old', state: 'failed', issue: ticket(9, '').html_url, digest: 'current' },
      { id: 'other', state: 'running', issue: ticket(6, '').html_url, digest: 'current' },
    ],
    'current',
  );
  assert.equal(result.pageMayHaveMore, false);
  assert.equal(result.pages, 3);
  assert.match(urls[2], /per_page=30&page=3$/);
  assert.deepEqual(
    result.issues.map((i) => i.number),
    [10, 6, 9, 3, 2, 7, 8],
  );
  assert.equal(result.issues.at(-1)?.blocked, true);
  assert.deepEqual(result.issues[1].possibleDuplicates, [9]);
  assert.deepEqual(result.issues[2].possibleDuplicates, [6]);
  assert.deepEqual(result.issues[4].possibleDuplicates, []);
  assert.equal(result.issues[1].recentShift?.sameContract, true);
  assert.deepEqual(result.issues[2].recentShift, { id: 'new', state: 'held', sameContract: false });
  assert.doesNotMatch(JSON.stringify(result), /untrusted|private|title|short|priority: high/i);
});
test('triage caps page requests at the available budget and surfaces incomplete scans', async () => {
  for (const remaining of [0, 1, 2, 5, 5000]) {
    let reads = 0;
    const desk = await issueDesk(repo, async (path) => {
      if (path === 'user') return account;
      if (path === 'rate_limit') return limits(remaining);
      reads++;
      return Array(30).fill(pr);
    });
    if (!remaining) await assert.rejects(desk.triage([], 'current'), /exhausted/);
    else {
      const result = await desk.triage([], 'current');
      assert.equal(result.pageMayHaveMore, true);
      assert.deepEqual(result.issues, []);
    }
    assert.equal(reads, Math.min(5, remaining));
  }
});
test('a cross-repository result on a later page invalidates triage', async () => {
  const desk = await issueDesk(repo, async (path) => {
    if (path === 'user') return account;
    if (path === 'rate_limit') return limits(4);
    if (path.endsWith('page=2'))
      return [{ ...issue, html_url: 'https://github.com/other/example/issues/42' }];
    return Array(30).fill(issue);
  });
  await assert.rejects(desk.triage([], 'current'), /target repository/);
});

import { draftRequest } from '../src/github.ts';
import type { Shift as DraftShift } from '../src/store.ts';
test('drafts need owner approval, a checked SHA, unchanged remote tips and no duplicate', async () => {
  const sha = 'a'.repeat(40),
    revision = 'b'.repeat(40),
    repo = 'testowner/eta',
    branch = 'raisha/eta',
    approval = '--approve-draft=' + repo + '@' + sha;
  const s = {
    revision,
    owner: 'keep',
    state: 'review',
    review: 'reviewed',
    issue: 'https://github.com/testowner/eta/issues/4',
    candidateGate: { branch, revision: sha, state: 'passed', analysisId: 'id', reason: 'passed' },
  } as DraftShift;
  let sends = 0,
    duplicate = false,
    tip = sha;
  const reader = async (path: string) => {
    if (path === 'user') return { login: 'testowner' };
    if (path.endsWith('/issues/4')) return { number: 4, state: 'open', html_url: s.issue, labels: [] };
    if (path.includes('pulls?')) return duplicate ? [{}] : [];
    return { sha: path.endsWith('/main') ? revision : tip };
  };
  const run = (flag = approval) =>
    draftRequest(repo, s, branch, sha, flag, reader, async (path, payload) => {
      sends++;
      assert.equal(path, 'repos/' + repo + '/pulls');
      assert.equal(JSON.parse(payload).draft, true);
      return { draft: true, number: 8, head: { sha }, base: { sha: revision } };
    });
  await assert.rejects(run(''), /approval/);
  s.owner = 'discard';
  await assert.rejects(run(), /approval/);
  s.owner = 'keep';
  s.candidateGate!.state = 'pending';
  await assert.rejects(run(), /approval/);
  s.candidateGate!.state = 'passed';
  duplicate = true;
  await assert.rejects(run(), /existing/);
  duplicate = false;
  tip = revision;
  await assert.rejects(run(), /moved/);
  tip = sha;
  assert.equal(sends, 0);
  assert.equal(await run(), 'https://github.com/testowner/eta/pull/8');
  assert.equal(sends, 1);
});
