// `node scripts/e2e/heavy.mjs <command>`: runs a heavy check (build, lint, unit tests) in a heavy slot of
// the machine-wide queue, so it does not overlap with an e2e run. The exit code is the one of the command.
// Without the queue (CI, or a child of a queue entry) the command runs at once.
// `ng test` also has a time limit, the wait in the queue not counted (see e2e/README.md).
import { HELD_ENV, REPO_ROOT, enterQueueOrExit, formatDuration, runCommand, testTimeoutMs } from './e2e-common.mjs';
import { describeHolder } from './e2e-lock.mjs';
import { queueIsSkipped } from './e2e-queue.mjs';

const quote = arg => (/\s/.test(arg) ? JSON.stringify(arg) : arg);
const args = process.argv.slice(2);
const command = args.map(quote).join(' ');
if (command === '') {
  console.error('[queue] Usage: node scripts/e2e/heavy.mjs <command>');
  process.exit(2);
}

function unitTestLimit() {
  const timeoutMs = testTimeoutMs();
  const onTimeout = () =>
    console.error(
      `\n[queue] "${command}" ran for more than ${formatDuration(timeoutMs)} and was stopped. It was probably hung. ` +
        'This is not a failed test: run it again. E2E_TEST_TIMEOUT_MINUTES changes the limit.'
    );
  return { timeoutMs, onTimeout };
}
const limit = args[0] === 'ng' && args[1] === 'test' ? unitTestLimit() : {};

if (queueIsSkipped()) process.exit(await runCommand(command, process.env, limit));

const slot = await enterQueueOrExit({ kind: 'heavy', holder: describeHolder(command, REPO_ROOT) });
const startedAt = Date.now();
const code = await runCommand(command, { ...process.env, ...HELD_ENV }, limit);
await slot.release();
console.log(`[queue] "${command}" waited ${formatDuration(slot.waitedMs)} in the queue, ran ${formatDuration(Date.now() - startedAt)}.`);
process.exit(code);
