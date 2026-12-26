// Run with `npm run test:e2e-lock`. Every test uses its own queue and lock names, never the real ones.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LOCK_TIMEOUT_EXIT_CODE, LockTimeoutError, acquireLock } from './e2e-lock.mjs';
import { decide, enterQueue, heavySlotCount, listEntries, queueIsSkipped } from './e2e-queue.mjs';
import { TIMEOUT_EXIT_CODE, runInTurn, specFilesIn, testTimeoutMs } from './e2e-common.mjs';

const QUEUE_MODULE = new URL('./e2e-queue.mjs', import.meta.url).href;
const HEAVY_SCRIPT = fileURLToPath(new URL('./heavy.mjs', import.meta.url));
const RUN_SCRIPT = fileURLToPath(new URL('./run.mjs', import.meta.url));
const quiet = () => {};
const isAlive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
let counter = 0;
const uniqueName = label => `power-explorer-test-${label}-${process.pid}-${Date.now()}-${counter++}`;
const sleep = ms => new Promise(done => setTimeout(done, ms));
const holder = command => ({ command, cwd: '/work/a', branch: 'task-a', pid: 1234, startedAt: '2026-01-01T00:00:00.000Z' });

/** A queue with names of its own. `enter` starts waiting at once and records the order of the starts. */
function makeQueue(options = {}) {
  const queue = uniqueName('q');
  const lockName = uniqueName('lock');
  const started = [];
  const enter = (kind, command, extra = {}) => {
    const promise = enterQueue({ kind, holder: holder(command), queue, lockName, pollMs: 15, reportMs: 1e9, log: quiet, heavySlots: 1, ...options, ...extra });
    const entry = { command, promise, lock: undefined, done: false };
    entry.promise = promise.then(lock => {
      entry.lock = lock;
      entry.done = true;
      started.push(command);
      return lock;
    });
    entry.promise.catch(() => {});
    return entry;
  };
  return { queue, lockName, started, enter };
}

/** Lets the waiters poll a few times. */
const settle = () => sleep(250);

