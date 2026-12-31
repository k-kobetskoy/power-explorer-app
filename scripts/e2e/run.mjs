// `npm run e2e -- <spec files>`: builds what is out of date, waits in the machine-wide queue, then runs
// Playwright on the spec files. Without spec files it refuses: the whole suite is `npm run e2e:full`.
import { runSuite, specFilesIn } from './e2e-common.mjs';

const args = process.argv.slice(2);
if (specFilesIn(args).length === 0) {
  console.error(
    '[e2e] Name the spec files to run, for example: npm run e2e -- tests/connection.spec.ts\n' +
      '[e2e] A flag alone (--grep x) or a folder (tests/) is not enough. The whole suite is: npm run e2e:full'
  );
  process.exit(2);
}
await runSuite({ kind: 'short', command: 'npm run e2e', args });
