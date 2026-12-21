import { Locator, Page } from '@playwright/test';
import { chooseOption, errorText, loadQuery, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const linkRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another link entity"]') });
const filterRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another filter"]') });
const actionsOf = (window: Page): Locator => window.getByRole('group', { name: 'Add child node' }).getByRole('button');

const FILTER_TYPES = ['any', 'not any', 'all', 'not all'];
const JOIN_TYPES = ['Default', 'inner', 'outer', 'exists', 'in', 'matchfirstrowusingcrossapply'];

const businessUnitLink = (type: string, body = '') =>
  `<link-entity name="businessunit" from="businessunitid" to="businessunitid"${type ? ` link-type="${type}"` : ''}>${body}</link-entity>`;
const systemUserQuery = (children: string) =>
  `<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>${children}</entity></fetch>`;
const nameNotNull = '<filter><condition attribute="name" operator="not-null"/></filter>';

/** The first line of every option of the open list: the label, without its description. */
async function optionLabels(window: Page): Promise<string[]> {
  const options = window.getByRole('option');
  await expect(options.first()).toBeVisible();
  return (await options.allInnerTexts()).map(text => text.split('\n')[0].trim());
}

async function openLinkTypes(window: Page): Promise<string[]> {
  await window.locator('#link-type').click();
  return optionLabels(window);
}

async function setColumn(window: Page, partOfName: string, optionName: RegExp): Promise<void> {
  await window.locator('#condition-attribute').fill(partOfName);
  await window.getByRole('option', { name: optionName }).click();
}

test.describe('PER-70, PER-154 a link inside a filter, and the link types that fit where the link sits', () => {
  test('Filter > Link with a filter inside is built in the tree, gets the type any, and runs', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(''));
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();
    // The filter comes with an empty condition, which is selected: the link is the only content of the filter here
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await filterRows(window).first().click();
    await expect(actionsOf(window)).toHaveCount(3);
    await expect(actionsOf(window).nth(2)).toHaveAccessibleName('Add link');
    await actionsOf(window).nth(2).click();

    await expect(window.locator('#link-type')).toContainText('any');
    await expect(window.locator('#link-type-note')).toHaveText('Returns no columns of this table, only filters the parent rows');
    await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'Relationships' }).click();
    await window.locator('#link-entity-name').click();
    await window.locator('[data-link-option^="N:1:"]', { hasText: 'businessunit' }).first().click({ timeout: METADATA_WAIT });

    // A link that only filters offers a filter and a link, and no column or order
    await expect(actionsOf(window)).toHaveCount(2);
    await expect(actionsOf(window).nth(0)).toHaveAccessibleName('Add filter');
    await expect(actionsOf(window).nth(1)).toHaveAccessibleName('Add link');
    await actionsOf(window).nth(0).click();
    await setColumn(window, 'nam', /^name/);
    await chooseOption(window, 'string-operator', 'Not Null');

    const expected = '<filter><link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="any">' +
      nameNotNull + '</link-entity></filter>';
    await expect.poll(async () => withoutWhitespace(await editorText(window)), { timeout: METADATA_WAIT })
      .toContain(withoutWhitespace(expected));
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('the list of a link in a filter has the four filter types, and no link outside a filter has any of them', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(`<filter>${businessUnitLink('any', nameNotNull)}</filter>${businessUnitLink('')}`));
    await expect(linkRows(window)).toHaveCount(2);

    await linkRows(window).nth(1).click();
    expect(await openLinkTypes(window)).toEqual(FILTER_TYPES);
    await window.keyboard.press('Escape');

    await linkRows(window).nth(0).click();
    expect(await openLinkTypes(window)).toEqual(JOIN_TYPES);
    await window.keyboard.press('Escape');
  });

  test('inner in a filter and any under a link-entity are errors that turn Execute off, and the right type clears them', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(
      `<filter>${businessUnitLink('inner', nameNotNull)}</filter>` +
      `<link-entity name="systemuser" from="businessunitid" to="businessunitid" link-type="outer" alias="u">` +
      `<link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="any" alias="b"/></link-entity>`));
    await expect(linkRows(window)).toHaveCount(3);
    await expect(execute(window)).toBeDisabled({ timeout: METADATA_WAIT });

    const inFilter = linkRows(window).nth(2);
    const underLink = linkRows(window).nth(1);
    expect(await errorText(window, inFilter))
      .toContain("Link type 'inner' does not work inside a filter. Use any, not any, all or not all.");
    // The tooltip of the first icon stays open while the mouse is on it: move away, then wait for it to close
    await window.mouse.move(5, 5);
    await expect(window.getByRole('tooltip').filter({ hasNotText: 'Load the XML into the query tree' })).toHaveCount(0);
    expect(await errorText(window, underLink))
      .toContain("Link type 'any' does not work under another link-entity. Pick another type, or add the link under a Filter.");

    // The wrong type stays in the list as its first item, with the reason; another pick removes it
    await inFilter.click();
    await expect(window.locator('#error-link-type')).toBeVisible();
    expect((await openLinkTypes(window))[0]).toBe('inner');
    await window.getByRole('option', { name: /^not any\b/ }).click();
    await expect(inFilter.locator('.error-icon')).toHaveCount(0);
    await expect(window.locator('#error-link-type')).toHaveCount(0);

    await expect(execute(window)).toBeDisabled();
    await underLink.click();
    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^outer\b/ }).click();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });

  test('a column in a link that only filters is an error and has no "Add another"; changing the type of the link clears it', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(businessUnitLink('any', '<attribute name="name"/>')));
    const column = treeRow(window, 'name').last();

    await expect(execute(window)).toBeDisabled({ timeout: METADATA_WAIT });
    expect(await errorText(window, column))
      .toContain("Attribute is not allowed here: the link to 'businessunit' only filters the parent rows.");
    await expect(column.locator('button[aria-label="Add another attribute"]')).toHaveCount(0);

    await column.click();
    await expect(window.locator('app-unplaced-errors'))
      .toContainText("Attribute is not allowed here: the link to 'businessunit' only filters the parent rows. Delete this node.");

    await linkRows(window).first().click();
    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^outer\b/ }).click();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });
});

test.describe('PER-212, PER-197 the panel of All Attributes shows the error of its node', () => {
  const panel = (window: Page): Locator => window.locator('app-all-attributes-form');

  test('in a link that only filters the panel shows the error instead of the note, and the note is back when the type changes', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(businessUnitLink('any', '<all-attributes/>')));
    const allAttributes = treeRow(window, 'All Attributes');

    await allAttributes.click();
    await expect(panel(window))
      .toContainText("All Attributes is not allowed here: the link to 'businessunit' only filters the parent rows. Delete this node.", { timeout: METADATA_WAIT });
    await expect(panel(window)).not.toContainText('Returns all columns of this entity.');

    await linkRows(window).first().click();
    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^outer\b/ }).click();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });

    await allAttributes.click();
    await expect(panel(window)).toContainText('Returns all columns of this entity.');
    await expect(panel(window)).not.toContainText('not allowed here');
  });

  test('under the entity the panel keeps the note', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><all-attributes/></entity></fetch>');

    await treeRow(window, 'All Attributes').click();
    await expect(panel(window)).toHaveText('Returns all columns of this entity.');
  });
});
