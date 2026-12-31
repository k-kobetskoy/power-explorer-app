import { Locator, Page, Route } from '@playwright/test';
import { loadQuery, nodeRow, pressHistory } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { expectXml, METADATA_WAIT } from '../support/form-state';

// The names of records are read from the screen and compared, never written here
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONTACTS_REQUEST = /\/api\/data\/v9\.2\/contacts\?/;

const query = (entity: string, condition: string) =>
  `<fetch top="2"><entity name="${entity}"><attribute name="createdon"/><filter>${condition}</filter></entity></fetch>`;

const value = (window: Page): Locator => window.locator('#scalar-value');
const searchButton = (window: Page): Locator => window.getByRole('button', { name: 'Search records' });
const popover = (window: Page): Locator => window.locator('[data-record-picker]');
const searchInput = (window: Page): Locator => popover(window).getByRole('combobox', { name: 'Search by name' });
const options = (window: Page): Locator => popover(window).getByRole('option');
const recordName = (window: Page): Locator => window.getByTestId('record-name');
const editor = (window: Page): Locator => window.locator('.cm-content');
const tableButtons = (window: Page): Locator => popover(window).getByRole('group', { name: 'Table' }).getByRole('button');

/** Top of the box of a shown element. */
const topOf = async (element: Locator): Promise<number> => (await element.boundingBox())!.y;

async function openCondition(app: Parameters<typeof loadQuery>[0], window: Page, entity: string, condition: string): Promise<void> {
  await loadQuery(app, window, query(entity, condition));
  await nodeRow(window, 'condition').click();
}

/** The name of a row of the list, as it is shown. */
const nameOf = (row: Locator): Promise<string> => row.locator('div > div').first().innerText();

async function openSearch(window: Page): Promise<void> {
  await searchButton(window).click({ timeout: METADATA_WAIT });
  await expect(searchInput(window)).toBeFocused();
  await expect(options(window).first()).toBeVisible({ timeout: METADATA_WAIT });
}

async function valuesInXml(window: Page): Promise<string[]> {
  return Array.from(withoutWhitespace(await editorText(window)).matchAll(/<value>([^<]*)<\/value>/g), match => match[1]);
}

