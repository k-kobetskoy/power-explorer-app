// Shared by the e2e npm scripts. Plain Node, no dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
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

const RENDERER_ENTRY = join(REPO_ROOT, 'dist', 'power-explorer', 'index.html');
const MAIN_ENTRY = join(REPO_ROOT, 'dist-electron', 'electron', 'main.js');

// What a build reads. Output folders and node_modules are not in the list
const BUILD_INPUTS = ['src', 'electron', 'shared', 'package.json', 'angular.json', 'tsconfig.json', 'tsconfig.app.json'];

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

function isStale(output, inputs) {
  if (!existsSync(output)) return true;
  const built = statSync(output).mtimeMs;
  return inputs.some(input => newestModification(join(REPO_ROOT, input)) > built);
}

/** "42 s", "3 min 05 s". */
export function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
}

/** What a child of a queue entry gets in its environment: it must not queue again behind its own parent. */
export const HELD_ENV = { E2E_QUEUE_HELD: '1' };

/**
 * Runs a shell command and resolves with its exit code. It does not block the event loop, so the queue
 * entry of this process keeps answering the processes that wait behind it.
 */
export function runCommand(command, env = process.env) {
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
    const finish = code => {
      process.off('SIGINT', ignore);
      process.off('SIGTERM', stop);
      resolve(code);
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

/**
 * Builds the renderer and the main process when their output is missing or older than the sources.
 * A build is a heavy check, so it takes a heavy slot of the queue. Resolves with the time it waited and built.
 */
export async function ensureBuild(command) {
  const steps = [];
  if (isStale(RENDERER_ENTRY, BUILD_INPUTS.filter(input => input !== 'electron'))) steps.push('npm run build');
  if (isStale(MAIN_ENTRY, ['electron', 'shared', 'package.json'])) steps.push('npm run build:electron');
  if (steps.length === 0) return { waitedMs: 0, builtMs: 0 };

  const slot = await enterQueueOrExit({ kind: 'heavy', holder: describeHolder(`${command} (build)`, REPO_ROOT) });
  const builtAt = Date.now();
  try {
    for (const step of steps) {
      console.log(`[e2e] ${step}`);
      if ((await runCommand(step, { ...process.env, ...HELD_ENV })) !== 0) {
        await slot.release();
        fail(`"${step}" failed.`);
      }
    }
  } finally {
    await slot.release();
  }
  return { waitedMs: slot.waitedMs, builtMs: Date.now() - builtAt };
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

/**
 * The run behind `npm run e2e` and `npm run e2e:full`: checks the config, builds in a heavy slot, waits in
 * the queue, then runs Playwright with `args`. Its exit code is the result. Prints where the time went.
 */
export async function runSuite({ kind, command, args }) {
  const startedAt = Date.now();
  requireConfigFile();
  const build = await ensureBuild(command);
  const queued = await enterQueueOrExit({ kind, holder: describeHolder(command, REPO_ROOT) });

  const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');
  const playwrightArgs = [playwrightCli, 'test', '-c', join('e2e', 'playwright.config.ts'), ...args];
  const testsAt = Date.now();
  const child = spawn(process.execPath, playwrightArgs, { cwd: REPO_ROOT, stdio: 'inherit', env: { ...process.env, ...HELD_ENV } });

  // Ctrl+C reaches Playwright from the console too. Wait for it to stop, so the queue place is held until then.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => child.kill('SIGTERM'));
  child.on('error', error => fail(`Could not start Playwright: ${error.message}`));
  child.on('exit', async (code, signal) => {
    await queued.release();
    summarize([
      ['waiting for a build slot', formatDuration(build.waitedMs)],
      ['build', formatDuration(build.builtMs)],
      ['waiting in the queue', formatDuration(queued.waitedMs)],
      ['tests', formatDuration(Date.now() - testsAt)],
      ['total', formatDuration(Date.now() - startedAt)]
    ]);
    process.exit(code ?? (signal ? 1 : 0));
  });
}
