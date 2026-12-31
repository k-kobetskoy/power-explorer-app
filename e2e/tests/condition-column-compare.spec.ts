import { Locator, Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));
const contactLink = '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc" link-type="inner"><attribute name="fullname"/></link-entity>';
const query = (condition: string, links = '') =>
  `<fetch top="5"><entity name="account"><attribute name="name"/><filter>${condition}</filter>${links}</entity></fetch>`;

const toggle = (window: Page): Locator => window.locator('app-compare-mode-toggle');
const columnField = (window: Page): Locator => field(window, 'condition-valueof');
const columnError = (window: Page): Locator => window.locator('#error-valueof');
const option = (window: Page, name: string | RegExp): Locator => window.getByRole('option', { name });

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, condition: string, links = ''): Promise<void> {
  await loadQuery(app, window, query(condition, links));
  await nodeRow(window, 'condition').click();
}

test.describe('PER-173 a condition compares its column with another column (valueof)', () => {
  test('the switch is offered for Equal and not for Like, Null or In', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" value="x"/>');
    await expect(field(window, 'string-value')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(toggle(window).getByRole('button', { name: 'Column' })).toBeVisible();

    for (const operator of ['Like', 'Null', 'In']) {
      await chooseOption(window, 'string-operator', operator);
      await expect(toggle(window).getByRole('button')).toHaveCount(0);
    }
  });

  test('Column leaves only valueof in the XML and Value leaves only value', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" value="x"/>');
    await expect(field(window, 'string-value')).toBeVisible({ timeout: METADATA_WAIT });

    await toggle(window).getByRole('button', { name: 'Column' }).click();
    await expect(columnField(window)).toBeVisible();
    await expect(field(window, 'string-value')).toHaveCount(0);
    // An empty attribute is not written to the XML: the mode lives in the node
    await expect.poll(() => renderedXml(window)).toContain('operator="eq"/>');

    await columnField(window).fill('accountnumber');
    await columnField(window).press('Enter');
    await expect.poll(() => renderedXml(window)).toContain('valueof="accountnumber"');

    await toggle(window).getByRole('button', { name: 'Value' }).click();
    await expect(field(window, 'string-value')).toBeVisible();
    await expect.poll(() => renderedXml(window)).not.toContain('valueof');

    await field(window, 'string-value').fill('y');
    await expect.poll(() => renderedXml(window)).toContain('operator="eq"value="y"/>');
  });

  test('a condition from the XML opens in the Column mode, and the list offers columns of the same type', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof="accountnumber"/>', contactLink);

    await expect(columnField(window)).toHaveValue('accountnumber', { timeout: METADATA_WAIT });
    await expect(field(window, 'string-value')).toHaveCount(0);
    await expect(window.getByRole('combobox', { name: 'Column · String' })).toBeVisible();

    await columnField(window).click();
    await expect(option(window, /^accountnumber/)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(option(window, /^pc\.address1_city/)).toBeVisible();
    // The column of the condition itself and columns of another type are not offered
    await expect(option(window, /^name\b/)).toHaveCount(0);
    await expect(option(window, /^revenue/)).toHaveCount(0);
    await expect(option(window, /^pc\.annualincome/)).toHaveCount(0);
  });

  test('alias. narrows the list to the link-entity, and a pick is written as alias.column', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof=""/>', contactLink);
    await expect(columnField(window)).toBeVisible({ timeout: METADATA_WAIT });

    await columnField(window).click();
    await columnField(window).fill('pc.');
    await expect(option(window, /^pc\.address1_city/)).toBeVisible({ timeout: METADATA_WAIT });
    await expect(option(window, /^accountnumber/)).toHaveCount(0);
    await columnField(window).fill('pc.fullna');
    await expect(option(window, /^pc\.fullname/)).toBeVisible();
    // Half a name is not written to the node: it waits for a pick, Enter or leaving the field
    expect(await renderedXml(window)).not.toContain('pc.fullna');

    await option(window, /^pc\.fullname/).click();
    await expect.poll(() => renderedXml(window)).toContain('valueof="pc.fullname"');
  });

  test('a column, an alias and a type that do not fit are errors under the Column field', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof="xyz"/>', contactLink);
    await expect(columnError(window)).toHaveText(`'xyz' is not a column of account.`, { timeout: METADATA_WAIT });

    await columnField(window).fill('pc.fulname');
    await columnField(window).press('Enter');
    await expect(columnError(window)).toHaveText(`'fulname' is not a column of contact (pc).`);

    await columnField(window).fill('px.fullname');
    await columnField(window).press('Enter');
    await expect(columnError(window)).toHaveText(`No link-entity with alias 'px'.`);

    await columnField(window).fill('pc.annualincome');
    await columnField(window).press('Enter');
    await expect(columnError(window)).toHaveText(
      `'pc.annualincome' is a Money column, 'name' is a String column. Compare columns of the same type.`);

    await columnField(window).fill('pc.fullname');
    await columnField(window).press('Enter');
    await expect(columnError(window)).toHaveCount(0);
  });

  test('the answer to the typed text comes before the note about a link-entity without an alias', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof=""/>',
      '<link-entity name="contact" from="contactid" to="primarycontactid" link-type="inner"><attribute name="fullname"/></link-entity>');
    await expect(columnField(window)).toBeVisible({ timeout: METADATA_WAIT });

    await columnField(window).click();
    await columnField(window).fill('xyzxyz');
    const answer = window.getByTestId('valueof-empty');
    const note = window.getByTestId('valueof-no-alias');
    await expect(answer).toContainText('matches "xyzxyz"');
    await expect(note).toContainText('contact has no alias');
    const [answerBox, noteBox] = [await answer.boundingBox(), await note.boundingBox()];
    expect(answerBox.y).toBeLessThan(noteBox.y);
    await expect(window.locator('.cdk-overlay-container [role="separator"]')).toHaveCount(1);
  });

  test('an empty Column asks for a column', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof=""/>');
    await expect(columnError(window)).toHaveText(`Operator 'eq' needs a column to compare with.`, { timeout: METADATA_WAIT });
  });

  test('Like with a valueof from the XML is an error that keeps the column, and the clear button leaves the Column mode', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="like" valueof="accountnumber"/>');

    await expect(columnField(window)).toHaveValue('accountnumber', { timeout: METADATA_WAIT });
    await expect(toggle(window).getByRole('button')).toHaveCount(0);
    await expect(columnError(window)).toContainText('Only Equal, Not Equal, Greater Than, Greater Equal, Less Than and Less Equal can compare with a column');
    expect(await renderedXml(window)).toContain('valueof="accountnumber"');

    await window.getByRole('button', { name: 'Clear column' }).click();
    await expect(field(window, 'string-value')).toBeVisible();
    await expect(field(window, 'string-value')).toBeFocused();
    await expect(columnField(window)).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).not.toContain('valueof');
  });

  test('choosing an operator that cannot compare columns drops the column and shows Value', async ({ app, window }) => {
    await openCondition(app, window, '<condition attribute="name" operator="eq" valueof="accountnumber"/>');
    await expect(columnField(window)).toBeVisible({ timeout: METADATA_WAIT });

    await chooseOption(window, 'string-operator', 'Like');
    await expect(field(window, 'string-value')).toBeVisible();
    await expect(columnField(window)).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toContain('operator="like"/>');
    expect(await renderedXml(window)).not.toContain('valueof');
  });

  test('a query that compares two columns runs in Dataverse', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter><condition attribute="createdon" operator="le" valueof="modifiedon"/></filter></entity></fetch>');
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled({ timeout: METADATA_WAIT });

    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});

