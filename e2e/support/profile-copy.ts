import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PROFILE_COPIES_DIR, PROFILE_DIR } from './e2e-home';

// Caches and logs of the browser engine. The sign-in, the settings and the key that decrypts the token cache are not here.
const NOT_COPIED = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache',
  'GPUPersistentCache', 'logs', 'DevToolsActivePort'
]);

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } as const;

function assertInsideCopiesFolder(target: string): void {
  const relative = path.relative(PROFILE_COPIES_DIR, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Refusing to touch a folder outside the profile copies folder.');
  }
}

/**
 * Copies the test profile into a new folder inside the copies folder and returns its path.
 * The main profile is only read. Call it while the run holds the machine-wide e2e lock, so no app uses the profile.
 */
export async function createProfileCopy(): Promise<string> {
  await fs.promises.mkdir(PROFILE_COPIES_DIR, { recursive: true });
  const copy = await fs.promises.mkdtemp(path.join(PROFILE_COPIES_DIR, 'copy-'));
  try {
    await fs.promises.cp(PROFILE_DIR, copy, {
      recursive: true,
      filter: source => !NOT_COPIED.has(path.basename(source)) || path.dirname(source) !== PROFILE_DIR
    });
  } catch (error) {
    await removeProfileCopy(copy);
    throw error;
  }
  return copy;
}

export async function removeProfileCopy(copy: string): Promise<void> {
  assertInsideCopiesFolder(copy);
  await fs.promises.rm(copy, REMOVE_OPTIONS);
}

/**
 * Every test starts without the tabs and the saved queries of the one before it. These folders hold them and the
 * settings of the window; the sign-in is not in them. Call it while no app uses the profile.
 */
export async function forgetSavedTabs(profile: string): Promise<void> {
  for (const folder of ['Local Storage', 'IndexedDB']) {
    await fs.promises.rm(path.join(profile, folder), REMOVE_OPTIONS);
  }
}

/** Removes what an interrupted run left behind. */
export function removeStaleProfileCopies(): void {
  fs.rmSync(PROFILE_COPIES_DIR, REMOVE_OPTIONS);
}

/**
 * A fingerprint of what makes the main test profile signed in and connected: the settings file with the active
 * account and environment, and the token cache. A test on a copy must leave it as it was.
 */
export function signInFingerprint(): string {
  const hash = createHash('sha256');
  for (const name of ['power-explorer-settings.json', 'msal-cache.bin']) {
    const file = path.join(PROFILE_DIR, name);
    hash.update(fs.existsSync(file) ? fs.readFileSync(file) : 'missing');
  }
  return hash.digest('hex');
}
