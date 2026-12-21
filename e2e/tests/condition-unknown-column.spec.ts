import { Locator, Page } from '@playwright/test';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const query = (condition: string) =>
  `<fetch top="5"><entity name="account"><attribute name="name"/><filter>${condition}</filter></entity></fetch>`;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const column = (window: Page): Locator => window.locator('#condition-attribute');
const attributeError = (window: Page): Locator => window.locator('#error-attribute');
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, condition: string): Promise<void> {
  await loadQuery(app, window, query(condition));
  await nodeRow(window, 'condition').click();
}

/** Types a name into the Attribute field and confirms it with Enter. */
async function confirmColumn(window: Page, name: string): Promise<void> {
  await column(window).fill(name);
  await column(window).press('Enter');
}

test.describe('PER-189 a column the entity does not have hides Operator and Value and keeps them', () => {
  test('from the XML: the inputs are hidden, the XML keeps the operator and the value, also after a return to the node', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="nam" operator="like" value="a%"/>');

    await expect(attributeError(window)).toContainText("'nam' is not a valid attribute", { timeout: METADATA_WAIT });
    await expect(field(window, 'string-operator')).toHaveCount(0);
    await expect(field(window, 'string-value')).toHaveCount(0);
    await expect(execute(window)).toBeDisabled();
    const before = await renderedXml(window);
    expect(before).toContain('<conditionattribute="nam"operator="like"value="a%"');

    await treeRow(window, 'account').first().click();
    await nodeRow(window, 'condition').click();

    await expect(column(window)).toHaveValue('nam');
    await expect(field(window, 'string-operator')).toHaveCount(0);
    expect(await renderedXml(window)).toBe(before);
  });

  test('fixing the name brings the operator and the value back, as they were', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="nam" operator="like" value="a%"/>');
    await expect(attributeError(window)).toContainText("'nam' is not a valid attribute", { timeout: METADATA_WAIT });

    await confirmColumn(window, 'name');

    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(field(window, 'string-operator')).toContainText('Like');
    await expect(field(window, 'string-value')).toHaveValue('a%');
    await expect(attributeError(window)).toHaveCount(0);
    expect(await renderedXml(window)).toContain('<conditionattribute="name"operator="like"value="a%"');
    await expect(execute(window)).toBeEnabled();
  });

  test('typing a name that is not a column hides the inputs at once and writes nothing else', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="like" value="a%"/>');
    await expect(field(window, 'string-value')).toHaveValue('a%', { timeout: METADATA_WAIT });

    await confirmColumn(window, 'nam');

    await expect(field(window, 'string-operator')).toHaveCount(0);
    await expect(field(window, 'string-value')).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('<conditionattribute="nam"operator="like"value="a%"');
  });

  test('clearing the column with its button gives Equal and no value, and the inputs go', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="like" value="a%"/>');
    await expect(field(window, 'string-value')).toHaveValue('a%', { timeout: METADATA_WAIT });

    await window.locator('hlm-autocomplete-input').filter({ has: column(window) }).getByRole('button', { name: 'Clear' }).click();

    await expect(field(window, 'string-operator')).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('operator="eq"');
    const xml = await renderedXml(window);
    expect(xml).not.toContain('like');
    expect(xml).not.toContain('value=');
  });

  test('a condition without a column in the XML is left as it is when its form is opened', async ({ app, window }) => {
    await loadQuery(app, window, query('<condition operator="like" value="a%"/>'));
    const before = await renderedXml(window);

    await nodeRow(window, 'condition').click();
    await expect(column(window)).toBeVisible({ timeout: METADATA_WAIT });
    await treeRow(window, 'account').first().click();
    await nodeRow(window, 'condition').click();

    await expect(column(window)).toHaveValue('');
    expect(await renderedXml(window)).toBe(before);
  });
});

test.describe('PER-146 <value> under an operator that takes one value', () => {
  test('is an error under Value that says why, and Execute is off', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq"><value>abc</value></condition>');

    await expect(window.locator('#error-value')).toContainText(
      "Operator 'eq' takes one value in the 'value' attribute, not <value> elements.", { timeout: METADATA_WAIT });
    await expect(window.locator('#error-value')).not.toContainText('needs a value');
    await expect(execute(window)).toBeDisabled();
  });

  test('is an error also when the value attribute is there too, and removing the <value> clears it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" value="abc"><value>def</value></condition>');
    await expect(window.locator('#error-value')).toContainText('not <value> elements', { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    // A value row has no "Add another" action, so it is found by its text
    await treeRow(window, 'def').first().click();
    await window.locator('app-node-actions').getByRole('button', { name: 'Delete node' }).click();

    await expect(window.locator('#error-value')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('In keeps its <value> elements without an error', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"><value>a</value><value>b</value></condition>');

    await expect(field(window, 'multi-values')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(window.locator('#error-values')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });
});