test.describe('PER-407 valueof cannot name a matchfirstrowusingcrossapply link or a link inside it from outside', () => {
  const crossApplyLink = (body: string) => contactLink.replace('link-type="inner"', 'link-type="matchfirstrowusingcrossapply"')
    .replace('<attribute name="fullname"/>', body);
  const cases = [
    {
      name: 'the cross apply link itself',
      alias: 'pc',
      links: crossApplyLink('<attribute name="fullname"/>'),
      reason: 'has the type matchfirstrowusingcrossapply'
    },
    {
      name: 'a link inside it',
      alias: 'u',
      links: crossApplyLink('<link-entity name="account" from="accountid" to="parentcustomerid" alias="u" link-type="inner"/>'),
      reason: 'is inside a matchfirstrowusingcrossapply link'
    }
  ];

  for (const { name, alias, links, reason } of cases) {
    test(`${name} is an error under Column, is not offered and turns Execute off`, async ({ app, window }) => {
      const column = alias === 'u' ? 'name' : 'fullname';
      await openCondition(app, window, `<condition attribute="name" operator="eq" valueof="${alias}.${column}"/>`, links);

      await expect(columnError(window)).toHaveText(
        `The link-entity '${alias}' ${reason}, so its columns cannot be compared from outside it. Pick another column.`,
        { timeout: METADATA_WAIT });
      await expect(window.getByRole('button', { name: 'Execute' })).toHaveAttribute('aria-disabled', 'true');

      await columnField(window).fill('');
      await columnField(window).click();
      await expect(option(window, /^accountnumber/)).toBeVisible({ timeout: METADATA_WAIT });
      await expect(option(window, new RegExp(`^(pc|${alias})\\.`))).toHaveCount(0);
    });
  }

  test('a condition with entityname of a link inside it compares with a column of that link and runs', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>'
      + '<filter><condition entityname="u" attribute="name" operator="eq" valueof="u.name"/></filter>'
      + '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="c" link-type="matchfirstrowusingcrossapply">'
      + '<link-entity name="organization" from="organizationid" to="organizationid" alias="u" link-type="inner"/>'
      + '</link-entity></entity></fetch>');
    await nodeRow(window, 'condition').click();
    await expect(columnField(window)).toHaveValue('u.name', { timeout: METADATA_WAIT });
    // The type in the label tells that the columns of the link are loaded, so the condition is judged
    await expect(window.getByRole('combobox', { name: 'Column · String' })).toBeVisible({ timeout: METADATA_WAIT });
    await expect(columnError(window)).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled();

    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });
});