/** A separate process that enters the queue and stays in it until it is killed. */
async function enterInChildProcess({ queue, lockName, kind, command }) {
  const code = `
    import { enterQueue } from ${JSON.stringify(QUEUE_MODULE)};
    await enterQueue({ kind: ${JSON.stringify(kind)}, queue: ${JSON.stringify(queue)}, lockName: ${JSON.stringify(lockName)}, pollMs: 15, log: () => {},
      holder: { command: ${JSON.stringify(command)}, cwd: '/work/child', branch: 'b', pid: process.pid, startedAt: 'now' } });
    console.log('entered');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const gone = new Promise(resolve => child.once('exit', resolve));
  return {
    child,
    entered: new Promise((resolve, reject) => {
      child.once('error', reject);
      child.stdout.on('data', data => String(data).includes('entered') && resolve());
    }),
    kill: async () => {
      child.kill('SIGKILL');
      await gone;
    }
  };
}

const waits = (...entries) => entries.every(entry => !entry.done);

describe('decide', () => {
  const e = (id, kind, arrival) => ({ id, kind, arrival, state: 'waiting' });
  const r = (id, kind) => ({ id, kind, arrival: 0, state: 'running' });

  it('lets the first arrival start and holds back the later ones', () => {
    const first = e('a', 'short', 1);
    const second = e('b', 'short', 2);
    assert.equal(decide(first, [first, second], []).go, true);
    const verdict = decide(second, [first, second], []);
    assert.equal(verdict.go, false);
    assert.deepEqual(verdict.ahead.map(entry => entry.id), ['a']);
  });

  it('breaks a tie of the arrival time the same way for everyone', () => {
    const a = e('a', 'short', 5);
    const b = e('b', 'short', 5);
    assert.equal(decide(a, [b, a], []).go, true);
    assert.equal(decide(b, [b, a], []).go, false);
  });

  it('lets a short run pass a full run that is young, not one that waited long', () => {
    const full = e('f', 'full', 1000);
    const short = e('s', 'short', 2000);
    assert.equal(decide(short, [full, short], [], { now: 1000 + 59_999, overtakeMs: 60_000 }).go, true);
    assert.equal(decide(short, [full, short], [], { now: 1000 + 59_999, overtakeMs: 60_000 }).ahead.length, 0);
    assert.equal(decide(short, [full, short], [], { now: 1000 + 60_000, overtakeMs: 60_000 }).go, false);
  });

  it('makes a young full run step aside for a short run that can start, an old one not', () => {
    const full = e('f', 'full', 1000);
    const short = e('s', 'short', 2000);
    const stuck = e('h', 'heavy', 1500);
    const verdict = decide(full, [full, short], [], { now: 1500, overtakeMs: 1000 });
    assert.equal(verdict.go, false);
    assert.deepEqual(verdict.yieldsTo.map(entry => entry.id), ['s']);
    assert.equal(decide(full, [full, short], [], { now: 2000, overtakeMs: 1000 }).go, true);
    // The short run is behind a heavy check that is behind the full run: it could not start, so the full run does not wait for it
    assert.equal(decide(full, [full, stuck, short], [], { now: 1500, overtakeMs: 1000 }).go, true);
  });

  it('never lets a full run pass anything, and never lets a short run pass another short run', () => {
    const shortFirst = e('s1', 'short', 1);
    const full = e('f', 'full', 2);
    const shortLater = e('s2', 'short', 3);
    assert.equal(decide(full, [shortFirst, full], []).go, false);
    assert.equal(decide(shortLater, [shortFirst, full, shortLater], [], { now: 4, overtakeMs: 1000 }).go, false);
  });

  it('keeps an e2e run and a heavy check apart in both directions', () => {
    const heavy = e('h', 'heavy', 1);
    const run = e('e', 'short', 1);
    assert.equal(decide(heavy, [heavy], [r('x', 'short')]).go, false);
    assert.equal(decide(run, [run], [r('x', 'heavy')]).go, false);
  });

  it('lets heavy checks share the machine up to the limit', () => {
    const [a, b, c] = [e('a', 'heavy', 1), e('b', 'heavy', 2), e('c', 'heavy', 3)];
    assert.equal(decide(b, [b], [r('a', 'heavy')], { heavySlots: 2 }).go, true);
    assert.equal(decide(c, [c], [r('a', 'heavy'), r('b', 'heavy')], { heavySlots: 2 }).go, false);
    assert.equal(decide(b, [a, b, c], [], { heavySlots: 1 }).go, false);
    assert.equal(decide(b, [a, b, c], [], { heavySlots: 2 }).go, true);
    assert.equal(decide(c, [a, b, c], [], { heavySlots: 2 }).go, false);
  });

  it('puts a heavy check behind a waiting e2e run, so neither side starves', () => {
    const run = e('e', 'short', 1);
    const heavy = e('h', 'heavy', 2);
    assert.equal(decide(heavy, [run, heavy], []).go, false);
    assert.equal(decide(run, [run, heavy], [r('x', 'heavy')]).go, false);
  });

  it('keeps heavy checks away from a run that holds only the old lock, but not from a login', () => {
    const heavy = e('h', 'heavy', 2);
    const run = e('e', 'short', 1);
    assert.equal(decide(heavy, [heavy], [], { oldLock: { held: true, role: 'run' } }).oldLock, true);
    assert.equal(decide(heavy, [heavy], [], { oldLock: { held: true, role: 'login' } }).go, true);
    assert.equal(decide(heavy, [run, heavy], [], { oldLock: { held: true, role: 'login' } }).go, true);
    assert.equal(decide(run, [run], [], { oldLock: { held: true, role: 'login' } }).go, false);
  });
});

describe('the queue', () => {
  it('serves e2e runs in the order of arrival', async () => {
    const { enter, started } = makeQueue();
    const first = enter('short', 'first');
    await sleep(20);
    const second = enter('short', 'second');
    await sleep(20);
    const third = enter('short', 'third');
    await first.promise;
    await settle();
    assert.deepEqual(started, ['first']);
    await first.lock.release();
    await second.promise;
    await settle();
    assert.deepEqual(started, ['first', 'second']);
    await second.lock.release();
    await third.promise;
    await third.lock.release();
  });

  it('lets a short run pass a waiting full run, but only for the overtake limit', async () => {
    for (const [overtakeMs, shortGoesFirst] of [[60_000, true], [0, false]]) {
      const { enter, started } = makeQueue({ overtakeMs });
      const running = enter('full', 'running');
      await running.promise;
      const full = enter('full', 'full');
      await sleep(20);
      const short = enter('short', 'short');
      await settle();
      await running.lock.release();
      await Promise.race([full.promise, short.promise]);
      await settle();
      assert.deepEqual(started.slice(0, 2), ['running', shortGoesFirst ? 'short' : 'full']);
      const [second, third] = shortGoesFirst ? [short, full] : [full, short];
      await second.lock.release();
      await third.promise;
      await third.lock.release();
    }
  });

  it('does not start an e2e run while a heavy check runs, and the other way round', async () => {
    const { enter } = makeQueue();
    const heavy = enter('heavy', 'build');
    await heavy.promise;
    const run = enter('short', 'run');
    await settle();
    assert.equal(run.done, false);
    await heavy.lock.release();
    await run.promise;
    const nextHeavy = enter('heavy', 'lint');
    await settle();
    assert.equal(nextHeavy.done, false);
    await run.lock.release();
    await nextHeavy.promise;
    await nextHeavy.lock.release();
  });

  it('lets heavy checks run together up to the limit', async () => {
    const { enter } = makeQueue({ heavySlots: 2 });
    const a = enter('heavy', 'a');
    await sleep(5);
    const b = enter('heavy', 'b');
    await sleep(5);
    const c = enter('heavy', 'c');
    await Promise.all([a.promise, b.promise]);
    await settle();
    assert.equal(c.done, false);
    await a.lock.release();
    await c.promise;
    await b.lock.release();
    await c.lock.release();
  });

  it('serves neither side first for ever: an e2e run waits for the heavy checks in front of it and not for those behind', async () => {
    const { enter, started } = makeQueue();
    const first = enter('heavy', 'heavy 1');
    await first.promise;
    const second = enter('heavy', 'heavy 2');
    await sleep(20);
    const run = enter('short', 'run');
    await sleep(20);
    const third = enter('heavy', 'heavy 3');
    await settle();
    await first.lock.release();
    await second.promise;
    await second.lock.release();
    await run.promise;
    await settle();
    assert.deepEqual(started, ['heavy 1', 'heavy 2', 'run']);
    await run.lock.release();
    await third.promise;
    await third.lock.release();
  });

  it('frees the place when the holder process is killed', async () => {
    const { queue, lockName, enter } = makeQueue();
    const holderProcess = await enterInChildProcess({ queue, lockName, kind: 'short', command: 'child run' });
    await holderProcess.entered;
    const heavy = enter('heavy', 'build');
    await settle();
    assert.equal(heavy.done, false);
    await holderProcess.kill();
    const lock = await heavy.promise;
    await lock.release();
    const run = enter('short', 'run after');
    await (await run.promise).release();
  });

  it('is not held up by a waiter whose process was killed', async () => {
    const { queue, lockName, enter } = makeQueue();
    const running = enter('short', 'running');
    await running.promise;
    const dead = await enterInChildProcess({ queue, lockName, kind: 'short', command: 'doomed' });
    while ((await listEntries(queue)).waiting.length === 0) await sleep(20);
    const next = enter('short', 'next');
    await settle();
    await dead.kill();
    await running.lock.release();
    await (await next.promise).release();
  });

  it('gives up with exit code 75 and names who is in the way', async () => {
    const { queue, lockName, enter } = makeQueue();
    const holderProcess = await enterInChildProcess({ queue, lockName, kind: 'short', command: 'child run' });
    await holderProcess.entered;
    await assert.rejects(enter('heavy', 'build', { timeoutMs: 150 }).promise, error => {
      assert.ok(error instanceof LockTimeoutError);
      assert.equal(error.exitCode, LOCK_TIMEOUT_EXIT_CODE);
      assert.match(error.message, /Running now: child run in \/work\/child/);
      assert.match(error.message, /E2E_LOCK_TIMEOUT_MINUTES/);
      return true;
    });
    await holderProcess.kill();
  });

  it('prints who is in the way while it waits', async () => {
    const { enter } = makeQueue();
    const messages = [];
    const running = enter('short', 'running');
    await running.promise;
    const waiting = enter('heavy', 'build', { reportMs: 0, log: message => messages.push(message) });
    await settle();
    // A busy machine can delay the first message
    for (let i = 0; i < 500 && messages.length === 0; i++) await sleep(20);
    assert.match(messages[0], /Running now: running in \/work\/a \(branch task-a/);
    await running.lock.release();
    await (await waiting.promise).release();
  });

  it('does not leave a waiting entry behind after a timeout', async () => {
    const { enter } = makeQueue();
    const running = enter('short', 'running');
    await running.promise;
    await assert.rejects(enter('short', 'late', { timeoutMs: 100 }).promise, LockTimeoutError);
    await running.lock.release();
    const next = enter('short', 'next', { timeoutMs: 1000 });
    await (await next.promise).release();
  });
});

describe('a short run with a build', () => {
  /** The chain of `npm run e2e`: one place in the queue, the build, then the tests. */
  const chain = (queue, events, name) =>
    runInTurn({
      kind: 'short',
      holder: holder(name),
      queueOptions: { queue: queue.queue, lockName: queue.lockName, pollMs: 15, reportMs: 1e9, log: quiet, heavySlots: 1, ...queue.options },
      work: async () => {
        events.push(`${name}: build`);
        await sleep(40);
        events.push(`${name}: tests`);
        await sleep(40);
        events.push(`${name}: done`);
      }
    });

  const scenario = async overtakeMs => {
    const queue = { ...makeQueue({ overtakeMs }), options: { overtakeMs } };
    const events = [];
    const running = queue.enter('short', 'running');
    await running.promise;
    const full = queue.enter('full', 'full').promise.then(lock => (events.push('full: starts'), lock));
    await sleep(20);
    const mine = chain(queue, events, 'mine');
    await settle();
    assert.deepEqual(events, [], 'nobody starts while the first run holds the place');
    await running.lock.release();
    return { events, full, mine };
  };

  it('passes a waiting full run with its build and its tests together', async () => {
    const { events, full, mine } = await scenario(60_000);
    await mine;
    await (await full).release();
    assert.deepEqual(events, ['mine: build', 'mine: tests', 'mine: done', 'full: starts']);
  });

  it('does not pass a full run that has waited longer than the limit, not even with a build', async () => {
    const { events, full, mine } = await scenario(0);
    await (await full).release();
    await mine;
    assert.deepEqual(events, ['full: starts', 'mine: build', 'mine: tests', 'mine: done']);
  });

  it('is not passed by the full run between the build and the tests', async () => {
    const { events, full, mine } = await scenario(60_000);
    await sleep(60);
    assert.ok(!events.includes('full: starts'), 'the full run started while the short run was between its steps');
    await mine;
    await (await full).release();
  });

  it('does not let a lint or a unit test run pass a waiting full run', async () => {
    const queue = makeQueue({ overtakeMs: 60_000 });
    const running = queue.enter('short', 'running');
    await running.promise;
    const full = queue.enter('full', 'full');
    await sleep(20);
    const lint = queue.enter('heavy', 'lint');
    await settle();
    await running.lock.release();
    await full.promise;
    await settle();
    assert.equal(lint.done, false);
    await full.lock.release();
    await (await lint.promise).release();
    assert.deepEqual(queue.started, ['running', 'full', 'lint']);
  });
});

describe('the old lock', () => {
  it('is held by an e2e run, so a branch with the old lock waits for it', async () => {
    const { enter, lockName } = makeQueue();
    const run = enter('short', 'run');
    await run.promise;
    await assert.rejects(acquireLock({ name: lockName, holder: holder('old branch'), timeoutMs: 0, log: quiet }), LockTimeoutError);
    await run.lock.release();
    await (await acquireLock({ name: lockName, holder: holder('old branch'), timeoutMs: 0, log: quiet })).release();
  });

  it('keeps an e2e run and a heavy check waiting while a run from an old branch holds it', async () => {
    const { enter, lockName } = makeQueue();
    const old = await acquireLock({ name: lockName, holder: holder('old branch run'), log: quiet });
    const run = enter('short', 'run');
    await sleep(20);
    const heavy = enter('heavy', 'build');
    await settle();
    assert.equal(run.done || heavy.done, false);
    await old.release();
    await run.promise;
    await settle();
    assert.equal(heavy.done, false, 'the heavy check arrived later, so it waits for the e2e run');
    await run.lock.release();
    await (await heavy.promise).release();
  });

  it('keeps an e2e run waiting for a login but does not hold a heavy check back', async () => {
    const { enter, lockName } = makeQueue();
    const login = await acquireLock({ name: lockName, holder: { ...holder('npm run e2e:login'), role: 'login' }, log: quiet });
    const run = enter('short', 'run');
    await sleep(20);
    const heavy = enter('heavy', 'build');
    const lock = await heavy.promise;
    await settle();
    assert.equal(run.done, false);
    await lock.release();
    await login.release();
    await (await run.promise).release();
  });

  it('treats a login of an old branch (no role, known by its command) like a login', async () => {
    const { enter, lockName } = makeQueue();
    const login = await acquireLock({ name: lockName, holder: holder('npm run e2e:login'), log: quiet });
    await (await enter('heavy', 'build').promise).release();
    await login.release();
  });
});

describe('heavy.mjs', () => {
  const baseEnv = () => {
    const env = { ...process.env };
    delete env.CI;
    delete env.E2E_QUEUE_HELD;
    return env;
  };
  const runHeavy = (args, env) =>
    new Promise(resolve => {
      const child = spawn(process.execPath, [HEAVY_SCRIPT, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      child.stdout.on('data', data => (output += data));
      child.stderr.on('data', data => (output += data));
      child.on('exit', code => resolve({ code, output }));
    });

  it('passes the exit code of the command through and reports the wait', async () => {
    const env = { ...baseEnv(), E2E_QUEUE_NAME: uniqueName('q'), E2E_LOCK_NAME: uniqueName('lock') };
    const result = await runHeavy(['node', '-e', '"process.exit(3)"'], env);
    assert.equal(result.code, 3);
    assert.match(result.output, /waited 0 s in the queue/);
  });

  it('waits for an e2e run, then runs the command', async () => {
    const queue = uniqueName('q');
    const lockName = uniqueName('lock');
    const run = await enterQueue({ kind: 'short', holder: holder('run'), queue, lockName, log: quiet });
    const pending = runHeavy(['node', '-e', '"console.log(42)"'], { ...baseEnv(), E2E_QUEUE_NAME: queue, E2E_LOCK_NAME: lockName });
    let finished = false;
    pending.then(() => (finished = true));
    await sleep(1500);
    assert.equal(finished, false);
    await run.release();
    const result = await pending;
    assert.equal(result.code, 0);
    assert.match(result.output, /42/);
  });

  it('gives up with exit code 75 when the wait is over, and names the holder', async () => {
    const queue = uniqueName('q');
    const lockName = uniqueName('lock');
    const run = await enterQueue({ kind: 'short', holder: holder('some run'), queue, lockName, log: quiet });
    const result = await runHeavy(['node', '-e', '"console.log(42)"'], { ...baseEnv(), E2E_QUEUE_NAME: queue, E2E_LOCK_NAME: lockName, E2E_LOCK_TIMEOUT_MINUTES: '0' });
    assert.equal(result.code, LOCK_TIMEOUT_EXIT_CODE);
    assert.match(result.output, /some run in \/work\/a/);
    assert.doesNotMatch(result.output, /42/);
    await run.release();
  });

  it('does not wait when CI is set', async () => {
    const queue = uniqueName('q');
    const lockName = uniqueName('lock');
    const run = await enterQueue({ kind: 'short', holder: holder('run'), queue, lockName, log: quiet });
    const result = await runHeavy(['node', '-e', '"console.log(42)"'], { ...baseEnv(), CI: '1', E2E_QUEUE_NAME: queue, E2E_LOCK_NAME: lockName });
    assert.equal(result.code, 0);
    assert.match(result.output, /42/);
    await run.release();
  });

  it('does not wait inside a queue entry, so a command started by a holder cannot block on its parent', async () => {
    const queue = uniqueName('q');
    const lockName = uniqueName('lock');
    const run = await enterQueue({ kind: 'short', holder: holder('run'), queue, lockName, log: quiet });
    const result = await runHeavy(['node', '-e', '"console.log(42)"'], { ...baseEnv(), E2E_QUEUE_HELD: '1', E2E_QUEUE_NAME: queue, E2E_LOCK_NAME: lockName });
    assert.equal(result.code, 0);
    await run.release();
  });

  /** A folder with an `ng` that starts a child of its own, writes both process ids and never ends. */
  const makeHungNg = () => {
    const folder = mkdtempSync(join(tmpdir(), 'power-explorer-hung-ng-'));
    const pidFile = join(folder, 'pids.json');
    writeFileSync(
      join(folder, 'ng.js'),
      `const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, child.pid]));
      setInterval(() => {}, 1000);`
    );
    writeFileSync(join(folder, 'ng.cmd'), `@"${process.execPath}" "%~dp0ng.js" %*\r\n`);
    writeFileSync(join(folder, 'ng'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/ng.js" "$@"\n`, { mode: 0o755 });
    return { folder, isRunning: () => existsSync(pidFile), pids: () => JSON.parse(readFileSync(pidFile, 'utf8')) };
  };

  it('stops a hung `ng test` with everything it started, and gives the place to the next one', async () => {
    const { folder, isRunning, pids } = makeHungNg();
    const queue = uniqueName('q');
    const lockName = uniqueName('lock');
    const env = { ...baseEnv(), E2E_QUEUE_NAME: queue, E2E_LOCK_NAME: lockName, E2E_TEST_TIMEOUT_MINUTES: '0.1' };
    const pathName = Object.keys(env).find(name => name.toUpperCase() === 'PATH');
    env[pathName] = folder + delimiter + env[pathName];
    const pending = runHeavy(['ng', 'test', '--no-watch'], env);
    let finished = false;
    pending.then(() => (finished = true));
    // `next` must arrive after heavy.mjs holds the place, or both wait for each other
    while (!isRunning() && !finished) await sleep(50);
    const next = enterQueue({ kind: 'short', holder: holder('next run'), queue, lockName, pollMs: 100, log: quiet });
    const result = await pending;
    assert.equal(result.code, TIMEOUT_EXIT_CODE);
    assert.notEqual(result.code, LOCK_TIMEOUT_EXIT_CODE);
    assert.match(result.output, /ran for more than 6 s and was stopped/);
    assert.match(result.output, /not a failed test/);
    await (await next).release();
    await sleep(500);
    assert.deepEqual(pids().filter(isAlive), []);
    rmSync(folder, { recursive: true, force: true });
  });

  it('puts no time limit on a command that is not `ng test`', async () => {
    const env = { ...baseEnv(), E2E_QUEUE_NAME: uniqueName('q'), E2E_LOCK_NAME: uniqueName('lock'), E2E_TEST_TIMEOUT_MINUTES: '0.001' };
    const result = await runHeavy(['node', '-e', '"setTimeout(process.exit,1000,3)"'], env);
    assert.equal(result.code, 3);
  });
});

