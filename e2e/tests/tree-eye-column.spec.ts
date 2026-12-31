import { Locator, Page } from '@playwright/test';
import { loadQuery, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;
const MINIMUM_PANEL_WIDTH = 392;

const query =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><!--off:<attribute name="domainname"/>-->' +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu">' +
  '<attribute name="createdon"/><!--off:<attribute name="modifiedon"/>--></link-entity></entity></fetch>';

/** Finds the eye of a row also while it is hidden. */
const eye = (row: Locator): Locator => row.locator('button[aria-label="Turn off"], button[aria-label="Turn on"]');

async function centerX(target: Locator): Promise<number> {
  const box = await target.boundingBox();
  return box.x + box.width / 2;
}

const toolbar = (window: Page): Locator => window.locator('.node-toolbar');

test.describe('PER-319 the eye column of the tree and the buttons of the form', () => {
  test('the eye stands under the chevron of Fetch, whatever the state and the level of the node', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await expect(treeRow(window, 'modifiedon')).toBeVisible({ timeout: WAIT });
    const fetchRow = window.getByRole('treeitem').first();
    const entityRow = window.getByRole('treeitem').nth(1);
    await window.mouse.move(0, 0);

    await expect(eye(fetchRow)).toHaveCount(0);
    await expect(eye(entityRow)).toHaveCount(0);
    await expect(eye(treeRow(window, 'fullname'))).toBeHidden();
    await expect(eye(treeRow(window, 'domainname'))).toBeVisible();
    const column = await centerX(fetchRow.locator('.expand-icon'));

    for (const name of ['fullname', 'domainname', 'businessunit', 'createdon', 'modifiedon']) {
      const row = treeRow(window, name);
      await row.hover();
      await expect(eye(row)).toBeVisible();
      expect(await centerX(eye(row)), name).toBeCloseTo(column, 0);
    }

    const row = treeRow(window, 'fullname');
    await row.hover();
    await eye(row).click();
    await expect(row).toHaveClass(/off/);
    await window.mouse.move(0, 0);
    await expect(eye(row)).toBeVisible();
    expect(await centerX(eye(row))).toBeCloseTo(column, 0);
  });

  test('the toolbar of a link-entity stays in one row inside the panel at its minimum width', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await treeRow(window, 'businessunit').click();
    const buttons = toolbar(window).getByRole('button');
    await expect(buttons).toHaveCount(7);

    const panel = await window.locator('as-split-area', { has: toolbar(window) }).first().boundingBox();
    const boxes = await Promise.all((await buttons.all()).map(button => button.boundingBox()));

    expect(panel.width).toBe(MINIMUM_PANEL_WIDTH);
    expect((await toolbar(window).boundingBox()).height).toBe(44);
    expect(boxes.map(box => box.height)).toEqual(Array(7).fill(28));
    expect(new Set(boxes.map(box => box.y)).size).toBe(1);
    for (let index = 1; index < boxes.length; index++) {
      expect(boxes[index].x).toBeGreaterThanOrEqual(boxes[index - 1].x + boxes[index - 1].width);
    }
    expect(boxes[6].x + boxes[6].width).toBeLessThanOrEqual(panel.x + panel.width);
  });
});

test.describe('PER-336 the focus after a click on the eye', () => {
  for (const from of ['the tree', 'the editor']) {
    test(`from ${from} the focus goes to the tree, and the arrows move the selection`, async ({ app, window }) => {
      await loadQuery(app, window, query);
      const row = treeRow(window, 'domainname');
      await expect(row).toBeVisible({ timeout: WAIT });
      await treeRow(window, 'fullname').click();
      if (from === 'the editor') {
        await window.locator('.cm-content').click();
      }

      await row.hover();
      await eye(row).click();

      await expect(row).not.toHaveClass(/off/);
      await expect(window.locator('[data-tree]')).toBeFocused();
      const selected = window.locator('.tree-row.selected');
      await expect(selected).toContainText('fullname');
      await window.keyboard.press('ArrowUp');
      await expect(selected).not.toContainText('fullname');
      // Space used to press the focused eye again
      await window.keyboard.press('Space');
      await expect(row).not.toHaveClass(/off/);
    });
  }
});
