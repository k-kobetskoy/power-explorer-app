import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const METADATA_WAIT = 60_000;
const query = (condition: string) =>
  `<fetch top="2"><entity name="account"><attribute name="name"/><filter>${condition}</filter></entity></fetch>`;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const conditionRow = (window: Page): Locator => nodeRow(window, 'condition');
const errorIcon = (window: Page): Locator => conditionRow(window).locator('.error-icon');

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, condition: string): Promise<void> {
  await loadQuery(app, window, query(condition));
  await conditionRow(window).click();
}

/** Runs the query and says whether Dataverse answered it. */
async function runs(window: Page): Promise<boolean> {
  const answer = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: METADATA_WAIT });
  await execute(window).click();
  return (await answer).ok();
}

/** Types into the field and leaves it: the error under a field waits until the user is done. */
async function typeAndLeave(window: Page, field: Locator, text: string): Promise<void> {
  await field.fill(text);
  await field.blur();
}

test.describe('PER-147 operators by column type and the format of values', () => {
  test('an Owner column offers the user and team operators, and none that Dataverse rejects for it, and the query runs', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="ownerid" operator="eq-useroruserteams"/>');

    await window.locator('#scalar-operator').click({ timeout: METADATA_WAIT });
    const offered = await window.getByRole('option').allInnerTexts();
    await window.keyboard.press('Escape');

    expect(offered).toEqual([
      'Equal', 'Not Equal', 'In', 'Not In', 'Null', 'Not Null', 'Equal User ID', 'Not Equal User ID',
      'Equal User Or User Teams', 'Equal User Teams', 'Equal User Or User Hierarchy', 'Equal User Or User Hierarchy And Teams'
    ]);
    await expect(window.locator('#scalar-value')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
    expect(await runs(window)).toBe(true);
  });

  test('an operator from the XML that the list does not offer stays as it is', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="ownerid" operator="under" value="00000000-0000-0000-0000-000000000001"/>');

    await expect(window.locator('#scalar-operator')).toContainText('under', { timeout: METADATA_WAIT });
    await expect(window.locator('#scalar-value')).toHaveValue('00000000-0000-0000-0000-000000000001');
  });

  test('abc in a whole number column turns Execute off and the error shows at the field, fixing it turns Execute on', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="eq" value="abc"/>');

    await expect(errorIcon(window)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
    await expect(window.locator('#error-value')).toContainText(`'abc' is not a whole number.`);
    await expect(window.locator('#scalar-value')).toHaveAttribute('aria-invalid', 'true');

    await typeAndLeave(window, window.locator('#scalar-value'), '1,5');
    await expect(window.locator('#error-value')).toContainText(`'1,5' is not a whole number.`);
    await expect(execute(window)).toBeDisabled();

    await typeAndLeave(window, window.locator('#scalar-value'), '15');
    await expect(execute(window)).toBeEnabled();
    await expect(errorIcon(window)).toHaveCount(0);
    await expect(window.locator('#error-value')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
    expect(await runs(window)).toBe(true);
  });

  test('abc in a <value> of In turns Execute off, the error shows at the values field, removing the value turns Execute on', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="numberofemployees" operator="in"><value>1</value><value>abc</value></condition>');

    await expect(errorIcon(window)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
    await expect(window.locator('#multi-values')).toBeVisible();

    await treeRow(window, 'abc').click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();
    await expect(errorIcon(window)).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
    expect(await runs(window)).toBe(true);
  });

  test('a broken GUID turns Execute off and a GUID in braces is accepted', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="accountid" operator="eq" value="00000000-0000-0000"/>');

    await expect(errorIcon(window)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
    await expect(window.locator('#error-value')).toContainText(`'00000000-0000-0000' is not a valid GUID.`);

    await typeAndLeave(window, window.locator('#scalar-value'), '{00000000-0000-0000-0000-000000000001}');
    await expect(errorIcon(window)).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
    expect(await runs(window)).toBe(true);
  });

  test('On shows a field without a time and the query with a time in the XML runs', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="createdon" operator="on" value="2026-01-05T10:00:00"/>');

    const value = window.locator('#scalar-value');
    await expect(value).toHaveAttribute('type', 'date', { timeout: METADATA_WAIT });
    await expect(value).toHaveValue('2026-01-05');
    await expect(errorIcon(window)).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
    expect(await runs(window)).toBe(true);

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await expect(window.locator('.cm-content')).toContainText('2026-01-05T10:00:00');
  });

  test('a date that does not exist turns Execute off', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="createdon" operator="eq" value="2026-02-30"/>');

    await expect(errorIcon(window)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
  });

  test('a Boolean written true in the XML shows the option for 1, and the query keeps true', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="donotemail" operator="eq" value="true"/>');

    await expect(window.locator('#boolean-value')).toContainText('(1)', { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(errorIcon(window)).toHaveCount(0);
    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await expect(window.locator('.cm-content')).toContainText('value="true"');
  });
});
