import { Locator, Page } from '@playwright/test';
import { chooseOption, errorIcon, loadQuery, nodeRow, pressHistory, treeRow, warningIcon } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const fetchRow = (window: Page): Locator => window.locator('.tree-row').first();
const attributeRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));
const card = (window: Page): Locator => window.locator('app-aggregate-mismatch-card [role=status]');

const aggregateQuery = (inner: string, fetchAttributes = ' aggregate="true"') =>
  `<fetch${fetchAttributes}><entity name="systemuser">${inner}</entity></fetch>`;

async function expectRows(window: Page): Promise<void> {
  await execute(window).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
}

test.describe('PER-66 aggregate queries in the forms', () => {
  test('a query built only in the forms (group by month, count, sort by alias) runs and returns rows', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><attribute name="createdon"/><attribute name="systemuserid"/></entity></fetch>');
    await fetchRow(window).click();
    await window.locator('label[for="aggregate-checkbox"]').click();
    await expect(card(window)).toContainText('2 attributes');

    await attributeRows(window).nth(0).click();
    await chooseOption(window, 'attribute-use-as', /^Group by/);
    await chooseOption(window, 'attribute-date-grouping', 'Month');
    await window.locator('#attribute-alias').fill('created_month');

    await attributeRows(window).nth(1).click();
    await chooseOption(window, 'attribute-use-as', /^Count rows/);
    await window.locator('#attribute-alias').fill('users');

    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add order' }).click();
    await nodeRow(window, 'order').click();
    await chooseOption(window, 'order-alias', /^created_month/);

    await expect(treeRow(window, 'createdon').first()).toContainText('by month');
    const createdOn = treeRow(window, 'createdon').first();
    await expect(createdOn.locator('.tree-label-muted')).toHaveText(' · by month');
    await expect(createdOn.locator('p')).toHaveAttribute('title', 'createdon · by month (created_month)');
    await expect.poll(() => renderedXml(window)).toContain('<attributename="createdon"alias="created_month"groupby="true"dategrouping="month"/>');
    await expect.poll(() => renderedXml(window)).toContain('<orderalias="created_month"/>');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expectRows(window);
  });

  test('Aggregate on an ordinary query marks what does not fit, Show first goes to it, and fixing it turns Execute on', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery('<attribute name="fullname"/><order attribute="fullname"/>', ''));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await fetchRow(window).click();
    await window.locator('label[for="aggregate-checkbox"]').click();
    await expect(card(window)).toContainText('1 attribute');
    await expect(card(window)).toContainText('1 order');
    await expect(execute(window)).toBeDisabled();

    await card(window).getByRole('button', { name: 'Show first' }).click();
    await expect(window.locator('#order-alias')).toBeVisible();
    await expect(window.locator('#error-alias')).toContainText('An aggregate query sorts by an alias');

    await attributeRows(window).nth(0).click();
    await chooseOption(window, 'attribute-use-as', /^Group by/);
    await window.locator('#attribute-alias').fill('person');
    await nodeRow(window, 'order').click();
    await chooseOption(window, 'order-alias', /^person/);

    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expectRows(window);
  });

  test('an attribute with Group by and a function shows both, opening it changes nothing, and a choice keeps one', async ({ app, window }) => {
    const attribute = '<attribute name="fullname" alias="n" groupby="true" aggregate="count"/>';
    await loadQuery(app, window, aggregateQuery(attribute));

    await attributeRows(window).nth(0).click();
    await expect(window.locator('#attribute-use-as')).toContainText('Group by + Count rows (count)');
    await expect(window.locator('#error-aggregate')).toContainText('Use either Group by or a function, not both.');
    await expect.poll(() => renderedXml(window)).toContain('<attributename="fullname"alias="n"aggregate="count"groupby="true"/>');
    await expect(execute(window)).toBeDisabled();

    await chooseOption(window, 'attribute-use-as', /^Group by/);
    await expect(window.locator('#error-aggregate')).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('<attributename="fullname"alias="n"groupby="true"/>');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });

  test('an order with a column in an aggregate query is an error, and choosing an alias clears it', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery('<attribute name="fullname" alias="n" groupby="true"/><order attribute="fullname"/>'));

    await nodeRow(window, 'order').click();
    await expect(window.locator('#error-alias')).toContainText("An aggregate query sorts by an alias. Choose one to replace the column 'fullname'.");
    await expect(errorIcon(nodeRow(window, 'order'))).toBeVisible();
    await expect(execute(window)).toBeDisabled();

    await chooseOption(window, 'order-alias', /^n/);
    await expect(window.locator('#error-alias')).toHaveCount(0);
    await expect(errorIcon(nodeRow(window, 'order'))).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('<orderalias="n"/>');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });

  test('a value that has no effect is a warning under its field: same marks as the tree, no red field, Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery('<attribute name="systemuserid" alias="c" aggregate="count" dategrouping="month"/>'));
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await attributeRows(window).nth(0).click();
    await expect(window.locator('#error-dategrouping')).toContainText('Date grouping may have no effect without Group by.');
    await expect(window.locator('#attribute-date-grouping')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(warningIcon(attributeRows(window).nth(0))).toBeVisible();
    await expect(errorIcon(attributeRows(window).nth(0))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('Sum on a text column is an error under Use as, and a number column fixes it', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery('<attribute name="fullname" alias="s" aggregate="sum"/>'));

    await attributeRows(window).nth(0).click();
    await expect(window.locator('#error-aggregate')).toContainText("Sum works only on number columns, and 'fullname' is not one.", { timeout: METADATA_WAIT });
    await expect(execute(window)).toBeDisabled();

    await chooseOption(window, 'attribute-use-as', /^Count rows/);
    await expect(window.locator('#error-aggregate')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });
});

