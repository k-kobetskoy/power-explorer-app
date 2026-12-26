import { Locator, Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow, pressHistory, selectRow, toast, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));
const accountQuery = (condition: string) =>
  `<fetch top="5"><entity name="account"><attribute name="name"/><filter>${condition}</filter></entity></fetch>`;

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, condition: string): Promise<void> {
  await loadQuery(app, window, accountQuery(condition));
  await nodeRow(window, 'condition').click();
}

test.describe('PER-136 the value field follows the operator', () => {
  test('Last X Days on a date column is a whole-number field and shows the 7 from the XML', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="createdon" operator="last-x-days" value="7"/>');

    const value = field(window, 'scalar-value');
    await expect(value).toHaveAttribute('placeholder', 'Enter a whole number', { timeout: METADATA_WAIT });
    await expect(value).toHaveAttribute('type', 'text');
    await expect(value).toHaveValue('7');
  });

  test('an operator without a value has no Value field', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="null"/>');

    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(field(window, 'string-value')).toHaveCount(0);
    await expect(field(window, 'multi-values')).toHaveCount(0);
  });

  test('In Fiscal Period And Year keeps both values and shows the Period and Year fields', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="createdon" operator="in-fiscal-period-and-year"><value>3</value><value>2026</value></condition>');

    await expect(field(window, 'multi-value-first')).toHaveValue('3', { timeout: METADATA_WAIT });
    await expect(field(window, 'multi-value-second')).toHaveValue('2026');
    await expect(window.getByRole('textbox', { name: 'Period' })).toBeVisible();
    await expect(window.getByRole('textbox', { name: 'Year' })).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('<value>3</value><value>2026</value>');
  });

  test('"Add value" is offered for In and not for Equal or Null', async ({ app, window }) => {
    const addValue = window.getByRole('button', { name: 'Add value' });

    await openCondition(app, window, '<condition attribute="name" operator="eq" value="x"/>');
    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(addValue).toHaveCount(0);

    await chooseOption(window, 'string-operator', 'Null');
    await expect(addValue).toHaveCount(0);

    await chooseOption(window, 'string-operator', 'In');
    await expect(addValue).toBeVisible();
  });

  test('option 0 picked in the list is a real value: switching to Null clears it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="eq"/>');
    await expect(field(window, 'status-value')).toBeVisible({ timeout: METADATA_WAIT });

    await chooseOption(window, 'status-value', /^Active/);
    await expect(field(window, 'status-value')).toContainText('Active');
    await expect.poll(() => renderedXml(window)).toContain('value="0"');
    await expect(window.locator('app-option-value-form').getByRole('button', { name: 'Clear' })).toBeVisible();

    await chooseOption(window, 'status-operator', 'Null');
    await expect.poll(() => renderedXml(window)).toContain('operator="null"');
    expect(await renderedXml(window)).not.toContain('value=');

    await chooseOption(window, 'status-operator', 'Equal');
    await expect(field(window, 'status-value')).not.toContainText('Active');
  });

  test('Not Equal on a number is written as ne', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="eq" value="5"/>');
    await expect(field(window, 'scalar-operator')).toBeVisible({ timeout: METADATA_WAIT });

    await chooseOption(window, 'scalar-operator', 'Not Equal');
    await expect.poll(() => renderedXml(window)).toContain('operator="ne"');
    expect(await renderedXml(window)).not.toContain('neq');
  });

  test('ne from the XML is shown as Not Equal', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="ne" value="5"/>');

    await expect(field(window, 'scalar-operator')).toContainText('Not Equal', { timeout: METADATA_WAIT });
  });
});

test.describe('PER-102 a date from the XML is shown in the date field', () => {
  test('eq on a date column shows value="2026-01-01" in the datetime-local field', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="createdon" operator="eq" value="2026-01-01"/>');

    const value = field(window, 'scalar-value');
    await expect(value).toHaveAttribute('type', 'datetime-local', { timeout: METADATA_WAIT });
    await expect(value).toHaveValue('2026-01-01T00:00');
    expect(await renderedXml(window)).toContain('value="2026-01-01"');
  });
});

