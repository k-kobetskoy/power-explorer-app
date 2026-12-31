import { ElectronApplication, Locator, Page } from '@playwright/test';
import { field, loadQuery, nodeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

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

test.describe('PER-366 a window 960 px wide', () => {
  test('has no part of the page cut off at the right edge', async ({ app, window }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 740));
    await expect.poll(() => window.evaluate(() => globalThis.innerWidth)).toBeLessThan(960);
    await expect.poll(() => window.locator('.tab-page').evaluate(page => page.scrollWidth - page.clientWidth)).toBe(0);
  });
});

test.describe('PER-361 the Execute row', () => {
  test('keeps its height and place when Raw JSON opens over many rows', async ({ app, window }) => {
    // Made-up rows: only their number matters
    await window.route(QUERY_REQUEST, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ value: Array.from({ length: 500 }, (_, index) => ({ fullname: `User ${index}` })) })
    }));
    await loadQuery(app, window, query);
    const execute = window.getByRole('button', { name: 'Execute' });
    const rawJson = window.getByRole('button', { name: 'Raw JSON' });
    const openTab = (name: 'Xml' | 'Result') => window.locator('button.view-tab', { hasText: name }).click();
    const places = async () => [
      await window.locator('app-query-tree-button-block').boundingBox(),
      await execute.boundingBox()
    ];
    await execute.click();
    await openTab('Result');
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });

    for (const [width, height] of [[1536, 816], [960, 740]]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]), [width, height]);
      await expect.poll(() => window.evaluate(() => globalThis.innerHeight)).toBeLessThan(height);
      await expect.poll(async () => (await places())[0]!.height).toBe(54);
      const closed = await places();

      await rawJson.click();
      await expect(window.locator('app-raw-result-panel')).toContainText('User 1');
      await expect.poll(places).toEqual(closed);
      await openTab('Xml');
      await expect.poll(places).toEqual(closed);

      await openTab('Result');
      await rawJson.click();
      await expect(window.locator('app-raw-result-panel')).toHaveCount(0);
    }
  });
});
