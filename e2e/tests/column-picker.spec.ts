import { ElectronApplication, Locator, Page, Route } from '@playwright/test';
import { loadQuery, nodeRow, pressHistory, selectRow, treeRow } from '../support/builder';
import { editorText, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { columnList, logRequests } from '../support/requests';

const WAIT = 60_000;

const forbidden = (route: Route): Promise<void> =>
  route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });

const userQuery = (columns: string) => `<fetch top="3"><entity name="systemuser">${columns}</entity></fetch>`;
const NAME_AND_DOMAIN = userQuery('<attribute name="fullname"/><attribute name="domainname"/>');

const xml = async (window: Page): Promise<string> => withoutWhitespace(await editorText(window));
const entry = (window: Page): Locator => window.getByTestId('columns-entry');
const dialog = (window: Page): Locator => window.getByRole('dialog');
const search = (window: Page): Locator => dialog(window).getByLabel('Search by name or display name');
const list = (window: Page): Locator => dialog(window).getByRole('listbox');
const column = (window: Page, name: string): Locator => dialog(window).locator(`[data-column="${name}"]`);
const count = (window: Page): Locator => dialog(window).getByTestId('column-count');
const summary = (window: Page): Locator => dialog(window).getByTestId('column-summary');
const warning = (window: Page): Locator => dialog(window).getByTestId('column-warning');
const button = (window: Page, name: string | RegExp): Locator => dialog(window).getByRole('button', { name, exact: typeof name === 'string' });

async function start(app: ElectronApplication, window: Page, query: string, column = 'fullname'): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, column).first()).toBeVisible({ timeout: WAIT });
}

/** Opens the picker from the row of the form and waits for the columns. */
async function openPicker(window: Page, entity: string): Promise<void> {
  await selectRow(window, entity);
  await entry(window).click();
  await expect(list(window).getByRole('option').first()).toBeVisible({ timeout: WAIT });
}

/** The list is virtual: a column is brought into it by the search. */
async function find(window: Page, name: string): Promise<Locator> {
  await search(window).fill(name);
  await expect(column(window, name)).toBeVisible();
  return column(window, name);
}

async function tick(window: Page, name: string): Promise<void> {
  await (await find(window, name)).click();
}

async function resultHeaders(window: Page): Promise<string> {
  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
  return (await window.locator('th.result-header-cell').allInnerTexts()).join('|').toLowerCase();
}

