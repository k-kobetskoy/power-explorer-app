import { Locator, Page } from '@playwright/test';
import { expectWarning, loadQuery, nodeRow, treeRow } from '../support/builder';
import { QUERY_REQUEST } from '../support/requests';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const orderRow = (window: Page): Locator => nodeRow(window, 'order');
const conditionRow = (window: Page): Locator => nodeRow(window, 'condition');
const errorIcon = (row: Locator): Locator => row.locator('.error-icon');

const account = (inner: string) => `<fetch top="5"><entity name="account"><attribute name="name"/>${inner}</entity></fetch>`;
const contactLink = '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="inner"><attribute name="fullname"/></link-entity>';
const condition = (attributes: string) => `<filter><condition ${attributes} operator="eq" value="x"/></filter>`;

/** Execute follows the validation of the whole tree, which is complete only after the metadata has arrived. */
async function expectQueryValid(window: Page): Promise<void> {
  await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
}

test.describe('PER-68 the column of an order and of a condition is checked against the metadata', () => {
  test('a mistyped column of an order is an error and Execute is off, picking the column clears both', async ({ app, window }) => {
    await loadQuery(app, window, account('<order attribute="nme"/>'));

    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await orderRow(window).click();
    await window.locator('#order-attribute').fill('nam');
    await window.getByRole('option', { name: /^name\b/ }).first().click();

    await expect(errorIcon(orderRow(window))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('a mistyped column of a condition is an error and Execute is off, picking the column clears both', async ({ app, window }) => {
    await loadQuery(app, window, account(condition('attribute="accountnumbr"')));

    await expect(errorIcon(conditionRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await conditionRow(window).click();
    await window.locator('#condition-attribute').fill('accountnum');
    await window.getByRole('option', { name: /^accountnumber/ }).click();
    // A new column starts without a value, and a condition needs one (PER-64)
    await window.locator('#string-value').fill('x');

    await expect(errorIcon(conditionRow(window))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('a condition with entityname is checked against the columns of that link-entity, not of the main entity', async ({ app, window }) => {
    // lastname exists on contact only, accountnumber on account only
    await loadQuery(app, window, account(contactLink + condition('entityname="c" attribute="lastname"')));
    await expectQueryValid(window);

    await loadQuery(app, window, account(contactLink + condition('entityname="c" attribute="accountnumber"')));
    await expect(errorIcon(conditionRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, account(contactLink + condition('attribute="lastname"')));
    await expect(errorIcon(conditionRow(window))).toBeVisible({ timeout: METADATA_WAIT });
  });

  test('entityname is also taken as the name of the link-entity and as the name of the main entity: Dataverse runs both', async ({ app, window }) => {
    await loadQuery(app, window, account(contactLink + condition('entityname="contact" attribute="lastname"')));
    await expectQueryValid(window);

    await loadQuery(app, window, account(contactLink + condition('entityname="account" attribute="accountnumber"')));
    await expectQueryValid(window);
  });

  test('an entityname that no link-entity answers to is an error', async ({ app, window }) => {
    await loadQuery(app, window, account(contactLink + condition('entityname="nothing" attribute="lastname"')));

    await expect(errorIcon(conditionRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
  });

  test('an order with entityname is checked against that link-entity', async ({ app, window }) => {
    await loadQuery(app, window, account(contactLink + '<order entityname="c" attribute="lastname"/>'));
    await expectQueryValid(window);

    await loadQuery(app, window, account(contactLink + '<order entityname="c" attribute="accountnumber"/>'));
    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
  });

  test('a condition that stands in the XML before its link-entity gets no false error', async ({ app, window }) => {
    await loadQuery(app, window,
      `<fetch top="5"><entity name="account"><attribute name="name"/>${condition('entityname="c" attribute="lastname"')}${contactLink}</entity></fetch>`);

    await expectQueryValid(window);
  });

  test('renaming the alias of the link-entity makes the condition an error, renaming it back clears it', async ({ app, window }) => {
    await loadQuery(app, window, account(contactLink + condition('entityname="c" attribute="lastname"')));
    await expectQueryValid(window);

    await treeRow(window, 'contact').first().click();
    const alias = window.locator('#link-alias');
    await alias.fill('other');
    await expect(errorIcon(conditionRow(window))).toBeVisible();
    await expect(execute(window)).toBeDisabled();

    await alias.fill('c');
    await expect(errorIcon(conditionRow(window))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });
});

test.describe('PER-68 an order needs a column', () => {
  test('an order without a column is an error: loaded as <order />, and a new one from the tree', async ({ app, window }) => {
    await loadQuery(app, window, account('<order />'));
    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, account(''));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add order' }).click();

    await expect(errorIcon(orderRow(window))).toBeVisible();
    await expect(execute(window)).toBeDisabled();
  });

  test('in an ordinary query an alias is not a column', async ({ app, window }) => {
    await loadQuery(app, window, account('<order alias="name"/>'));

    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
  });

  test('an aggregate query with an order by alias passes and runs', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch aggregate="true"><entity name="systemuser">' +
      '<attribute name="isdisabled" groupby="true" alias="disabled"/>' +
      '<attribute name="systemuserid" aggregate="count" alias="total"/>' +
      '<order alias="disabled"/></entity></fetch>');
    await expectQueryValid(window);

    await execute(window).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('an aggregate query with an order without a column is an error', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch aggregate="true"><entity name="systemuser">' +
      '<attribute name="isdisabled" groupby="true" alias="disabled"/><order /></entity></fetch>');

    await expect(errorIcon(orderRow(window))).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
  });
});

test.describe('PER-208 two orders on one column', () => {
  test('stay a warning, not an error: Dataverse accepts them, also with the other direction and an entityname', async ({ app, window }) => {
    const plain = '<order attribute="name"/><order attribute="name" descending="true"/>';
    const withEntityName = `${contactLink}<order attribute="fullname" entityname="c"/><order attribute="fullname" entityname="c"/>`;

    for (const orders of [plain, withEntityName]) {
      await loadQuery(app, window, account(orders));

      await expectWarning(window, orderRow(window), 'is already used in another order of this entity');
      await expect(errorIcon(orderRow(window))).toHaveCount(0);
      await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

      const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: RESULT_WAIT });
      await execute(window).click();
      expect((await answer).ok()).toBe(true);
      await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    }
  });
});
