import { Locator, Page } from '@playwright/test';
import { loadQuery, setSkipValidation } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const attributeRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
const linkRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another link entity"]') });

const link = (alias: string, attributes = '') =>
  `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="${alias}">${attributes}</link-entity>`;
const accountQuery = (children: string, entityAttributes = '') =>
  `<fetch top="5"><entity name="account"${entityAttributes}>${children}</entity></fetch>`;

async function expectError(row: Locator, text?: string): Promise<void> {
  await expect(row.locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
  if (text) {
    await row.locator('.error-icon').hover();
    await expect(row.page().getByText(text)).toBeVisible();
  }
}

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
    await expectError(linkRows(window).nth(0), "The alias 'c' is already used by another entity or link-entity");
    await expectError(linkRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same alias on two attributes marks both, Skip validation opens Execute, and a new alias clears both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="x"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectError(attributeRows(window).nth(0),
      "The column name 'x' is used by another attribute; column names must be unique in the query");
    await expectError(attributeRows(window).nth(1));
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
    await expectError(attributeRows(window).nth(0));

    await attributeRows(window).nth(1).click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();

    await expect(attributeRows(window)).toHaveCount(1);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('an alias that equals the name of another column marks both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name"/><attribute name="accountnumber" alias="name"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectError(attributeRows(window).nth(0));
    await expectError(attributeRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same attribute twice with the same alias is an error', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="name" alias="x"/>'));

    await expectError(attributeRows(window).nth(0));
    await expectError(attributeRows(window).nth(1));
    await expect(execute(window)).toBeDisabled();
  });

  test('the same alias on a link-entity and an attribute of another link-entity: both aliases are marked', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(
      link('c', '<attribute name="fullname" alias="n"/>') + link('d', '<attribute name="lastname" alias="n"/>')));

    await expectError(attributeRows(window).nth(0));
    await expectError(attributeRows(window).nth(1));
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
