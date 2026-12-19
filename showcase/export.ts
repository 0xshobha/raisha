import { copyFileSync, writeFileSync } from 'node:fs';
import { logName } from './replay.ts';
import { standalone } from '../src/portable.ts';
import sample from '../src/sample-review.json' with { type: 'json' };
writeFileSync('showcase/dist/review.html', standalone(sample));
copyFileSync('runs/verified/' + logName, 'showcase/dist/' + logName);
