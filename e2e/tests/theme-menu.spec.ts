import { Page } from '@playwright/test';
import { openSettings } from '../support/builder';
import { blockedRequests, expect, launchApp, test } from '../support/fixtures';

const themeButton = (window: Page) => window.locator('app-theme-menu button');
const html = (window: Page) => window.locator('html');
const DARK = /(^|\s)dark(\s|$)/;

async function pickTheme(window: Page, name: 'System' | 'Light' | 'Dark'): Promise<void> {
  await themeButton(window).click();
  await window.getByRole('menuitemradio', { name, exact: true }).click();
  await expect(window.getByRole('menu')).toHaveCount(0);
}

async function expectTheme(window: Page, name: 'Light' | 'Dark'): Promise<void> {
  await expect(themeButton(window)).toHaveAccessibleName(`Theme: ${name}`);
  if (name === 'Dark') {
    await expect(html(window)).toHaveClass(DARK);
  } else {
    await expect(html(window)).not.toHaveClass(DARK);
  }
}

test.describe('PER-320 the theme menu in the toolbar', () => {
  test('a theme picked in the toolbar is applied and Settings shows it, and a change in Settings shows on the button', async ({ window }) => {
    // Every test starts without stored settings
    await expect(themeButton(window)).toHaveAccessibleName('Theme: System');

    await pickTheme(window, 'Dark');
    await expectTheme(window, 'Dark');

    await pickTheme(window, 'Light');
    await expectTheme(window, 'Light');

    const dialog = await openSettings(window, 'Appearance');
    const group = dialog.getByRole('group', { name: 'Theme' });
    await expect(group.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');

    await group.getByRole('button', { name: 'Dark' }).click();
    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expectTheme(window, 'Dark');

    await themeButton(window).hover();
    await expect(window.getByRole('tooltip')).toHaveText('Theme: Dark');
    await themeButton(window).click();
    await expect(window.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
    await expect(window.getByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'false');
  });

  test('the menu works from the keyboard, and the focus goes back to the button', async ({ window }) => {
    await window.getByRole('button', { name: 'New tab', exact: true }).focus();
    await window.keyboard.press('Tab');
    await expect(themeButton(window)).toBeFocused();

    await window.keyboard.press('Enter');
    await expect(window.getByRole('menuitemradio', { name: 'System' })).toBeFocused();
    await window.keyboard.press('End');
    await window.keyboard.press('Enter');

    await expect(window.getByRole('menu')).toHaveCount(0);
    await expect(themeButton(window)).toBeFocused();
    await expectTheme(window, 'Dark');

    await window.keyboard.press('Enter');
    await window.keyboard.press('ArrowDown');
    await expect(window.getByRole('menuitemradio', { name: 'Light' })).toBeFocused();
    await window.keyboard.press('Enter');
    await expectTheme(window, 'Light');
  });

  test('the theme picked in the toolbar survives a restart', async ({ window, network }) => {
    await pickTheme(window, 'Dark');
    await expectTheme(window, 'Dark');
    await network.closeApp();

    const restarted = await launchApp();
    try {
      const restartedWindow = await restarted.firstWindow();
      await restartedWindow.waitForLoadState('domcontentloaded');

      await expectTheme(restartedWindow, 'Dark');
      const dialog = await openSettings(restartedWindow, 'Appearance');
      await expect(dialog.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
      expect(await blockedRequests(restarted)).toEqual([]);
    } finally {
      await restarted.close();
    }
  });
});
