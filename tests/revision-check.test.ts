import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnv } from '../src/executable.ts';
import { checkRevision } from '../src/revision-check.ts';
import { readCheck, recordedChecks, history } from '../showcase/check-history.ts';

test('a scoped TypeScript probe reads the requested commit, never the edited file', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'revision-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, env: gitEnv, encoding: 'utf8' }).trim();
  git('init', '-q');
  mkdirSync(join(repo, 'src'));
  const path = 'src/value.ts';
  writeFileSync(join(repo, path), 'export const val:number=42;');
  git('add', path);
  const sha = git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit-tree',
    git('write-tree'),
    '-m',
    'Fixture',
  );
  writeFileSync(join(repo, path), 'export const val:number=0;');
  const probe = "import {val} from './src/value.ts';console.log(JSON.stringify(val));";
  assert.equal(checkRevision(repo, sha, [path], probe, '').result, 42);
  assert.throws(() => checkRevision(repo, sha, [path], 'throw Error()', ''), /did not complete/);
  assert.throws(() => checkRevision(repo, 'main', [path], probe, ''), /Invalid scope/);
  assert.throws(() => checkRevision(repo, sha, ['src/../other.ts'], probe, ''), /Invalid scope/);
});

function fixture(change: Record<string, unknown> = {}): typeof fetch {
  return async (url, opts) => {
    assert.equal(opts?.credentials, 'omit');
    assert.equal(opts?.redirect, 'error');
    const index = recordedChecks.findIndex((r) => String(url).endsWith('/' + r.id));
    const { id, sha } = recordedChecks[index];
    return Response.json({
      id: Number(id),
      head_sha: sha,
      html_url: 'https://github.com/0xshobha/raisha/runs/' + id,
      app: { id: 12526, slug: 'sonarqubecloud' },
      status: 'completed',
      completed_at: '2026-12-17T16:4' + index + ':00Z',
      conclusion: index ? 'success' : 'failure',
      output: { title: index ? 'Quality Gate passed' : 'Quality Gate failed' },
      ...change,
    });
  };
}
test('real-check reader keeps a failure separate from a pass on another revision', async () => {
  const [first, last] = await history(fixture());
  assert.equal(first.title, 'Quality Gate failed');
  assert.equal(last.title, 'Quality Gate passed');
  assert.notEqual(first.sha, last.sha);
});
test('wrong app, URL, revision, check, stale time and unfinished CI never count as proof', async () => {
  for (const change of [
    { id: 1 },
    { app: { id: 2, slug: 'sonarqubecloud' } },
    { status: 'queued' },
    { conclusion: 'skipped' },
    { completed_at: 'bad' },
    { head_sha: 'b'.repeat(40) },
    { output: { title: 'No analysis' } },
    { html_url: 'elsewhere' },
    { completed_at: '2026-12-17T16:40:00Z' },
  ])
    await assert.rejects(history(fixture(change)));
  await assert.rejects(history(async () => new Response('', { status: 403 })));
  await assert.rejects(readCheck('bad', 'bad', fixture()));
});
