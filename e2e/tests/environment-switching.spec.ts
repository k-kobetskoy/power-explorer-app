import * as fs from 'fs';
import * as path from 'path';
import { Locator, Page } from '@playwright/test';
import { runSystemUserQuery } from '../support/builder';
import { expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';

const CONNECT_WAIT = 60_000;

/** The part of an environment address that tells it from the others: the name of the organization. */
const environmentLabel = (origin: string): string => new URL(origin).hostname.split('.')[0];

const toolbarName = (window: Page): Locator => window.locator('app-connections .env-name');

async function openEnvironmentDialog(window: Page): Promise<Locator> {
  await window.locator('app-connections a.envName').click();
  return window.getByRole('dialog');
}

/** Waits until the dialog shows the list of environments. A list that cannot be loaded fails the test. */
async function availableEnvironments(dialog: Locator): Promise<Locator> {
  const section = dialog.getByRole('region', { name: 'Available environments' });
  await expect(section.getByText('Loading environments')).toHaveCount(0, { timeout: CONNECT_WAIT });
  await expect(section.getByRole('alert'), 'The list of environments could not be loaded').toHaveCount(0);
  return section;
}

/**
 * Picks the environment in the dialog and waits until the app is connected to it. The test is skipped when the
 * account cannot use the environment (not listed, disabled, access denied). Any other failure fails the test.
 */
async function connectTo(window: Page, origin: string, name: string): Promise<void> {
  const dialog = await openEnvironmentDialog(window);
  const section = await availableEnvironments(dialog);
  const entry = section.getByRole('listitem').filter({ hasText: environmentLabel(origin) }).first();

  if (await entry.count() === 0 || /\(disabled\)/.test(await entry.innerText())) {
    test.skip(true, `The ${name} is not offered to the signed-in account (not listed, or disabled, for example an expired trial).`);
  }

  await entry.getByRole('button', { name: environmentLabel(origin) }).click();

  // The dialog closes when the app is connected. It stays open with a message when it is not.
  const failure = dialog.getByRole('alert');
  await expect.poll(async () => {
    if (await dialog.count() === 0) return 'connected';
    return await failure.count() > 0 ? 'failed' : 'waiting';
  }, { timeout: CONNECT_WAIT }).not.toBe('waiting');

  if (await dialog.count() > 0) {
    const message = (await failure.first().innerText()).split('\n')[0];
    if (/do not have access/i.test(message)) {
      test.skip(true, `The signed-in account has no access to the ${name}.`);
    }
    throw new Error(`The app did not connect to the ${name}: ${message}`);
  }
}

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
    expect(settings.activeAccountId).toBeFalsy();
    expect(settings.activeEnvironment).toBeFalsy();
  });
});
