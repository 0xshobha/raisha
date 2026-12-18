import { readFile } from 'node:fs/promises';
import { examples, type ExampleId } from '../service/examples.ts';
import { unconfirmed } from './recovery.ts';
import { intact } from './integrity.ts';
import { answer } from './evidence.ts';
import { briefing } from './briefing.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { folder, type Shift } from './store.ts';

const cache = new Map<string, Buffer>();
const pending = new Map<string, Promise<Buffer>>();
export function assertBriefable(s: Shift) {
  if (
    unconfirmed(s) ||
    s.invalid ||
    !intact(s) ||
    !s.review ||
    !s.decision ||
    !['held', 'review'].includes(s.state)
  )
    throw new Error('No completed briefing');
}
export function voice(s: Shift, question?: string) {
  assertBriefable(s);
  const text = (question ? answer(s, question).message : briefing(s)).slice(0, 1600);
  const key = s.id + text;
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached);
  const current = pending.get(key);
  if (current) return current;
  const task = synthesize(folder(s.id), text)
    .then((buffer) => {
      if (cache.size >= 8) cache.delete(cache.keys().next().value!);
      cache.set(key, buffer);
      return buffer;
    })
    .finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export async function recordedExample(id: ExampleId) {
  const example = examples.find((item) => item.id === id);
  if (!example) throw Error('Unknown example');
  return readFile(new URL('../showcase/public/voices/' + example.id + '.ogg', import.meta.url));
}
export async function synthesize(dir: string, text: string): Promise<Buffer> {
  const root = await lstat(dir);
  if (!root.isDirectory() || root.uid !== process.getuid?.() || (root.mode & 0o077) !== 0)
    throw new Error('Voice requires a private directory');
  const cwd = await mkdtemp(join(dir, '.voice-'));
  try {
    await writeFile(join(cwd, 'brief.txt'), text, { flag: 'wx', mode: 0o600 });
    const { stdout } = await promisify(execFile)(
      '/usr/bin/ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'flite=textfile=brief.txt:voice=slt',
        '-t',
        '100',
        '-c:a',
        'libopus',
        '-b:a',
        '32k',
        '-f',
        'ogg',
        'pipe:1',
      ],
      { cwd, env: { PATH: '/usr/bin' }, encoding: 'buffer', timeout: 15000, maxBuffer: 1500000 },
    );
    if (stdout.subarray(0, 4).toString() !== 'OggS') throw new Error('Speech synthesis failed');
    return stdout;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
