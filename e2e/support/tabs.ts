import { Locator, Page, expect } from '@playwright/test';

/** What the tab says while it has no environment */
export const NO_ENVIRONMENT = /^(No environment|New tab)$/;

export const tabs = (window: Page): Locator => window.locator('app-tab-strip').getByRole('tab');

export const activeTab = (window: Page): Locator => window.locator('app-tab-strip [role="tab"][aria-selected="true"]');

/** The name of the environment of the tab on screen, without what tells tabs of one environment apart */
export const environmentName = (window: Page): Locator => activeTab(window).locator('.tab-name');

/** Waits until the tab on screen has its environment, as after the start of the app */
export async function expectEnvironment(window: Page): Promise<void> {
  await expect(environmentName(window)).not.toHaveText(NO_ENVIRONMENT, { timeout: 30_000 });
}

/** A click on the tab on screen opens the menu of its session */
export async function openSessionMenu(window: Page): Promise<Locator> {
  await activeTab(window).click();
  const menu = window.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

export async function reloadMetadata(window: Page): Promise<void> {
  const menu = await openSessionMenu(window);
  await menu.getByRole('menuitem', { name: 'Reload metadata' }).click();
}

/** The tab goes to the start screen, from where the query builder is opened without an environment */
export async function signOut(window: Page): Promise<void> {
  const menu = await openSessionMenu(window);
  await menu.getByRole('menuitem', { name: 'Sign out of this tab' }).click();
  await window.getByRole('button', { name: 'Continue without an environment' }).click();
  await expect(environmentName(window)).toHaveText('No environment');
}

export async function expectSignedOut(window: Page): Promise<void> {
  const menu = await openSessionMenu(window);
  await expect(menu.getByRole('menuitem', { name: 'Sign out of this tab' })).toHaveCount(0);
  await window.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}
