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
