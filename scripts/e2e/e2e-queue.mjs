// The machine-wide queue for e2e runs and for heavy checks (builds, lint, unit tests).
//
// An e2e run needs the whole machine: it starts a real app next to a browser. A heavy check slows it
// down and makes it flaky, so the two never run together. Heavy checks share the machine with each
// other, up to a limit.
//
// There is no broker and no state file. Every entry is a listening local socket (a named pipe on
// Windows, a unix socket elsewhere) whose name tells the kind and the arrival time. The OS removes it
// when the process ends, however it ends, so a killed run leaves nothing behind.
//   <queue>-w-<arrival>-<kind>-<id>   waiting
//   <queue>-r-<kind>-<id>             running
//   <queue>-admit                     held for a few milliseconds while an entry moves from waiting to running
// The admit socket makes "check the state, then start" one step, so the limits hold exactly.
//
// An e2e run also holds the old lock (LOCK_NAME) while it runs. Branches that still have the old
// e2e-lock.mjs use only that lock, so they stay excluded. Those old runs cannot see the queue: a heavy
// check that starts at the very moment an old run starts can still overlap with it.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  LOCK_NAME,
  LockTimeoutError,
  acquireLock,
  askHolder,
  endpoint,
  formatHolder,
  lockTimeoutMs,
  tryListen
} from './e2e-lock.mjs';

export const QUEUE_NAME = 'power-explorer-queue';

/** How many heavy checks may run at the same time. */
export const DEFAULT_HEAVY_SLOTS = 2;

/** A full e2e run is passed by short runs only until it has waited this long. */
export const DEFAULT_OVERTAKE_MS = 10 * 60_000;

/** short: spec files were named. full: the whole suite. heavy: a build, lint or unit tests. */
export const KINDS = { short: 's', full: 'f', heavy: 'h' };
const KIND_BY_LETTER = Object.fromEntries(Object.entries(KINDS).map(([kind, letter]) => [letter, kind]));

const POLL_MS = 1000;
const REPORT_MS = 30_000;
const ADMIT_BUDGET_MS = 5000;

const sleep = ms => new Promise(done => setTimeout(done, ms));
const closeServer = server => new Promise(done => server.close(() => done()));
const isE2e = kind => kind !== 'heavy';

/** E2E_HEAVY_SLOTS, or the default. */
export function heavySlotCount(env = process.env) {
  const value = Number(env.E2E_HEAVY_SLOTS);
  return Number.isInteger(value) && value >= 1 ? value : DEFAULT_HEAVY_SLOTS;
}

/** CI and children of a running entry do not queue: CI has its own machine, a child already has its entry. */
export function queueIsSkipped(env = process.env) {
  const ci = env.CI;
  const inCi = ci !== undefined && ci !== '' && ci !== '0' && ci.toLowerCase() !== 'false';
  return inCi || env.E2E_QUEUE_HELD === '1';
}

// ---------- the pure decision ----------

const byArrival = (a, b) => a.arrival - b.arrival || (a.id < b.id ? -1 : 1);

/**
 * Decides whether `me` may start now.
 *  - waiting, running: the entries of the queue ({ id, kind, arrival }); `me` is among the waiting ones.
 *  - oldLock: { held, role, queued } for the old lock. role is 'login' (a person signs in by hand) or 'run';
 *    queued is true when the holder is an e2e run of the queue, which is also among the running entries.
 * Returns { go, running, ahead, yieldsTo, oldLock }: what holds `me` back (all empty and false when go is true).
 *
 * Order of arrival rules. Two exceptions:
 *  - a short e2e run passes a full run that has waited less than `overtakeMs`. The full run, for its part,
 *    steps aside for a short run that could start right away, until it has waited that long;
 *  - heavy checks ignore waiting e2e runs while a login holds the old lock: those runs cannot start anyway.
 */
