import { ElectronApplication, Locator, Page } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const WAIT = 60_000;

// The answers are made up, so that the test knows every value; only the metadata comes from the sandbox
const attribute = (name: string): string => `<attribute name="${name}"/>`;
const query = (content: string, fetch = ''): string => `<fetch${fetch}><entity name="systemuser">${content}</entity></fetch>`;
const THREE_COLUMNS = query(attribute('fullname') + attribute('title') + attribute('address1_city'));
const LINKED = query(attribute('fullname') +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="outer">' + attribute('name') + '</link-entity>' +
  attribute('title'), ' count="30"');

const ALL_OF_A_LINK = query(attribute('fullname') +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="outer" alias="bu"><all-attributes/></link-entity>');

const CITIES = ['Kyiv', 'Lviv', 'Zurich'];
const userRow = (index: number): Record<string, string> => ({
  fullname: `User ${String(index + 1).padStart(2, '0')}`,
  title: `Role ${index % 2 ? 'B' : 'A'}`,
  address1_city: CITIES[index % CITIES.length]
});
const users = (count: number, from = 0): Record<string, string>[] => Array.from({ length: count }, (_, index) => userRow(from + index));

type Answer = (url: string) => { value: object[]; more?: boolean };

async function answerQueries(window: Page, answer: Answer): Promise<void> {
  await window.route(QUERY_REQUEST, route => {
    const url = decodeURIComponent(route.request().url());
    const { value, more } = answer(url);
    // The table adds a column for every property it gets, so only what the query asks for is sent
    const asked = value.map(row => Object.fromEntries(
      Object.entries(row).filter(([key]) => key.includes('.') || url.includes(`name="${key}"`))));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ value: asked, '@Microsoft.Dynamics.CRM.morerecords': !!more })
    });
  });
}

const openTab = (window: Page, name: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: name }).click();
const rows = (window: Page): Locator => window.locator('tr.result-row');
const header = (window: Page, index: number): Locator => window.locator('th.result-header-cell').nth(index);
const names = (window: Page): Locator => window.locator('th.result-header-cell .header-name');
const filter = (window: Page): Locator => window.locator('input.result-filter-input');
const filterCount = (window: Page): Locator => window.locator('.filter-count');
const columnsButton = (window: Page): Locator => window.locator('button.columns-button');
const listed = (window: Page): Locator => window.getByTestId('listed-column');
const menuItem = (window: Page, name: string): Locator => window.getByRole('menuitem', { name });

async function execute(app: ElectronApplication, window: Page, xml: string): Promise<void> {
  await openTab(window, 'Xml');
  await loadQuery(app, window, xml);
  await window.getByRole('button', { name: 'Execute' }).click();
  await openTab(window, 'Result');
  await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
}

/** The values of the first row by column, without "#": they tell the order of the columns in any language */
const firstRow = (window: Page): Locator => rows(window).first().locator('td.result-cell:not(.row-number-cell)');

const widths = (window: Page): Promise<number[]> => window.locator('th.result-header-cell')
  .evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().width)));

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  return (await locator.boundingBox())!;
}

/** Presses on the middle of a header and moves to the point; the button stays down */
async function dragHeader(window: Page, index: number, to: { x: number; y: number }): Promise<void> {
  const from = await box(header(window, index));
  await window.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await window.mouse.down();
  await window.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 2 });
  await window.mouse.move(to.x, to.y, { steps: 8 });
}

/** Presses on the right edge of a header and moves sideways; the button stays down */
async function dragEdge(window: Page, index: number, by: number): Promise<void> {
  const cell = await box(header(window, index));
  const x = cell.x + cell.width - 3;
  const y = cell.y + cell.height / 2;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x + by, y, { steps: 5 });
}

