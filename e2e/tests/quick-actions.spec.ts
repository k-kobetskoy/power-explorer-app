import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, selectRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const MINIMUM_PANEL_WIDTH = 392;

const query =
  '<fetch top="3"><entity name="systemuser"><all-attributes/><attribute name="fullname"/>' +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity>' +
  '</entity></fetch>';

const toolbar = (window: Page): Locator => window.locator('.node-toolbar');
const addButtons = (window: Page): Locator => window.getByRole('group', { name: 'Add child node' }).getByRole('button');
/** The left panel: the outer split area, which holds the toolbar of the selected node. */
const leftPanel = (window: Page): Locator => window.locator('as-split-area', { has: toolbar(window) }).first();

async function expectActions(window: Page, names: string[]): Promise<void> {
  await expect(addButtons(window)).toHaveText(names);
  await expect(window.getByRole('button', { name: 'Add all attributes' })).toHaveCount(0);
}

/** A button cut off by the panel is still "visible" to Playwright, so the boxes are compared with the panel. */
async function expectToolbarInsidePanel(window: Page): Promise<void> {
  await expect(toolbar(window)).toBeVisible();
  const panel = await leftPanel(window).boundingBox();
  expect(panel.width).toBe(MINIMUM_PANEL_WIDTH);
  const buttons = toolbar(window).getByRole('button');
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    const button = buttons.nth(index);
    const box = await button.boundingBox();
    const name = await button.getAttribute('aria-label') ?? await button.innerText();
    expect(box.x, `${name}: left edge`).toBeGreaterThanOrEqual(panel.x);
    expect(box.x + box.width, `${name}: right edge`).toBeLessThanOrEqual(panel.x + panel.width);
  }
}

test.describe('PER-198 no All Attributes button in the quick actions', () => {
  test('an entity offers Attribute, Filter, Order and Link, all inside the panel at the minimum width', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await selectRow(window, 'systemuser');
    await expectActions(window, ['Attribute', 'Filter', 'Order', 'Link']);
    await expectToolbarInsidePanel(window);
  });

  test('a link-entity offers Attribute, Filter, Order and Link, all inside the panel at the minimum width', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await expect(nodeRow(window, 'link entity')).toBeVisible();

    await nodeRow(window, 'link entity').click();
    await expectActions(window, ['Attribute', 'Filter', 'Order', 'Link']);
    await expectToolbarInsidePanel(window);
  });

  test('<all-attributes/> from the XML is still parsed, shown in the tree and rendered back', async ({ app, window }) => {
    const xml = '<fetch top="3"><entity name="systemuser"><all-attributes/></entity></fetch>';
    await loadQuery(app, window, xml);

    await expect(treeRow(window, 'All Attributes')).toBeVisible();
    await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(xml));
    await selectRow(window, 'All Attributes');
    await expect(window.getByRole('button', { name: 'Add another all attributes' })).toBeVisible();
  });
});
