import { gitEnv } from './executable.ts';
import { randomBytes, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { filesAt } from './repair.ts';
import { ConfigSchema } from './probe.ts';
import { folder, load, record, type Shift } from './store.ts';

export const assignment = z
  .object({
    title: z.string().trim().min(2).max(85).optional(),
    issue: z
      .string()
      .url()
      .max(250)
      .refine((v) => {
        const u = new URL(v);
        return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
      })
      .optional(),
    question: z.string().trim().min(5).max(600),
    mode: z.enum(['local', 'inspect', 'repair']),
    parent: z
      .string()
      .regex(/^[a-f0-9]{16}$/)
      .optional(),
  })
  .strict();

function git(cwd: string, ...args: string[]) {
  return execFileSync('/usr/bin/git', args, {
    env: gitEnv,
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 3000,
  }).trim();
}

export function digestOf(files: Map<string, Buffer>) {
  const hash = createHash('sha256');
  for (const [name, buf] of files) hash.update(JSON.stringify([name, buf.length])).update(buf);
  return hash.digest('hex');
}

export function target() {
  const dir = realpathSync(resolve(process.env.RAISHA_TARGET || 'sample'));
  const files = filesAt(dir);
  if (
    files.size > 30 ||
    [...files.keys()].some((n) => !/^(contract\.md|cases\.json|[\w.-]+\.mjs)$/.test(n)) ||
    files.has('regression.test.mjs') ||
    !files.has('contract.md')
  )
    throw new Error('Invalid contract directory.');
  const config = ConfigSchema.parse(JSON.parse(files.get('cases.json')?.toString() || '{}'));
  if (!files.has(config.source) || config.source.endsWith('.test.mjs'))
    throw new Error('Check the authorized source file.');
  let revision = '';
  let contractPath: string | undefined;
  try {
    if (!git(dir, 'status', '--porcelain', '--untracked-files=all', '--', '.')) {
      git(dir, 'ls-files', '--error-unmatch', '--', ...files.keys());
      contractPath = git(dir, 'rev-parse', '--show-prefix');
      revision = git(dir, 'rev-parse', 'HEAD');
    }
  } catch {
    /* A standalone folder has no verifiable Git revision. */
  }
  return {
    files,
    config,
    revision,
    contractPath,
    digest: digestOf(files),
    sample: dir === realpathSync('sample'),
  };
}

export function create(
  input: unknown,
  correctOnce = false,
  origin: 'web' | 'cli' = 'cli',
  expected?: Pick<Shift, 'revision' | 'digest' | 'contractPath' | 'source'>,
): Shift {
  const request = assignment.parse(input);
  if (correctOnce && request.mode !== 'repair') throw Error('Corrections require repair permission');
  const { files, config, revision, contractPath, digest, sample } = target();
  if (
    expected &&
    (expected.revision !== revision ||
      expected.digest !== digest ||
      expected.contractPath !== contractPath ||
      expected.source !== config.source)
  )
    throw new Error('Target changed during finding selection.');
  if (request.parent && load(request.parent).digest !== digest)
    throw new Error('The target changed. Start a fresh assignment.');
  const id = randomBytes(8).toString('hex');
  const original = join(folder(id), 'original');
  mkdirSync(original, { recursive: true, mode: 0o700 });
  for (const [name, data] of files)
    writeFileSync(join(original, name), data, { flag: 'wx', mode: 0o600, flush: true });
  const now = new Date().toISOString();
  const s: Shift = {
    ...request,
    ...(origin === 'web' ? { webMode: request.mode } : {}),
    ...(correctOnce ? { correctOnce: true } : {}),
    id,
    sample,
    createdAt: now,
    updatedAt: now,
    digest,
    revision,
    contractPath,
    source: config.source,
    state: 'queued',
    events: [],
  };
  record(
    s,
    'scope',
    `Snapshot saved. ${s.mode === 'repair' ? 'Isolated proposal allowed for ' + s.source : 'Read only'}.`,
  );
  if (correctOnce)
    record(s, 'scope', 'One extra Tirion call allowed only after a confirmed local check fails.');
  return s;
}