test.describe('PER-259 a false aggregate or groupby is no attribute', () => {
  test('aggregate="false" in an ordinary query is not an error and not a function, and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery('<attribute name="fullname" aggregate="false"/>', ''));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(attributeRows(window).nth(0).locator('p')).toHaveText('fullname');
    await expectRows(window);
  });

  test('groupby="false" next to a function and aggregate="false" next to Group by keep one role, and the query runs', async ({ app, window }) => {
    await loadQuery(app, window, aggregateQuery(
      '<attribute name="systemuserid" alias="total" aggregate="count" groupby="false"/>'
      + '<attribute name="isdisabled" alias="disabled" groupby="true" aggregate="false"/>'));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await attributeRows(window).nth(0).click();
    await expect(window.locator('#attribute-use-as')).toContainText('Count rows (count)');
    await expect(window.locator('#attribute-use-as')).not.toContainText('Group by');
    await attributeRows(window).nth(1).click();
    await expect(window.locator('#attribute-use-as')).toContainText('Group by');
    await expect(window.locator('#attribute-use-as')).not.toContainText('false');
    await expectRows(window);
  });
});

test.describe('PER-249 the role of an attribute is one change', () => {
  test('one Undo brings back Group by, the date grouping and the time zone, and Redo gives the function again', async ({ app, window }) => {
    const grouped = '<attributename="createdon"alias="d"groupby="true"usertimezone="false"dategrouping="month"/>';
    const summed = '<attributename="createdon"alias="d"aggregate="sum"/>';
    await loadQuery(app, window,
      aggregateQuery('<attribute name="createdon" alias="d" groupby="true" dategrouping="month" usertimezone="false"/>'));
    await attributeRows(window).nth(0).click();
    await expect(window.locator('#attribute-time-zone')).toContainText('UTC');

    await chooseOption(window, 'attribute-use-as', /^Sum/);
    await expect.poll(() => renderedXml(window)).toContain(summed);

    await pressHistory(window, 'undo');
    await expect.poll(() => renderedXml(window)).toContain(grouped);
    await expect(window.locator('#attribute-use-as')).toContainText('Group by');
    await expect(window.locator('#attribute-date-grouping')).toContainText('Month');
    await expect(window.locator('#attribute-time-zone')).toContainText('UTC');

    await pressHistory(window, 'redo');
    await expect.poll(() => renderedXml(window)).toContain(summed);
    await expect(window.locator('#attribute-use-as')).toContainText('Sum (sum)');
    await expect(window.locator('#attribute-date-grouping')).toHaveCount(0);
  });
});

test.describe('PER-326 the alias suggestion', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: the button inside Alias has a visible border`, async ({ app, window }) => {
      // Without stored settings the theme follows the system
      await window.emulateMedia({ colorScheme: theme });
      await loadQuery(app, window, '<fetch aggregate="true"><entity name="systemuser"><attribute name="systemuserid" aggregate="count"/></entity></fetch>');
      await nodeRow(window, 'attribute').click();

      const suggestion = window.locator('app-control-panel button', { hasText: /^\s*Use / });

      await expect(suggestion).toBeVisible({ timeout: METADATA_WAIT });
      await expect(suggestion).toHaveCSS('border-top-width', '1px');
      await expect(suggestion).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
    });
  }
});
