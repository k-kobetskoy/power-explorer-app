import { ElectronApplication, Locator, Page } from '@playwright/test';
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

/** The width of the window with its frame; the page inside is a little narrower. */
async function setWindowWidth(app: ElectronApplication, window: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(value, 816), width);
  await expect.poll(() => window.evaluate(() => globalThis.innerWidth)).toBeLessThanOrEqual(width);
}

test.describe('PER-323, PER-335 the tab strip of a narrow window', () => {
  // The tabs opened here must not come back in another test
  test.use({ disposableProfile: true });

  for (const width of [800, 600]) {
    test(`at ${width} px the buttons stay inside the window, and the theme tooltip opens below its button`, async ({ app, window }) => {
      await setWindowWidth(app, window, width);
      const inner = await window.evaluate(() => globalThis.innerWidth);
      const newTab = window.getByRole('button', { name: 'New tab', exact: true });
      const themeButton = window.locator('app-theme-menu button');
      const buttons = [newTab, themeButton, window.getByRole('button', { name: 'Application menu' })];

      for (const tabCount of [1, 6]) {
        await expect(window.locator('app-tab-strip').getByRole('tab')).toHaveCount(tabCount);
        for (const button of buttons) {
          const box = await button.boundingBox();
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(inner);
        }

        await themeButton.hover();
        const tooltip = window.getByRole('tooltip');
        await expect(tooltip).toHaveAttribute('data-side', 'bottom');
        const below = await themeButton.boundingBox();
        await expect.poll(async () => (await tooltip.boundingBox()).y).toBeGreaterThanOrEqual(below.y + below.height);
        await leaveTheStrip(window);

        if (tabCount === 1) {
          for (let added = 0; added < 5; added++) {
            await newTab.click();
            await leaveTheStrip(window);
          }
        }
      }

      // The page of the tab keeps its width and scrolls, the strip does not move
      const page = window.locator('#tab-page');
      expect(await page.evaluate(element => element.scrollWidth)).toBeGreaterThan(inner);
      await page.evaluate(element => element.scrollTo({ left: element.scrollWidth }));
      expect((await window.locator('app-tab-strip').boundingBox()).x).toBe(0);
      expect(await window.evaluate(() => document.body.scrollWidth)).toBe(inner);
    });
  }
});
