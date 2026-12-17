import { accessSync, constants, statSync } from 'node:fs';
import { join, delimiter, resolve } from 'node:path';
export function executable(name: string) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    try {
      accessSync(join(dir, name), constants.X_OK);
      if (statSync(join(dir, name)).isFile()) return resolve(dir, name);
    } catch {
      /* Try the next PATH component. */
    }
  }
}
export function available(name: string) {
  return Boolean(executable(name));
}