export function decide(me, waiting, running, { oldLock = { held: false }, heavySlots = DEFAULT_HEAVY_SLOTS, overtakeMs = DEFAULT_OVERTAKE_MS, now = Date.now() } = {}) {
  const ahead = waiting.filter(entry => entry.id !== me.id && byArrival(entry, me) < 0);
  const none = { running: [], ahead: [], yieldsTo: [], oldLock: false };
  const blocked = (blockedBy = {}) => ({ go: false, ...none, ...blockedBy });

  if (me.kind === 'heavy') {
    const loginHolds = oldLock.held && oldLock.role === 'login';
    if (oldLock.held && !loginHolds && !oldLock.queued) return blocked({ oldLock: true });
    const e2eRunning = running.filter(entry => isE2e(entry.kind));
    if (e2eRunning.length > 0) return blocked({ running: e2eRunning });
    const e2eAhead = loginHolds ? [] : ahead.filter(entry => isE2e(entry.kind));
    if (e2eAhead.length > 0) return blocked({ ahead: e2eAhead });
    const heavyRunning = running.filter(entry => entry.kind === 'heavy');
    const heavyAhead = ahead.filter(entry => entry.kind === 'heavy');
    if (heavyRunning.length + heavyAhead.length >= heavySlots) return blocked({ running: heavyRunning, ahead: heavyAhead });
    return { go: true, ...none };
  }

  if (running.length > 0) return blocked({ running });
  if (oldLock.held) return blocked({ oldLock: true });
  const young = entry => entry.kind === 'full' && now - entry.arrival < overtakeMs;
  const blockers = ahead.filter(entry => !(me.kind === 'short' && young(entry)));
  if (blockers.length > 0) return blocked({ ahead: blockers });
  if (young(me)) {
    const couldStart = entry =>
      entry.kind === 'short' && byArrival(entry, me) > 0 && !waiting.some(other => other.id !== entry.id && byArrival(other, entry) < 0 && !young(other));
    const shorts = waiting.filter(couldStart);
    if (shorts.length > 0) return blocked({ yieldsTo: shorts });
  }
  return { go: true, ...none };
}

// ---------- the entries on the machine ----------

