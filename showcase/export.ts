import { copyFileSync, writeFileSync } from 'node:fs';
import { logName, previousLog } from './replay.ts';
import { standalone } from '../src/portable.ts';
import sample from '../src/sample-review.json' with { type: 'json' };
writeFileSync('showcase/dist/review.html', standalone(sample));
for (const name of [logName, previousLog]) copyFileSync('runs/verified/' + name, 'showcase/dist/' + name);
