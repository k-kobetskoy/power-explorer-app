// Shared by the e2e npm scripts. Plain Node, no dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCK_NAME, LockTimeoutError, acquireLock, describeHolder } from './e2e-lock.mjs';
import { enterQueue } from './e2e-queue.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const E2E_HOME = join(homedir(), '.power-explorer-e2e');
export const CONFIG_PATH = join(E2E_HOME, 'config.json');
export const E2E_ENV_FLAG = 'POWER_EXPLORER_E2E';

const MAIN_ENTRY = join('dist-electron', 'electron', 'main.js');

// What a build reads. Output folders and node_modules are not in the list
const BUILD_INPUTS = ['src', 'electron', 'shared', 'package.json', 'angular.json', 'tsconfig.json', 'tsconfig.app.json'];

const RENDERER_OUTPUT = join('dist', 'power-explorer');
const RENDERER_BUILD = 'npm run build';
// `ng build` empties the output folder first, so a build made past these scripts takes the mark away.
// The installer packs the folder: the mark must hold nothing but the name of the configuration.
const CONFIGURATION_MARK = 'build-configuration.txt';
const PRODUCTION = 'production';

export function fail(message) {
  console.error(`[e2e] ${message}`);
  process.exit(1);
}

/** Stops early, before a long build, when there is no config. The app validates its content. */
export function requireConfigFile() {
  if (!existsSync(CONFIG_PATH)) {
    fail(`The e2e config ${CONFIG_PATH} does not exist. Create it as described in e2e/README.md.`);
  }
}

function newestModification(path) {
  if (!existsSync(path)) return 0;
  const stats = statSync(path);
  if (!stats.isDirectory()) return stats.mtimeMs;
  return readdirSync(path).reduce((newest, name) => Math.max(newest, newestModification(join(path, name))), stats.mtimeMs);
}

function isStale(root, output, inputs) {
  if (!existsSync(join(root, output))) return true;
  const built = statSync(join(root, output)).mtimeMs;
  return inputs.some(input => newestModification(join(root, input)) > built);
}

/** The window of the tests runs the production build only, so any other build counts as out of date. */
export function rendererBuildIsDue(root = REPO_ROOT) {
  const inputs = BUILD_INPUTS.filter(input => input !== 'electron');
  if (isStale(root, join(RENDERER_OUTPUT, 'index.html'), inputs)) return true;
  const mark = join(root, RENDERER_OUTPUT, CONFIGURATION_MARK);
  return !existsSync(mark) || readFileSync(mark, 'utf8').trim() !== PRODUCTION;
}

export function markProductionBuild(root = REPO_ROOT) {
  writeFileSync(join(root, RENDERER_OUTPUT, CONFIGURATION_MARK), `${PRODUCTION}\n`);
}

/** "42 s", "3 min 05 s". */
export function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
}

/** What a child of a queue entry gets in its environment: it must not queue again behind its own parent. */
export const HELD_ENV = { E2E_QUEUE_HELD: '1' };

export const TIMEOUT_EXIT_CODE = 124;
const DEFAULT_TEST_TIMEOUT_MINUTES = 20;
// setTimeout fires after 1 ms when the delay is larger than this
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** E2E_TEST_TIMEOUT_MINUTES, or 20 minutes. */
export function testTimeoutMs(env = process.env) {
  const minutes = Number(env.E2E_TEST_TIMEOUT_MINUTES);
  return Math.min((minutes > 0 ? minutes : DEFAULT_TEST_TIMEOUT_MINUTES) * 60_000, MAX_TIMER_DELAY_MS);
}

function killTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']);
    return;
  }
  // Playwright gives the browser a process group of its own, so follow the parent ids
  const rows = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
    .stdout.trim()
    .split('\n')
    .map(line => line.trim().split(/\s+/).map(Number));
  const tree = [pid];
  for (let i = 0; i < tree.length; i++) tree.push(...rows.filter(([, parent]) => parent === tree[i]).map(([id]) => id));
  for (const id of tree) {
    try {
      process.kill(id, 'SIGKILL');
    } catch {}
  }
}

/**
 * Runs a shell command and resolves with its exit code. It does not block the event loop, so the queue
 * entry of this process keeps answering the processes that wait behind it. A command that runs longer
 * than `timeoutMs` is stopped with everything it started and resolves with TIMEOUT_EXIT_CODE.
 */
export function runCommand(command, env = process.env, { timeoutMs, onTimeout } = {}) {
  return new Promise(resolve => {
    const child = spawn(command, { cwd: REPO_ROOT, stdio: 'inherit', shell: true, env });
    // Ctrl+C reaches the child from the console too. Wait for it, so the queue entry is held until then.
    const ignore = () => {};
    const stop = () => {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else child.kill('SIGTERM');
    };
    process.on('SIGINT', ignore);
    process.on('SIGTERM', stop);
    let timedOut = false;
    const timer =
      timeoutMs &&
      setTimeout(() => {
        timedOut = true;
        onTimeout?.();
        killTree(child.pid);
      }, timeoutMs);
    const finish = code => {
      clearTimeout(timer);
      process.off('SIGINT', ignore);
      process.off('SIGTERM', stop);
      resolve(timedOut ? TIMEOUT_EXIT_CODE : code);
    };
    child.on('error', error => {
      console.error(`[e2e] Could not start "${command}": ${error.message}`);
      finish(1);
    });
    child.on('exit', (code, signal) => finish(code ?? (signal ? 1 : 0)));
  });
}

/** Enters the queue. A wait that is too long exits with its own code. */
export async function enterQueueOrExit(options) {
  try {
    return await enterQueue(options);
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    console.error(`[queue] ${error.message}`);
    process.exit(error.exitCode);
  }
}

