import { ElectronApplication, Locator, Page } from '@playwright/test';
import { loadQuery, selectRow, treeRow } from '../support/builder';
import { clipboardText, keepingClipboard } from '../support/clipboard';
import { expect, test } from '../support/fixtures';
import { logRequests, relationshipsOf } from '../support/requests';

/** Columns every environment has: a text with a length, a choice and a lookup. */
const ACCOUNTS = '<fetch top="3"><entity name="account"><attribute name="websiteurl"/><attribute name="industrycode"/>'
  + '<attribute name="primarycontactid"/></entity></fetch>';
const WRONG_NAMES = '<fetch><entity name="account"><attribute name="nosuchcolumn"/>'
  + '<link-entity name="nosuchtable" from="accountid" to="accountid"/></entity></fetch>';
/** The first metadata of a table takes a while */
const METADATA_WAIT = 90_000;
/** The two requests that only the panel sends */
const PANEL_REQUEST = /\/EntityDefinitions\(LogicalName='\w+'\)(\?\$select=LogicalName,SchemaName,|\/Attributes\(LogicalName='\w+'\)$)/;

const INDUSTRY_OPTIONS = /Attributes\(LogicalName='industrycode'\)\/Microsoft\.Dynamics\.CRM\.PicklistAttributeMetadata/;
/** An environment numbers its own choices like this */
const NINE_DIGITS = [100000000, 727000000];

const panel = (window: Page) => window.getByRole('region', { name: 'Metadata' });
const toggle = (window: Page) => window.getByTestId('metadata-toggle');
const title = (window: Page) => panel(window).locator('.metadata-name');
const kind = (window: Page) => panel(window).locator('.metadata-kind');
const search = (window: Page) => panel(window).getByRole('textbox', { name: 'Search properties and values' });
const section = (window: Page, name: string) => panel(window).getByRole('button', { name: new RegExp(`^${name}\\b`) });
const property = (window: Page, label: string) => panel(window)
  .locator('.metadata-row', { has: window.locator('.metadata-label', { hasText: new RegExp(`^${label}$`) }) })
  .locator('.metadata-value-text');
const editor = (window: Page) => window.locator('[data-pane="editor"] .cm-content');
const code = (window: Page) => window.getByRole('region', { name: 'Code' });
const codeToggle = (window: Page) => window.getByTestId('code-toggle');
const viewTab = (window: Page, name: string) => window.locator('button.view-tab', { hasText: name });

const resize = (app: ElectronApplication, width: number) =>
  app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(value, 816), width);

async function openPanel(window: Page, name: string): Promise<void> {
  await toggle(window).click();
  await expect(title(window)).toHaveText(name, { timeout: METADATA_WAIT });
  // The header shows the name while the content still loads, and the focus moves only to a search field that is there
  await expect(search(window)).toBeVisible({ timeout: METADATA_WAIT });
}

const panelWidth = async (window: Page) => Math.round((await panel(window).boundingBox())!.width);
const splitter = (window: Page) => window.getByRole('separator', { name: 'Resize the metadata panel' });

async function dragSplitter(window: Page, by: number): Promise<void> {
  const box = (await splitter(window).boundingBox())!;
  const y = box.y + box.height / 2;
  await window.mouse.move(box.x + box.width / 2, y);
  await window.mouse.down();
  await window.mouse.move(box.x + box.width / 2 + by, y, { steps: 5 });
  await window.mouse.up();
}

const lineCount = (value: Locator) => value.locator('.metadata-value-text').evaluate(text => text.getClientRects().length);

/** How many pixels of the text of a value lie under its copy icon */
const coveredByIcon = (value: Locator) => value.evaluate(button => {
  const text = button.querySelector('.metadata-value-text')!.getBoundingClientRect();
  return text.right - button.querySelector('.metadata-copy-icon')!.getBoundingClientRect().left;
});

/** How many pixels of the drawing of the copy icon are cut off on the right */
const cutFromIcon = (value: Locator) => value.locator('.metadata-copy-icon').evaluate(icon =>
  icon.querySelector('svg')!.getBoundingClientRect().right - icon.getBoundingClientRect().right);

