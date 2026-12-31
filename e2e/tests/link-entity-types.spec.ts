import { ElectronApplication, Locator, Page } from '@playwright/test';
import { chooseOption, expectError, expectWarning, loadQuery, nodeRow, runSystemUserQuery, setSkipValidation } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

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

test.describe('PER-409 columns and an order in a link nested in a subquery', () => {
  const organizationLink = (children: string) =>
    `<link-entity name="organization" from="organizationid" to="organizationid">${children}</link-entity>`;
  const refusal = (node: string, type: string) =>
    `${node} is not allowed here: the link to 'organization' is inside a link of type '${type}'.`;

  test('an attribute and an order there are errors under exists, in and cross apply, and inner clears them', async ({ app, window }) => {
    await loadQuery(app, window, systemUserQuery(businessUnitLink(
      organizationLink('<attribute name="name"/><order attribute="name"/>'), ' alias="b" link-type="exists"')));
    const attributeRow = attributeRows(window).nth(1);
    const orderRow = nodeRow(window, 'order');

    for (const type of ['exists', 'in', 'matchfirstrowusingcrossapply']) {
      if (type !== 'exists') {
        await linkRows(window).nth(0).click();
        await chooseOption(window, 'link-type', new RegExp(`^${type}\\b`));
      }
      await expectError(window, attributeRow, refusal('Attribute', type));
      await expectError(window, orderRow, refusal('Order', type));
      await expect(execute(window)).toBeDisabled();
    }

    await linkRows(window).nth(0).click();
    await chooseOption(window, 'link-type', /^inner\b/);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('an aggregate query with <all-attributes/> there has no error and runs', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch aggregate="true"><entity name="systemuser">'
      + '<attribute name="systemuserid" aggregate="count" alias="users"/>'
      + businessUnitLink(organizationLink('<all-attributes/>'), ' link-type="exists"')
      + '</entity></fetch>');
    await expect(linkRows(window)).toHaveCount(2);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});

// Execute needs the list of tables, and a mark from the rules of the query does not wait for it
async function waitForTables(app: ElectronApplication, window: Page): Promise<void> {
  await runSystemUserQuery(app, window);
  await window.locator('button.view-tab', { hasText: 'Xml' }).click();
}

test.describe('PER-411, PER-415, PER-430 columns of cross apply links and an order of a direct subquery link', () => {
  const organization = '<link-entity name="organization" from="organizationid" to="organizationid"/>';
  const crossApply = ' link-type="matchfirstrowusingcrossapply"';

  async function expectRejected(window: Page): Promise<void> {
    await expect(execute(window)).toBeDisabled();
    await setSkipValidation(window, true);
    const rejected = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: RESULT_WAIT });
    await execute(window).click();
    expect((await rejected).ok()).toBe(false);
    await window.keyboard.press('Escape');
    await setSkipValidation(window, false);
    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
  }

  async function expectRuns(window: Page): Promise<void> {
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  }

  test('a column next to a nested link is an error, Dataverse rejects it, and deleting the nested link clears it', async ({ app, window }) => {
    await waitForTables(app, window);
    await loadQuery(app, window, systemUserQuery(businessUnitLink('<attribute name="name"/>' + organization, crossApply)));

    await expectError(window, attributeRows(window).nth(1),
      "Attribute is not allowed here: a link of type 'matchfirstrowusingcrossapply' cannot have both columns and a nested link-entity.");
    await expectRejected(window);

    await linkRows(window).nth(1).click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await expect(linkRows(window)).toHaveCount(1);
    await expectRuns(window);
  });

  test('an aggregate query with <all-attributes/> next to a nested link has no error and runs', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch aggregate="true"><entity name="systemuser">'
      + '<attribute name="systemuserid" aggregate="count" alias="users"/>'
      + businessUnitLink('<all-attributes/>' + organization, crossApply)
      + '</entity></fetch>');
    await expect(linkRows(window)).toHaveCount(2);
    await expectRuns(window);
  });

  test('Group by and a function on cross apply columns of an aggregate query are errors, and inner clears them', async ({ app, window }) => {
    const refusal = (use: string) =>
      `A link-entity of type 'matchfirstrowusingcrossapply' cannot use ${use} on its columns: Dataverse rejects the query. `
      + "Change the link type to 'inner' or 'outer', or delete this column";
    await waitForTables(app, window);
    await loadQuery(app, window, '<fetch aggregate="true"><entity name="systemuser">'
      + businessUnitLink('<attribute name="name" alias="unit" groupby="true"/>'
        + '<attribute name="name" alias="units" aggregate="countcolumn"/>', crossApply)
      + '</entity></fetch>');

    await expectError(window, attributeRows(window).nth(0), refusal('groupby'));
    await expectError(window, attributeRows(window).nth(1), refusal("aggregate 'countcolumn'"));
    await expectRejected(window);

    await linkRows(window).nth(0).click();
    await chooseOption(window, 'link-type', /^inner\b/);
    await expectRuns(window);
  });

  test('an order of a direct exists link is an error and its column a warning; without the order Execute is on', async ({ app, window }) => {
    await waitForTables(app, window);
    await loadQuery(app, window, systemUserQuery(
      businessUnitLink('<attribute name="name"/><order attribute="name"/>', ' link-type="exists"')));
    const orderRow = nodeRow(window, 'order');

    await expectError(window, orderRow, "Order is not allowed here: the link to 'businessunit' is of type 'exists'.");
    await expectWarning(window, attributeRows(window).nth(1), "A link-entity of type 'exists' cannot return columns");
    await expectRejected(window);

    await orderRow.click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });
});
