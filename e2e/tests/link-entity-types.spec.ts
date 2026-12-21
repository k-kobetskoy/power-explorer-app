import { Locator, Page } from '@playwright/test';
import { expectWarning, loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const attributeRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
const linkRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another link entity"]') });

const businessUnitLink = (attributes = '', extra = '') =>
  `<link-entity name="businessunit" from="businessunitid" to="businessunitid"${extra}>${attributes}</link-entity>`;
const systemUserQuery = (children: string) =>
  `<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>${children}</entity></fetch>`;

test.describe('PER-149 link-entity types, empty From and To, and the limit of 15', () => {
  test('a column of an exists link and a link without From and To are warned about, and Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(
      businessUnitLink('<attribute name="name"/>', ' link-type="exists"') + '<link-entity name="team"/>'));

    await expect(linkRows(window)).toHaveCount(2);
    await expectWarning(window, attributeRows(window).nth(1),
      "A link-entity of type 'exists' cannot return columns: Dataverse rejects a query that selects them");
    await expectWarning(window, linkRows(window).nth(1),
      'From and To are empty: this works only when a system many-to-many relationship links the two tables');
    await expect(attributeRows(window).nth(0).locator('.warning-icon')).toHaveCount(0);
    await expect(linkRows(window).nth(0).locator('.warning-icon')).toHaveCount(0);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('the 16th link-entity is warned about and Execute stays on; deleting a link clears the warning', async ({ app, window }) => {
    const links = Array.from({ length: 16 }, (_, i) => businessUnitLink('', ` alias="b${i + 1}"`)).join('');
    await loadQuery(app, window, systemUserQuery(links));

    await expect(linkRows(window)).toHaveCount(16);
    await expectWarning(window, linkRows(window).nth(15), 'The query has 16 link-entities; Dataverse allows at most 15');
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(1);
    await expect(execute(window)).toBeEnabled();

    await linkRows(window).nth(15).click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await expect(linkRows(window)).toHaveCount(15);
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0);
  });

  test('the form says that exists returns no columns, and the line goes with the type', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(
      businessUnitLink('', ' alias="a" link-type="exists"') + businessUnitLink('', ' alias="b" link-type="inner"')));
    const note = window.locator('#link-type-note');

    await linkRows(window).nth(0).click();
    await expect(note).toHaveText('Returns no columns of this table, only filters the parent rows');

    await linkRows(window).nth(1).click();
    await expect(window.locator('#link-type')).toBeVisible();
    await expect(note).toHaveCount(0);

    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^in\b/ }).first().click();
    await expect(note).toBeVisible();

    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^outer\b/ }).first().click();
    await expect(note).toHaveCount(0);
  });

  test('a matchfirstrowusingcrossapply link fills its named column, which Dataverse returns without the alias prefix', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(
      businessUnitLink('<attribute name="name"/>', ' link-type="matchfirstrowusingcrossapply"')));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);

    const names = await window.locator('.header-name').allInnerTexts();
    expect(names).toContain('businessunit.name');
    // The key that Dataverse returns would show as a column of its own if it was not mapped
    expect(names).not.toContain('Name');

    const index = names.indexOf('businessunit.name');
    const cell = window.locator('tr.result-row').first().locator('td.result-cell').nth(index);
    await expect(cell).not.toHaveClass(/empty-cell/);
    expect((await cell.innerText()).trim()).not.toBe('');
  });
});

test.describe('PER-209 (PER-191) the columns of a matchfirstrowusingcrossapply link in the result table', () => {
  test('<all-attributes/> under such a link shows its columns under the link, not among the main entity', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(
      businessUnitLink('<all-attributes/>', ' link-type="matchfirstrowusingcrossapply"')));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);

    const names = await window.locator('.header-name').allInnerTexts();
    expect(names).toContain('businessunit.name');
    expect(names).toContain('businessunit.businessunitid');
    // The raw keys of the response, which the link block takes before the main entity can
    expect(names).not.toContain('Name');
    expect(names).not.toContain('BusinessUnitId');
    expect(names.indexOf('businessunit.name')).toBeGreaterThan(names.indexOf('Full Name'));

    const cell = window.locator('tr.result-row').first().locator('td.result-cell').nth(names.indexOf('businessunit.name'));
    await expect(cell).not.toHaveClass(/empty-cell/);
    expect((await cell.innerText()).trim()).not.toBe('');
  });
});