test.describe('PER-137 a condition with entityname uses the columns of that link-entity', () => {
  const query =
    '<fetch top="5"><entity name="account"><attribute name="name"/>' +
    '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c" link-type="inner">' +
    '<attribute name="fullname"/></link-entity>' +
    '<filter><condition entityname="c" attribute="lastname" operator="eq" value="Smith"/></filter></entity></fetch>';

  test('lastname exists only on contact: the operator and the value field are shown', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await nodeRow(window, 'condition').click();

    await expect(field(window, 'string-operator')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(field(window, 'string-value')).toHaveValue('Smith');
  });

  test('an entityname that matches no link-entity does not break the form', async ({ app, window }) => {
    await loadQuery(app, window, query.replace('entityname="c"', 'entityname="nothing"'));
    await nodeRow(window, 'condition').click();

    await expect(treeRow(window, 'lastname')).toBeVisible();
    await expect(toast(window)).toHaveCount(0);
  });
});

test.describe('PER-138 several values of a condition', () => {
  const valueNodes = async (window: Page) => ((await renderedXml(window)).match(/<value>/g) ?? []).length;

  test('Clear throws the typed values away', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"/>');
    const values = field(window, 'multi-values');
    await expect(values).toBeVisible({ timeout: METADATA_WAIT });

    await values.fill('a, b');
    await window.locator('app-multi-value-form').getByRole('button', { name: 'Clear' }).click();

    await expect(values).toHaveValue('');
    // The XML is rendered 30 ms after the last change of the tree
    await window.waitForTimeout(500);
    expect(await valueNodes(window)).toBe(0);
  });

  test('a value that the condition has already is not added again', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"/>');
    const values = field(window, 'multi-values');
    await expect(values).toBeVisible({ timeout: METADATA_WAIT });

    await values.fill('1, 2');
    await values.press('Enter');
    await expect.poll(() => valueNodes(window)).toBe(2);

    await values.fill('2,3');
    await values.press('Enter');
    await expect.poll(() => valueNodes(window)).toBe(3);
    expect(await renderedXml(window)).toContain('<value>1</value><value>2</value><value>3</value>');
  });
});

test.describe('PER-145 the values of a condition as chips', () => {
  const chips = (window: Page) => window.locator('app-multi-value-form app-value-chips li');
  const valueNodes = async (window: Page) => ((await renderedXml(window)).match(/<value>/g) ?? []).length;

  /** The clipboard of the system is shared with the owner, so the paste is an event with its own data. */
  async function pasteText(window: Page, text: string): Promise<void> {
    await field(window, 'multi-values').evaluate((input, pasted) => {
      const data = new DataTransfer();
      data.setData('text', pasted);
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  }

  test('the values from the XML are chips, and the x of a chip removes its value from the XML', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="name" operator="in"><value>Contoso</value><value>Fabrikam</value><value>Northwind</value></condition>');

    await expect(chips(window)).toHaveCount(3, { timeout: METADATA_WAIT });
    await expect(window.locator('app-multi-value-form')).toContainText('3 values');

    await window.getByRole('button', { name: 'Remove Fabrikam' }).click();

    await expect(chips(window)).toHaveCount(2);
    await expect.poll(() => renderedXml(window)).toContain('<value>Contoso</value><value>Northwind</value>');
    expect(await renderedXml(window)).not.toContain('Fabrikam');
  });

  test('a pasted list of three lines adds three values, and a comma inside a line stays', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"/>');
    await expect(field(window, 'multi-values')).toBeVisible({ timeout: METADATA_WAIT });

    await pasteText(window, 'Contoso\r\nSmith, John\nFabrikam\n');

    await expect(chips(window)).toHaveCount(3);
    // The helper strips whitespace, so the space after the comma is not in the text it returns
    await expect.poll(() => renderedXml(window)).toContain('<value>Contoso</value><value>Smith,John</value><value>Fabrikam</value>');
    expect(await valueNodes(window)).toBe(3);
    await expect(field(window, 'multi-values')).toHaveValue('');
  });

  test('Remove all empties the list and puts the focus in the field', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="in"><value>a</value><value>b</value></condition>');
    await expect(chips(window)).toHaveCount(2, { timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Remove all' }).click();

    await expect(chips(window)).toHaveCount(0);
    await expect(field(window, 'multi-values')).toBeFocused();
    await expect.poll(() => valueNodes(window)).toBe(0);
  });

  test('the tooltip of a long value without spaces stays narrow and inside the window', async ({ app, window }) => {
    const long = 'x'.repeat(260);
    await openCondition(app, window, `<condition attribute="name" operator="in"><value>${long}</value></condition>`);
    await expect(chips(window)).toHaveCount(1, { timeout: METADATA_WAIT });

    await chips(window).first().locator('.chip-text').hover();

    const tooltip = window.getByRole('tooltip').filter({ hasText: long });
    await expect(tooltip).toBeVisible();
    const box = await tooltip.boundingBox();
    const viewportWidth = await window.evaluate(() => globalThis.innerWidth);
    // 320 px of text and 12 px of padding on each side
    expect(box.width).toBeLessThanOrEqual(350);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
  });

  test('the tooltip opens on the text of a cut-off chip and not on its x', async ({ app, window }) => {
    const long = 'Northwind Traders International Holdings and Subsidiaries of the Western Region Group';
    await openCondition(app, window, `<condition attribute="name" operator="in"><value>${long}</value></condition>`);
    await expect(chips(window)).toHaveCount(1, { timeout: METADATA_WAIT });
    const tooltip = window.getByRole('tooltip').filter({ hasText: long });

    await chips(window).first().getByRole('button', { name: /^Remove / }).hover();
    await window.waitForTimeout(700);
    await expect(tooltip).toHaveCount(0);

    await chips(window).first().locator('.chip-text').hover();
    await expect(tooltip).toBeVisible();
  });

  test('Between has a field for each value: no chips', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="createdon" operator="between"><value>1</value><value>2</value></condition>');

    await expect(field(window, 'multi-value-first')).toHaveValue('1', { timeout: METADATA_WAIT });
    await expect(field(window, 'multi-value-second')).toHaveValue('2');
    await expect(field(window, 'multi-values')).toHaveCount(0);
    await expect(window.locator('app-value-chips')).toHaveCount(0);
  });
});

