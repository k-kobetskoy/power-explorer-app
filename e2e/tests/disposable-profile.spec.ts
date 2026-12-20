import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { E2E_ENV_FLAG, E2E_PROFILE_ENV } from '../../shared/e2e-guard';
import { runSystemUserQuery } from '../support/builder';
import { PROFILE_COPIES_DIR, PROFILE_DIR, REPO_ROOT } from '../support/e2e-home';
import { expect, refusedExternalLinks, test } from '../support/fixtures';

test.describe('PER-170 the app on a throwaway copy of the test profile', () => {
  test.use({ disposableProfile: true });

  // The token cache is encrypted by the operating system: the copy works only when it decrypts for the same user
  test('the copy is signed in and connected like the test profile, and runs a query', async ({ app, window, network, sandbox }) => {
    await expect(window.locator('app-connections .env-name')).not.toHaveText('Select Environment', { timeout: 30_000 });
    await runSystemUserQuery(app, window);

    const origins = network.requestedOrigins();
    expect(origins.length).toBeGreaterThan(0);
    expect(origins.every(origin => sandbox.environmentOrigins.includes(origin))).toBeTruthy();
    expect(await refusedExternalLinks(app)).toBe(0);
  });

  test('only the copy of this test is on the disk', async ({ profileDir }) => {
    expect(profileDir).not.toBe(PROFILE_DIR);
    expect(fs.readdirSync(PROFILE_COPIES_DIR)).toEqual([path.basename(profileDir)]);
  });
});

test.describe('PER-170 the app takes another profile only from the copies folder', () => {
  const electronPath = require('electron') as string;

  const start = (profile: string) => {
    const env = { ...process.env, [E2E_ENV_FLAG]: '1', [E2E_PROFILE_ENV]: profile } as Record<string, string>;
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_START_URL;
    return spawnSync(electronPath, ['.'], { cwd: REPO_ROOT, env, encoding: 'utf-8', timeout: 60_000 });
  };

  test('a folder outside the copies folder, the test profile and the copies folder itself are refused', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-e2e-outside-'));
    try {
      for (const profile of [outside, PROFILE_DIR, PROFILE_COPIES_DIR, path.join(PROFILE_COPIES_DIR, '..'), 'relative-folder']) {
        const result = start(profile);
        expect(result.status, `exit code for ${path.basename(profile)}`).toBe(1);
        expect(result.stderr).toContain(E2E_PROFILE_ENV);
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  test('a folder that does not exist is refused and is not created', () => {
    const missing = path.join(PROFILE_COPIES_DIR, 'does-not-exist');
    const result = start(missing);

    expect(result.status).toBe(1);
    expect(fs.existsSync(missing)).toBeFalsy();
  });
});
