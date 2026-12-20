// Shared by the e2e npm scripts. Plain Node, no dependencies.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LockTimeoutError, acquireLock, describeHolder } from './e2e-lock.mjs';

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

function run(command) {
  console.log(`[e2e] ${command}`);
  const result = spawnSync(command, { cwd: REPO_ROOT, stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    fail(`"${command}" failed.`);
  }
}

/** Builds the renderer and the main process when their output is missing or older than the sources. */
export function ensureBuild() {
  if (isStale(RENDERER_ENTRY, BUILD_INPUTS.filter(input => input !== 'electron'))) {
    run('npm run build');
  }
  if (isStale(MAIN_ENTRY, ['electron', 'shared', 'package.json'])) {
    run('npm run build:electron');
  }
}

/**
 * Waits for the machine-wide e2e lock and holds it until the process ends. Call it after the build:
 * the build belongs to one working folder and needs no lock. A wait that is too long exits with its own code.
 */
export async function holdE2eLock(command) {
  try {
    await acquireLock({ holder: describeHolder(command, REPO_ROOT) });
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    console.error(`[e2e] ${error.message}`);
    process.exit(error.exitCode);
  }
}
