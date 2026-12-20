import * as fs from 'fs';
import * as path from 'path';
import { dataverseOrigin } from '../shared/dataverse-hosts';
import { PROFILE_DIR, REPO_ROOT, loadSandbox } from './support/e2e-home';
import { removeStaleProfileCopies } from './support/profile-copy';

/** Fails before any app starts when the config, the build or the sign-in is missing. */
export default function globalSetup(): void {
  const sandbox = loadSandbox();
  const problems: string[] = [];

  for (const output of ['dist/power-explorer/index.html', 'dist-electron/electron/main.js']) {
    if (!fs.existsSync(path.join(REPO_ROOT, output))) {
      problems.push(`${output} is missing. Run the tests with "npm run e2e", which builds the app first.`);
    }
  }

  const settingsPath = path.join(PROFILE_DIR, 'power-explorer-settings.json');
  let settings: { activeAccountId?: string; activeEnvironment?: { url?: string; apiUrl?: string } } = {};
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
  } catch {
    // reported below
  }

  const signedIn = fs.existsSync(path.join(PROFILE_DIR, 'msal-cache.bin')) && !!settings.activeAccountId;
  if (!signedIn) {
    problems.push('The test profile has no sign-in. Run "npm run e2e:login" and sign in.');
  }

  const connectedOrigins = [settings.activeEnvironment?.url, settings.activeEnvironment?.apiUrl].map(address => dataverseOrigin(address));
  if (!connectedOrigins.some(origin => origin && sandbox.environmentOrigins.includes(origin))) {
    problems.push('The test profile is not connected to the sandbox from the e2e config. Run "npm run e2e:login" and pick the sandbox in the environment dialog.');
  }

  // Left by a run that was killed. A run holds the machine-wide lock, so no other run uses a copy now.
  removeStaleProfileCopies();

  if (problems.length > 0) {
    throw new Error(`The e2e run cannot start:\n- ${problems.join('\n- ')}`);
  }
}
