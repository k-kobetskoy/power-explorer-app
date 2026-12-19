// `npm run e2e:login`: opens the app in the e2e mode, with the test profile, so the owner can sign in
// to the sandbox by hand. No tests run.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { E2E_ENV_FLAG, REPO_ROOT, ensureBuild, fail, holdE2eLock, requireConfigFile } from './e2e-common.mjs';

requireConfigFile();
ensureBuild();
await holdE2eLock('npm run e2e:login');

const electronPath = createRequire(import.meta.url)('electron');
const env = { ...process.env, [E2E_ENV_FLAG]: '1' };
// Either of these would make the app load a dev server or run as plain Node
delete env.ELECTRON_START_URL;
delete env.ELECTRON_RUN_AS_NODE;

console.log('[e2e] Starting the app with the test profile. Sign in, connect to the sandbox, then close the window.');
const child = spawn(electronPath, ['.'], { cwd: REPO_ROOT, env, stdio: 'inherit' });
child.on('error', error => fail(`Could not start the app: ${error.message}`));
child.on('exit', code => process.exit(code ?? 0));
