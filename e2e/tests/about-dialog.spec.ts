import { Page } from '@playwright/test';
import { expect, refusedExternalLinks, test } from '../support/fixtures';

async function openAbout(window: Page) {
  await window.getByRole('button', { name: 'Application menu' }).click();
  await window.getByRole('menuitem', { name: 'About' }).click();
  return window.getByRole('dialog');
}

test.describe('PER-264 the About window', () => {
  test('it opens from the application menu with the new text and without the old one', async ({ window }) => {
    const dialog = await openAbout(window);

    await expect(dialog.getByRole('heading', { name: 'Power Explorer', exact: true })).toBeVisible();
    await expect(dialog.getByText('Made by Kostiantyn Kobetskyi', { exact: true })).toBeVisible();
    await expect(dialog).not.toContainText(/Hello World|Nice to meet you|Last updated|Made with/);
  });
});

test.describe('PER-320 the website link in the About window', () => {
  // Only a profile copy keeps the link out of the real browser
  test.use({ disposableProfile: true });

  test('the website button is handed to the system browser, and the window stays on the app', async ({ app, window }) => {
    const dialog = await openAbout(window);
    const link = dialog.getByRole('link', { name: 'www.powerexplorer.net' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', 'https://www.powerexplorer.net');
    const appAddress = window.url();

    await link.click();

    await expect.poll(() => refusedExternalLinks(app)).toBe(1);
    expect(window.url()).toBe(appAddress);
    await expect(dialog).toBeVisible();
  });
});