describe('helpers', () => {
  it('skips the queue in CI and inside a queue entry only', () => {
    assert.equal(queueIsSkipped({}), false);
    assert.equal(queueIsSkipped({ CI: '' }), false);
    assert.equal(queueIsSkipped({ CI: '0' }), false);
    assert.equal(queueIsSkipped({ CI: 'false' }), false);
    assert.equal(queueIsSkipped({ CI: '1' }), true);
    assert.equal(queueIsSkipped({ CI: 'true' }), true);
    assert.equal(queueIsSkipped({ E2E_QUEUE_HELD: '1' }), true);
  });

  it('takes the unit test time limit from E2E_TEST_TIMEOUT_MINUTES', () => {
    assert.equal(testTimeoutMs({}), 20 * 60_000);
    assert.equal(testTimeoutMs({ E2E_TEST_TIMEOUT_MINUTES: '45' }), 45 * 60_000);
    assert.equal(testTimeoutMs({ E2E_TEST_TIMEOUT_MINUTES: '0' }), 20 * 60_000);
    assert.equal(testTimeoutMs({ E2E_TEST_TIMEOUT_MINUTES: 'long' }), 20 * 60_000);
    assert.equal(testTimeoutMs({ E2E_TEST_TIMEOUT_MINUTES: 'Infinity' }), 2_147_483_647);
    assert.equal(testTimeoutMs({ E2E_TEST_TIMEOUT_MINUTES: '35792' }), 2_147_483_647);
  });

  it('takes the number of heavy slots from E2E_HEAVY_SLOTS', () => {
    assert.equal(heavySlotCount({}), 2);
    assert.equal(heavySlotCount({ E2E_HEAVY_SLOTS: '2' }), 2);
    assert.equal(heavySlotCount({ E2E_HEAVY_SLOTS: '0' }), 2);
    assert.equal(heavySlotCount({ E2E_HEAVY_SLOTS: 'many' }), 2);
  });
});