test.describe('PER-408 valueof inside a link cannot use the alias of a link that opens a query', () => {
  const inside = (alias: string) => `<filter><condition attribute="createdon" operator="le" valueof="${alias}modifiedon"/></filter>`;

  test('its own alias in a link in a filter is an error until the alias is removed, then the query runs', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter>'
      + `<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu" link-type="any">${inside('bu.')}</link-entity>`
      + '</filter></entity></fetch>');
    await nodeRow(window, 'condition').click();

    await expect(columnError(window)).toHaveText(
      `The alias 'bu' cannot be used inside its own link-entity here. Write the column without the alias.`, { timeout: METADATA_WAIT });
    await expect(window.getByRole('button', { name: 'Execute' })).toHaveAttribute('aria-disabled', 'true');

    await columnField(window).fill('modifiedon');
    await columnField(window).press('Enter');
    await expect.poll(() => renderedXml(window)).toContain('valueof="modifiedon"');
    await expect(columnError(window)).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled();

    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('a cross apply link around the condition is an error under Column and is not offered', async ({ app, window }) => {
    await openCondition(app, window, '',
      '<link-entity name="contact" from="contactid" to="primarycontactid" alias="pc" link-type="matchfirstrowusingcrossapply">'
      + `<link-entity name="contact" from="contactid" to="contactid" alias="u" link-type="inner">${inside('pc.')}</link-entity></link-entity>`);

    await expect(columnError(window)).toHaveText(
      `The columns of the link-entity 'pc' cannot be compared from inside it. Pick another column.`, { timeout: METADATA_WAIT });
    await expect(window.getByRole('button', { name: 'Execute' })).toHaveAttribute('aria-disabled', 'true');

    await columnField(window).fill('');
    await columnField(window).click();
    await expect(option(window, /^account\./).first()).toBeVisible({ timeout: METADATA_WAIT });
    await expect(option(window, /^pc\./)).toHaveCount(0);
  });
});

test.describe('PER-290 valueof cannot name a link-entity of type exists or in from outside', () => {
  for (const type of ['exists', 'in']) {
    test(`a link of type ${type} is an error under Column, is not offered and turns Execute off`, async ({ app, window }) => {
      await openCondition(app, window, '<condition attribute="name" operator="eq" valueof="pc.fullname"/>',
        contactLink.replace('link-type="inner"', `link-type="${type}"`));

      await expect(columnError(window)).toHaveText(
        `The link-entity 'pc' only filters the parent rows, so its columns cannot be compared. Pick another column.`, { timeout: METADATA_WAIT });
      await expect(window.getByRole('button', { name: 'Execute' })).toHaveAttribute('aria-disabled', 'true');

      await columnField(window).fill('');
      await columnField(window).click();
      await expect(option(window, /^accountnumber/)).toBeVisible({ timeout: METADATA_WAIT });
      await expect(option(window, /^pc\./)).toHaveCount(0);
    });
  }
});
