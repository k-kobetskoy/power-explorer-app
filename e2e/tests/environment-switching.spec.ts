import * as fs from 'fs';
import * as path from 'path';
import { runSystemUserQuery } from '../support/builder';
import { CONNECT_WAIT, connectTo } from '../support/environments';
import { expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';
import { environmentName, expectEnvironment, expectSignedOut, signOut } from '../support/tabs';

test.describe('PER-170 switching between two environments', () => {
  test.use({ disposableProfile: true });

  test('switches to the second environment and back, and a query goes to the active one', async ({ app, window, network, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const first = sandbox.environmentOrigins;
    const second = sandbox.secondEnvironmentOrigins;
    const wentOnlyTo = async (origins: string[]) => {
      await expect.poll(() => network.requestedOrigins().length, { message: 'no request reached Dataverse' }).toBeGreaterThan(0);
      expect(network.requestedOrigins().filter(origin => !origins.includes(origin)), 'a request went to the other environment').toEqual([]);
    };

    await expectEnvironment(window);
    const firstName = await environmentName(window).innerText();

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(first);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(environmentName(window)).not.toHaveText(firstName);

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(second);

    await connectTo(window, sandbox.environmentUrl, 'first environment');
    await expect(environmentName(window)).toHaveText(firstName);

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(first);

    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });
});

test.describe('PER-170 logout', () => {
  test.use({ disposableProfile: true });

  test('logout signs the account out, and the sign-in does not come back after a restart', async ({ window, network, profileDir }) => {
    await expectEnvironment(window);
    await signOut(window);

    await expectSignedOut(window);
    await network.closeApp();

    const restarted = await launchApp(profileDir);
    try {
      const restartedWindow = await restarted.firstWindow();
      await restartedWindow.waitForLoadState('domcontentloaded');

      // Without a session the app starts on the start screen, which has no account to offer
      await expect(restartedWindow.getByText('Sign in to choose an environment.')).toBeVisible({ timeout: CONNECT_WAIT });
      await expect(restartedWindow.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
      await expect(environmentName(restartedWindow)).toHaveText('New tab');
      expect(await refusedExternalLinks(restarted), 'The app asked for an interactive sign-in').toBe(0);
    } finally {
      await restarted.close();
    }

    const settings = JSON.parse(fs.readFileSync(path.join(profileDir, 'power-explorer-settings.json'), 'utf-8'));
    expect(settings.sessions).toEqual([]);
    expect(settings.activeAccountId).toBeFalsy();
    expect(settings.activeEnvironment).toBeFalsy();
  });
});
