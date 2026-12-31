import { Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const baseQuery = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));

const quickFind = (window: Page) => field(window, 'is-quick-find-fields-checkbox');
const applyLimit = (window: Page) => field(window, 'override-quick-find-record-limit-enabled-checkbox');
const bypassLimit = (window: Page) => field(window, 'override-quick-find-record-limit-disabled-checkbox');

/** Adds a filter under the entity and selects it, so that its form is shown. */
async function newFilterSelected(app: Parameters<typeof loadQuery>[0], window: Page): Promise<void> {
  await loadQuery(app, window, baseQuery);
  await treeRow(window, 'systemuser').first().click();
  await window.getByRole('button', { name: 'Add filter' }).click();
  await nodeRow(window, 'filter').click();
  await expect(field(window, 'filter-type')).toBeVisible();
}

async function execute(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
}

test.describe('PER-141 filter type and quick find flags', () => {
  test('a new filter shows And and "and" in the tree and writes no type; Or and back write the type', async ({ app, window }) => {
    await newFilterSelected(app, window);

    await expect(field(window, 'filter-type')).toContainText('And');
    await expect(nodeRow(window, 'filter')).toContainText('and');
    await expect(nodeRow(window, 'filter')).not.toContainText('Filter');
    expect(await renderedXml(window)).toContain('<filter>');
    expect(await renderedXml(window)).not.toContain('type=');

    await chooseOption(window, 'filter-type', 'Or');
    await expect(nodeRow(window, 'filter')).toContainText('or');
    await expect.poll(() => renderedXml(window)).toContain('<filtertype="or">');

    await chooseOption(window, 'filter-type', 'And');
    await expect(nodeRow(window, 'filter')).toContainText('and');
    await expect.poll(() => renderedXml(window)).toContain('<filtertype="and">');
  });

  test('a filter that comes from the XML without a type shows And and keeps the XML as it is', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter><condition attribute="fullname" operator="not-null"/></filter></entity></fetch>');
    await nodeRow(window, 'filter').click();

    await expect(field(window, 'filter-type')).toContainText('And');
    await expect(nodeRow(window, 'filter')).toContainText('and');
    expect(await renderedXml(window)).not.toContain('type=');
  });

  test('the override flags follow Is quick find, exclude each other and are cleared with it', async ({ app, window }) => {
    await newFilterSelected(app, window);

    // Is quick find is off: both overrides are unavailable and nothing is written
    await expect(quickFind(window)).toHaveAttribute('aria-checked', 'false');
    await expect(applyLimit(window)).toBeDisabled();
    await expect(bypassLimit(window)).toBeDisabled();
    expect(await renderedXml(window)).not.toContain('quickfind');

    await quickFind(window).click();
    await expect(applyLimit(window)).toBeEnabled();
    await expect(bypassLimit(window)).toBeEnabled();
    await expect.poll(() => renderedXml(window)).toContain('isquickfindfields="true"');

    await applyLimit(window).click();
    await expect.poll(() => renderedXml(window)).toContain('overridequickfindrecordlimitenabled="true"');

    // The second override takes the first one off
    await bypassLimit(window).click();
    await expect(applyLimit(window)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => renderedXml(window)).toContain('overridequickfindrecordlimitdisabled="true"');
    expect(await renderedXml(window)).not.toContain('overridequickfindrecordlimitenabled');

    // Turning Is quick find off clears the override and locks both
    await quickFind(window).click();
    await expect(bypassLimit(window)).toHaveAttribute('aria-checked', 'false');
    await expect(applyLimit(window)).toBeDisabled();
    await expect(bypassLimit(window)).toBeDisabled();
    await expect.poll(() => renderedXml(window)).not.toContain('quickfind');
  });

  test('Undo and Redo that turn off a focused override move the focus to Is quick find (PER-389)', async ({ app, window }) => {
    await newFilterSelected(app, window);

    for (const override of [applyLimit(window), bypassLimit(window)]) {
      await quickFind(window).click();
      await override.focus();
      await window.keyboard.press('ControlOrMeta+Z');
      await expect(override).toBeDisabled();
      await expect(quickFind(window)).toBeFocused();

      // On, off by a click and on again by Undo, so that Redo is what turns the override off
      await window.keyboard.press('ControlOrMeta+Y');
      await quickFind(window).click();
      await window.keyboard.press('ControlOrMeta+Z');
      await override.focus();
      await window.keyboard.press('ControlOrMeta+Y');
      await expect(override).toBeDisabled();
      await expect(quickFind(window)).toBeFocused();
    }
  });

  test('an override in the XML without Is quick find stays checked and available until it is cleared', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter overridequickfindrecordlimitdisabled="true"><condition attribute="fullname" operator="not-null"/></filter></entity></fetch>');
    await nodeRow(window, 'filter').click();

    await expect(bypassLimit(window)).toHaveAttribute('aria-checked', 'true');
    await expect(bypassLimit(window)).toBeEnabled();
    await expect(applyLimit(window)).toBeDisabled();
    await expect(quickFind(window)).toHaveAttribute('aria-checked', 'false');
    // Opening the form changed nothing
    expect(await renderedXml(window)).toContain('overridequickfindrecordlimitdisabled="true"');

    await bypassLimit(window).click();
    await expect(bypassLimit(window)).toBeDisabled();
    await expect.poll(() => renderedXml(window)).not.toContain('overridequickfindrecordlimitdisabled');
  });

  test('both overrides in the XML are shown as checked and either can be cleared', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter overridequickfindrecordlimitenabled="true" overridequickfindrecordlimitdisabled="true"><condition attribute="fullname" operator="not-null"/></filter></entity></fetch>');
    await nodeRow(window, 'filter').click();

    await expect(applyLimit(window)).toHaveAttribute('aria-checked', 'true');
    await expect(bypassLimit(window)).toHaveAttribute('aria-checked', 'true');
    await expect(applyLimit(window)).toBeEnabled();
    await expect(bypassLimit(window)).toBeEnabled();

    await applyLimit(window).click();
    await expect(applyLimit(window)).toHaveAttribute('aria-checked', 'false');
    await expect(bypassLimit(window)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => renderedXml(window)).toContain('overridequickfindrecordlimitdisabled="true"');
  });

  // One condition matches every user and the other matches nobody: "and" returns nothing, "or" returns the users
  const twoConditions = (type: string) =>
    `<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter${type}>` +
    '<condition attribute="fullname" operator="not-null"/>' +
    '<condition attribute="fullname" operator="eq" value="no-such-user-for-per-141"/>' +
    '</filter></entity></fetch>';

  for (const type of ['', ' type="and"']) {
    test(`on the sandbox the filter${type || ' without a type'} returns nothing for a condition that matches every user and one that matches nobody`, async ({ app, window }) => {
      await loadQuery(app, window, twoConditions(type));
      await expect(treeRow(window, 'fullname').first()).toBeVisible({ timeout: METADATA_WAIT });
      await execute(window);

      await expect(window.locator('.no-data-message p', { hasText: /^\s*No results\s*$/ })).toBeVisible({ timeout: METADATA_WAIT });
      await expect(window.locator('.error-message')).toHaveCount(0);
      await expect(window.locator('tr.result-row')).toHaveCount(0);
    });
  }

  test('on the sandbox the same two conditions in an "or" filter return the users', async ({ app, window }) => {
    await loadQuery(app, window, twoConditions(' type="or"'));
    await expect(treeRow(window, 'fullname').first()).toBeVisible({ timeout: METADATA_WAIT });
    await execute(window);

    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: METADATA_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});
