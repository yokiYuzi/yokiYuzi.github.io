import {readFileSync} from 'node:fs';
import {render} from './markdown.mjs';
process.stdout.write(render(readFileSync(0, 'utf8')));