test.describe('PER-204 two fields for the operators with two values', () => {
  const first = (window: Page) => field(window, 'multi-value-first');
  const second = (window: Page) => field(window, 'multi-value-second');
  const chips = (window: Page) => window.locator('app-multi-value-form app-value-chips li');
  // An empty value renders as <value/>
  const valueNodes = async (window: Page) => ((await renderedXml(window)).match(/<value[/>]/g) ?? []).length;

  /** The clipboard of the system is shared with the owner, so the paste is an event with its own data. */
  async function pasteInto(input: Locator, text: string): Promise<void> {
    await input.evaluate((element, pasted) => {
      const data = new DataTransfer();
      data.setData('text', pasted);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  }

  test('From and To write the values in order, also when To is filled first', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"/>');
    await expect(second(window)).toBeVisible({ timeout: METADATA_WAIT });
    expect(await valueNodes(window)).toBe(0);

    await second(window).fill('50');
    await expect.poll(() => valueNodes(window)).toBe(2);
    await expect.poll(() => renderedXml(window)).toContain('<value/><value>50</value>');

    await first(window).fill('10');
    await expect.poll(() => renderedXml(window)).toContain('<value>10</value><value>50</value>');

    await first(window).fill('5');
    await expect.poll(() => renderedXml(window)).toContain('<value>5</value><value>50</value>');
  });

  test('the same value in both fields is kept, and the condition is valid', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"/>');
    await expect(first(window)).toBeVisible({ timeout: METADATA_WAIT });

    await first(window).fill('5');
    await second(window).fill('5');
    await second(window).press('Tab');

    await expect.poll(() => renderedXml(window)).toContain('<value>5</value><value>5</value>');
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(window.locator('#error-values')).toHaveCount(0);
  });

  test('an empty To goes when the focus leaves the pair, and the error shows under it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"/>');
    await expect(first(window)).toBeVisible({ timeout: METADATA_WAIT });

    await first(window).fill('1');
    await second(window).fill('2');
    await second(window).fill('');
    await expect.poll(() => valueNodes(window)).toBe(2);
    await second(window).press('Tab');

    await expect.poll(() => valueNodes(window)).toBe(1);
    await expect(window.locator('#error-values')).toContainText('needs exactly two values');
    await expect(second(window)).toHaveAttribute('aria-invalid', 'true');
    await expect(first(window)).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('an empty To of a Between from the XML is marked for a screen reader after a click in and out, without typing', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"><value>10</value></condition>');
    await expect(first(window)).toHaveValue('10', { timeout: METADATA_WAIT });

    await second(window).click();
    await second(window).press('Tab');

    await expect(window.locator('#error-values')).toContainText('needs exactly two values');
    await expect(second(window)).toHaveAttribute('aria-invalid', 'true');
    await expect(second(window)).toHaveAttribute('aria-describedby', 'error-values');
    await expect(first(window)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(first(window)).not.toHaveAttribute('aria-describedby', /.+/);
  });

  test('a refused paste keeps the error and shows its hint under it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"><value>10</value></condition>');
    await expect(first(window)).toHaveValue('10', { timeout: METADATA_WAIT });
    await second(window).click();
    await second(window).press('Tab');
    await expect(window.locator('#error-values')).toBeVisible();

    await pasteInto(second(window), 'a\nb\nc');

    const form = window.locator('app-multi-value-form');
    await expect(form.locator('#error-values')).toBeVisible();
    await expect(form.getByText('Paste one or two values.', { exact: true }).and(form.locator('p.text-muted-foreground'))).toBeVisible();
    await expect(second(window)).toHaveAttribute('aria-describedby', 'error-values');
    expect(await valueNodes(window)).toBe(1);
  });

  test('the x of a field empties it and nothing else', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"><value>1</value><value>2</value></condition>');
    await expect(first(window)).toHaveValue('1', { timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Clear From' }).click();

    await expect(first(window)).toHaveValue('');
    await expect(second(window)).toHaveValue('2');
    await expect(first(window)).toBeFocused();
    await expect.poll(() => renderedXml(window)).toContain('<value>2</value>');
  });

  test('a paste of two lines fills both fields, three lines add nothing', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"/>');
    await expect(first(window)).toBeVisible({ timeout: METADATA_WAIT });

    await pasteInto(second(window), '10\n50');
    await expect(first(window)).toHaveValue('10');
    await expect(second(window)).toHaveValue('50');
    await expect.poll(() => renderedXml(window)).toContain('<value>10</value><value>50</value>');

    await pasteInto(first(window), 'a\nb\nc');
    await expect(window.locator('app-multi-value-form')).toContainText('Paste one or two values.');
    await expect(first(window)).toHaveValue('10');
    expect(await valueNodes(window)).toBe(2);
  });

  test('values beyond the second are chips, and Remove all removes only them', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="numberofemployees" operator="between"><value>1</value><value>2</value><value>3</value><value>4</value></condition>');

    await expect(first(window)).toHaveValue('1', { timeout: METADATA_WAIT });
    await expect(second(window)).toHaveValue('2');
    await expect(chips(window)).toHaveCount(2);
    await expect(window.locator('app-multi-value-form')).toContainText('2 extra values');
    await expect(first(window)).not.toHaveAttribute('aria-invalid', 'true');

    await window.getByRole('button', { name: 'Remove all' }).click();

    await expect(chips(window)).toHaveCount(0);
    await expect.poll(() => valueNodes(window)).toBe(2);
    await expect.poll(() => renderedXml(window)).toContain('<value>1</value><value>2</value>');
  });
});