test.describe('PER-357 the metadata panel', () => {
  test('a closed panel asks for nothing; an open one follows the selected node from the table to its columns', async ({ app, window }) => {
    test.setTimeout(300_000);
    const requests = logRequests(window);
    await loadQuery(app, window, ACCOUNTS);
    for (const row of ['industrycode', 'primarycontactid', 'websiteurl', 'account']) {
      await selectRow(window, row);
    }
    await expect(panel(window)).toHaveCount(0);
    expect(requests.since().filter(url => PANEL_REQUEST.test(url))).toEqual([]);
    const text = await editor(window).innerText();

    await openPanel(window, 'account');
    await expect(toggle(window)).toHaveAttribute('aria-pressed', 'true');
    await expect(kind(window)).toHaveText('Table');
    await expect(property(window, 'Logical name')).toHaveText('account');
    await expect(property(window, 'Set name')).toHaveText('accounts');
    await expect(property(window, 'Ownership')).toHaveText('User or team');
    await expect(section(window, 'One to many')).toHaveAttribute('aria-expanded', 'false');
    await expect(section(window, 'One to many')).toContainText(/\d/, { timeout: METADATA_WAIT });

    await selectRow(window, 'industrycode');
    await expect(title(window)).toHaveText('industrycode', { timeout: METADATA_WAIT });
    await expect(kind(window)).toHaveText('Column of account');
    await expect(property(window, 'Type')).toHaveText('Choice');
    await expect(section(window, 'Choices')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(window).locator('.metadata-row-number').first()).toHaveText('1', { timeout: METADATA_WAIT });

    await selectRow(window, 'primarycontactid');
    await expect(property(window, 'Type')).toHaveText('Lookup', { timeout: METADATA_WAIT });
    await expect(panel(window).getByRole('button', { name: 'Copy Target table: contact' })).toBeVisible();

    await selectRow(window, 'websiteurl');
    await expect(property(window, 'Type')).toHaveText('Text', { timeout: METADATA_WAIT });
    await expect(property(window, 'Max length')).toHaveText(/^\d[\d,]*$/);
    await expect(property(window, 'Required')).toHaveText('Optional');

    expect(await editor(window).innerText()).toBe(text);
  });

  test('the search narrows the rows, a value is copied, and the focus is not lost when the panel closes', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'account');
    await openPanel(window, 'account');
    await expect(section(window, 'Many to one')).toContainText(/\d/, { timeout: METADATA_WAIT });

    await search(window).fill('primarycontactid');
    await expect(section(window, 'Many to one')).toContainText(/1 of \d+/);
    await expect(panel(window).getByRole('button', { name: 'Copy Column: primarycontactid' })).toBeVisible();
    await expect(property(window, 'Logical name')).toHaveCount(0);

    await search(window).press('Escape');
    await expect(search(window)).toHaveValue('');
    await expect(section(window, 'Many to one')).toHaveAttribute('aria-expanded', 'false');

    await search(window).fill('no such property');
    await expect(panel(window)).toContainText('Nothing matches "no such property".');
    await panel(window).getByRole('button', { name: 'Clear search' }).last().click();
    await expect(property(window, 'Logical name')).toHaveText('account');
    await expect(search(window)).toBeFocused();

    await keepingClipboard(app, async () => {
      await panel(window).getByRole('button', { name: 'Copy Set name: accounts' }).click();
      await expect.poll(() => clipboardText(app)).toBe('accounts');
    });

    await panel(window).getByRole('button', { name: 'Close metadata' }).click();
    await expect(panel(window)).toHaveCount(0);
    await expect(toggle(window)).toBeFocused();

    await window.keyboard.press('ControlOrMeta+I');
    await expect(title(window)).toHaveText('account');
    await search(window).focus();
    await window.keyboard.press('ControlOrMeta+I');
    await expect(panel(window)).toHaveCount(0);
    await expect(toggle(window)).toBeFocused();
  });

  test('Show metadata of the menu of an unselected Entity row shows that table', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'websiteurl');

    await treeRow(window, 'account').first().click({ button: 'right' });
    await window.getByTestId('menu-metadata').click();

    await expect(title(window)).toHaveText('account', { timeout: METADATA_WAIT });
    await expect(kind(window)).toHaveText('Table');
  });

  test('the splitter changes the width by the mouse and the keys, down to 280 px, and the width is kept', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'account');
    await openPanel(window, 'account');
    const width = () => panelWidth(window);
    expect(await width()).toBe(320);

    await dragSplitter(window, 120);
    await expect.poll(width).toBeGreaterThan(400);
    const dragged = await width();
    await splitter(window).focus();
    await window.keyboard.press('ArrowLeft');
    await expect.poll(width).toBeLessThan(dragged);
    const kept = await width();

    await panel(window).getByRole('button', { name: 'Close metadata' }).click();
    await toggle(window).click();
    await expect.poll(width).toBe(kept);
    await window.reload();
    await expect(panel(window)).toBeVisible();
    await expect.poll(width).toBe(kept);

    await dragSplitter(window, -600);
    await expect.poll(width).toBe(280);
  });

  test('a choice value of nine digits stays on one line at 320 and at 280 px', async ({ app, window }) => {
    test.setTimeout(300_000);
    // The sandbox has no choice with such values, so the answer is made up
    await window.route(INDUSTRY_OPTIONS, route => route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        OptionSet: { Options: NINE_DIGITS.map(value => ({ Value: value, Label: { UserLocalizedLabel: { Label: `Option ${value}` } } })) }
      })
    }));
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'industrycode');
    await openPanel(window, 'industrycode');
    const numbers = NINE_DIGITS.map(value => panel(window).getByRole('button', { name: `Copy Value: ${value}` }));
    await expect(numbers[0]).toBeVisible({ timeout: METADATA_WAIT });

    for (const width of [320, 280]) {
      if (width === 280) await dragSplitter(window, -600);
      await expect.poll(() => panelWidth(window)).toBe(width);
      for (const number of numbers) {
        expect(await lineCount(number), `the lines of a value at ${width} px`).toBe(1);
        await number.hover();
        expect(await cutFromIcon(number)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('the copy icon of a relationship covers no part of its names and nothing scrolls sideways', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'account');
    await openPanel(window, 'account');
    for (const name of ['Many to one', 'One to many', 'Many to many']) {
      await section(window, name).click({ timeout: METADATA_WAIT });
    }
    const column = panel(window).getByRole('button', { name: 'Copy Column: primarycontactid' });
    const relation = panel(window).locator('.metadata-relation', { has: window.getByRole('button', { name: 'Copy Column: primarycontactid' }) });

    for (const value of [column, relation.getByRole('button', { name: 'Copy Table: contact' })]) {
      await value.hover();
      await expect(value.locator('.metadata-copy-icon')).toBeVisible();
      expect(await coveredByIcon(value)).toBeLessThanOrEqual(0.5);
      expect(await cutFromIcon(value)).toBeLessThanOrEqual(0.5);
    }

    await dragSplitter(window, -600);
    await expect.poll(() => panelWidth(window)).toBe(280);
    expect(await panel(window).locator('.metadata-body').evaluate(body => body.scrollWidth - body.clientWidth)).toBe(0);
  });

  test('a table or a column that does not exist is told so', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, WRONG_NAMES);
    await selectRow(window, 'nosuchcolumn');
    await toggle(window).click();
    await expect(panel(window)).toContainText('Column nosuchcolumn not found in account.', { timeout: METADATA_WAIT });

    await selectRow(window, 'nosuchtable');
    await expect(panel(window)).toContainText('Table nosuchtable not found in this environment.', { timeout: METADATA_WAIT });
  });

  test('in a narrow window the panel lies over the editor and makes way for the code, the XML and a run', async ({ app, window }) => {
    test.setTimeout(300_000);
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'account');
    await openPanel(window, 'account');
    await editor(window).click();

    try {
      await resize(app, 960);
      await expect(editor(window)).toBeHidden();
      await expect(search(window)).toBeFocused();

      await codeToggle(window).click();
      await expect(panel(window)).toHaveCount(0);
      await expect(code(window)).toBeVisible();

      await toggle(window).click();
      await expect(title(window)).toHaveText('account');
      await expect(codeToggle(window)).toHaveAttribute('aria-pressed', 'false');
      await viewTab(window, 'Xml').click();
      await expect(panel(window)).toHaveCount(0);
      await expect(code(window)).toBeVisible();
      await codeToggle(window).click();
      await expect(editor(window)).toBeVisible();

      await toggle(window).click();
      await window.getByRole('button', { name: 'Execute' }).click();
      await expect(panel(window)).toHaveCount(0);
      // Such a close is not remembered
      expect(await window.evaluate(() => localStorage.getItem('power-explorer.metadata-panel-open'))).toBe('true');
    } finally {
      await resize(app, 1536);
    }

    await viewTab(window, 'Xml').click();
    await toggle(window).click();
    await codeToggle(window).click();
    await expect(code(window)).toBeVisible();
    const boxes = await Promise.all([panel(window), editor(window), code(window)].map(pane => pane.boundingBox()));
    expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x);
    expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);
    await codeToggle(window).click();
  });
});

