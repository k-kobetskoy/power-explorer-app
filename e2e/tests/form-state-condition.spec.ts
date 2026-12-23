import { ElectronApplication, Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import {
  METADATA_WAIT, STEP_WAIT, executedQuery, expectSameFocusedElement, expectXml, parseByMouse, replaceByKeys, stepUntil,
  typeAndExpectKept, watchView
} from '../support/form-state';

const link = '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><attribute name="fullname"/></link-entity>';
const query = (condition: string) =>
  `<fetch top="3"><entity name="account"><attribute name="name"/>${link}<filter>${condition}</filter></entity></fetch>`;

const byName = '<condition attribute="name" operator="eq" value="x"/>';
const byList = '<condition attribute="name" operator="in"><value>alpha</value></condition>';

const column = (window: Page) => field(window, 'condition-attribute');
const value = (window: Page) => field(window, 'string-value');
const listInput = (window: Page) => field(window, 'multi-values');
const conditionRow = (window: Page) => nodeRow(window, 'condition');

async function openCondition(app: ElectronApplication, window: Page, condition = byName): Promise<void> {
  await loadQuery(app, window, query(condition));
  await conditionRow(window).click();
  await expect(column(window)).toBeVisible();
}

test.describe('PER-240 the condition form keeps its input across the change of the model', () => {
  test('typing keeps the text, the cursor, the focus and the element of the column and the value', async ({ app, window }) => {
    await openCondition(app, window);

    await expect(value(window)).toHaveValue('x', { timeout: METADATA_WAIT });
    await typeAndExpectKept(window, value(window), { start: 'Contso', middle: 'o', tail: 2, written: text => `value="${text}"` });

    const element = await typeAndExpectKept(window, column(window),
      { start: 'accountnmber', middle: 'u', tail: 4, written: text => `attribute="${text}"` });
    await column(window).press('Enter');
    // The pick of another column resets the value
    await expectXml(window, '<condition attribute="accountnumber" operator="eq"/>');
    await expect(column(window)).toHaveValue('accountnumber');
    await expectSameFocusedElement(element);
  });

  test('typing keeps a number field', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="eq" value="1"/>');

    const number = field(window, 'scalar-value');
    await expect(number).toHaveValue('1', { timeout: METADATA_WAIT });
    await typeAndExpectKept(window, number, { start: '15', middle: '0', tail: 1, written: text => `value="${text}"` });
  });

  test('typing keeps the fields of Between and of the list of values', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="numberofemployees" operator="between"><value>1</value><value>9</value></condition>');
    const from = field(window, 'multi-value-first');
    await expect(from).toHaveValue('1', { timeout: METADATA_WAIT });
    await typeAndExpectKept(window, from, { start: '15', middle: '0', tail: 1, written: text => `<value>${text}</value>` });
    await typeAndExpectKept(window, field(window, 'multi-value-second'),
      { start: '95', middle: '0', tail: 1, written: text => `<value>${text}</value>` });

    await loadQuery(app, window, query(byList));
    await conditionRow(window).click();
    await expect(listInput(window)).toBeVisible({ timeout: METADATA_WAIT });
    const element = await typeAndExpectKept(window, listInput(window), { start: 'bea', middle: 't', tail: 1 });
    await listInput(window).press('Enter');

    await expectXml(window, '<value>alpha</value><value>beta</value>');
    await expect(listInput(window)).toHaveValue('');
    await expectSameFocusedElement(element);
  });

  test('typing keeps the field of the other column', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof="name"/>');
    const other = field(window, 'condition-valueof');
    await expect(other).toHaveValue('name', { timeout: METADATA_WAIT });

    const element = await typeAndExpectKept(window, other, { start: 'accountnmber', middle: 'u', tail: 4 });
    await other.press('Enter');

    await expectXml(window, 'valueof="accountnumber"');
    await expectSameFocusedElement(element);
  });

  test('values typed right before Execute are sent', async ({ app, window }) => {
    await openCondition(app, window);
    await value(window).fill('typed_last');
    expect(await executedQuery(window)).toContain('value="typed_last"');

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await loadQuery(app, window, query(byList));
    await conditionRow(window).click();
    await listInput(window).fill('beta');
    expect(await executedQuery(window)).toContain('<value>alpha</value><value>beta</value>');
  });

  test('values typed right before Parse stay', async ({ app, window }) => {
    await openCondition(app, window);

    await value(window).fill('typed_last');
    await parseByMouse(window);
    await expectXml(window, 'value="typed_last"');
    await expect(value(window)).toHaveValue('typed_last');

    await column(window).fill('accountnumber');
    await parseByMouse(window);
    await expectXml(window, '<condition attribute="accountnumber"');
    await expect(column(window)).toHaveValue('accountnumber');

    await loadQuery(app, window, query(byList));
    await conditionRow(window).click();
    await listInput(window).fill('beta');
    await parseByMouse(window);
    await expectXml(window, '<value>alpha</value><value>beta</value>');
  });

  test('values typed right before another node is selected stay', async ({ app, window }) => {
    const leave = () => treeRow(window, 'account').first().click();
    await openCondition(app, window);

    await value(window).fill('typed_last');
    await leave();
    await expectXml(window, 'value="typed_last"');
    await conditionRow(window).click();
    await expect(value(window)).toHaveValue('typed_last');

    await column(window).fill('accountnumber');
    await leave();
    await expectXml(window, '<condition attribute="accountnumber"');
    await conditionRow(window).click();
    await expect(column(window)).toHaveValue('accountnumber');

    await loadQuery(app, window, query(byList));
    await conditionRow(window).click();
    await listInput(window).fill('beta');
    await leave();
    await expectXml(window, '<value>alpha</value><value>beta</value>');
  });

  test('Undo and Redo update the column, the operator and the value of the open form', async ({ app, window }) => {
    await openCondition(app, window);
    const shows = (name: string, text: string) => async () => {
      await expect(column(window)).toHaveValue(name, STEP_WAIT);
      await expect(value(window)).toHaveValue(text, STEP_WAIT);
      await expectXml(window, `<condition attribute="${name}"`, STEP_WAIT);
    };

    await value(window).fill('typed_last');
    await expectXml(window, 'value="typed_last"');
    await stepUntil(window, 'undo', shows('name', 'x'));
    await stepUntil(window, 'redo', shows('name', 'typed_last'));

    const operator = field(window, 'string-operator');
    const operatorShows = (label: string) => () => expect(operator).toHaveText(label, STEP_WAIT);
    await chooseOption(window, 'string-operator', 'Not Equal');
    await expectXml(window, 'operator="ne"');
    await stepUntil(window, 'undo', operatorShows('Equal'));
    await stepUntil(window, 'redo', operatorShows('Not Equal'));

    await column(window).fill('accountnumber');
    await column(window).press('Enter');
    await expectXml(window, '<condition attribute="accountnumber" operator="eq"/>');
    await stepUntil(window, 'undo', shows('name', 'typed_last'));
    await stepUntil(window, 'redo', shows('accountnumber', ''));
  });

  test('Undo and Redo update the list of values', async ({ app, window }) => {
    await openCondition(app, window, byList);
    const chip = (text: string) => window.locator('app-value-chips').getByText(text, { exact: true });

    await listInput(window).fill('beta');
    await listInput(window).press('Enter');
    await expect(chip('beta')).toBeVisible();

    // Undo and Redo select the value they change, so the condition is selected again to see its list
    await stepUntil(window, 'undo', () => expect(treeRow(window, 'beta')).toHaveCount(0, STEP_WAIT));
    await conditionRow(window).click();
    await expect(chip('alpha')).toBeVisible();
    await expect(chip('beta')).toHaveCount(0);

    await stepUntil(window, 'redo', () => expect(treeRow(window, 'beta')).toHaveCount(1, STEP_WAIT));
    await conditionRow(window).click();
    await expect(chip('beta')).toBeVisible();
  });

  test('an edit and Undo keep the collapsed node and the marked node', async ({ app, window }) => {
    await openCondition(app, window);
    const linkRow = nodeRow(window, 'link entity');
    await linkRow.locator('.expand-icon').click();
    const expectView = await watchView(window, linkRow, treeRow(window, 'fullname'));

    await value(window).fill('typed_last');
    await expectView('value="typed_last"');

    await stepUntil(window, 'undo', async () => {
      await expect(value(window)).toHaveValue('x', STEP_WAIT);
      await expectView('value="x"', STEP_WAIT);
    });
  });
});

