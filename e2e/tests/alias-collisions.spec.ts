import { Locator, Page } from '@playwright/test';
import { expectError, loadQuery, setSkipValidation } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const attributeRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
const linkRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another link entity"]') });

const link = (alias: string, attributes = '') =>
  `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="${alias}">${attributes}</link-entity>`;
const accountQuery = (children: string, entityAttributes = '') =>
  `<fetch top="5"><entity name="account"${entityAttributes}>${children}</entity></fetch>`;

async function expectNoMark(window: Page): Promise<void> {
  await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0);
}

test.describe('PER-69, PER-167 colliding aliases and column names are errors', () => {
  test('the same alias on two link-entities marks both and turns Execute off', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(
      `<attribute name="name"/>${link('c', '<attribute name="fullname"/>')}${link('c', '<attribute name="lastname"/>')}`));

    await expect(linkRows(window)).toHaveCount(2);
    await expectError(window, linkRows(window).nth(0), "The alias 'c' is already used by another entity or link-entity");
    await expectError(window, linkRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same alias on two attributes marks both, Skip validation opens Execute, and a new alias clears both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="x"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectError(window, attributeRows(window).nth(0),
      "The column name 'x' is used by another attribute; column names must be unique in the query");
    await expectError(window, attributeRows(window).nth(1));
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0);
    await expect(execute(window)).toBeDisabled();

    await setSkipValidation(window, true);
    await expect(execute(window)).toBeEnabled();
    await setSkipValidation(window, false);
    await expect(execute(window)).toBeDisabled();

    await attributeRows(window).nth(1).click();
    await window.locator('#attribute-alias').fill('y');
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('deleting one of two attributes with the same alias clears the other', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="x"/>'));
    await expectError(window, attributeRows(window).nth(0));

    await attributeRows(window).nth(1).click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();

    await expect(attributeRows(window)).toHaveCount(1);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('an alias that equals the name of another column marks both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name"/><attribute name="accountnumber" alias="name"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectError(window, attributeRows(window).nth(0));
    await expectError(window, attributeRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same attribute twice with the same alias is an error', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="name" alias="x"/>'));

    await expectError(window, attributeRows(window).nth(0));
    await expectError(window, attributeRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same alias on a link-entity and an attribute of another link-entity: both aliases are marked', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(
      link('c', '<attribute name="fullname" alias="n"/>') + link('d', '<attribute name="lastname" alias="n"/>')));

    await expectError(window, attributeRows(window).nth(0));
    await expectError(window, attributeRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });
});

// Dataverse accepts these (checked on the sandbox, PER-167), so they must not block Execute
test.describe('PER-167 what Dataverse accepts is not blocked', () => {
  test('different aliases give no mark', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="y"/>'));
    await expectNoMark(window);
  });

  test('an attribute alias equal to a link-entity alias gives no mark', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(`<attribute name="name" alias="c"/>${link('c', '<attribute name="fullname"/>')}`));
    await expectNoMark(window);
  });

  test('the alias of the entity equal to the alias of a link-entity gives no mark', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(`<attribute name="name"/>${link('c', '<attribute name="fullname"/>')}`, ' alias="c"'));
    await expectNoMark(window);
  });

  test('the same attribute twice without an alias stays a warning and does not block Execute', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name"/><attribute name="name"/>'));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(attributeRows(window).nth(0).locator('.warning-icon')).toBeVisible();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });

  test('in an aggregate query an alias equal to another attribute name or to its own column gives no mark', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch aggregate="true"><entity name="account">' +
      '<attribute name="statecode" alias="g" groupby="true"/>' +
      '<attribute name="accountid" alias="statecode" aggregate="count"/>' +
      '<attribute name="name" alias="name" groupby="true"/></entity></fetch>');
    await expectNoMark(window);
  });
});

