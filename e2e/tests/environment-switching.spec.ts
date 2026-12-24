import * as fs from 'fs';
import * as path from 'path';
import { runSystemUserQuery } from '../support/builder';
import { CONNECT_WAIT, connectTo, openEnvironmentDialog, toolbarName } from '../support/environments';
import { expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';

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

    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
    const firstName = await toolbarName(window).innerText();

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(first);

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(toolbarName(window)).not.toHaveText(firstName);

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(second);

    await connectTo(window, sandbox.environmentUrl, 'first environment');
    await expect(toolbarName(window)).toHaveText(firstName);

    network.forgetRequests();
    await runSystemUserQuery(app, window);
    await wentOnlyTo(first);

    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });
});

test.describe('PER-170 logout', () => {
  test.use({ disposableProfile: true });

  test('logout signs the account out, and the sign-in does not come back after a restart', async ({ window, network, profileDir }) => {
    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
    await window.getByRole('button', { name: 'Account menu' }).click();
    await window.getByRole('menuitem', { name: 'Logout' }).click();

    await expect(toolbarName(window)).toHaveText('Select Environment');
    await expect(window.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await network.closeApp();

    const restarted = await launchApp(profileDir);
    try {
      const restartedWindow = await restarted.firstWindow();
      await restartedWindow.waitForLoadState('domcontentloaded');

      await expect(toolbarName(restartedWindow)).toHaveText('Select Environment', { timeout: 30_000 });
      const dialog = await openEnvironmentDialog(restartedWindow);
      await expect(dialog.getByText('Sign in to see the environments you have access to.')).toBeVisible({ timeout: CONNECT_WAIT });
      await expect(restartedWindow.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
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
