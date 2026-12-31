import { Locator, Page } from '@playwright/test';
import { chooseOption, loadQuery, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const baseQuery = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

/** The rows of all filters, in tree order: the outer filter first, then the one nested in it. */
const filterRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another filter"]') });

/** The rows of all conditions, in tree order. */
const conditionRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another condition"]') });

async function setColumn(window: Page, partOfName: string, optionName: RegExp): Promise<void> {
  await window.locator('#condition-attribute').fill(partOfName);
  await window.getByRole('option', { name: optionName }).click();
}

test.describe('PER-140 a filter can be added under a filter from the tree', () => {
  test('the quick actions of a filter are Condition, Filter and Link', async ({ app, window }) => {
    await loadQuery(app, window, baseQuery);
    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();
    await filterRows(window).first().click();

    const actions = window.getByRole('group', { name: 'Add child node' }).getByRole('button');
    await expect(actions).toHaveCount(3);
    await expect(actions.nth(0)).toHaveAccessibleName('Add condition');
    await expect(actions.nth(1)).toHaveAccessibleName('Add filter');
    await expect(actions.nth(2)).toHaveAccessibleName('Add link');
  });

  test('an or filter with a nested filter is built in the tree, shows in the XML and runs on the sandbox', async ({ app, window }) => {
    await loadQuery(app, window, baseQuery);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    // The outer filter comes with an empty condition, which is selected
    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();
    await expect(conditionRows(window)).toHaveCount(1);
    await setColumn(window, 'fullna', /^fullname/);
    await window.locator('#string-value').fill('no-such-user-for-per-140');

    await filterRows(window).first().click();
    await chooseOption(window, 'filter-type', 'Or');

    // The nested filter comes with its own empty condition, which is selected
    await window.getByRole('button', { name: 'Add filter' }).click();
    await expect(filterRows(window)).toHaveCount(2);
    await expect(conditionRows(window)).toHaveCount(2);
    await setColumn(window, 'fullna', /^fullname/);
    await chooseOption(window, 'string-operator', 'Not Null');

    // The nested filter stands after the condition of its parent and has no type
    const expected =
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
      '<filter type="or"><condition attribute="fullname" operator="eq" value="no-such-user-for-per-140"/>' +
      '<filter><condition attribute="fullname" operator="not-null"/></filter>' +
      '</filter></entity></fetch>';
    await expect.poll(async () => withoutWhitespace(await editorText(window)), { timeout: METADATA_WAIT })
      .toBe(withoutWhitespace(expected));

    // The first condition matches nobody, the nested one matches every user: the "or" returns rows
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: METADATA_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});
