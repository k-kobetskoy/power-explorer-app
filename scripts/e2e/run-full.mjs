// `npm run e2e:full`: the whole suite. It queues behind short runs and is passed by them for a limited time.
import { runSuite } from './e2e-common.mjs';

await runSuite({ kind: 'full', command: 'npm run e2e:full', args: process.argv.slice(2) });
