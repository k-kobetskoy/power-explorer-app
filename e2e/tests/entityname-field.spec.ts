import { Locator, Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const entityField = (window: Page): Locator => window.locator('button#column-entity');
const attributeError = (window: Page): Locator => window.locator('#error-attribute');
const note = (window: Page): Locator => window.locator('[role=note]');
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));

const buLink = (type = 'inner', body = '') =>
  `<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu" link-type="${type}">${body}</link-entity>`;
const users = (inner: string) => `<fetch top="5"><entity name="systemuser"><attribute name="fullname"/>${inner}</entity></fetch>`;

/** Opens a new condition (or order) under the main entity of a query. */
async function addNode(window: Page, button: 'Add filter' | 'Add order'): Promise<void> {
  await treeRow(window, 'systemuser').first().click();
  await window.getByRole('button', { name: button }).click();
  if (button === 'Add filter') {
    await nodeRow(window, 'condition').click();
  } else {
    await nodeRow(window, 'order').click();
  }
}

async function pickColumn(window: Page, inputId: string, name: string): Promise<void> {
  await window.locator(`#${inputId}`).fill(name);
  await window.getByRole('option', { name: new RegExp(`^${name}\\b`) }).first().click();
}

async function expectRowsOrEmptyResult(window: Page): Promise<void> {
  await execute(window).click();
  // A query that Dataverse rejects shows its message; one that runs shows a table
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
}

test.describe('PER-142 Entity of a condition and an order, and the hints of an outer link-entity', () => {
  test('a condition: pick the link, its column and an operator; the XML has the alias and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, users(buLink()));
    await addNode(window, 'Add filter');

    await expect(entityField(window)).toContainText('systemuser (main entity)');
    await chooseOption(window, 'column-entity', /^bu businessunit/);
    await expect(entityField(window)).toContainText('bu (businessunit)');
    await pickColumn(window, 'condition-attribute', 'name');
    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await chooseOption(window, 'string-operator', 'Not Null');

    await expect(treeRow(window, 'bu.name')).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('<conditionentityname="bu"attribute="name"operator="not-null"');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expectRowsOrEmptyResult(window);
  });

  test('an order: pick the link and its column; the XML has the alias first and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, users(buLink()));
    await addNode(window, 'Add order');

    await chooseOption(window, 'column-entity', /^bu businessunit/);
    await pickColumn(window, 'order-attribute', 'name');

    await expect(treeRow(window, 'bu.name')).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('<orderentityname="bu"attribute="name"');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expectRowsOrEmptyResult(window);
  });

  test('another Entity: a column it does not have is an error under Attribute at once, the operator and the value stay, going back clears it', async ({ app, window }) => {
    // fullname exists on systemuser, not on businessunit
    await loadQuery(app, window, users(buLink() + '<filter><condition attribute="fullname" operator="like" value="a%"/></filter>'));
    await nodeRow(window, 'condition').click();
    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(attributeError(window)).toHaveCount(0);

    await chooseOption(window, 'column-entity', /^bu businessunit/);

    await expect(attributeError(window)).toContainText("'fullname' is not a valid attribute", { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();
    // PER-189: the inputs of the operator and the value are hidden while the column is unknown, the query keeps them
    await expect(field(window, 'string-operator')).toHaveCount(0);
    await expect(field(window, 'string-value')).toHaveCount(0);
    expect(await renderedXml(window)).toContain('<conditionentityname="bu"attribute="fullname"operator="like"value="a%"');

    await chooseOption(window, 'column-entity', /^systemuser Main entity/);

    await expect(attributeError(window)).toHaveCount(0, { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(field(window, 'string-value')).toHaveValue('a%');
  });

  test('a query without a link-entity has no Entity field', async ({ app, window }) => {
    await loadQuery(app, window, users('<filter><condition attribute="fullname" operator="like" value="a%"/></filter><order attribute="fullname"/>'));

    await nodeRow(window, 'condition').click();
    await expect(field(window, 'condition-attribute')).toBeVisible();
    await expect(entityField(window)).toHaveCount(0);

    await nodeRow(window, 'order').click();
    await expect(field(window, 'order-attribute')).toBeVisible();
    await expect(entityField(window)).toHaveCount(0);
  });

  test('an entityname that Dataverse rejects is an error under Entity: inside a link-entity, and for a link that only filters', async ({ app, window }) => {
    await loadQuery(app, window, users(buLink('inner', '<order entityname="bu" attribute="name"/>')));
    await nodeRow(window, 'order').click();
    await expect(window.locator('#error-entityname')).toContainText('An order inside a link-entity cannot use entityname. Clear Entity.');
    await expect(execute(window)).toBeDisabled();

    await chooseOption(window, 'column-entity', /^businessunit This link/);
    await expect(window.locator('#error-entityname')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });

  test('the hint is under an outer link-entity and gone under an inner one', async ({ app, window }) => {
    const filtered = (type: string) => users(buLink(type, '<filter><condition attribute="name" operator="like" value="a%"/></filter>'));

    await loadQuery(app, window, filtered('outer'));
    await nodeRow(window, 'filter').click();
    await expect(note(window)).toContainText('Applied during the outer join, so it does not remove systemuser rows.');
    await expect(note(window)).toContainText('with Entity set to bu.');

    await nodeRow(window, 'condition').click();
    await expect(note(window)).toContainText('Applied during the outer join');

    await loadQuery(app, window, filtered('inner'));
    await nodeRow(window, 'filter').click();
    await expect(window.locator('app-filter-form')).toBeVisible();
    await expect(note(window)).toHaveCount(0);
  });

  test('an order of a link-entity says that it comes after the orders of the main entity', async ({ app, window }) => {
    await loadQuery(app, window, users(buLink('inner', '<order attribute="name"/>')));
    await nodeRow(window, 'order').click();

    await expect(note(window)).toContainText('Applied after the orders of systemuser.');
  });
});