test.describe('PER-271 the clear button of a field of Between is an Undo step of its own', () => {
  const fields = [
    ['From', 'multi-value-first', '<value>555</value><value>9</value>'],
    ['To', 'multi-value-second', '<value>1</value><value>555</value>']
  ];

  for (const [label, id, typed] of fields) {
    test(`one Undo brings back what was typed in ${label}, the next one what was there before`, async ({ app, window }) => {
      const input = (page: Page) => field(page, id);
      await openCondition(app, window, '<condition attribute="numberofemployees" operator="between"><value>1</value><value>9</value></condition>');
      await expect(input(window)).toBeVisible({ timeout: METADATA_WAIT });

      await input(window).fill('555');
      await expect.poll(() => renderedXml(window)).toContain(typed);
      await window.getByRole('button', { name: `Clear ${label}` }).click();

      await expect(input(window)).toHaveValue('');
      await expect(input(window)).toBeFocused();

      await pressHistory(window, 'undo');
      await expect.poll(() => renderedXml(window)).toContain(typed);
      await pressHistory(window, 'undo');
      await expect.poll(() => renderedXml(window)).toContain('<value>1</value><value>9</value>');
    });
  }

  // A loaded condition shows its errors from the start, so only a new one can tell that the clear is not a leave
  test('clearing a field of a condition built in the tree keeps the focus and shows no error', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();
    await nodeRow(window, 'condition').click();
    await field(window, 'condition-attribute').fill('numberofemployees');
    await window.getByRole('option', { name: /^numberofemployees\b/ }).first().click();
    await chooseOption(window, 'scalar-operator', 'Between');
    const from = field(window, 'multi-value-first');

    await from.fill('555');
    await window.getByRole('button', { name: 'Clear From' }).click();

    await expect(from).toHaveValue('');
    await expect(from).toBeFocused();
    await expect(window.locator('app-multi-value-form .fl-invalid')).toHaveCount(0);
  });
});