test.describe('PER-354 the record of a lookup condition is found by its name', () => {
  test('one value: the picked record gives its id and its name, a typed name opens the search, and Undo takes the pick back', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="primarycontactid" operator="eq"/>');
    await openSearch(window);
    const name = await nameOf(options(window).first());

    await searchInput(window).press('Enter');

    await expect(popover(window)).toHaveCount(0);
    await expect(searchButton(window)).toHaveAttribute('aria-expanded', 'false');
    await expect(value(window)).toHaveValue(GUID);
    await expect(value(window)).toBeFocused();
    await expect(recordName(window)).toHaveText(name);
    const id = await value(window).inputValue();
    await expectXml(window, `value="${id}"`);
    expect(await editorText(window)).not.toContain('uiname');

    await pressHistory(window, 'undo');
    await expect(value(window)).toHaveValue('');
    await expect(recordName(window)).toHaveCount(0);

    const part = name.slice(0, 3);
    await value(window).fill(part);
    await value(window).press('Enter');
    await expect(searchInput(window)).toHaveValue(part);
    await expect(options(window).first()).toContainText(part, { ignoreCase: true, timeout: METADATA_WAIT });
    await expect(window.locator('#error-value')).toHaveCount(0);

    await searchInput(window).press('Escape');
    await expect(popover(window)).toHaveCount(0);
    await expect(value(window)).toBeFocused();
  });

  test('a new id takes the old uiname and uitype out of the query, and Undo brings them back', async ({ app, window }) => {
    const old = '00000000-0000-0000-0000-000000000001';
    await openCondition(app, window, 'account',
      `<condition attribute="primarycontactid" operator="eq" value="${old}" uiname="Made up" uitype="contact"/>`);
    await openSearch(window);

    await options(window).first().click();

    await expect(value(window)).not.toHaveValue(old);
    await expect.poll(() => editorText(window)).not.toContain('uiname');
    expect(await editorText(window)).not.toContain('uitype');

    await pressHistory(window, 'undo');
    await expectXml(window, `value="${old}" uiname="Made up" uitype="contact"`);
  });

  test('In: two records become chips with their names and the search stays open', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="primarycontactid" operator="in"/>');
    await openSearch(window);
    const names = [await nameOf(options(window).nth(0)), await nameOf(options(window).nth(1))];

    await options(window).nth(0).click();
    await options(window).nth(1).click();

    await expect(popover(window)).toBeVisible();
    await expect(options(window).nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(options(window).nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => valuesInXml(window)).toHaveLength(2);
    const ids = await valuesInXml(window);
    const chips = window.locator('app-multi-value-form app-value-chips li');
    await expect(chips).toHaveCount(2);
    for (const index of [0, 1]) {
      await expect(chips.nth(index)).toContainText(names[index]);
      await expect(chips.nth(index)).toContainText(ids[index].slice(0, 8));
    }

    await options(window).nth(0).click();
    await expect(chips).toHaveCount(1);
    await searchInput(window).press('Escape');
    await expect(window.locator('#multi-values')).toBeFocused();
    await pressHistory(window, 'undo');
    await expect(chips).toHaveCount(2);
  });

  test('an owner is searched in the table that is chosen, and its name says the table', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="ownerid" operator="eq"/>');
    await openSearch(window);
    const tables = tableButtons(window);
    await expect(tables).toHaveText(['User', 'Team']);
    await expect(tables.first()).toHaveAttribute('data-state', 'on');

    const teams = window.waitForResponse(response => /\/teams\?/.test(response.url()), { timeout: METADATA_WAIT });
    await tables.filter({ hasText: 'Team' }).click();
    expect((await teams).ok()).toBe(true);
    await expect(options(window).first()).toBeVisible({ timeout: METADATA_WAIT });
    const name = await nameOf(options(window).first());
    await options(window).first().click();

    await expect(value(window)).toHaveValue(GUID);
    await expect(recordName(window)).toHaveText(`${name} · Team`);
    expect(await editorText(window)).not.toContain('uitype');
  });

  test('the primary key of the table is searched, and the query with the picked record runs', async ({ app, window }) => {
    await openCondition(app, window, 'systemuser', '<condition attribute="systemuserid" operator="eq"/>');
    await openSearch(window);
    await options(window).first().click();
    await expect(value(window)).toHaveValue(GUID);

    const answer = window.waitForResponse(response => /\/systemusers\?fetchXml=/.test(response.url()), { timeout: METADATA_WAIT });
    await window.getByRole('button', { name: 'Execute' }).click();
    expect((await answer).ok()).toBe(true);
  });

  test('above the field the search input stays where it is while the list gets shorter', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="primarycontactid" operator="eq"/>');
    await openSearch(window);
    const panel = (await popover(window).boundingBox())!;
    expect(panel.y + panel.height).toBeLessThan(await topOf(value(window)));
    const before = await topOf(searchInput(window));

    await searchInput(window).fill('no such record 0000');
    await expect(popover(window)).toContainText('in its name', { timeout: METADATA_WAIT });

    expect(await topOf(searchInput(window))).toBe(before);
  });

  test('the rows of a new text are shown from the first one', async ({ app, window }) => {
    await openCondition(app, window, 'systemuser', '<condition attribute="systemuserid" operator="eq"/>');
    await openSearch(window);
    const list = popover(window).getByRole('listbox');
    const scrolled = (): Promise<number> => list.evaluate(element => element.scrollTop);
    for (let step = 0; step < 20; step++) {
      await searchInput(window).press('ArrowDown');
    }
    await expect.poll(scrolled).toBeGreaterThan(0);

    const answer = window.waitForResponse(response => /\/systemusers\?.*contains/.test(response.url()), { timeout: METADATA_WAIT });
    await searchInput(window).fill('a');
    expect((await answer).ok()).toBe(true);

    await expect.poll(scrolled).toBe(0);
    // Enough rows to scroll, so the list did not come back to the top only because it got short
    expect(await options(window).count()).toBeGreaterThan(10);
  });

  test('one value: a click into the XML editor shows the format error, Escape and the search button do not', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="primarycontactid" operator="eq"/>');
    const error = window.locator('#error-value');
    await expect(searchButton(window)).toBeVisible({ timeout: METADATA_WAIT });
    await value(window).fill('abc');

    await value(window).press('Enter');
    await searchInput(window).press('Escape');
    // The popover leaves after an animation: a click before that closes it instead of opening
    await expect(popover(window)).toHaveCount(0);
    await expect(value(window)).toBeFocused();
    await expect(error).toHaveCount(0);

    await searchButton(window).click();
    await expect(searchInput(window)).toBeFocused();
    await searchButton(window).click();
    await expect(popover(window)).toHaveCount(0);
    await expect(value(window)).toBeFocused();
    await expect(error).toHaveCount(0);

    await value(window).press('Enter');
    await expect(searchInput(window)).toBeFocused();
    await editor(window).click();
    await expect(popover(window)).toHaveCount(0);
    await expect(error).toContainText(`'abc' is not a valid GUID.`);
  });

  test('several values: a click into the XML editor shows the format error, Escape does not', async ({ app, window }) => {
    await openCondition(app, window, 'account', '<condition attribute="primarycontactid" operator="in"><value>abc</value></condition>');
    const error = window.locator('#error-values');
    await openSearch(window);
    // The pick hides the error until the field is left
    await options(window).first().click();
    await expect(error).toHaveCount(0);

    await searchInput(window).press('Escape');
    await expect(popover(window)).toHaveCount(0);
    await expect(window.locator('#multi-values')).toBeFocused();
    await expect(error).toHaveCount(0);

    await openSearch(window);
    await editor(window).click();
    await expect(popover(window)).toHaveCount(0);
    await expect(error).toContainText(`'abc' is not a valid GUID.`);
  });

  test('a table picked from the list gives the focus back to the search', async ({ app, window }) => {
    await openCondition(app, window, 'task', '<condition attribute="regardingobjectid" operator="eq"/>');
    await searchButton(window).click({ timeout: METADATA_WAIT });
    await expect(searchInput(window)).toBeFocused();

    await popover(window).locator('hlm-select-trigger button').click();
    await window.getByRole('option', { name: 'Contact', exact: true }).click();

    await expect(searchInput(window)).toBeFocused();
  });

  test('without access to the records the search says so, a pasted GUID stays and nothing else complains', async ({ app, window }) => {
    const forbidden = (route: Route) =>
      route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    await window.route(CONTACTS_REQUEST, forbidden);
    const id = '00000000-0000-0000-0000-000000000002';
    await openCondition(app, window, 'account', `<condition attribute="primarycontactid" operator="eq" value="${id}"/>`);

    await searchButton(window).click({ timeout: METADATA_WAIT });

    await expect(popover(window)).toContainText('You do not have access to the records of Contact. A GUID can still be pasted.', { timeout: METADATA_WAIT });
    await searchInput(window).press('Escape');
    await expect(value(window)).toHaveValue(id);
    await expect(recordName(window)).toHaveCount(0);
    await expect(window.getByRole('dialog')).toHaveCount(0);
    await expect(window.locator('[data-sonner-toast]')).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Execute' })).toBeEnabled();
  });
});
