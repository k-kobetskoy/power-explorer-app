import { Locator, Page } from '@playwright/test';
import { chooseOption, errorIcon, expectError, expectWarning, field, loadQuery, nodeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

// pet_project of the sandbox has pet_channels (MultiSelect), pet_contract (File), pet_logo (Image) and owneridtype (EntityName)
const project = (inner: string, fetchAttributes = ''): string =>
  `<fetch top="5"${fetchAttributes}><entity name="pet_project"><attribute name="pet_projectid"/>${inner}</entity></fetch>`;
const condition = (attributes: string, values = ''): string =>
  project(`<filter><condition ${attributes}${values ? `>${values}</condition>` : '/>'}</filter>`);
const link = (from: string, to: string, alias: string): string =>
  `<link-entity name="pet_project" from="${from}" to="${to}" alias="${alias}"/>`;

const renderedXml = async (window: Page): Promise<string> => withoutWhitespace(await editorText(window));
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const rows = (window: Page, kind: 'link entity' | 'attribute' | 'order'): Locator =>
  window.locator('.tree-row', { has: window.locator(`button[aria-label="Add another ${kind}"]`) });
const chips = (window: Page): Locator => window.locator('app-option-multi-select app-value-chips li');
const option = (window: Page, name: RegExp): Locator => window.getByRole('option', { name });

async function expectRows(window: Page): Promise<void> {
  await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  await execute(window).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
}

test.describe('PER-215 a multi-select choice column in a condition', () => {
  test('the operator list has the ones Dataverse accepted, and Null takes no value', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_channels" operator="eq"'));
    await nodeRow(window, 'condition').click();
    await expect(field(window, 'picklist-operator')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'picklist-operator').click();
    const labels = (await window.getByRole('option').allInnerTexts()).map(label => label.trim());
    expect(labels).toEqual(['Equal', 'Not Equal', 'In', 'Not In', 'Null', 'Not Null', 'Contain Values', 'Does Not Contain Values']);
    await window.keyboard.press('Escape');

    await chooseOption(window, 'picklist-operator', 'Null');
    await expect(field(window, 'picklist-value')).toHaveCount(0);
    await expect(field(window, 'picklist-values')).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('operator="null"');
  });

  test('Contain Values picks its values from the options of the column, writes one value node for each and runs', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_channels" operator="contain-values"'));
    await nodeRow(window, 'condition').click();
    await expect(field(window, 'picklist-values')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'picklist-values').click();
    await expect(window.getByRole('listbox')).toHaveAttribute('aria-multiselectable', 'true');
    await expect(window.getByRole('option').first()).toBeVisible({ timeout: METADATA_WAIT });
    await window.getByRole('option').nth(0).click();
    await window.getByRole('option').nth(1).click();
    await window.keyboard.press('Escape');

    await expect(chips(window)).toHaveCount(2);
    await expect(chips(window).first()).not.toContainText('not in the list');
    await expect(field(window, 'picklist-values')).toContainText('2 selected');
    await expect.poll(() => renderedXml(window)).toMatch(/operator="contain-values"><value>\d+<\/value><value>\d+<\/value><\/condition>/);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expectRows(window);
  });

  test('Does Not Contain Values from the XML shows its values as checked options and keeps them in the XML', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_channels" operator="not-contain-values"', '<value>727000000</value><value>727000002</value>'));
    await nodeRow(window, 'condition').click();

    await expect(chips(window)).toHaveCount(2, { timeout: METADATA_WAIT });
    await expect(chips(window).first()).not.toContainText('not in the list');
    await expect(chips(window).nth(1)).not.toContainText('not in the list');
    await expect.poll(() => renderedXml(window)).toContain(
      'operator="not-contain-values"><value>727000000</value><value>727000002</value></condition>');
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expectRows(window);
  });

  test('a value that is not a number of an option is an error under the condition', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_channels" operator="contain-values"', '<value>red</value>'));

    await expectError(window, nodeRow(window, 'condition'), "'red' is not the number of an option.");
  });

  test('the column list of a condition offers the multi-select column, and not the File, the Image or the companion column', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_projectid" operator="null"'));
    await nodeRow(window, 'condition').click();

    await field(window, 'condition-attribute').fill('pet_c');
    await expect(option(window, /^pet_channels\b/).first()).toBeVisible({ timeout: METADATA_WAIT });
    await expect(option(window, /^pet_channelsname\b/)).toHaveCount(0);
    await expect(option(window, /^pet_contract\b/)).toHaveCount(0);

    await field(window, 'condition-attribute').fill('pet_logo');
    await expect(option(window, /^pet_logo\b/)).toHaveCount(0);
  });

  test('picking the multi-select column starts with its operators and an empty list of values', async ({ app, window }) => {
    await loadQuery(app, window, condition('attribute="pet_projectid" operator="null"'));
    await nodeRow(window, 'condition').click();

    await field(window, 'condition-attribute').fill('pet_channels');
    await option(window, /^pet_channels\b/).click({ timeout: METADATA_WAIT });
    await chooseOption(window, 'picklist-operator', 'Contain Values');

    await expect(field(window, 'picklist-values')).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('attribute="pet_channels"');
    await expect.poll(() => renderedXml(window)).toContain('operator="contain-values"');
  });

  test('a multi-select column can be selected as an attribute, and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, project('<attribute name="pet_channels"/>'));

    await expectRows(window);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });
});