test.describe('PER-395 a long list of relationships', () => {
  const COUNT = 600;
  // every third name is long, so that its relationship takes more lines than the others
  const relationships = Array.from({ length: COUNT }, (_, index) => {
    const n = String(index).padStart(3, '0');
    const long = index % 3 === 0 ? '_with_a_rather_long_name_that_does_not_fit_on_one_line' : '';
    return {
      SchemaName: `pe_account_table${n}${long}`,
      ReferencedEntity: 'account',
      ReferencedAttribute: 'accountid',
      ReferencingEntity: `pe_table${n}`,
      ReferencingAttribute: `pe_accountid${long}`,
      ReferencedEntityNavigationPropertyName: `pe_account_table${n}`,
      ReferencingEntityNavigationPropertyName: 'pe_accountid'
    };
  });

  test('keeps one Tab stop and the focus in view through "Show 200 more", the arrows, Home and End (made-up answers)', async ({ app, window }) => {
    test.setTimeout(300_000);
    await window.route(relationshipsOf('account'), route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        LogicalName: 'account', OneToManyRelationships: relationships, ManyToOneRelationships: [], ManyToManyRelationships: []
      })
    }));
    await loadQuery(app, window, ACCOUNTS);
    await selectRow(window, 'account');
    await openPanel(window, 'account');
    const relations = panel(window).locator('.metadata-relation');
    const tabStops = panel(window).locator('.metadata-body [data-cell][tabindex="0"]');
    const focused = panel(window).locator('.metadata-body [data-cell]:focus');
    /** The focused value is inside the list, not under the header that stays on top, and its icon is drawn */
    const expectFocusInView = async (row: number) => {
      await expect(relations.nth(row).locator('[data-cell]:focus')).toHaveCount(1);
      await expect(tabStops).toHaveCount(1);
      await expect(focused).toHaveAttribute('tabindex', '0');
      await expect(focused.locator('.metadata-copy-icon')).toBeVisible();
      await expect.poll(() => focused.evaluate(cell => {
        const body = cell.closest('.metadata-body')!.getBoundingClientRect();
        const box = cell.getBoundingClientRect();
        return box.top >= body.top && box.bottom <= body.bottom + 1;
      })).toBe(true);
    };

    await section(window, 'One to many').click();
    await expect(relations).toHaveCount(50);
    for (const [shown, first] of [[250, 50], [450, 250], [600, 450]]) {
      await panel(window).getByRole('button', { name: /^Show \d+ more$/ }).focus();
      // The rows around the button are drawn before a person presses it: two frames let the list do that
      await window.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await window.keyboard.press('Enter');
      await expect(relations).toHaveCount(shown);
      await expectFocusInView(first);
    }

    await window.keyboard.press('ArrowDown');
    await expectFocusInView(451);
    await window.keyboard.press('ArrowUp');
    await window.keyboard.press('ArrowUp');
    await expectFocusInView(449);
    await window.keyboard.press('ArrowRight');
    await expectFocusInView(449);

    // the last row of the list is the header of the next section, the first one is a property
    await window.keyboard.press('End');
    await expect(focused).toContainText('Many to many');
    await window.keyboard.press('ArrowUp');
    await window.keyboard.press('ArrowUp');
    await expectFocusInView(COUNT - 1);
    await window.keyboard.press('Home');
    await expect(tabStops).toHaveCount(1);
    await expect(panel(window).locator('[data-row]').first().locator('[data-cell]:focus')).toHaveCount(1);
  });
});