describe('npm run e2e arguments', () => {
  it('finds the spec files', () => {
    assert.deepEqual(specFilesIn(['tests/a.spec.ts', 'tests/b.spec.ts']), ['tests/a.spec.ts', 'tests/b.spec.ts']);
    assert.deepEqual(specFilesIn(['tests/a.spec.ts:12', '--headed', 'tests/b.spec.ts']), ['tests/a.spec.ts:12', 'tests/b.spec.ts']);
    assert.deepEqual(specFilesIn(['--', 'tests/a.spec.ts', '--workers=1']), ['tests/a.spec.ts']);
  });

  it('does not take a flag, a folder or the value of a flag for a spec file', () => {
    assert.deepEqual(specFilesIn([]), []);
    assert.deepEqual(specFilesIn(['--grep', 'tests']), []);
    assert.deepEqual(specFilesIn(['--grep', 'a.spec.ts']), []);
    assert.deepEqual(specFilesIn(['--project=chromium', 'tests/']), []);
    assert.deepEqual(specFilesIn(['tests/', '--list']), []);
    assert.deepEqual(specFilesIn(['tests']), []);
  });

  it('refuses a run without spec files with a code other than 75, before any build or queue', async () => {
    for (const args of [[], ['--grep', 'x'], ['tests/']]) {
      const result = await new Promise(resolve => {
        const child = spawn(process.execPath, [RUN_SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stderr.on('data', data => (output += data));
        child.on('exit', code => resolve({ code, output }));
      });
      assert.equal(result.code, 2);
      assert.notEqual(result.code, LOCK_TIMEOUT_EXIT_CODE);
      assert.match(result.output, /npm run e2e:full/);
    }
  });
});
