import { ElectronApplication, Locator, Page, Route } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const PAGE_SIZE = 3;
const PAGED = `<fetch count="${PAGE_SIZE}" returntotalrecordcount="true"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>`;

const footer = (window: Page): Locator => window.locator('.footer-rows');
const loadAll = (window: Page): Locator => window.locator('button.load-all');
const stop = (window: Page): Locator => window.locator('button.stop-button');
const openTab = (window: Page, name: 'Xml' | 'Result') => window.locator('button.view-tab', { hasText: name }).click();
const pageOf = (route: Route): string | undefined => /page="(\d+)"/.exec(decodeURIComponent(route.request().url()))?.[1];

async function execute(app: ElectronApplication, window: Page, xml: string): Promise<void> {
  await loadQuery(app, window, xml);
  await window.getByRole('button', { name: 'Execute' }).click();
  await openTab(window, 'Result');
}

/** Holds the answers to the queries that `isHeld` picks, until the test lets them go. */
async function holdQueries(window: Page, isHeld: (route: Route) => boolean): Promise<Route[]> {
  const held: Route[] = [];
  await window.route(QUERY_REQUEST, route => {
    if (isHeld(route)) {
      held.push(route);
    } else {
      void route.continue();
    }
  });
  return held;
}

/** The total that Dataverse counted, read from the footer of the first page. */
async function totalFromFooter(window: Page): Promise<number> {
  const text = () => footer(window).locator('.row-count').innerText();
  await expect(footer(window), 'the query has no second page: the sandbox needs more system users').toContainText(/of [\d,]+ rows loaded/, { timeout: 60_000 });
  return Number(/of ([\d,]+) rows/.exec(await text())![1].replace(/,/g, ''));
}

async function expectAllRows(window: Page, total: number): Promise<void> {
  await expect(footer(window).locator('.row-count')).toHaveText(`${total.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} rows`, { timeout: 180_000 });
  await expect(loadAll(window)).toHaveCount(0);
  await expect(window.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await expect(stop(window)).toHaveCount(0);
}

test.describe('PER-345 Load all, Stop and the query time', () => {
  test('Load all reads every page and the footer shows the time of the requests', async ({ app, window }) => {
    await execute(app, window, PAGED);
    const total = await totalFromFooter(window);
    await expect(footer(window).locator('.query-time')).toContainText(/(\d+ ms|\d+\.\d s|\d+ min \d+ s)$/);

    await loadAll(window).click();

    await expectAllRows(window, total);
    await expect(window.locator('.error-message')).toHaveCount(0);
  });

  test('Stop during the first request shows that there are no rows, empties Raw JSON and keeps the focus off Execute', async ({ app, window }) => {
    let hold = false;
    const held = await holdQueries(window, () => hold);
    await execute(app, window, PAGED);
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await window.getByRole('button', { name: 'Raw JSON' }).click();
    const raw = window.locator('.raw-result-panel .cm-content');
    await expect(raw).toContainText('fullname');

    hold = true;
    await window.getByRole('button', { name: 'Execute' }).click();
    await expect.poll(() => held.length, { message: 'the query was not sent' }).toBe(1);
    await stop(window).click();

    await expect(window.locator('.no-data-message')).toHaveText('Query stopped before any rows were loaded');
    await expect(window.locator('hlm-progress')).toHaveCount(0);
    await expect(stop(window)).toHaveCount(0);
    await expect(window.getByRole('group', { name: 'Run query' })).toBeFocused();
    await expect(raw).toHaveText('');
    await expect(window.getByRole('dialog')).toHaveCount(0);
  });

  test('Stop during Load all keeps the received pages, and Load all goes on from the next one', async ({ app, window }) => {
    let hold = true;
    const held = await holdQueries(window, route => hold && pageOf(route) === '3');
    await execute(app, window, PAGED);
    const total = await totalFromFooter(window);
    expect(total, 'the sandbox needs more than two pages of system users').toBeGreaterThan(2 * PAGE_SIZE);

    await loadAll(window).click();
    await expect.poll(() => held.length, { message: 'the third page was not asked for' }).toBe(1);
    await expect(footer(window).locator('.row-count')).toContainText(`${2 * PAGE_SIZE} of`);
    await expect(loadAll(window)).toHaveText('Loading…');
    await expect(loadAll(window)).toHaveAttribute('aria-disabled', 'true');
    await stop(window).click();

    // the table is drawn once, when the loading ends
    await expect(window.locator('tr.result-row')).toHaveCount(2 * PAGE_SIZE);
    await expect(loadAll(window)).toHaveText('Load all');
    await expect(window.locator('.error-message')).toHaveCount(0);

    hold = false;
    const nextPage = window.waitForRequest(request => QUERY_REQUEST.test(request.url()));
    await loadAll(window).click();
    expect(decodeURIComponent((await nextPage).url())).toContain('page="3"');
    await expectAllRows(window, total);
  });

  test('Load all pauses after 50,000 rows (made-up answers)', async ({ app, window }) => {
    // the sandbox has no table that big: the answers are made up, nothing is read from the table itself
    const rows = Array.from({ length: 5000 }, (_, index) => ({ fullname: `User ${index}` }));
    await window.route(QUERY_REQUEST, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ value: rows, '@Microsoft.Dynamics.CRM.morerecords': true })
    }));
    await execute(app, window, '<fetch><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await expect(footer(window)).toContainText('5,000 rows loaded', { timeout: 60_000 });

    await loadAll(window).click();

    await expect(window.locator('.footer-notice')).toHaveText('Paused: more rows can slow the app down', { timeout: 120_000 });
    await expect(footer(window)).toContainText('50,000 rows loaded');
    await expect(stop(window)).toHaveCount(0);

    await window.getByRole('button', { name: 'Load more' }).click();
    await expect(footer(window)).toContainText('55,000 rows loaded', { timeout: 60_000 });
    await expect(window.locator('.footer-notice')).toHaveCount(0);
  });
});