test.describe('PER-346 quick filter and column layout of the result table', () => {
  test('the filter narrows the loaded rows, says when none matches and takes Ctrl+F on the Result tab only', async ({ app, window }) => {
    await answerQueries(window, () => ({ value: users(30), more: true }));
    await execute(app, window, THREE_COLUMNS);
    await expect(filter(window)).toHaveAttribute('placeholder', 'Filter loaded rows');
    await expect(filter(window)).toHaveCSS('font-size', '13px');

    await rows(window).first().locator('td.result-cell').nth(1).click();
    await window.keyboard.press('ControlOrMeta+F');
    await expect(filter(window)).toBeFocused();
    await window.keyboard.type('zuri');
    await expect(filterCount(window)).toHaveText('10 of 30 loaded');
    await expect(rows(window).first().locator('.row-number-cell')).toHaveText('3');
    await expect(window.locator('.footer-count')).toContainText('30 rows loaded');

    await filter(window).fill('nowhere');
    await expect(window.locator('.no-matches')).toContainText('No loaded row matches "nowhere"');
    await expect(window.locator('.no-matches')).toContainText('Only the 30 loaded rows are searched');
    await expect(names(window)).toHaveCount(4);
    await expect(window.locator('.footer-page-label')).toHaveText('Page 1 of 1');
    await expect(window.getByRole('button', { name: 'Next page' })).toBeDisabled();

    await window.locator('.no-matches').getByRole('button', { name: 'Clear filter' }).click();
    await expect(filter(window)).toBeFocused();
    await expect(filter(window)).toHaveValue('');
    await expect(window.locator('.no-matches')).toHaveCount(0);

    await filter(window).fill('role b');
    await expect(filterCount(window)).toHaveText('15 of 30 loaded');
    await window.keyboard.press('Escape');
    await expect(filter(window)).toHaveValue('');
    await expect(filterCount(window)).toHaveCount(0);

    // on the Xml tab the key is the search of the editor
    await openTab(window, 'Xml');
    await window.locator('app-code-editor .cm-content').click();
    await window.keyboard.press('ControlOrMeta+F');
    await expect(window.locator('app-code-editor .cm-search')).toBeVisible();
  });

  test('the edge of a header changes the width, Escape brings it back, a double click fits it', async ({ app, window }) => {
    await answerQueries(window, () => ({ value: users(30) }));
    await execute(app, window, THREE_COLUMNS);
    const before = await widths(window);

    await dragEdge(window, 2, 90);
    await window.mouse.up();
    let now = await widths(window);
    // the columns beside it do not move; the last cell takes the rest of the frame
    expect(now.slice(0, 4)).toEqual([before[0], before[1], before[2] + 90, before[3]]);

    await dragEdge(window, 2, 60);
    await window.keyboard.press('Escape');
    await window.mouse.up();
    await expect.poll(() => widths(window).then(all => all[2])).toBe(now[2]);

    await dragEdge(window, 2, -1000);
    await window.mouse.up();
    now = await widths(window);
    expect(now[2]).toBe(64);
    // the drag of an edge is not a drag of the header
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);

    const edge = await box(header(window, 2).locator('.resize-handle'));
    await window.mouse.dblclick(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await expect.poll(() => widths(window).then(all => all[2])).toBeGreaterThan(64);
    expect((await widths(window))[2]).toBeLessThanOrEqual(600);

    await header(window, 2).focus();
    const fitted = (await widths(window))[2];
    await window.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => widths(window).then(all => all[2])).toBe(fitted + 16);
  });

  test('columns move by dragging, by the header menu and by keys, and are hidden, shown and reset', async ({ app, window }) => {
    await answerQueries(window, () => ({ value: users(30) }));
    await execute(app, window, THREE_COLUMNS);
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);

    // Escape cancels a drag
    const first = await box(header(window, 1));
    await dragHeader(window, 3, { x: first.x + 2, y: first.y + first.height / 2 });
    await expect(window.locator('.drop-line')).toBeVisible();
    await expect(window.locator('.column-drag-preview')).toBeVisible();
    await window.keyboard.press('Escape');
    await window.mouse.up();
    await expect(window.locator('.drop-line')).toHaveCount(0);
    await expect(window.locator('.column-drag-preview')).toHaveCount(0);
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);

    // further than 40 px from the table there is no drop line, and the header stays
    const frame = await box(window.locator('.table-frame'));
    const middle = first.y + first.height / 2;
    for (const outside of [{ x: frame.x - 80, y: middle },
      { x: first.x + 2, y: frame.y - 60 }, { x: first.x + 2, y: frame.y + frame.height + 60 }]) {
      await dragHeader(window, 3, outside);
      await expect(window.locator('.column-drag-preview')).toBeVisible();
      await expect(window.locator('.drop-line')).toHaveCount(0);
      await window.mouse.up();
      await expect(window.locator('.column-drag-preview')).toHaveCount(0);
      await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);
    }
    // a little outside still counts as the table
    await dragHeader(window, 3, { x: frame.x - 30, y: middle });
    await expect(window.locator('.drop-line')).toBeVisible();
    await window.keyboard.press('Escape');
    await window.mouse.up();

    // the drop line never goes left of "#"
    const number = await box(header(window, 0));
    await dragHeader(window, 3, { x: number.x + 2, y: number.y + number.height / 2 });
    const line = await box(window.locator('.drop-line'));
    expect(line.x).toBeGreaterThanOrEqual(number.x + number.width - 2);
    await window.mouse.up();
    await expect(firstRow(window)).toHaveText(['Kyiv', 'User 01', 'Role A']);

    await header(window, 1).click({ button: 'right' });
    await expect(menuItem(window, 'Move left')).toBeDisabled();
    await menuItem(window, 'Move to end').click();
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);
    await expect(header(window, 3)).toBeFocused();

    await window.keyboard.press('Alt+ArrowLeft');
    await expect(firstRow(window)).toHaveText(['User 01', 'Kyiv', 'Role A']);
    await expect(header(window, 2)).toBeFocused();
    await window.keyboard.press('Enter');
    await expect(menuItem(window, 'Move left')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(header(window, 2)).toBeFocused();

    await window.keyboard.press('Delete');
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A']);
    await expect(columnsButton(window)).toHaveAttribute('aria-label', 'Columns, 1 hidden');
    await expect(columnsButton(window).locator('.columns-count')).toHaveText('2 of 3');

    // the button looks like Raw JSON above it
    for (const button of [columnsButton(window), window.getByRole('button', { name: 'Raw JSON' })]) {
      await expect(button).toHaveCSS('font-size', '13px');
      await expect(button).toHaveCSS('column-gap', '6px');
    }
    await columnsButton(window).click();
    const search = window.getByRole('textbox', { name: 'Search columns' });
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('font-size', '13px');
    await expect(listed(window)).toHaveCount(3);
    await expect(listed(window).nth(1)).toHaveAttribute('aria-selected', 'false');

    // the common box takes all but the first one away, then one comes back
    const all = window.getByTestId('columns-show-all');
    await all.click();
    await all.click();
    await expect(window.getByTestId('columns-count')).toHaveText('1 of 3 shown');
    await expect(listed(window).nth(0)).toHaveAttribute('aria-disabled', 'true');
    await listed(window).nth(2).click();
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A']);

    await search.fill('no such column');
    await expect(window.getByText('No column matches')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await search.press('ArrowDown');
    await window.keyboard.press('ArrowDown');
    await window.keyboard.press(' ');
    await expect(window.getByTestId('columns-count')).toHaveText('3 of 3 shown');

    await window.getByRole('button', { name: 'Reset layout' }).click();
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', 'Kyiv']);
    await expect(window.getByRole('button', { name: 'Reset layout' })).toHaveAttribute('aria-disabled', 'true');
    await window.keyboard.press('Escape');
    await expect(window.getByRole('dialog')).toHaveCount(0);
    await expect(columnsButton(window)).toBeFocused();
  });

  test('a rerun with the same columns keeps the layout and the filter, other columns drop both', async ({ app, window }) => {
    let empty = false;
    await answerQueries(window, () => ({ value: empty ? [] : users(30) }));
    await execute(app, window, THREE_COLUMNS);

    await header(window, 3).click({ button: 'right' });
    await menuItem(window, 'Move to start').click();
    await header(window, 3).click({ button: 'right' });
    await menuItem(window, 'Hide column').click();
    await filter(window).fill('zurich');
    await expect(filterCount(window)).toHaveText('10 of 30');

    empty = true;
    await openTab(window, 'Xml');
    await window.getByRole('button', { name: 'Execute' }).click();
    await openTab(window, 'Result');
    await expect(window.locator('.no-data-message')).toHaveText('No results');
    await expect(filter(window)).toHaveCount(0);
    empty = false;

    // the same columns in another order, with a condition and a sorting
    await execute(app, window, query(attribute('title') + attribute('address1_city') + attribute('fullname') +
      '<order attribute="fullname"/><filter><condition attribute="fullname" operator="not-null"/></filter>'));
    await expect(filter(window)).toHaveValue('zurich');
    await expect(filterCount(window)).toHaveText('10 of 30');
    await expect(firstRow(window)).toHaveText(['Zurich', 'User 03']);

    await execute(app, window, query(attribute('fullname') + attribute('title')));
    await expect(filter(window)).toHaveValue('');
    await expect(rows(window).first().locator('.row-number-cell')).toHaveText('1');
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A']);
    await expect(columnsButton(window)).toHaveAttribute('aria-label', 'Columns');
  });

  test('Load more gives the column of an unaliased link another key, and it keeps its place and width', async ({ app, window }) => {
    // no row of the first page has a value of the link; the second page brings one
    await answerQueries(window, url => url.includes('page="2"')
      ? { value: users(30, 30).map(row => ({ ...row, 'businessunit1.name': 'Sales' })) }
      : { value: users(30), more: true });
    await execute(app, window, LINKED);
    await expect(firstRow(window)).toHaveText(['User 01', 'Role A', '']);

    await header(window, 3).click({ button: 'right' });
    await menuItem(window, 'Move to start').click();
    await dragEdge(window, 1, 70);
    await window.mouse.up();
    const before = await widths(window);

    await window.getByRole('button', { name: 'Load more' }).click();
    await expect(window.locator('.footer-count')).toContainText('60 rows');

    await expect(firstRow(window)).toHaveText(['', 'User 01', 'Role A']);
    expect((await widths(window)).slice(0, 4)).toEqual(before.slice(0, 4));
    await filter(window).fill('sales');
    await expect(filterCount(window)).toHaveText('30 of 60');
    await expect(firstRow(window)).toHaveText(['Sales', 'User 31', 'Role A']);
  });

  test('a column that arrives while the Xml tab is open gets the width of its content', async ({ app, window }) => {
    let runs = 0;
    await answerQueries(window, () => {
      const more = ++runs > 1;
      const link = { 'bu.name': 'Sales', ...more && { 'bu.websiteurl': 'https://sales.example.com' } };
      return { value: users(more ? 31 : 30).map(row => ({ ...row, ...link })) };
    });
    await execute(app, window, ALL_OF_A_LINK);
    await header(window, 1).focus();
    await window.keyboard.press('Shift+ArrowRight');

    await openTab(window, 'Xml');
    await window.getByRole('button', { name: 'Execute' }).click();
    await expect(window.locator('.footer-count')).toContainText('31 rows', { timeout: WAIT });
    await openTab(window, 'Result');

    await expect(names(window)).toHaveCount(4);
    // not the minimum of 64 px that a hidden table would measure
    await expect.poll(() => widths(window).then(all => all[3])).toBeGreaterThan(100);
    const fitted = (await widths(window))[3];
    await header(window, 3).focus();
    await window.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => widths(window).then(all => all[3])).toBe(fitted + 16);
  });

  test('a header dragged to the edge scrolls the table sideways and not up', async ({ app, window }) => {
    await answerQueries(window, () => ({ value: users(100) }));
    await execute(app, window, THREE_COLUMNS);
    // more rows than fit, so that the table can scroll down too
    await window.locator('#rows-per-page').click();
    await window.getByRole('option', { name: '100', exact: true }).click();
    for (const index of [1, 2, 3]) {
      await dragEdge(window, index, 500);
      await window.mouse.up();
    }

    const scroll = window.locator('.table-scroll-container');
    await scroll.evaluate(element => element.scrollTo(0, 60));
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBe(60);
    const frame = await box(scroll);
    const head = await box(header(window, 1));
    await dragHeader(window, 1, { x: frame.x + frame.width - 10, y: head.y + head.height / 2 });

    await expect.poll(() => scroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(200);
    expect(await scroll.evaluate(element => element.scrollTop)).toBe(60);
    await window.keyboard.press('Escape');
    await window.mouse.up();
    await expect(firstRow(window).first()).toContainText('User');
  });

  test('in the narrowest result panel the button keeps its icon and a dot for hidden columns', async ({ app, window }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 740));
    await answerQueries(window, () => ({ value: users(30), more: true }));
    await execute(app, window, THREE_COLUMNS);
    await expect(columnsButton(window).locator('.columns-text')).toBeVisible();

    // the smallest window with the widest left panel leaves the result about 350 px
    const gutter = await box(window.locator('as-split.main-split > .as-split-gutter'));
    await window.mouse.move(gutter.x + gutter.width / 2, gutter.y + gutter.height / 2);
    await window.mouse.down();
    await window.mouse.move(800, gutter.y + gutter.height / 2, { steps: 5 });
    await window.mouse.up();

    await header(window, 1).focus();
    await window.keyboard.press('Delete');
    await expect(columnsButton(window).locator('.columns-text')).toBeHidden();
    await expect(columnsButton(window).locator('.columns-dot')).toBeVisible();
    expect((await box(columnsButton(window))).width).toBe(32);
    await expect(columnsButton(window)).toHaveAttribute('aria-label', 'Columns, 1 hidden');

    await filter(window).fill('zurich');
    await expect(filterCount(window)).toHaveText('10 of 30 loaded');
    const inner = await window.evaluate(() => ({ width: globalThis.innerWidth, height: globalThis.innerHeight }));
    await columnsButton(window).click();
    const popover = await box(window.getByRole('dialog'));
    expect(popover.x).toBeGreaterThanOrEqual(0);
    expect(popover.x + popover.width).toBeLessThanOrEqual(inner.width);
    expect(popover.y + popover.height).toBeLessThanOrEqual(inner.height);
    await window.keyboard.press('Escape');

    // beside the raw panel the text wraps, so that what was searched for can be read
    await window.getByRole('button', { name: 'Raw JSON' }).click();
    await filter(window).fill('zurichberg');
    const noMatch = window.locator('.no-matches-text');
    await expect(noMatch).toContainText('"zurichberg"');
    await expect.poll(() => noMatch.evaluate(element => element.clientHeight)).toBeGreaterThan(20);
    expect(await noMatch.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  });
});