test.describe('PER-292 Remove all of the extra values of Between is an Undo step of its own', () => {
  test('one Undo brings back the extra values and keeps what was typed in From, the next one the old From', async ({ app, window }) => {
    await openCondition(app, window,
      '<condition attribute="numberofemployees" operator="between"><value>1</value><value>2</value><value>3</value></condition>');
    const from = field(window, 'multi-value-first');
    await expect(from).toBeVisible({ timeout: METADATA_WAIT });

    await from.fill('555');
    await expect.poll(() => renderedXml(window)).toContain('<value>555</value><value>2</value><value>3</value>');
    await window.getByRole('button', { name: 'Remove all' }).click();
    await expect.poll(() => renderedXml(window)).toContain('<value>555</value><value>2</value></condition>');

    await pressHistory(window, 'undo');
    await expect.poll(() => renderedXml(window)).toContain('<value>555</value><value>2</value><value>3</value>');
    await pressHistory(window, 'undo');
    await expect.poll(() => renderedXml(window)).toContain('<value>1</value><value>2</value><value>3</value>');
  });
});

test.describe('PER-196 the values of In and Not In are picked from the options', () => {
  const chips = (window: Page) => window.locator('app-option-multi-select app-value-chips li');
  const option = (window: Page, name: string | RegExp) => window.getByRole('option', { name });

  test('two options picked in the list are written at the end, and an uncheck removes only its value', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="in"/>');
    await expect(field(window, 'status-values')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'status-values').click();
    await expect(window.getByRole('listbox')).toHaveAttribute('aria-multiselectable', 'true');
    await option(window, /^Inactive/).click();
    await option(window, /^Active/).click();

    await expect(field(window, 'status-values')).toContainText('2 selected');
    await expect.poll(() => renderedXml(window)).toContain('<value>1</value><value>0</value>');
    await expect(chips(window)).toHaveCount(2);
    await expect(chips(window).first()).toContainText('Inactive');

    await option(window, /^Inactive/).click();

    await expect.poll(() => renderedXml(window)).not.toContain('<value>1</value>');
    expect(await renderedXml(window)).toContain('<value>0</value>');
    await expect(field(window, 'status-values')).toContainText('1 selected');
  });

  test('a letter typed in the open list moves the highlight to the option whose name starts with it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="in"/>');
    await expect(field(window, 'status-values')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'status-values').click();
    await expect(window.getByRole('listbox')).toBeVisible();
    // The codes are 0 and 1: only the names can start with a letter
    await window.keyboard.press('i');

    await expect(window.locator('hlm-select-item[data-highlighted]')).toContainText('Inactive');
  });

  test('a code that is not in the list stays, with its mark, and the x of its chip removes it', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="in"><value>0</value><value>999</value></condition>');
    await expect(chips(window)).toHaveCount(2, { timeout: METADATA_WAIT });
    await expect(chips(window).nth(1)).toContainText('not in the list');
    await expect(field(window, 'status-values')).toContainText('2 selected');

    await field(window, 'status-values').click();
    await option(window, /^Inactive/).click();
    await expect.poll(() => renderedXml(window)).toContain('<value>0</value><value>999</value><value>1</value>');

    await window.keyboard.press('Escape');
    await window.getByRole('button', { name: 'Remove 999' }).click();
    await expect.poll(() => renderedXml(window)).toContain('<value>0</value><value>1</value>');
  });

  test('a Boolean that holds true in the XML is shown as the checked option 1', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="donotemail" operator="in"><value>true</value></condition>');
    await expect(field(window, 'boolean-values')).toContainText('1 selected', { timeout: METADATA_WAIT });
    await expect(chips(window)).toHaveCount(1);
    await expect(chips(window).first()).not.toContainText('not in the list');

    await field(window, 'boolean-values').click();
    await expect(window.getByRole('option', { selected: true })).toHaveCount(1);
    await expect(window.getByRole('option', { selected: true })).toContainText('(1)');

    await window.getByRole('option', { name: /\(0\)/ }).click();
    // The value written is the code, and the one from the XML stays as it is
    await expect.poll(() => renderedXml(window)).toContain('<value>true</value><value>0</value>');
  });

  test('Enter codes instead shows the field of the codes with the paste of a list, and Choose from the list comes back', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="in"/>');
    await expect(field(window, 'status-values')).toBeVisible({ timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Enter codes instead' }).click();
    await expect(field(window, 'multi-values')).toBeFocused();
    await field(window, 'multi-values').evaluate(input => {
      const data = new DataTransfer();
      data.setData('text', '0\n1\n');
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => renderedXml(window)).toContain('<value>0</value><value>1</value>');

    await window.getByRole('button', { name: 'Choose from the list' }).click();
    await expect(field(window, 'status-values')).toContainText('2 selected');
    await expect(chips(window)).toHaveCount(2);
  });

  test('Between keeps the two fields of the codes', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="statecode" operator="between"><value>0</value><value>1</value></condition>');

    await expect(field(window, 'multi-value-first')).toHaveValue('0', { timeout: METADATA_WAIT });
    await expect(field(window, 'multi-value-second')).toHaveValue('1');
    await expect(window.locator('app-option-multi-select')).toHaveCount(0);
  });
});

