import { Page } from '@playwright/test';
import { loadQuery, nodeRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const query =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/>' +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity>' +
  '<filter><condition attribute="fullname" operator="not-null"/><condition attribute="domainname" operator="not-null"/></filter>' +
  '</entity></fetch>';

const selectedRow = (window: Page) => window.locator('.tree-row.selected');
const deleteButton = (window: Page) => selectedRow(window).getByRole('button', { name: 'Delete node' });

async function load(app: Parameters<typeof loadQuery>[0], window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, 'domainname').first()).toBeVisible();
}

test.describe('PER-151 where the selection goes after a delete, Parse and collapse', () => {
  test('after a delete the selection goes to the previous sibling, or to the parent when there is none', async ({ app, window }) => {
    await load(app, window);

    // The filter comes after the link-entity, which has a child of its own: the selection must not go into it
    await nodeRow(window, 'filter').click();
    await deleteButton(window).click();
    await expect(selectedRow(window)).toHaveCount(1);
    await expect(selectedRow(window)).toContainText('businessunit');
    await expect(window.locator('#link-alias')).toBeVisible();

    // The first child of the entity: the selection goes to the entity
    await treeRow(window, 'fullname').first().click();
    await deleteButton(window).click();
    await expect(selectedRow(window)).toHaveCount(1);
    await expect(selectedRow(window)).toContainText('systemuser');
    await expect(window.locator('#entity-name')).toBeVisible();
    await expect(treeRow(window, 'fullname')).toHaveCount(0);
  });

  test('Parse keeps the selected condition: the second of two conditions stays the second', async ({ app, window }) => {
    await load(app, window);
    const conditions = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another condition"]') });
    await expect(conditions).toHaveCount(2);

    await conditions.nth(1).click();
    await expect(window.locator('#condition-attribute')).toHaveValue(/domainname/);

    const before = withoutWhitespace(await editorText(window));
    await window.getByRole('button', { name: 'Parse' }).click();

    await expect(selectedRow(window)).toHaveCount(1);
    await expect(conditions.nth(1)).toHaveClass(/selected/);
    await expect(conditions.nth(0)).not.toHaveClass(/selected/);
    await expect(window.locator('#condition-attribute')).toHaveValue(/domainname/);
    // The form that opened by itself did not change the query
    expect(withoutWhitespace(await editorText(window))).toBe(before);
  });

  test('collapsing the link-entity selects it when the selected node is inside it, and only then', async ({ app, window }) => {
    await load(app, window);
    const collapse = window.locator('.tree-row', { hasText: 'businessunit' }).locator('.expand-icon');
    const attributeRows = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
    await expect(attributeRows).toHaveCount(3);

    // Another branch is selected: the selection stays
    await attributeRows.nth(1).click();
    await collapse.click();
    await expect(attributeRows).toHaveCount(2);
    await expect(selectedRow(window)).toContainText('domainname');

    // A node inside the link-entity is selected: the link-entity gets the selection
    await collapse.click();
    await expect(attributeRows).toHaveCount(3);
    await attributeRows.nth(2).click();
    await expect(selectedRow(window)).toHaveCount(1);
    await collapse.click();
    await expect(attributeRows).toHaveCount(2);
    await expect(selectedRow(window)).toHaveCount(1);
    await expect(selectedRow(window)).toContainText('businessunit');
    await expect(window.locator('#link-alias')).toBeVisible();

    // The first child of the entity: the selection goes to the entity
    await treeRow(window, 'fullname').first().click();
    await deleteButton(window).click();
    await expect(selectedRow(window)).toHaveCount(1);
    await expect(selectedRow(window)).toContainText('systemuser');
    await expect(window.locator('#entity-name')).toBeVisible();
    await expect(treeRow(window, 'fullname')).toHaveCount(0);
  });

  test('Parse keeps the selected condition: the second of two conditions stays the second', async ({ app, window }) => {
    await load(app, window);
    const conditions = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another condition"]') });
    await expect(conditions).toHaveCount(2);

    await conditions.nth(1).click();
    await expect(window.locator('#condition-attribute')).toHaveValue(/domainname/);

    const before = withoutWhitespace(await editorText(window));
    await window.getByRole('button', { name: 'Parse' }).click();

    await expect(selectedRow(window)).toHaveCount(1);
    await expect(conditions.nth(1)).toHaveClass(/selected/);
    await expect(conditions.nth(0)).not.toHaveClass(/selected/);
    await expect(window.locator('#condition-attribute')).toHaveValue(/domainname/);
    // The form that opened by itself did not change the query
    expect(withoutWhitespace(await editorText(window))).toBe(before);
  });

  test('collapsing the link-entity selects it when the selected node is inside it, and only then', async ({ app, window }) => {
    await load(app, window);
    const linkRow = window.locator('.tree-row', { hasText: 'businessunit' });
    const collapse = linkRow.locator('.expand-icon');

    // Another branch is selected: the selection stays
    await treeRow(window, 'domainname').first().click();
    await collapse.click();
    await expect(treeRow(window, 'name').filter({ hasNotText: /fullname|domainname|systemuser|businessunit/ })).toHaveCount(0);
    await expect(selectedRow(window)).toContainText('domainname');

    // A node inside the link-entity is selected: the link-entity gets the selection
    await collapse.click();
    await window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') }).nth(2).click();
    await expect(selectedRow(window)).toContainText('name');
    await collapse.click();
    await expect(selectedRow(window)).toHaveCount(1);
    await expect(selectedRow(window)).toContainText('businessunit');
    await expect(window.locator('#link-alias')).toBeVisible();
    await expect(window.getByText('no data')).toHaveCount(0);
  });
});
