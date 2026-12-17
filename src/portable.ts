import { readFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';

// Package the local production bundle without fetching scripts or media at playback.
export function standalone(data: unknown, dir = 'dist'): string {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const asset = (name: string) => readFileSync(join(dir, 'assets', name));
  const bundle = (ext: string) => {
    const paths = Array.from(
      html.matchAll(/(?:src|href)="\/assets\/(index-[\w-]+\.(?:css|js))"/g),
      (m) => m[1],
    ).filter((s) => s.endsWith('.' + ext));
    if (paths.length !== 1) throw new Error('Rebuild the web app before exporting.');
    return asset(paths[0]).toString('utf8');
  };
  const js = bundle('js').replace(/<\/script/gi, '<\\/script');
  const css = bundle('css').replace(
    /url\(["']?\/assets\/([\w-]+\.woff2)["']?\)/g,
    (_, name: string) => 'url(data:font/woff2;base64,' + asset(name).toString('base64') + ')',
  );
  if (css.includes('/assets/') || /<\/style/i.test(css)) throw new Error('Unexpected stylesheet');
  const packages = [
    'react',
    'react-dom',
    'lucide-react',
    '@fontsource-variable/inter',
    '@fontsource-variable/jetbrains-mono',
  ];
  const scheduler = join(dirname(realpathSync('node_modules/react-dom')), 'scheduler');
  const notices = [
    readFileSync('LICENSE', 'utf8'),
    ...packages.map((p) => p + '\n' + readFileSync(join('node_modules', p, 'LICENSE'), 'utf8')),
    'scheduler\n' + readFileSync(join(scheduler, 'LICENSE'), 'utf8'),
  ]
    .join('\n\n')
    .replaceAll('<', '\\u003c');
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const hash = createHash('sha256').update(js).digest('base64');
  return `<!doctype html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; media-src blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Raisha · Saved review</title><style>${css}</style></head>
<body><div id="root"></div><noscript>Enable JavaScript to inspect this saved review.</noscript>
<script type="application/json" id="raisha-record">${json}</script>
<script type="text/plain" id="licenses">${notices}</script>
<script type="module">${js}</script></body></html>`;
}