// Dataverse names the columns of such a link without a prefix (sandbox, PER-149), so they can collide with the main entity
test.describe('PER-209 (PER-190) columns of a matchfirstrowusingcrossapply link', () => {
  const crossApply = (attributes: string, type = 'matchfirstrowusingcrossapply') =>
    `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="${type}">${attributes}</link-entity>`;
  const columnMessage = (name: string) => `The column name '${name}' is used by another attribute; column names must be unique in the query`;

  test('a column named like a column of the main entity marks both, and a plain link with the same column gives no mark', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(`<attribute name="description"/>${crossApply('<attribute name="description"/>')}`));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectError(window, attributeRows(window).nth(0), columnMessage('description'));
    await expectError(window, attributeRows(window).nth(1), columnMessage('description'));
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, accountQuery(`<attribute name="description"/>${crossApply('<attribute name="description"/>', 'inner')}`));
    await expectNoMark(window);
  });

  test('a column named like the primary key of the main entity is marked although the key is not selected', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="businessunit"><attribute name="name"/>' +
      '<link-entity name="systemuser" from="businessunitid" to="businessunitid" link-type="matchfirstrowusingcrossapply">' +
      '<attribute name="businessunitid"/></link-entity></entity></fetch>');

    await expectError(window, attributeRows(window).nth(1),
      "The column name 'businessunitid' is the primary key of the main entity, which Dataverse returns on its own; column names must be unique in the query");
    await expect(attributeRows(window).nth(0).locator('.error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeDisabled();
  });

  test('the same column of two such links marks both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(crossApply('<attribute name="fullname"/>') + crossApply('<attribute name="fullname"/>')));

    await expectError(window, attributeRows(window).nth(0), columnMessage('fullname'));
    await expectError(window, attributeRows(window).nth(1), columnMessage('fullname'));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same column twice in one such link stays a warning', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(crossApply('<attribute name="fullname"/><attribute name="fullname"/>')));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(attributeRows(window).nth(0).locator('.warning-icon')).toBeVisible();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });

  test('an alias on a column of such a link is an error of that column', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(crossApply('<attribute name="fullname" alias="n"/>')));

    await expectError(window, attributeRows(window).nth(0),
      "A link-entity of type 'matchfirstrowusingcrossapply' does not accept an alias on its columns: Dataverse rejects the query");
    await expect(execute(window)).toBeDisabled();
  });

  test('changing the link type in the form takes the errors off, and changing it back brings them back', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(
      `<attribute name="description"/>${crossApply('<attribute name="description"/><attribute name="fullname" alias="n"/>')}`));
    await expectError(window, attributeRows(window).nth(0));
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(3);

    await linkRows(window).nth(0).click();
    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^inner\b/ }).first().click();
    await expectNoMark(window);

    await window.locator('#link-type').click();
    await window.getByRole('option', { name: /^matchfirstrowusingcrossapply\b/ }).first().click();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(3);
    await expect(execute(window)).toBeDisabled();
  });
});

// Dataverse adds the primary key of the main entity only to an ordinary query (sandbox, PER-223)
test.describe('PER-223 a cross-apply column named like the primary key in a distinct or an aggregate query', () => {
  const businessUnit = (fetchAttributes: string, children: string) =>
    `<fetch${fetchAttributes}><entity name="businessunit">${children}</entity></fetch>`;
  const crossApplyLink = (columns: string) =>
    `<link-entity name="systemuser" from="businessunitid" to="businessunitid" link-type="matchfirstrowusingcrossapply">${columns}</link-entity>`;

  async function expectRuns(window: Page): Promise<void> {
    const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: RESULT_WAIT });
    await execute(window).click();
    expect((await answer).ok()).toBe(true);
    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
  }

  test('the key column is an error in an ordinary query and is not marked in a distinct one, which runs', async ({ app, window }) => {
    const children = `<attribute name="name"/>${crossApplyLink('<attribute name="businessunitid"/>')}`;

    await loadQuery(app, window, businessUnit(' top="2"', children));
    await expectError(window, attributeRows(window).nth(1), "The column name 'businessunitid' is the primary key of the main entity");
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, businessUnit(' distinct="true" top="2"', children));
    await expectNoMark(window);
    await expectRuns(window);
  });

  test('a count column with an alias is not marked in an aggregate query and runs, any other aliased column still is', async ({ app, window }) => {
    const group = '<attribute name="name" alias="n" groupby="true"/>';

    await loadQuery(app, window, businessUnit(' aggregate="true"', group + crossApplyLink('<attribute name="businessunitid" alias="c" aggregate="count"/>')));
    await expectNoMark(window);
    await expectRuns(window);

    await loadQuery(app, window, businessUnit(' aggregate="true"', group + crossApplyLink('<attribute name="fullname" alias="f" groupby="true"/>')));
    await expectError(window, attributeRows(window).nth(1),
      "A link-entity of type 'matchfirstrowusingcrossapply' does not accept an alias on its columns: Dataverse rejects the query");
    await expect(execute(window)).toBeDisabled();
  });
});
