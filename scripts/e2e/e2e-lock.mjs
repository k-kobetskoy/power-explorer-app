// A lock shared by every e2e run on the machine. The app allows one instance per test profile,
// so two runs from different working folders must not overlap.
//
// The lock is a listening local socket: a named pipe on Windows, a unix socket elsewhere. The OS
// frees it when the holder exits, however it exits, so a crashed run leaves nothing behind.
import { spawnSync } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const LOCK_TIMEOUT_EXIT_CODE = 75;
export const LOCK_NAME = 'power-explorer-e2e';

const DEFAULT_TIMEOUT_MINUTES = 60;
const POLL_MS = 1000;
const REPORT_MS = 30_000;

export class LockTimeoutError extends Error {
  exitCode = LOCK_TIMEOUT_EXIT_CODE;
}

export function endpoint(name) {
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

const sleep = ms => new Promise(done => setTimeout(done, ms));

/** The wait limit in ms: E2E_LOCK_TIMEOUT_MINUTES, or 60 minutes. */
export function lockTimeoutMs(env = process.env) {
  const raw = env.E2E_LOCK_TIMEOUT_MINUTES;
  const minutes = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return (Number.isFinite(minutes) && minutes >= 0 ? minutes : DEFAULT_TIMEOUT_MINUTES) * 60_000;
}

/** Who is running: the working folder, the branch, the process and the start time. `extra` adds fields such as `kind`. */
export function describeHolder(command, cwd, extra = {}) {
  const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8' });
  return {
    command,
    cwd,
    branch: branch.status === 0 ? branch.stdout.trim() : 'unknown',
    pid: process.pid,
    startedAt: new Date().toISOString(),
    ...extra
  };
}

export function formatHolder(holder) {
  if (!holder) return 'another run (no details available)';
  return `${holder.command} in ${holder.cwd} (branch ${holder.branch}, PID ${holder.pid}, started ${holder.startedAt})`;
}

/** Tries to become the holder. Resolves with the server, or with 'busy' when someone else holds it. */
export function tryListen(path, holder) {
  return new Promise((resolve, reject) => {
    const server = createServer(socket => {
      // A waiter that disconnects at once makes the write fail with EPIPE. That must not stop the holder.
      socket.on('error', () => {});
      socket.end(JSON.stringify(holder));
    });
    server.once('error', error => (error.code === 'EADDRINUSE' ? resolve('busy') : reject(error)));
    server.listen(path, () => {
      server.removeAllListeners('error');
      // The lock must not keep the process alive on its own
      server.unref();
      resolve(server);
    });
  });
}

/**
 * Asks the holder who it is. Resolves with `unreachable` when nobody listens (a stale unix socket)
 * and with an empty answer when the holder does not reply within `timeoutMs`.
 */
export function askHolder(path, timeoutMs = 2000) {
  return new Promise(resolve => {
    let data = '';
    const socket = createConnection(path);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve({});
    }, timeoutMs);
    socket.setEncoding('utf8');
    socket.on('data', chunk => (data += chunk));
    socket.on('error', error => {
      clearTimeout(timer);
      resolve({ unreachable: error.code === 'ECONNREFUSED' || error.code === 'ENOENT' });
    });
    socket.on('end', () => {
      clearTimeout(timer);
      try {
        resolve({ holder: JSON.parse(data) });
      } catch {
        resolve({});
      }
    });
  });
}

/**
 * Waits until no other run holds the lock, then holds it until `release()` or until the process ends.
 * Throws LockTimeoutError when the wait is longer than `timeoutMs`.
 */
export async function acquireLock({
  name = LOCK_NAME,
  holder,
  timeoutMs = lockTimeoutMs(),
  pollMs = POLL_MS,
  reportMs = REPORT_MS,
  log = message => console.log(`[e2e] ${message}`)
}) {
  const path = endpoint(name);
  const startedWaiting = Date.now();
  let lastReport = -Infinity;

  for (;;) {
    const result = await tryListen(path, holder);
    if (result !== 'busy') {
      return { release: () => new Promise(done => result.close(() => done())) };
    }

    const { holder: current, unreachable } = await askHolder(path);
    if (unreachable && process.platform !== 'win32' && existsSync(path)) {
      // A unix socket file stays after a killed process; nobody listens on it
      unlinkSync(path);
      continue;
    }

    const waited = Date.now() - startedWaiting;
    if (waited >= timeoutMs) {
      throw new LockTimeoutError(
        `Gave up after waiting ${Math.round(waited / 1000)} s for the e2e lock held by ${formatHolder(current)}. ` +
          'Raise E2E_LOCK_TIMEOUT_MINUTES to wait longer.'
      );
    }
    if (Date.now() - lastReport >= reportMs) {
      lastReport = Date.now();
      log(`Waiting for the e2e lock, held by ${formatHolder(current)}. Waited ${Math.round(waited / 1000)} s.`);
    }
    await sleep(Math.min(pollMs, Math.max(timeoutMs - waited, 0)));
  }
}
