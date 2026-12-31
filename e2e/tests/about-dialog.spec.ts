import { Locator, Page } from '@playwright/test';
import { openEnvironmentDialog } from '../support/environments';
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

const contactLinks = (dialog: Locator) =>
  ['Telegram', 'LinkedIn', 'Email'].map(name => dialog.getByRole('link', { name, exact: true }));

/** The `--ring` token as the browser computes it */
const ringColor = (window: Page): Promise<string> => window.evaluate(() => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.backgroundColor = 'var(--ring)';
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
});

test.describe('PER-333 the contact links in the About window', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: three links of one size on one line, with the ring colour border on keyboard focus`, async ({ window }) => {
      // Without stored settings the theme follows the system
      await window.emulateMedia({ colorScheme: theme });
      await expect(window.locator('html.dark')).toHaveCount(theme === 'dark' ? 1 : 0);

      const links = contactLinks(await openAbout(window));

      // Polled, because the dialog zooms in
      await expect.poll(async () => {
        const boxes = await Promise.all(links.map(link => link.boundingBox()));
        return boxes.map(box => [box.width, box.height, box.y - boxes[0].y]);
      }).toEqual([[36, 36, 0], [36, 36, 0], [36, 36, 0]]);

      for (const link of links) {
        const glyph = await link.locator('ng-icon').boundingBox();
        expect([glyph.width, glyph.height]).toEqual([20, 20]);
      }

      const ring = await ringColor(window);
      // The focus starts on the close button, and the links come next
      for (const link of links) {
        await window.keyboard.press('Tab');
        await expect(link).toBeFocused();
        await expect(link).toHaveCSS('border-top-color', ring);
      }
    });
  }
});

test.describe('PER-333 the contact links leave the app', () => {
  // Only a profile copy keeps the links out of the real browser
  test.use({ disposableProfile: true });

  test('Telegram and LinkedIn are handed to the system browser, and the window stays on the app', async ({ app, window }) => {
    const dialog = await openAbout(window);
    const [telegram, linkedIn] = contactLinks(dialog);
    const appAddress = window.url();

    await telegram.click();
    await expect.poll(() => refusedExternalLinks(app)).toBe(1);
    await linkedIn.click();
    await expect.poll(() => refusedExternalLinks(app)).toBe(2);

    expect(window.url()).toBe(appAddress);
    await expect(dialog).toBeVisible();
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

test.describe('PER-392 the license link in the About window', () => {
  // Only a profile copy keeps the link out of the real browser
  test.use({ disposableProfile: true });

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: License is underlined, gets a ring outline on keyboard focus and is handed to the system browser`, async ({ app, window }) => {
      // Without stored settings the theme follows the system
      await window.emulateMedia({ colorScheme: theme });
      await expect(window.locator('html.dark')).toHaveCount(theme === 'dark' ? 1 : 0);

      const dialog = await openAbout(window);
      const link = dialog.getByRole('link', { name: 'License', exact: true });
      await expect(link).toHaveAttribute('href', 'https://github.com/k-kobetskoy/power-explorer-app/blob/main/LICENSE');
      await expect(link).toHaveCSS('text-decoration-line', 'underline');
      const appAddress = window.url();

      // The focus starts on the close button, and the three contact links come before License
      for (let press = 0; press < 4; press++) {
        await window.keyboard.press('Tab');
      }
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS('outline-style', 'solid');
      await expect(link).toHaveCSS('outline-color', await ringColor(window));

      await window.keyboard.press('Enter');

      await expect.poll(() => refusedExternalLinks(app)).toBe(1);
      expect(window.url()).toBe(appAddress);
      await expect(dialog).toBeVisible();
    });
  }
});

test.describe('PER-324 the font of the About window', () => {
  test('both columns use the font of the app', async ({ window }) => {
    const dialog = await openAbout(window);
    const font = (target: Locator) => target.evaluate(element => getComputedStyle(element).fontFamily);
    const appFont = await font(window.locator('body'));

    await expect(dialog.getByText('Feel free to reach out to me!')).toBeVisible();
    for (const text of ['Feel free to reach out to me!', 'Power Explorer is free', 'www.powerexplorer.net']) {
      expect(await font(dialog.getByText(text))).toBe(appFont);
    }
  });
});

test.describe('PER-387 the dialogs that had no accessible name', () => {
  test('the About window and the environment window are named by their headings', async ({ window }) => {
    await openAbout(window);
    await expect(window.getByRole('dialog', { name: 'Power Explorer', exact: true })).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.getByRole('dialog')).toHaveCount(0);

    await openEnvironmentDialog(window);
    await expect(window.getByRole('dialog', { name: 'Select or add an environment', exact: true })).toBeVisible();
  });
});
