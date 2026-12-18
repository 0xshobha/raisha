import { writeFileSync } from 'node:fs';
import { standalone } from '../src/portable.ts';
import sample from '../src/sample-review.json' with { type: 'json' };
writeFileSync('showcase/dist/review.html', standalone(sample));
