import { Locator, Page } from '@playwright/test';
import { errorIcon, expectError, expectWarning, field, loadQuery, nodeRow, warningIcon } from '../support/builder';
import { completionLabels, openCompletionAt, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const account = (inner: string): string => `<fetch top="5"><entity name="account"><attribute name="name"/>${inner}</entity></fetch>`;
// pet_project of the sandbox has pet_channels (MultiSelect) and pet_logo (Image)
const project = (inner: string): string =>
  `<fetch top="5"><entity name="pet_project"><attribute name="pet_projectid"/>${inner}</entity></fetch>`;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const option = (window: Page, name: RegExp): Locator => window.getByRole('option', { name });
const secondAttributeRow = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') }).nth(1);

async function expectRows(window: Page): Promise<void> {
  await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  await execute(window).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
}

test.describe('PER-363 a column that the lists do not offer is still a column of the table', () => {
  test('owneridname in a condition and in an order is no error, the form shows Operator and Value, and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, account(
      '<order attribute="owneridname"/><filter><condition attribute="owneridname" operator="like" value="%"/></filter>'));

    await nodeRow(window, 'condition').click();
    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(field(window, 'string-value')).toHaveValue('%');
    await expectRows(window);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0);
  });

  test('owneridname as an attribute is a warning in the tree and under the field, and Execute stays on', async ({ app, window }) => {
    const warning = "Dataverse returns no value for 'owneridname'. Select 'ownerid' to see it.";
    await loadQuery(app, window, account('<attribute name="owneridname"/>'));

    await expectWarning(window, secondAttributeRow(window), warning);
    await expect(errorIcon(secondAttributeRow(window))).toHaveCount(0);
    await secondAttributeRow(window).click();
    await expect(window.locator('app-field-error', { hasText: warning })).toBeVisible();
    await expect(field(window, 'attribute-name')).not.toHaveAttribute('aria-invalid', 'true');
    await expectRows(window);
  });

  test('the column list of a condition and the completion of the editor do not offer it', async ({ app, window }) => {
    await loadQuery(app, window, account('<filter><condition attribute="name" operator="not-null"/></filter>'));
    await nodeRow(window, 'condition').click();

    await field(window, 'condition-attribute').fill('ownerid');
    await expect(option(window, /^ownerid\b/).first()).toBeVisible({ timeout: METADATA_WAIT });
    await expect(option(window, /^owneridname\b/)).toHaveCount(0);
    await window.keyboard.press('Escape');

    const text = '<fetch><entity name="account"><attribute name="ownerid"/></entity></fetch>';
    await setEditorText(app, window, text);
    await openCompletionAt(window, text.indexOf('ownerid') + 'ownerid'.length);
    const labels = await completionLabels(window);
    expect(labels).toContain('ownerid');
    expect(labels).not.toContain('owneridname');
  });

  test('the name column of a multi-select choice is an error in a condition and in an order, and so is an order by an image', async ({ app, window }) => {
    await loadQuery(app, window, project(
      '<order attribute="pet_channelsname"/><filter><condition attribute="pet_channelsname" operator="not-null"/></filter>'));
    await expectError(window, nodeRow(window, 'condition'), "Dataverse cannot filter by 'pet_channelsname'. Use 'pet_channels' instead.");
    await expectError(window, nodeRow(window, 'order'),
      "Dataverse cannot sort by 'pet_channelsname', the names of the multi-select choice column 'pet_channels'.");
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, project('<order attribute="pet_logo"/>'));
    await expectError(window, nodeRow(window, 'order'), "Dataverse cannot sort by the image column 'pet_logo'.");
    await expect(execute(window)).toBeDisabled();
  });

  test('Group by on the name column of a choice is an error', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch aggregate="true"><entity name="account"><attribute name="statecodename" groupby="true" alias="s"/></entity></fetch>');

    await expectError(window, nodeRow(window, 'attribute'), "Dataverse cannot group by 'statecodename'. Use 'statecode' instead.");
    await expect(warningIcon(nodeRow(window, 'attribute'))).toHaveCount(0);
    await expect(execute(window)).toBeDisabled();
  });
});
