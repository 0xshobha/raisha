import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import fs from 'node:fs';
import { z } from 'zod';

const CaseSchema = z.object({
  input: z.number().finite(),
  expected: z.number().finite(),
});

export const ConfigSchema = z.object({
  source: z.string().regex(/^[a-zA-Z0-9_\-]+\.mjs$/),
  fn: z.string().regex(/^[a-zA-Z_$][a-zA-Z0-9_$]*$/),
  cases: z.array(CaseSchema).min(1).max(1000),
});

export function sandbox(dir: string, args: string[]): { code: number | null; out: string } {
  return isolatedNode(dir, args);
}

export function isolatedNode(dir: string, args: string[], modules?: string) {
  const result = spawnSync(
    '/usr/bin/bwrap',
    [
      '--die-with-parent',
      '--unshare-all',
      '--new-session',
      '--ro-bind',
      '/usr',
      '/usr',
      '--ro-bind',
      '/lib',
      '/lib',
      '--ro-bind',
      '/lib64',
      '/lib64',
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--ro-bind',
      process.execPath,
      '/node',
      '--ro-bind',
      resolve(dir),
      '/work',
      ...(modules ? ['--ro-bind', modules, '/node_modules'] : []),
      '--chdir',
      '/work',
      '--clearenv',
      '/node',
      '--max-old-space-size=128',
      ...args,
    ],
    {
      encoding: 'utf8',
      timeout: 12000,
      killSignal: 'SIGKILL',
      maxBuffer: 80 * 1024,
      env: {},
    },
  );

  if (result.error) {
    throw result.error;
  }

  return {
    code: result.status,
    out: (result.stdout || '') + (result.stderr || ''),
  };
}

export interface Reading {
  input: number;
  expected: number;
  actual: number;
}

export function measure(dir: string): Reading[] {
  const casesPath = resolve(dir, 'cases.json');
  const raw = fs.readFileSync(casesPath, 'utf8');
  const config = ConfigSchema.parse(JSON.parse(raw));

  const code = `import * as mod from './${config.source}';
const fn = mod[${JSON.stringify(config.fn)}];
const inputs = ${JSON.stringify(config.cases.map((c) => c.input))};
const results = inputs.map(input => fn(input));
if (!Array.isArray(results) || results.length !== inputs.length || !results.every(r => typeof r === 'number' && Number.isFinite(r))) {
  throw new Error('Invalid output format');
}
process.stdout.write(JSON.stringify(results));
`;

  const res = sandbox(dir, ['--input-type=module', '-e', code]);
  if (res.code !== 0) {
    throw new Error('Sandbox failed. Check bubblewrap and the entry point.');
  }

  let actuals: number[];
  try {
    actuals = z.array(z.number().finite()).parse(JSON.parse(res.out));
  } catch (e) {
    throw new Error('Invalid sandbox output');
  }

  if (!Array.isArray(actuals) || actuals.length !== config.cases.length) {
    throw new Error('Mismatched output array length from sandbox');
  }

  return config.cases.map((c, i) => ({
    input: c.input,
    expected: c.expected,
    actual: actuals[i],
  }));
}

export interface RegressionResult {
  red: boolean;
  green: boolean;
  before: string;
  after: string;
}

export function regression(original: string, dir: string): RegressionResult {
  const temp = fs.mkdtempSync(resolve(tmpdir(), 'raisha-red-'));
  try {
    fs.cpSync(original, temp, { recursive: true });
    fs.copyFileSync(resolve(dir, 'regression.test.mjs'), resolve(temp, 'regression.test.mjs'));
    const test = ['--test', '--test-reporter=tap'];
    const red = sandbox(temp, [...test, 'regression.test.mjs']);
    const green = sandbox(dir, test);
    const passes = Number(green.out.match(/^# pass (\d+)$/m)?.[1] ?? 0);
    return {
      red: red.code === 1 && red.out.includes('ERR_ASSERTION'),
      green:
        green.code === 0 && passes >= 2 && /^# skipped 0$/m.test(green.out) && /^# todo 0$/m.test(green.out),
      before: red.out.trim(),
      after: green.out.trim(),
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
