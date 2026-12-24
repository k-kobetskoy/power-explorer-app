import { Locator, Page } from '@playwright/test';
import { chooseOption, expectError, loadQuery, nodeRow, setSkipValidation, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const baseQuery = '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>';
const query = (condition: string) =>
  `<fetch top="5"><entity name="account"><attribute name="name"/><filter>${condition}</filter></entity></fetch>`;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const conditionRow = (window: Page): Locator => nodeRow(window, 'condition');

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, condition: string): Promise<void> {
  await loadQuery(app, window, query(condition));
  await conditionRow(window).click();
}

test.describe('PER-64 a condition needs a column, a value and the right number of values', () => {
  test('a new filter has a condition with an error and Execute is off, a column and a value clear it', async ({ app, window }) => {
    await loadQuery(app, window, baseQuery);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();

    await expect(conditionRow(window)).toBeVisible();
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible();
    await expect(execute(window)).toBeDisabled();

    await conditionRow(window).click();
    const column = window.locator('#condition-attribute');
    await column.fill('accountnum');
    await window.getByRole('option', { name: /^accountnumber/ }).click();
    await expect(window.locator('#string-value')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible();

    await window.locator('#string-value').fill('Contoso');
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('Equal without a value is an error', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition attribute="name" operator="eq"/>'));

    await expect(conditionRow(window).locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
  });

  test('In without values is an error, a value clears it and removing the value brings it back', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"/>');
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    const values = window.locator('#multi-values');
    await values.fill('a');
    await values.press('Enter');
    await expect(nodeRow(window, 'value')).toBeVisible();
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();

    await nodeRow(window, 'value').click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await expect(nodeRow(window, 'value')).toHaveCount(0);
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible();
    await expect(execute(window)).toBeDisabled();
  });

  for (const [values, valid] of [[1, false], [2, true], [3, false]] as const) {
    test(`Between with ${values} value${values === 1 ? '' : 's'} is ${valid ? 'valid' : 'an error'}`, async ({ app, window }) => {
      const nodes = Array.from({ length: values }, (_, index) => `<value>${index + 1}</value>`).join('');
      await loadQuery(app, window, query(`<condition attribute="numberofemployees" operator="between">${nodes}</condition>`));

      if (valid) {
        await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
        await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
      } else {
        await expect(conditionRow(window).locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
        await expect(execute(window)).toBeDisabled();
      }
    });
  }

  test('a value on an operator without a value is a warning and Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition attribute="name" operator="null" value="x"/>'));

    await expect(conditionRow(window).locator('.warning-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('Skip validation turns Execute on while a condition has an error', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition attribute="name" operator="eq"/>'));
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await setSkipValidation(window, true);
    await expect(execute(window)).toBeEnabled();
    await expect(conditionRow(window).locator('.error-icon')).toBeVisible();

    await setSkipValidation(window, false);
    await expect(execute(window)).toBeDisabled();
  });
});

test.describe('PER-258 a condition needs an operator', () => {
  const NEEDS_OPERATOR = `Attribute 'operator' is required.`;

  test('a value without an operator is an error under Operator and Execute is off, picking one clears it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" value="a"/>');

    await expect(window.locator('#error-operator')).toContainText(NEEDS_OPERATOR, { timeout: METADATA_WAIT });
    await expectError(window, conditionRow(window), NEEDS_OPERATOR);
    await expect(execute(window)).toBeDisabled();

    await chooseOption(window, 'string-operator', 'Equal');

    await expect(window.locator('#error-operator')).toHaveCount(0);
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('without a value the error names the operator, not the value', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator=""/>');

    await expect(window.locator('#error-operator')).toContainText(NEEDS_OPERATOR, { timeout: METADATA_WAIT });
    await expect(window.locator('#error-value')).toHaveCount(0);
    await expect(execute(window)).toBeDisabled();
  });
});

test.describe('PER-259 valueof is not read for an operator without a value', () => {
  test('a column of another type on Null is not an error, and Dataverse runs the query', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition attribute="name" operator="null" valueof="numberofemployees"/>'));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
    const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()) && response.request().method() === 'GET');
    await execute(window).click();
    expect((await answer).status()).toBe(200);
  });
});

test.describe('PER-168 an empty <value> counts for an operator with two values', () => {
  test('Between with two filled values and an empty one is an error, removing the empty one clears it', async ({ app, window }) => {
    await loadQuery(app, window, query(
      '<condition attribute="numberofemployees" operator="between"><value>1</value><value>2</value><value></value></condition>'));

    await expect(conditionRow(window).locator('.error-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    const valueRows = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another value"]') });
    await expect(valueRows).toHaveCount(3);
    await valueRows.nth(2).click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();

    await expect(valueRows).toHaveCount(2);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });
});

test.describe('PER-208 operators that Dataverse rejects', () => {
  const GUID = '11111111-2222-3333-4444-555555555555';

  test('not-on from the XML is an error under Operator and turns Execute off, Skip validation turns it on', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition attribute="createdon" operator="not-on" value="2026-01-05"/>'));

    await expectError(window, conditionRow(window), `Dataverse does not support the operator 'not-on'`);
    await expect(execute(window)).toBeDisabled();
    await expect(treeRow(window, 'not-on')).toBeVisible();

    await setSkipValidation(window, true);
    await expect(execute(window)).toBeEnabled();
  });

  test('a hierarchy operator on a lookup, on an id that is not the key and on the key of a table without a hierarchy is an error', async ({ app, window }) => {
    for (const [entity, column] of [['account', 'parentaccountid'], ['account', 'processid'], ['contact', 'contactid']]) {
      await loadQuery(app, window, `<fetch top="5"><entity name="${entity}"><attribute name="${column}"/><filter><condition attribute="${column}" operator="under" value="${GUID}"/></filter></entity></fetch>`);

      await expectError(window, conditionRow(window), `Operator 'under' works only on the primary key of a table with a hierarchy`);
      await expect(execute(window)).toBeDisabled();
    }
  });

  test('a hierarchy operator on the key of a table with a hierarchy is not an error', async ({ app, window }) => {
    await loadQuery(app, window, query(`<condition attribute="accountid" operator="eq-or-above" value="${GUID}"/>`));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(conditionRow(window).locator('.error-icon')).toHaveCount(0);
  });
});
