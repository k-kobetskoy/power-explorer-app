import { Locator, Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';

const NO_FILL = 'rgba(0, 0, 0, 0)';

/** A colour token as the browser computes it */
const tokenColor = (window: Page, token: string): Promise<string> => window.evaluate(name => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.backgroundColor = `var(${name})`;
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}, token);

/** A tooltip of one button can cover the next one */
async function leaveTheStrip(window: Page): Promise<void> {
  await window.mouse.move(600, 400);
  await expect(window.getByRole('tooltip')).toHaveCount(0);
}

const size = async (locator: Locator): Promise<number[]> => {
  const box = await locator.boundingBox();
  return [box.width, box.height];
};

test.describe('PER-333 the buttons of the tab strip', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: the three buttons look the same, and their fill shows on hover and more with an open menu`, async ({ window }) => {
      // Without stored settings the theme follows the system
      await window.emulateMedia({ colorScheme: theme });
      await expect(window.locator('html.dark')).toHaveCount(theme === 'dark' ? 1 : 0);

      const newTab = window.getByRole('button', { name: 'New tab', exact: true });
      const themeButton = window.locator('app-theme-menu button');
      const menuButton = window.getByRole('button', { name: 'Application menu' });
      const hover = await tokenColor(window, '--strip-hover');
      const open = await tokenColor(window, '--strip-open');
      expect(hover).not.toBe(NO_FILL);
      expect(open).not.toBe(NO_FILL);
      expect(open).not.toBe(hover);

      for (const button of [newTab, themeButton, menuButton]) {
        await leaveTheStrip(window);
        await expect(button).toHaveCSS('background-color', NO_FILL);
        await expect(button).toHaveCSS('border-radius', '9999px');
        expect(await size(button)).toEqual([32, 32]);
        expect(await size(button.locator('ng-icon'))).toEqual([19, 19]);
        await expect(button.locator('svg')).toHaveCSS('stroke-width', '1.75px');

        await button.hover();
        await expect(button).toHaveCSS('background-color', hover);
      }

      for (const button of [themeButton, menuButton]) {
        await leaveTheStrip(window);
        await button.click();
        await expect(button).toHaveAttribute('aria-expanded', 'true');
        // The pointer is still on the button
        await expect(button).toHaveCSS('background-color', open);
        await window.mouse.move(600, 400);
        await expect(button).toHaveCSS('background-color', open);
        await window.keyboard.press('Escape');
        await expect(window.getByRole('menu')).toHaveCount(0);
      }
    });
  }
});