test.describe('PER-212, PER-205 the open list of options shows the selected option', () => {
  // Industry of an account has 33 options: the list scrolls
  async function expectHighlightedInView(window: Page): Promise<void> {
    const list = window.locator('hlm-select-content');
    await expect(list).toBeVisible();
    expect(await list.evaluate(el => el.scrollHeight > el.clientHeight), 'the list must scroll for this test to mean anything').toBe(true);
    await expect.poll(() => list.evaluate(el => {
      const option = el.querySelector('hlm-select-item[data-highlighted]');
      if (!option) return 'no highlighted option';
      const inside = el.getBoundingClientRect();
      const box = option.getBoundingClientRect();
      return box.top >= inside.top - 1 && box.bottom <= inside.bottom + 1 ? 'in view' : `out of view by ${Math.round(Math.max(inside.top - box.top, box.bottom - inside.bottom))} px`;
    })).toBe('in view');
  }

  test('a choice with one value opens with its option in view', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="industrycode" operator="eq" value="16"/>');
    await expect(field(window, 'picklist-value')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'picklist-value').click();
    await expectHighlightedInView(window);
    await expect(window.locator('hlm-select-item[data-highlighted]')).toContainText('16');
  });

  test('a choice with In opens with its last picked option in view', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="industrycode" operator="in"><value>16</value></condition>');
    await expect(field(window, 'picklist-values')).toBeVisible({ timeout: METADATA_WAIT });

    await field(window, 'picklist-values').click();
    await expectHighlightedInView(window);
    await expect(window.locator('hlm-select-item[data-highlighted]')).toContainText('16');
  });
});

test.describe('PER-139 order warnings respect entityname', () => {
  test('orders on the same column of different entities are not duplicates', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/>' +
      '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="p"><attribute name="fullname"/></link-entity>' +
      '<order entityname="p" attribute="fullname"/><order attribute="fullname"/></entity></fetch>');

    await expect(treeRow(window, 'p.fullname').or(treeRow(window, 'fullname')).first()).toBeVisible();
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0, { timeout: METADATA_WAIT });
  });

  test('the same column twice is still a duplicate', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><attribute name="name"/><order attribute="name"/><order attribute="name"/></entity></fetch>');

    await expect(window.locator('.tree-row .warning-icon').first()).toBeVisible();
  });
});

test.describe('PER-169 a column picked from the list is taken even when its name is already typed', () => {
  async function newCondition(app: Parameters<typeof loadQuery>[0], window: Page): Promise<void> {
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><attribute name="name"/></entity></fetch>');
    await treeRow(window, 'account').first().click();
    await window.getByRole('button', { name: 'Add filter' }).click();
    await nodeRow(window, 'condition').click();
  }

  test('a click on the option that equals the typed name shows the operator and the value without leaving the field', async ({ app, window }) => {
    await newCondition(app, window);
    await expect(field(window, 'string-operator')).toHaveCount(0);

    await field(window, 'condition-attribute').fill('name');
    await window.locator('hlm-autocomplete-item', { has: window.locator('.logical-name', { hasText: /^name$/ }) }).click({ timeout: METADATA_WAIT });

    await expect(field(window, 'condition-attribute')).toBeFocused();
    await expect(field(window, 'string-operator')).toBeVisible();
    await expect(field(window, 'string-value')).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('attribute="name"');
  });

  test('Enter after the full name shows the operator and the value', async ({ app, window }) => {
    await newCondition(app, window);

    const column = field(window, 'condition-attribute');
    await column.fill('name');
    await expect(window.locator('hlm-autocomplete-item').first()).toBeVisible({ timeout: METADATA_WAIT });
    await column.press('Enter');

    await expect(field(window, 'string-operator')).toBeVisible();
    await expect(field(window, 'string-value')).toBeVisible();
  });
});