test.describe('PER-250 a pick of another column is one change', () => {
  test('one Undo brings back the column, the operator In and both values', async ({ app, window }) => {
    const before = '<condition attribute="name" operator="in"><value>alpha</value><value>beta</value></condition>';
    const picked = '<condition attribute="accountnumber" operator="eq"/>';
    const chip = (text: string) => window.locator('app-value-chips').getByText(text, { exact: true });

    await openCondition(app, window, before);
    await expect(chip('beta')).toBeVisible({ timeout: METADATA_WAIT });
    await column(window).click();
    await window.locator('hlm-autocomplete-item', { has: window.locator('.logical-name', { hasText: /^accountnumber$/ }) })
      .click({ timeout: METADATA_WAIT });
    await expectXml(window, picked);
    await expect(value(window)).toHaveValue('');

    await window.getByTestId('undo').click();

    await expectXml(window, before);
    // Undo selects a value it brought back, so the condition is selected again to see its form
    await conditionRow(window).click();
    await expect(column(window)).toHaveValue('name');
    await expect(field(window, 'string-operator')).toHaveText('In');
    await expect(chip('alpha')).toBeVisible();
    await expect(chip('beta')).toBeVisible();

    await window.getByTestId('redo').click();
    await expectXml(window, picked);
  });
});

test.describe('PER-252 a typed column is one change', () => {
  test('one Undo brings back the column, the operator and the value', async ({ app, window }) => {
    const before = '<condition attribute="name" operator="ne" value="x"/>';
    const typed = '<condition attribute="tickersymbol" operator="eq"/>';
    const operator = field(window, 'string-operator');

    await openCondition(app, window, before);
    await expect(value(window)).toHaveValue('x', { timeout: METADATA_WAIT });
    await replaceByKeys(column(window), 'tickersymbol');
    await column(window).press('Enter');
    await expectXml(window, typed);
    await expect(value(window)).toHaveValue('');

    await window.getByTestId('undo').click();

    await expectXml(window, before);
    await expect(column(window)).toHaveValue('name');
    await expect(operator).toHaveText('Not Equal');
    await expect(value(window)).toHaveValue('x');

    await window.getByTestId('redo').click();
    await expectXml(window, typed);
  });
});