test.describe('PER-395 Load all of a wide result', () => {
  const PAGE = 5000;
  const PAGES = 3;
  const LAST = PAGES * PAGE - 1;
  const COLUMNS = Array.from({ length: 40 }, (_, index) => `pe_c${String(index).padStart(2, '0')}`);
  const OWNER = '_pe_owner_value';
  const value = (column: string, row: number): string => `${column} r${String(row).padStart(5, '0')}`;

  /** One row in three has no owner, and only the very last row has the column `pe_late` */
  const madeUpRow = (row: number): Record<string, string> => ({
    ...(row % 3 === 1 ? {} : {
      [OWNER]: `00000000-0000-0000-0000-${String(row).padStart(12, '0')}`,
      [`${OWNER}@OData.Community.Display.V1.FormattedValue`]: value('Owner', row),
      [`${OWNER}@Microsoft.Dynamics.CRM.lookuplogicalname`]: 'systemuser'
    }),
    ...Object.fromEntries(COLUMNS.map(column => [column, value(column, row)])),
    ...(row === LAST ? { pe_late: value('pe_late', row) } : {})
  });

  test('keeps the columns, the order and the values of every row, and filters them (made-up answers)', async ({ app, window }) => {
    test.setTimeout(300_000);
    const pages = Array.from({ length: PAGES }, (_, page) => JSON.stringify({
      value: Array.from({ length: PAGE }, (_, index) => madeUpRow(page * PAGE + index)),
      '@Microsoft.Dynamics.CRM.morerecords': page < PAGES - 1
    }));
    await window.route(QUERY_REQUEST, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: pages[Number(pageOf(route) ?? 1) - 1]
    }));
    const headers = window.locator('th.result-header-cell .header-name');
    const cells = (row: Locator) => row.locator('td.result-cell:not(.row-number-cell)');
    const rows = window.locator('tr.result-row');

    await execute(app, window, '<fetch><entity name="systemuser"><all-attributes/></entity></fetch>');
    await expect(footer(window)).toContainText('5,000 rows loaded', { timeout: 60_000 });
    await expect(headers.filter({ hasText: 'pe_late' })).toHaveCount(0);

    await loadAll(window).click();
    await expect(footer(window).locator('.row-count')).toHaveText('15,000 rows', { timeout: 120_000 });
    await expect(stop(window)).toHaveCount(0);

    // The table also has a column for every column of the real table: the made-up ones are found by their headers
    const made = ['pe_owner', ...COLUMNS, 'pe_late'];
    const rowTexts = (row: number) => [
      row % 3 === 1 ? '' : value('Owner', row),
      ...COLUMNS.map(column => value(column, row)),
      row === LAST ? value('pe_late', row) : ''
    ];
    const madeUpTexts = async (row: Locator): Promise<string[]> => {
      const texts = await cells(row).allTextContents();
      // the row number column has a header too, and it is the first one
      const names = (await headers.allTextContents()).slice(-texts.length);
      return made.map(column => texts[names.findIndex(name => name.trim() === column)]?.trim());
    };
    await expect.poll(() => madeUpTexts(rows.first())).toEqual(rowTexts(0));

    await window.getByRole('button', { name: 'Last page' }).click();
    await expect.poll(() => madeUpTexts(rows.last())).toEqual(rowTexts(LAST));

    await window.locator('input.result-filter-input').fill(value('pe_late', LAST));
    await expect(rows).toHaveCount(1);
    await expect.poll(() => madeUpTexts(rows.first())).toEqual(rowTexts(LAST));
  });
});
