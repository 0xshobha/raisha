import { accessSync, constants, statSync } from 'node:fs';
import { join, delimiter, resolve } from 'node:path';
export const gitEnv = { PATH: '/usr/bin', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' };

type Tool = 'bwrap' | 'ffmpeg' | 'tirion';
export function executable(name: Tool) {
  const directories = name === 'tirion' ? (process.env.PATH ?? '').split(delimiter) : ['/usr/bin'];
  for (const dir of directories) {
    if (!dir.startsWith('/')) continue;
    const file = join(dir, name);
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return resolve(file);
    } catch {
      // Optional tools stay unavailable until installed.
    }
  }
}
export function available(name: Tool) {
  return Boolean(executable(name));
}
