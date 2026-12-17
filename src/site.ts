import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

type SiteFile = { data: Buffer; type: string; immutable: boolean };

// Resolve build outputs once. A request can only select bytes already in this map.
export function loadSite(root = 'dist') {
  const map = new Map<string, SiteFile>();
  const index = join(root, 'index.html');
  if (
    !lstatSync(root, { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(index, { throwIfNoEntry: false })?.isFile()
  )
    return map;
  const htmlEntry = {
    data: readFileSync(index),
    type: 'text/html; charset=utf-8',
    immutable: false,
  };
  map.set('/', htmlEntry);
  map.set('/index.html', htmlEntry);

  const assetsDir = join(root, 'assets');
  if (!lstatSync(assetsDir, { throwIfNoEntry: false })?.isDirectory()) return map;
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (!/^[A-Za-z0-9_-]+\.(js|css|woff2)$/.test(name)) continue;

    const data = readFileSync(join(assetsDir, name));
    let type = 'application/javascript; charset=utf-8';
    if (name.endsWith('.css')) {
      type = 'text/css; charset=utf-8';
    } else if (name.endsWith('.woff2')) {
      type = 'font/woff2';
    }

    map.set(`/assets/${name}`, {
      data,
      type,
      immutable: true,
    });
  }

  return map;
}