test.describe('PER-353 pick many columns at once', () => {
  test('adds several columns and removes one by one Apply, which one Undo takes back', async ({ app, window }) => {
    await start(app, window, NAME_AND_DOMAIN);
    await selectRow(window, 'systemuser');
    await expect(entry(window)).toContainText('2 in the query');
    const before = await xml(window);
    await openPicker(window, 'systemuser');

    await expect(dialog(window)).toContainText('Columns of systemuser');
    await expect(search(window)).toBeFocused();
    await expect(await find(window, 'domainname')).toHaveAttribute('aria-selected', 'true');
    await search(window).fill('');
    await expect(summary(window)).toHaveText('No changes');
    await expect(button(window, 'Apply')).toBeDisabled();

    for (const name of ['internalemailaddress', 'businessunitid', 'createdon']) {
      await tick(window, name);
      await expect(column(window, name)).toContainText('new');
    }
    await tick(window, 'domainname');
    await expect(column(window, 'domainname')).toContainText('removed');
    await expect(summary(window)).toHaveText('3 to add, 1 to remove');
    // "Selected" shows everything that changes, the unticked column too
    await search(window).fill('');
    await button(window, 'Selected 4').click();
    await expect(list(window).getByRole('option')).toHaveCount(5);
    await button(window, 'Apply').click();

    await expect(dialog(window)).toHaveCount(0);
    await expect(entry(window)).toBeFocused();
    await expect(entry(window)).toContainText('4 in the query');
    await expect(window.locator('.tree-row.selected')).toContainText('systemuser');
    // In the order of the names, after the column that stayed
    await expect.poll(() => xml(window)).toContain(withoutWhitespace('<attribute name="fullname" /><attribute name="businessunitid" />'
      + '<attribute name="createdon" /><attribute name="internalemailaddress" />'));
    expect(await xml(window)).not.toContain('domainname');

    await pressHistory(window, 'undo');
    await expect.poll(() => xml(window)).toBe(before);
    await pressHistory(window, 'redo');
    await expect.poll(() => xml(window)).toContain('internalemailaddress');

    const headers = await resultHeaders(window);
    // The header of a column of the main table is its display name
    for (const name of ['full name', 'business unit', 'created on', 'primary email']) {
      expect(headers).toContain(name);
    }
  });

  test('warns about an unticked column with settings, Keep brings it back, Cancel changes nothing', async ({ app, window }) => {
    await start(app, window, userQuery('<attribute name="fullname" alias="who"/>\n<!-- the login -->\n<attribute name="domainname"/>'
      + '<attribute name="createdon"/><attribute name="createdon" alias="since"/><attribute name="no_such_column"/>'));
    const before = await xml(window);
    await openPicker(window, 'systemuser');

    // A column that the list does not have stays ticked and cannot be unticked
    const unknown = column(window, 'no_such_column');
    await expect(unknown).toContainText('Not listed for systemuser, so it stays in the query');
    await expect(unknown.getByTitle('Power Explorer does not list this column for systemuser')).toBeVisible();
    // The row says it is locked, so the click has to be forced
    await unknown.click({ force: true });
    await expect(unknown).toHaveAttribute('aria-selected', 'true');
    await expect(warning(window)).toHaveCount(0);

    await tick(window, 'createdon');
    await expect(column(window, 'createdon')).toContainText('2×');
    await tick(window, 'fullname');
    await tick(window, 'domainname');
    await expect(warning(window)).toContainText('3 columns you unticked have settings that Apply will remove');
    await expect(warning(window)).toContainText('alias who');
    await expect(warning(window)).toContainText('2 nodes: alias since');
    await expect(warning(window)).toContainText('comment');

    // The rows of the warning: createdon, domainname, fullname
    const keep = (name: string): Locator => button(window, `Keep ${name}`);
    // The bottom row goes: the new bottom one takes the focus
    await keep('fullname').click();
    await expect(keep('domainname')).toBeFocused();
    // A row above goes: the one that moved into its place takes the focus
    await keep('createdon').click();
    await expect(warning(window)).toContainText('1 column you unticked has settings that Apply will remove');
    await expect(keep('domainname')).toBeFocused();
    // The last one: the list takes the focus and shows the column, far from the top
    await search(window).fill('');
    await keep('domainname').click();
    await expect(warning(window)).toHaveCount(0);
    await expect(list(window)).toBeFocused();
    await expect(list(window)).toHaveAttribute('aria-activedescendant', 'column-option-domainname');
    await expect(column(window, 'domainname')).toBeInViewport();
    await expect(summary(window)).toHaveText('No changes');

    // A column that the search hides leaves the active row as it is
    await tick(window, 'fullname');
    await search(window).fill('createdon');
    await keep('fullname').click();
    await expect(list(window)).toBeFocused();
    await expect(list(window)).toHaveAttribute('aria-activedescendant', 'column-option-createdon');

    // With nothing in the list the search takes the focus
    await tick(window, 'fullname');
    await search(window).fill('no column has this name');
    await keep('fullname').click();
    await expect(search(window)).toBeFocused();

    await tick(window, 'fullname');
    await button(window, 'Cancel').click();
    await expect(dialog(window)).toHaveCount(0);
    expect(await xml(window)).toBe(before);
  });

  test('ticks and unticks all the columns that the search shows by the checkbox of the header', async ({ app, window }) => {
    await start(app, window, NAME_AND_DOMAIN);
    await openPicker(window, 'systemuser');
    await tick(window, 'createdon');
    const all = dialog(window).getByTestId('column-tick-all');
    await search(window).fill('email');
    await expect(count(window)).toHaveText(/ of /);
    const matches = Number((await count(window).innerText()).split(' ')[0]);
    expect(matches).toBeGreaterThan(2);
    await expect(all).toHaveAttribute('aria-checked', 'false');

    await list(window).getByRole('option').first().click();
    await expect(all).toHaveAttribute('aria-checked', 'mixed');
    const mixedFill = await all.evaluate(element => getComputedStyle(element).backgroundColor);
    await all.click();
    await expect(all).toHaveAttribute('aria-checked', 'true');
    // The partial state is filled as the full one
    await expect(all).toHaveCSS('background-color', mixedFill);
    await expect(summary(window)).toHaveText(`${matches + 1} to add`);

    await all.click();
    await expect(all).toHaveAttribute('aria-checked', 'false');
    // createdon was ticked outside the search
    await expect(summary(window)).toHaveText('1 to add');
    await expect(await find(window, 'createdon')).toHaveAttribute('aria-selected', 'true');
  });

  test('offers to read the columns again and leaves the focus in the search', async ({ app, window }) => {
    let refuse = true;
    await window.route(columnList('systemuser'), route => refuse ? forbidden(route) : route.continue());
    await start(app, window, NAME_AND_DOMAIN);
    await selectRow(window, 'systemuser');
    await entry(window).click();
    await expect(dialog(window)).toContainText('Could not load the columns of systemuser.', { timeout: WAIT });

    refuse = false;
    await button(window, 'Try again').click();
    await expect(search(window)).toBeFocused();
    await expect(list(window).getByRole('option').first()).toBeVisible({ timeout: WAIT });
  });

  test('narrows the list by Required, On forms and In views, which load when they are turned on', async ({ app, window }) => {
    const requests = logRequests(window);
    const sent = (part: string) => requests.since().filter(url => url.includes(part)).length;
    await start(app, window, '<fetch top="3"><entity name="account"><attribute name="name"/></entity></fetch>', 'name');
    await openPicker(window, 'account');
    await expect(count(window)).toHaveText(/^\d+ columns$/);
    const all = Number((await count(window).innerText()).split(' ')[0]);
    expect(all).toBeGreaterThan(100);
    const shown = async (): Promise<number> => Number((await count(window).innerText()).split(' ')[0]);
    expect([sent('/systemforms'), sent('/savedqueries')]).toEqual([0, 0]);

    await button(window, 'Required').click();
    await expect(count(window)).toHaveText(new RegExp(`^\\d+ of ${all}$`));
    const required = await shown();
    expect(required).toBeGreaterThan(0);
    expect(required).toBeLessThan(30);
    await expect(column(window, 'name')).toBeVisible();
    await button(window, 'Required').click();
    await expect(count(window)).toHaveText(`${all} columns`);

    for (const [filter, request] of [['On forms', '/systemforms'], ['In views', '/savedqueries']]) {
      await button(window, filter).click();
      await expect(count(window)).toHaveText(new RegExp(`^\\d+ of ${all}$`), { timeout: WAIT });
      expect(await shown()).toBeGreaterThan(0);
      expect(sent(request)).toBe(1);
      await find(window, 'telephone1');
      await search(window).fill('versionnumber');
      await expect(dialog(window)).toContainText('No column matches the search and the filters.');
      await search(window).fill('');
      await button(window, filter).click();
      await expect(count(window)).toHaveText(`${all} columns`);
    }

    // Together they narrow, and a tick that a filter hides stays
    await tick(window, 'versionnumber');
    await search(window).fill('');
    await button(window, 'On forms').click();
    await expect(count(window)).toHaveText(new RegExp(`of ${all}$`));
    const onForms = await shown();
    await button(window, 'In views').click();
    await expect.poll(shown).toBeLessThan(onForms);
    await expect(summary(window)).toHaveText('1 to add');
    await expect(button(window, 'Selected 2')).toBeVisible();
    await search(window).fill('versionnumber');
    await button(window, 'Clear search and filters').click();
    await expect(count(window)).toHaveText(`${all} columns`);
  });

  test('keeps the list working when the forms cannot be read, and tries again', async ({ app, window }) => {
    let refuse = true;
    let refused = 0;
    await window.route(url => url.pathname.endsWith('/systemforms'), route => {
      if (!refuse) return route.continue();
      refused++;
      return forbidden(route);
    });
    await start(app, window, NAME_AND_DOMAIN);
    await openPicker(window, 'systemuser');
    const all = await count(window).innerText();

    await button(window, 'On forms').click();
    await expect(dialog(window)).toContainText('Could not load the forms of systemuser.');
    await expect(button(window, 'On forms')).toHaveAttribute('aria-pressed', 'false');
    await expect(count(window)).toHaveText(all);
    await tick(window, 'createdon');
    await expect(summary(window)).toHaveText('1 to add');

    // Fails again: the focus stays on the filter
    await button(window, 'Try again to load the forms').click();
    await expect.poll(() => refused).toBe(2);
    await expect(dialog(window)).toContainText('Could not load the forms of systemuser.');
    await expect(button(window, 'On forms')).toBeFocused();

    refuse = false;
    await search(window).fill('');
    await button(window, 'Try again to load the forms').click();
    await expect(button(window, 'On forms')).toBeFocused();
    await expect(count(window)).toHaveText(/ of /, { timeout: WAIT });
    await expect(dialog(window)).not.toContainText('Could not load the forms');
  });

  test('picks the columns of a link-entity from the menu of its row', async ({ app, window }) => {
    await start(app, window, userQuery('<attribute name="fullname"/>'
      + '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity>'));
    await treeRow(window, 'businessunit').first().click({ button: 'right' });
    await window.getByTestId('menu-choose-columns').click();
    await expect(list(window).getByRole('option').first()).toBeVisible({ timeout: WAIT });
    await expect(dialog(window)).toContainText('Columns of businessunit (bu)');

    await tick(window, 'createdon');
    await button(window, 'Apply').click();

    await expect(window.locator('[data-tree]')).toBeFocused();
    await expect.poll(() => xml(window)).toContain(withoutWhitespace('<attribute name="name" /><attribute name="createdon" /></link-entity>'));
    await expect(entry(window)).toContainText('2 in the query');
    expect(await resultHeaders(window)).toContain('bu.createdon');
  });

  test('is closed to a node without a table and to a link that only filters', async ({ app, window }) => {
    await selectRow(window, 'Entity');
    await expect(entry(window)).toContainText('Choose an entity first');
    await expect(entry(window)).toHaveAttribute('aria-disabled', 'true');
    await entry(window).click({ force: true });
    await expect(dialog(window)).toHaveCount(0);

    await start(app, window, userQuery('<attribute name="fullname"/>'
      + '<link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="any"/>'));
    await selectRow(window, 'businessunit');
    await expect(window.locator('#link-type')).toContainText('any');
    await expect(entry(window)).toHaveCount(0);
    await treeRow(window, 'businessunit').first().click({ button: 'right' });
    await expect(window.getByTestId('menu-choose-columns')).toBeDisabled();
  });

  test('works from the keyboard on a table with hundreds of columns', async ({ app, window }) => {
    await start(app, window, '<fetch top="3"><entity name="contact"><attribute name="fullname"/></entity></fetch>');
    await selectRow(window, 'contact');
    // A button that is still checking the table ignores the key
    await expect(entry(window)).not.toHaveAttribute('aria-disabled', 'true', { timeout: WAIT });
    await entry(window).focus();
    await window.keyboard.press('Enter');
    await expect(list(window).getByRole('option').first()).toBeVisible({ timeout: WAIT });
    const total = Number((await count(window).innerText()).split(' ')[0]);
    expect(total).toBeGreaterThan(150);
    // Only the rows near the view are drawn
    expect(await list(window).getByRole('option').count()).toBeLessThan(60);

    const active = async (): Promise<Locator> => {
      const id = await list(window).getAttribute('aria-activedescendant');
      return window.locator(`[id="${id}"]`);
    };
    await window.keyboard.press('ArrowDown');
    await expect(list(window)).toBeFocused();
    await window.keyboard.press('End');
    await expect(await active()).toHaveAttribute('aria-posinset', `${total}`);
    await expect(await active()).toBeInViewport();
    await window.keyboard.press('PageUp');
    await expect(await active()).toBeInViewport();
    await window.keyboard.press('Home');
    await window.keyboard.press('ArrowDown');
    await expect(await active()).toHaveAttribute('aria-posinset', '2');
    await window.keyboard.press('Space');
    await expect(await active()).toHaveAttribute('aria-selected', 'true');
    await expect(summary(window)).toHaveText('1 to add');
    await window.keyboard.press('ArrowUp');
    await window.keyboard.press('ArrowUp');
    await expect(search(window)).toBeFocused();

    // The mouse scrolls the active row away: another one of the view takes its place
    await list(window).evaluate(element => element.scrollTop = 3200);
    // One call for both reads: a redraw between two calls can remove the row that the first one named
    await expect.poll(() => list(window).evaluate(element =>
      Number(document.getElementById(element.getAttribute('aria-activedescendant'))?.getAttribute('aria-posinset')))).toBeGreaterThan(90);
    await expect(await active()).toBeInViewport();

    // The first Escape clears the search, the second closes without a question
    await search(window).fill('email');
    await search(window).press('Escape');
    await expect(search(window)).toHaveValue('');
    await expect(dialog(window)).toBeVisible();
    await search(window).press('Escape');
    await expect(dialog(window)).toHaveCount(0);
    await expect(entry(window)).toBeFocused();

    await window.keyboard.press('Enter');
    await tick(window, 'emailaddress1');
    await window.keyboard.press('ControlOrMeta+Enter');
    await expect(dialog(window)).toHaveCount(0);
    await expect.poll(() => xml(window)).toContain('emailaddress1');
    // Ctrl+Enter applied the picker and did not run the query
    await expect(window.locator('tr.result-row')).toHaveCount(0);
  });

  test('asks about unparsed editor text before it opens, and shows the hints of the query', async ({ app, window }) => {
    await start(app, window, '<fetch top="3"><entity name="systemuser"><all-attributes/><attribute name="fullname"/></entity></fetch>');
    await selectRow(window, 'systemuser');
    await setEditorText(app, window, NAME_AND_DOMAIN);

    await entry(window).click();
    await expect(window.getByTestId('unparsed-discard')).toBeVisible();
    await expect(window.getByRole('alertdialog')).toBeVisible();
    await expect(list(window)).toHaveCount(0);
    await window.getByTestId('unparsed-discard').click();

    await expect(list(window).getByRole('option').first()).toBeVisible({ timeout: WAIT });
    await expect(dialog(window).getByTestId('column-hint')).toContainText('All Attributes already returns every column of systemuser.');
    // A click beside the dialog keeps it open
    await window.mouse.click(5, 400);
    await expect(dialog(window)).toBeVisible();
    await button(window, 'Cancel').click();
    await expect(dialog(window)).toHaveCount(0);

    await loadQuery(app, window, '<fetch aggregate="true"><entity name="systemuser"><attribute name="fullname" alias="n" aggregate="count"/></entity></fetch>');
    await openPicker(window, 'systemuser');
    await expect(dialog(window).getByTestId('column-hint')).toContainText('This is an aggregate query.');
    await expect(await find(window, 'fullname')).toContainText('alias');
    await expect(column(window, 'fullname')).toContainText('count');
  });
});