test.describe('PER-215 Dataverse cannot sort or group by a multi-select choice column', () => {
  test('an order by it is an error, and the Order column list does not offer it', async ({ app, window }) => {
    await loadQuery(app, window, project('<order attribute="pet_channels"/>'));

    await expectError(window, rows(window, 'order'), "Dataverse cannot sort by the multi-select choice column 'pet_channels'.");
    await expect(execute(window)).toBeDisabled();

    await rows(window, 'order').click();
    await field(window, 'order-attribute').fill('pet_');
    await expect(option(window, /^pet_projectid\b/)).toBeVisible();
    await expect(option(window, /^pet_channels\b/)).toHaveCount(0);
  });

  test('Group by on it is an error under Group by', async ({ app, window }) => {
    await loadQuery(app, window, project('<attribute name="pet_channels" alias="c" groupby="true"/>', ' aggregate="true"'));

    await expectError(window, rows(window, 'attribute').nth(1), "Dataverse cannot group by the multi-select choice column 'pet_channels'.");
  });
});

test.describe('PER-215 MultiSelect, File and EntityName columns in From and To', () => {
  test('are accepted without an error, and the Image column and the companion column keep their message', async ({ app, window }) => {
    await loadQuery(app, window, project(
      link('pet_channels', 'pet_channels', 'a1') + link('pet_contract', 'pet_contract', 'a2') + link('owneridtype', 'owneridtype', 'a3')
      + link('pet_logo', 'pet_logo', 'a4') + link('pet_channelsname', 'pet_channelsname', 'a5')));

    const unsupported = (column: string) => `'${column}' is a column of pet_project, but this app does not support joins on its type.`;
    await expectError(window, rows(window, 'link entity').nth(3), unsupported('pet_logo'));
    await expectError(window, rows(window, 'link entity').nth(4), unsupported('pet_channelsname'));
    for (const index of [0, 1, 2]) {
      await expect(errorIcon(rows(window, 'link entity').nth(index))).toHaveCount(0);
    }
  });

  test('the From and To lists offer them, and not the Image column or the companion column', async ({ app, window }) => {
    await loadQuery(app, window, project(link('pet_projectid', 'pet_projectid', 'a1')));
    await rows(window, 'link entity').click();

    for (const id of ['link-from-attribute', 'link-to-attribute']) {
      await field(window, id).fill('pet_c');
      await expect(option(window, /^pet_channels\b/).first()).toBeVisible({ timeout: METADATA_WAIT });
      await expect(option(window, /^pet_contract\b/).first()).toBeVisible();
      await expect(option(window, /^pet_channelsname\b/)).toHaveCount(0);

      await field(window, id).fill('pet_logo');
      await expect(option(window, /^pet_logo\b/)).toHaveCount(0);

      await field(window, id).fill('ownerid');
      await expect(option(window, /^owneridtype\b/).first()).toBeVisible();
      await window.keyboard.press('Escape');
    }
  });

  test('a join on a multi-select column runs, and joining it to an id is warned about', async ({ app, window }) => {
    await loadQuery(app, window, project(link('pet_channels', 'pet_channels', 'a1')));
    await expectRows(window);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await loadQuery(app, window, project(link('pet_projectid', 'pet_channels', 'a1')));
    await expectWarning(window, rows(window, 'link entity'),
      "'pet_projectid' (Uniqueidentifier) and 'pet_channels' (MultiSelectPicklist) have different types, so the join may fail or run slowly");
  });
});
