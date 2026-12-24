import { Page } from '@playwright/test';
import { loadQuery, nodeRow, pressHistory, treeRow } from '../support/builder';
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
    await expect(window.getByText('no data')).toHaveCount(0);
  });
});

// The number in Top and the multi-value condition have forms that could write when they open
const variedQuery =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname" alias="n"/><order attribute="fullname"/>' +
  '<filter type="or"><condition attribute="fullname" operator="not-null"/>' +
  '<condition attribute="domainname" operator="in"><value>a</value><value>b</value></condition></filter>' +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu" link-type="outer">' +
  '<all-attributes/></link-entity></entity></fetch>';

test.describe('PER-247 selecting a node does not change the query', () => {
  test('every node is selected with a click and with the keys, and the XML and the history stay', async ({ app, window }) => {
    const editor = async () => withoutWhitespace(await editorText(window));
    const empty = await editor();
    await loadQuery(app, window, variedQuery);
    await expect(treeRow(window, 'domainname').first()).toBeVisible();
    const loaded = await editor();

    const rows = window.locator('.tree-row');
    const count = await rows.count();
    expect(count).toBeGreaterThan(9);
    for (let index = 0; index < count; index++) {
      await rows.nth(index).click();
      await expect(rows.nth(index)).toHaveClass(/selected/);
    }
    await window.keyboard.press('Home');
    await expect(rows.nth(0)).toHaveClass(/selected/);
    for (let index = 1; index < count; index++) {
      await window.keyboard.press('ArrowDown');
      await expect(rows.nth(index)).toHaveClass(/selected/);
    }
    expect(await editor()).toBe(loaded);

    // The load is the only step: one Undo is enough to leave the loaded query
    await pressHistory(window, 'undo');
    await expect.poll(editor).toBe(empty);
  });
});
