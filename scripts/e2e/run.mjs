// `npm run e2e`: fails early without a config, builds what is out of date, waits for the machine-wide
// e2e lock, then runs Playwright with the arguments given after `--`. Its exit code is the result.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { REPO_ROOT, ensureBuild, fail, holdE2eLock, requireConfigFile } from './e2e-common.mjs';

requireConfigFile();
ensureBuild();
await holdE2eLock('npm run e2e');

const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const args = [playwrightCli, 'test', '-c', join('e2e', 'playwright.config.ts'), ...process.argv.slice(2)];
const child = spawn(process.execPath, args, { cwd: REPO_ROOT, stdio: 'inherit' });

// Ctrl+C reaches Playwright from the console too. Wait for it to stop, so the lock is held until then.
process.on('SIGINT', () => {});
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('error', error => fail(`Could not start Playwright: ${error.message}`));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
