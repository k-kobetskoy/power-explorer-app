// Run with `npm run test:e2e-lock`. Every test uses its own lock name, never the one real runs use.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { describe, it } from 'node:test';
import { LOCK_TIMEOUT_EXIT_CODE, LockTimeoutError, acquireLock, endpoint, lockTimeoutMs } from './e2e-lock.mjs';

const LOCK_MODULE = new URL('./e2e-lock.mjs', import.meta.url).href;
const quiet = () => {};
let counter = 0;
const uniqueName = () => `power-explorer-e2e-test-${process.pid}-${Date.now()}-${counter++}`;
const holder = command => ({ command, cwd: '/work/a', branch: 'task-a', pid: 1234, startedAt: '2026-01-01T00:00:00.000Z' });

/** A separate process that takes the lock and keeps it until it is killed. */
async function holdInChildProcess(name) {
  const code = `
    import { acquireLock } from ${JSON.stringify(LOCK_MODULE)};
    await acquireLock({ name: ${JSON.stringify(name)}, holder: { command: 'child', cwd: '/work/child', branch: 'b', pid: process.pid, startedAt: 'now' } });
    console.log('locked');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`The holder exited with ${code} before it locked`)));
    child.stdout.on('data', data => String(data).includes('locked') && resolve());
  });
  child.removeAllListeners('exit');
  return child;
}

const exited = child => new Promise(resolve => child.once('exit', resolve));

describe('e2e lock', () => {
  it('lets the second run wait for the first and names the holder', async () => {
    const name = uniqueName();
    const first = await acquireLock({ name, holder: holder('first'), log: quiet });
    const messages = [];
    let secondHasLock = false;
    const second = acquireLock({ name, holder: holder('second'), pollMs: 20, reportMs: 0, log: message => messages.push(message) }).then(lock => {
      secondHasLock = true;
      return lock;
    });

    await new Promise(done => setTimeout(done, 300));
    // A busy machine can delay the first message
    for (let i = 0; i < 500 && messages.length === 0; i++) await new Promise(done => setTimeout(done, 20));
    assert.equal(secondHasLock, false);
    assert.match(messages[0], /first in \/work\/a \(branch task-a, PID 1234, started 2026-01-01T00:00:00.000Z\)/);

    await first.release();
    const secondLock = await second;
    assert.equal(secondHasLock, true);
    await secondLock.release();
  });

  it('repeats the waiting message only after the report interval', async () => {
    const name = uniqueName();
    const first = await acquireLock({ name, holder: holder('first'), log: quiet });
    const messages = [];
    const startedAt = Date.now();
    const second = acquireLock({ name, holder: holder('second'), pollMs: 20, reportMs: 150, log: message => messages.push(message) });
    // A busy machine can delay a poll, so wait for the messages and not for a fixed time
    while (messages.length < 3 && Date.now() - startedAt < 10_000) await new Promise(done => setTimeout(done, 20));
    const count = messages.length;
    const waited = Date.now() - startedAt;
    assert.ok(count >= 3 && count <= 1 + waited / 150, `got ${count} messages in ${waited} ms`);
    await first.release();
    await (await second).release();
  });

  it('is free again after a normal release', async () => {
    const name = uniqueName();
    await (await acquireLock({ name, holder: holder('one'), log: quiet })).release();
    const again = await acquireLock({ name, holder: holder('two'), timeoutMs: 0, log: quiet });
    await again.release();
  });

  it('is free again after the holder process is killed', async () => {
    const name = uniqueName();
    const child = await holdInChildProcess(name);
    await assert.rejects(acquireLock({ name, holder: holder('waiter'), timeoutMs: 0, log: quiet }), LockTimeoutError);

    const gone = exited(child);
    child.kill('SIGKILL');
    await gone;

    const lock = await acquireLock({ name, holder: holder('after the kill'), timeoutMs: 5000, pollMs: 20, log: quiet });
    await lock.release();
  });
  it('keeps the lock when waiters disconnect right after they connect', async () => {
    const name = uniqueName();
    const child = await holdInChildProcess(name);
    let holderExit;
    child.once('exit', code => (holderExit = code));

    for (let i = 0; i < 300; i++) {
      await new Promise(done => {
        const socket = createConnection(endpoint(name));
        socket.once('connect', () => socket.destroy());
        socket.once('close', done);
        socket.once('error', () => {});
      });
    }

    assert.equal(holderExit, undefined, 'the holder process ended');
    await assert.rejects(acquireLock({ name, holder: holder('waiter'), timeoutMs: 0, log: quiet }), LockTimeoutError);

    const gone = exited(child);
    child.kill('SIGKILL');
    await gone;
  });

  it('gives up with its own error and exit code when the wait is too long', async () => {
    const name = uniqueName();
    const first = await acquireLock({ name, holder: holder('first'), log: quiet });
    await assert.rejects(acquireLock({ name, holder: holder('second'), timeoutMs: 200, pollMs: 20, log: quiet }), error => {
      assert.ok(error instanceof LockTimeoutError);
      assert.equal(error.exitCode, LOCK_TIMEOUT_EXIT_CODE);
      assert.match(error.message, /held by first in \/work\/a/);
      assert.match(error.message, /E2E_LOCK_TIMEOUT_MINUTES/);
      return true;
    });
    await first.release();
  });

  it('uses an exit code that Playwright does not use', () => {
    assert.equal(LOCK_TIMEOUT_EXIT_CODE, 75);
  });
});

describe('wait limit', () => {
  it('is 60 minutes by default', () => {
    assert.equal(lockTimeoutMs({}), 60 * 60_000);
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: '' }), 60 * 60_000);
  });

  it('comes from E2E_LOCK_TIMEOUT_MINUTES', () => {
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: '5' }), 5 * 60_000);
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: '0' }), 0);
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: '0.5' }), 30_000);
  });

  it('falls back to the default for a value that is not a number', () => {
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: 'soon' }), 60 * 60_000);
    assert.equal(lockTimeoutMs({ E2E_LOCK_TIMEOUT_MINUTES: '-3' }), 60 * 60_000);
  });
});
