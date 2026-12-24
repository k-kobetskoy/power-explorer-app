import { Locator, Page, expect, test } from '@playwright/test';
import { expectEnvironment, openSessionMenu } from './tabs';

export const CONNECT_WAIT = 60_000;

/** The part of an environment address that tells it from the others: the name of the organization. */
export const environmentLabel = (origin: string): string => new URL(origin).hostname.split('.')[0];

export async function openEnvironmentDialog(window: Page): Promise<Locator> {
  const menu = await openSessionMenu(window);
  await menu.getByRole('menuitem', { name: /^(Change|Choose) environment/ }).click();
  return window.getByRole('dialog');
}

/** Waits until the dialog shows the list of environments. A list that cannot be loaded fails the test. */
export async function availableEnvironments(dialog: Locator): Promise<Locator> {
  const section = dialog.getByRole('region', { name: 'Available environments' });
  await expect(section.getByText('Loading environments')).toHaveCount(0, { timeout: CONNECT_WAIT });
  await expect(section.getByRole('alert'), 'The list of environments could not be loaded').toHaveCount(0);
  return section;
}

/** The dialog closes when the app is connected. It stays open with a message when it is not. */
async function waitUntilConnected(dialog: Locator, name: string): Promise<void> {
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

/**
 * Picks the environment in the list of available environments and waits until the app is connected to it. The
 * test is skipped when the account cannot use the environment (not listed, disabled, access denied). Any other
 * failure fails the test.
 */
export async function connectTo(window: Page, origin: string, name: string): Promise<void> {
  const dialog = await openEnvironmentDialog(window);
  const section = await availableEnvironments(dialog);
  const entry = section.getByRole('listitem').filter({ hasText: environmentLabel(origin) }).first();

  if (await entry.count() === 0 || /\(disabled\)/.test(await entry.innerText())) {
    test.skip(true, `The ${name} is not offered to the signed-in account (not listed, or disabled, for example an expired trial).`);
  }

  await entry.getByRole('button', { name: environmentLabel(origin) }).click();
  await waitUntilConnected(dialog, name);
}

/** The environment in the Recent list of the dialog, which is open. */
export function recentEntry(dialog: Locator, origin: string): Locator {
  return dialog.getByRole('region', { name: 'Recent environments' }).getByRole('listitem').filter({ hasText: environmentLabel(origin) });
}

/** Picks the environment in the Recent list and waits until the app is connected to it. */
export async function connectFromRecent(window: Page, origin: string, name: string): Promise<void> {
  const dialog = await openEnvironmentDialog(window);
  await recentEntry(dialog, origin).getByRole('button', { name: environmentLabel(origin) }).click();
  await waitUntilConnected(dialog, name);
}

/** Types the address and the friendly name in "Connect by URL" and waits until the app is connected. */
export async function connectByUrl(window: Page, origin: string, friendlyName: string, name: string): Promise<void> {
  const dialog = await openEnvironmentDialog(window);
  await dialog.getByRole('button', { name: 'Connect by URL' }).click();
  await dialog.locator('#environment-url').fill(origin);
  await dialog.locator('#environment-friendly-name').fill(friendlyName);
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await waitUntilConnected(dialog, name);
}

/** Opens a tab for the account that is signed in and connects it to the environment */
export async function newTabOn(window: Page, origin: string, name: string): Promise<void> {
  await window.getByRole('button', { name: 'New tab', exact: true }).click();
  const startScreen = window.locator('app-start-screen');
  await startScreen.getByRole('list', { name: 'Signed in' }).getByRole('button').first().click();

  const section = await availableEnvironments(startScreen);
  const entry = section.getByRole('listitem').filter({ hasText: environmentLabel(origin) }).first();
  if (await entry.count() === 0 || /\(disabled\)/.test(await entry.innerText())) {
    test.skip(true, `The ${name} is not offered to the signed-in account.`);
  }
  await entry.getByRole('button', { name: environmentLabel(origin) }).click();

  await expect(startScreen).toHaveCount(0, { timeout: CONNECT_WAIT });
  await expectEnvironment(window);
}