function pipeNames() {
  const dir = process.platform === 'win32' ? '\\\\.\\pipe\\' : tmpdir();
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function parseEntry(rest) {
  const waiting = /^w-(\d{13})-([sfh])-([0-9a-f]+)$/.exec(rest);
  if (waiting) return { state: 'waiting', arrival: Number(waiting[1]), kind: KIND_BY_LETTER[waiting[2]], id: waiting[3] };
  const running = /^r-([sfh])-([0-9a-f]+)$/.exec(rest);
  if (running) return { state: 'running', arrival: 0, kind: KIND_BY_LETTER[running[1]], id: running[2] };
  return undefined;
}

/** The live entries of one queue. A running entry hides the waiting one with the same id (a move in progress). */
export async function listEntries(queue) {
  const prefix = `${queue}-`;
  const found = [];
  for (const file of pipeNames()) {
    const name = process.platform === 'win32' ? file : file.endsWith('.sock') ? file.slice(0, -'.sock'.length) : '';
    if (!name.startsWith(prefix)) continue;
    const entry = parseEntry(name.slice(prefix.length));
    if (entry) found.push({ ...entry, name });
  }
  if (process.platform !== 'win32') {
    // A unix socket file stays after a killed process. Nobody listens on it, so it is not an entry
    const answers = await Promise.all(found.map(entry => askHolder(endpoint(entry.name))));
    return sortEntries(
      found.filter((entry, index) => {
        if (!answers[index].unreachable) return true;
        try {
          unlinkSync(endpoint(entry.name));
        } catch {}
        return false;
      })
    );
  }
  return sortEntries(found);
}

function sortEntries(found) {
  const running = found.filter(entry => entry.state === 'running');
  const runningIds = new Set(running.map(entry => entry.id));
  const waiting = found.filter(entry => entry.state === 'waiting' && !runningIds.has(entry.id)).sort(byArrival);
  return { waiting, running };
}

/** The state of the old lock: who holds it, as far as a connection can tell. */
export async function peekOldLock(lockName) {
  const { holder, unreachable } = await askHolder(endpoint(lockName));
  if (unreachable === true) return { held: false };
  // A holder from before the queue has no role. Only the login is known by its command
  const role = holder?.role ?? (holder?.command?.includes('e2e:login') ? 'login' : 'run');
  return { held: true, role, queued: holder?.queued === true, holder };
}

/** Listens, and on a unix system removes a socket file that nobody listens on. */
async function listen(name, payload) {
  const path = endpoint(name);
  let result = await tryListen(path, payload);
  if (result === 'busy' && process.platform !== 'win32') {
    const { unreachable } = await askHolder(path);
    if (unreachable && existsSync(path)) {
      unlinkSync(path);
      result = await tryListen(path, payload);
    }
  }
  return result;
}

async function takeAdmit(queue) {
  const until = Date.now() + ADMIT_BUDGET_MS;
  do {
    const server = await listen(`${queue}-admit`, { admit: true });
    if (server !== 'busy') return server;
    await sleep(15 + Math.random() * 30);
  } while (Date.now() < until);
  return undefined;
}

// ---------- entering the queue ----------

async function describeEntry(entry) {
  const { holder } = await askHolder(endpoint(entry.name));
  return holder ? formatHolder(holder) : `a ${entry.kind} entry (no details available)`;
}

async function describeBlockers(verdict, lockName, queue) {
  const parts = [];
  const list = async (label, entries) => {
    if (entries.length === 0) return;
    const shown = await Promise.all(entries.slice(0, 3).map(describeEntry));
    const more = entries.length > 3 ? `, and ${entries.length - 3} more` : '';
    parts.push(`${label}: ${shown.join('; ')}${more}`);
  };
  await list('Running now', verdict.running);
  await list('Ahead in the queue', verdict.ahead);
  await list('Letting short runs go first', verdict.yieldsTo);
  if (verdict.oldLock) {
    const { holder } = await askHolder(endpoint(lockName));
    parts.push(`Held through the old e2e lock: ${formatHolder(holder)}`);
  }
  return parts.length > 0 ? parts.join('. ') : `Nothing is in the way, the start is being arranged (${queue})`;
}

/**
 * Takes a place in the queue, waits until it is the turn of this entry, and holds the place until
 * `release()` or until the process ends. An e2e entry also holds the old lock. E2E_QUEUE_NAME and
 * E2E_LOCK_NAME replace the names, so that tests do not touch the real queue. Throws LockTimeoutError
 * when the wait is longer than `timeoutMs`. `kind` is 'short', 'full' or 'heavy'.
 */
export async function enterQueue({
  kind,
  holder,
  queue = process.env.E2E_QUEUE_NAME ?? QUEUE_NAME,
  lockName = process.env.E2E_LOCK_NAME ?? LOCK_NAME,
  heavySlots = heavySlotCount(),
  overtakeMs = DEFAULT_OVERTAKE_MS,
  timeoutMs = lockTimeoutMs(),
  pollMs = POLL_MS,
  reportMs = REPORT_MS,
  log = message => console.log(`[queue] ${message}`)
}) {
  if (!(kind in KINDS)) throw new Error(`Unknown queue kind "${kind}"`);
  const id = randomBytes(4).toString('hex');
  const arrival = Date.now();
  const me = { id, kind, arrival };
  const letter = KINDS[kind];
  const entryHolder = { ...holder, kind };
  const waitName = `${queue}-w-${String(arrival).padStart(13, '0')}-${letter}-${id}`;
  const runName = `${queue}-r-${letter}-${id}`;

  const waitingEntry = await listen(waitName, entryHolder);
  if (waitingEntry === 'busy') throw new Error(`The queue entry ${waitName} exists already`);

  const evaluate = async () => {
    const { waiting, running } = await listEntries(queue);
    if (!waiting.some(entry => entry.id === id)) waiting.push({ ...me, state: 'waiting', name: waitName });
    const oldLock = await peekOldLock(lockName);
    return decide(me, waiting.sort(byArrival), running, { oldLock, heavySlots, overtakeMs, now: Date.now() });
  };

  const tryStart = async () => {
    const admit = await takeAdmit(queue);
    if (!admit) return undefined;
    try {
      if (!(await evaluate()).go) return undefined;
      let oldLock;
      if (isE2e(kind)) {
        try {
          oldLock = await acquireLock({ name: lockName, holder: { ...entryHolder, role: 'run', queued: true }, timeoutMs: 0, log: () => {} });
        } catch (error) {
          if (error instanceof LockTimeoutError) return undefined;
          throw error;
        }
      }
      const running = await listen(runName, entryHolder);
      if (running === 'busy') throw new Error(`The queue entry ${runName} exists already`);
      await closeServer(waitingEntry);
      return {
        waitedMs: Date.now() - arrival,
        release: async () => {
          await closeServer(running);
          await oldLock?.release();
        }
      };
    } finally {
      await closeServer(admit);
    }
  };

  let lastReport = -Infinity;
  try {
    for (;;) {
      const verdict = await evaluate();
      if (verdict.go) {
        const started = await tryStart();
        if (started) return started;
      }
      const waited = Date.now() - arrival;
      if (waited >= timeoutMs) {
        throw new LockTimeoutError(
          `Gave up after waiting ${Math.round(waited / 1000)} s in the queue. ${await describeBlockers(verdict, lockName, queue)}. ` +
            'Raise E2E_LOCK_TIMEOUT_MINUTES to wait longer.'
        );
      }
      if (Date.now() - lastReport >= reportMs) {
        lastReport = Date.now();
        log(`Waiting in the queue, ${verdict.ahead.length} ahead. ${await describeBlockers(verdict, lockName, queue)}. Waited ${Math.round(waited / 1000)} s.`);
      }
      await sleep(Math.min(pollMs, Math.max(timeoutMs - waited, 0)));
    }
  } catch (error) {
    await closeServer(waitingEntry);
    throw error;
  }
}
