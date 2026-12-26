import { ElectronApplication, Locator, Page } from '@playwright/test';
import { field, loadQuery, nodeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;
const query = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
  '<filter><condition attribute="fullname" operator="not-null"/></filter></entity></fetch>';

/** The height of the window with its title bar; the width is that of the other scenarios. */
async function setWindowHeight(app: ElectronApplication, window: Page, height: number): Promise<void> {
  const before = await window.evaluate(() => globalThis.innerHeight);
  await app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(1536, value), height);
  await expect.poll(() => window.evaluate(() => globalThis.innerHeight)).toBeLessThan(before);
}

/** The whole element is inside the window. A cut-off element still counts as visible, so the box is compared. */
async function expectInside(window: Page, element: Locator): Promise<void> {
  const height = await window.evaluate(() => globalThis.innerHeight);
  await expect.poll(async () => {
    const box = await element.boundingBox();
    return box!.y + box!.height;
  }).toBeLessThanOrEqual(height);
}

test.describe('PER-296 a low window', () => {
  for (const height of [700, 600]) {
    test(`at ${height} px Execute is inside the window and runs, the tree and the form end inside it`, async ({ app, window }) => {
      await setWindowHeight(app, window, height);
      await loadQuery(app, window, query);
      await nodeRow(window, 'condition').click();
      await expect(field(window, 'condition-attribute')).toBeVisible({ timeout: WAIT });

      const execute = window.getByRole('button', { name: 'Execute' });
      await expectInside(window, execute);
      await expectInside(window, window.locator('app-tree-panel'));
      await expectInside(window, window.locator('app-control-panel'));

      await execute.click();
      await window.locator('button.view-tab', { hasText: 'Result' }).click();
      await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });
    });
  }
});
