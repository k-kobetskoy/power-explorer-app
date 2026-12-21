// `node scripts/e2e/heavy.mjs <command>`: runs a heavy check (build, lint, unit tests) in a heavy slot of
// the machine-wide queue, so it does not overlap with an e2e run. The exit code is the one of the command.
// Without the queue (CI, or a child of a queue entry) the command runs at once.
import { HELD_ENV, REPO_ROOT, enterQueueOrExit, formatDuration, runCommand } from './e2e-common.mjs';
import { describeHolder } from './e2e-lock.mjs';
import { queueIsSkipped } from './e2e-queue.mjs';

const quote = arg => (/\s/.test(arg) ? JSON.stringify(arg) : arg);
const command = process.argv.slice(2).map(quote).join(' ');
if (command === '') {
  console.error('[queue] Usage: node scripts/e2e/heavy.mjs <command>');
  process.exit(2);
}

if (queueIsSkipped()) process.exit(await runCommand(command));

const slot = await enterQueueOrExit({ kind: 'heavy', holder: describeHolder(command, REPO_ROOT) });
const startedAt = Date.now();
const code = await runCommand(command, { ...process.env, ...HELD_ENV });
await slot.release();
console.log(`[queue] "${command}" waited ${formatDuration(slot.waitedMs)} in the queue, ran ${formatDuration(Date.now() - startedAt)}.`);
process.exit(code);
