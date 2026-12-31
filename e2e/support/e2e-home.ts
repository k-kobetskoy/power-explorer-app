import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { E2E_HOME_DIR_NAME, E2E_PROFILE_COPIES_DIR_NAME, E2ePolicy, createE2ePolicy, environmentOriginsOf, parseE2eConfig } from '../../shared/e2e-guard';

export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const E2E_HOME = path.join(os.homedir(), E2E_HOME_DIR_NAME);
export const CONFIG_PATH = path.join(E2E_HOME, 'config.json');
export const PROFILE_DIR = path.join(E2E_HOME, 'profile');
export const PROFILE_COPIES_DIR = path.join(E2E_HOME, E2E_PROFILE_COPIES_DIR_NAME);

export interface Sandbox {
  /** The origin of the sandbox, as the config names it */
  environmentUrl: string;
  /** The origin of the second environment, or null when the config has none */
  secondEnvironmentUrl: string | null;
  /** The web and API origins of the sandbox */
  environmentOrigins: string[];
  /** The web and API origins of the second environment, or null when the config has none */
  secondEnvironmentOrigins: string[] | null;
  /** What the main process allows: both environments */
  policy: E2ePolicy;
  /** What a test that stays on the sandbox is checked with: the second environment is a violation there */
  firstEnvironmentPolicy: E2ePolicy;
}

/** Reads and checks the local e2e config; throws an error that says what to fix. */
export function loadSandbox(): Sandbox {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch (error) {
    throw new Error(`Cannot read the e2e config ${CONFIG_PATH} (${(error as NodeJS.ErrnoException).code ?? 'invalid JSON'}). Create it as described in e2e/README.md.`);
  }

  const result = parseE2eConfig(raw);
  if (result.ok === false) {
    throw new Error(`${result.error} The config is ${CONFIG_PATH}.`);
  }

  const { environmentUrl, secondEnvironmentUrl } = result.config;
  return {
    environmentUrl,
    secondEnvironmentUrl: secondEnvironmentUrl ?? null,
    environmentOrigins: environmentOriginsOf(environmentUrl),
    secondEnvironmentOrigins: secondEnvironmentUrl ? environmentOriginsOf(secondEnvironmentUrl) : null,
    policy: createE2ePolicy(result.config),
    firstEnvironmentPolicy: createE2ePolicy({ environmentUrl })
  };
}