/** The build steps that are due: the output is missing, older than the sources or not the production one. */
function dueBuildSteps() {
  const steps = [];
  if (rendererBuildIsDue()) steps.push(RENDERER_BUILD);
  if (isStale(REPO_ROOT, MAIN_ENTRY, ['electron', 'shared', 'package.json'])) steps.push('npm run build:electron');
  return steps;
}

/** Runs the build steps one after the other and resolves with the failing command, or undefined. */
async function runBuildSteps(steps) {
  for (const step of steps) {
    console.log(`[e2e] ${step}`);
    if ((await runCommand(step, { ...process.env, ...HELD_ENV })) !== 0) return step;
    if (step === RENDERER_BUILD) markProductionBuild();
  }
  return undefined;
}

/**
 * Builds what is out of date in a heavy slot of the queue. Only `npm run e2e:login` uses it: an e2e run
 * builds inside its own place in the queue (see runSuite). Resolves with the time it waited and built.
 */
export async function ensureBuild(command) {
  const steps = dueBuildSteps();
  if (steps.length === 0) return { waitedMs: 0, builtMs: 0 };

  const slot = await enterQueueOrExit({ kind: 'heavy', holder: describeHolder(`${command} (build)`, REPO_ROOT) });
  const builtAt = Date.now();
  const failed = await runBuildSteps(steps).finally(() => slot.release());
  if (failed) fail(`"${failed}" failed.`);
  return { waitedMs: slot.waitedMs, builtMs: Date.now() - builtAt };
}

/**
 * Takes a place in the queue and holds it while `work(place)` runs, then gives it back. The whole chain of
 * an e2e run, the build and the tests, is under one place: the run keeps its turn between the two steps.
 * `queueOptions` replace the defaults of enterQueue (tests use them).
 */
export async function runInTurn({ kind, holder, work, queueOptions = {} }) {
  const place = await enterQueueOrExit({ kind, holder, ...queueOptions });
  try {
    return await work(place);
  } finally {
    await place.release();
  }
}

/**
 * Waits for the old machine-wide lock and holds it until the process ends. Only the login uses it alone:
 * it needs the profile, not the whole queue, and heavy checks do not wait for it.
 */
export async function holdLoginLock(command) {
  try {
    await acquireLock({ name: LOCK_NAME, holder: describeHolder(command, REPO_ROOT, { role: 'login' }) });
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    console.error(`[e2e] ${error.message}`);
    process.exit(error.exitCode);
  }
}

// Playwright flags that take no value. After any other flag without "=", the next argument is its value
const BOOLEAN_FLAGS = new Set([
  '--list', '--headed', '--debug', '--ui', '--last-failed', '--fully-parallel', '--forbid-only', '--pass-with-no-tests',
  '--update-snapshots', '-u', '--only-changed', '--no-deps', '--quiet', '-x', '--help', '-h'
]);
const SPEC_FILE = /\.spec\.[cm]?[jt]s(:\d+(:\d+)?)?$/;

/** The arguments that name a spec file. A value of a flag (`--grep foo.spec.ts`) is not one. */
export function specFilesIn(args) {
  const files = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') continue;
    if (arg.startsWith('-')) {
      if (!arg.includes('=') && !BOOLEAN_FLAGS.has(arg)) i++;
      continue;
    }
    if (SPEC_FILE.test(arg)) files.push(arg);
  }
  return files;
}

function summarize(parts) {
  console.log('[e2e] Time spent:');
  for (const [label, text] of parts) console.log(`[e2e]   ${label.padEnd(24)} ${text}`);
}

/** Runs Playwright and resolves with its exit code. */
function runPlaywright(args) {
  return new Promise(resolve => {
    const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');
    const playwrightArgs = [playwrightCli, 'test', '-c', join('e2e', 'playwright.config.ts'), ...args];
    const child = spawn(process.execPath, playwrightArgs, { cwd: REPO_ROOT, stdio: 'inherit', env: { ...process.env, ...HELD_ENV } });
    // Ctrl+C reaches Playwright from the console too. Wait for it to stop, so the queue place is held until then.
    process.on('SIGINT', () => {});
    process.on('SIGTERM', () => child.kill('SIGTERM'));
    child.on('error', error => fail(`Could not start Playwright: ${error.message}`));
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

/**
 * The run behind `npm run e2e` and `npm run e2e:full`: checks the config, waits in the queue, then builds what
 * is out of date and runs Playwright with `args`, all under one place in the queue. The build is a step of
 * the run, not a separate heavy check, so a short run with a build passes a waiting full run as well as
 * one without. Its exit code is the result. Prints where the time went.
 */
export async function runSuite({ kind, command, args }) {
  const startedAt = Date.now();
  requireConfigFile();
  const times = { queued: 0, built: 0, tested: 0 };
  const code = await runInTurn({
    kind,
    holder: describeHolder(command, REPO_ROOT),
    work: async place => {
      times.queued = place.waitedMs;
      const buildAt = Date.now();
      const failed = await runBuildSteps(dueBuildSteps());
      times.built = Date.now() - buildAt;
      if (failed) {
        console.error(`[e2e] "${failed}" failed.`);
        return 1;
      }
      const testsAt = Date.now();
      const result = await runPlaywright(args);
      times.tested = Date.now() - testsAt;
      return result;
    }
  });
  summarize([
    ['waiting in the queue', formatDuration(times.queued)],
    ['build', formatDuration(times.built)],
    ['tests', formatDuration(times.tested)],
    ['total', formatDuration(Date.now() - startedAt)]
  ]);
  process.exit(code);
}
