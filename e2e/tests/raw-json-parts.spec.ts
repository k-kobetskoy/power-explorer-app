import { Page, Route } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const WAIT = 60_000;
const query = '<fetch><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const ROWS = 300;

/**
 * Made-up rows that are short to send and long as indented JSON: a list of zeros, thirty objects deep.
 * 300 of them are over 200 million characters, so Raw JSON shows them in parts. The table shows the
 * object as "[object Object]".
 */
function largeRows(from: number, count = ROWS): unknown[] {
  let padding: unknown = Array.from({ length: 10_000 }, () => 0);
  for (let depth = 0; depth < 30; depth++) {
    padding = { a: padding };
  }

  return Array.from({ length: count }, (_, index) => ({ fullname: `User ${from + index}`, new_padding: padding }));
}

const answer = (route: Route, body: object) => route.fulfill({
  status: 200,
  contentType: 'application/json',
  headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify(body)
});

const panel = (window: Page) => window.locator('app-raw-result-panel');
const json = (window: Page) => panel(window).locator('.cm-content');
const label = (window: Page) => panel(window).locator('.raw-parts-label');
const previous = (window: Page) => window.getByRole('button', { name: 'Previous rows' });
const next = (window: Page) => window.getByRole('button', { name: 'Next rows' });

/** The first and the last row of the part on screen, from its label. */
async function shownRows(window: Page): Promise<[number, number]> {
  const [, first, last] = /^Rows ([\d,]+) - ([\d,]+) of/.exec((await label(window).textContent())!.trim())!;
  return [Number(first), Number(last)];
}

test.describe('PER-400 Raw JSON of a very large result', () => {
  test('is shown in parts that can be turned, and a new run starts at the first one', async ({ app, window }) => {
    test.setTimeout(240_000);
    let isHeld = false;
    const held: Route[] = [];
    await window.route(QUERY_REQUEST, route => {
      if (isHeld) {
        held.push(route);
        return;
      }
      const isNextPage = /page="2"/.test(decodeURIComponent(route.request().url()));
      void answer(route, { value: largeRows(isNextPage ? ROWS + 1 : 1), '@Microsoft.Dynamics.CRM.morerecords': !isNextPage });
    });
    await loadQuery(app, window, query);
    const execute = window.getByRole('button', { name: 'Execute' });
    await execute.click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });

    await window.getByRole('button', { name: 'Raw JSON' }).click();

    await expect(label(window)).toHaveText(/^\s*Rows 1 - \d+ of 300\s*$/, { timeout: WAIT });
    const [, firstEnd] = await shownRows(window);
    await expect(json(window)).toContainText('"User 1"');
    await expect(previous(window)).toHaveAttribute('aria-disabled', 'true');

    await next(window).click();
    await expect(label(window)).toHaveText(new RegExp(`Rows ${firstEnd + 1} - `));
    await expect(json(window)).toContainText(`"User ${firstEnd + 1}"`);
    await expect(next(window)).toBeFocused();
    await expect(window.locator('.cdk-live-announcer-element')).toContainText(`Rows ${firstEnd + 1} to `);

    await previous(window).click();
    await expect(label(window)).toHaveText(`Rows 1 - ${firstEnd} of 300`);
    await expect(json(window)).toContainText('"User 1"');

    while (await next(window).getAttribute('aria-disabled') === null) {
      await next(window).click();
    }
    await expect(label(window)).toHaveText(/ - 300 of 300\s*$/);
    await expect(next(window)).toBeFocused();
    const [lastStart] = await shownRows(window);

    // Load more: the part stays, the total grows and the rows that fit are added to it
    await window.getByRole('button', { name: 'Load more' }).click();
    await expect(label(window)).toHaveText(new RegExp(`Rows ${lastStart} - \\d+ of 600`), { timeout: WAIT });
    await expect(json(window)).toContainText(`"User ${lastStart}"`);

    await json(window).click();
    await window.keyboard.press('Control+f');
    const note = panel(window).locator('.raw-search-note');
    await expect(note).toHaveText('Search covers only the rows shown');
    await expect(window.locator('.cdk-live-announcer-element')).toHaveText('Search covers only the rows shown');
    const search = panel(window).locator('.cm-search input[name="search"]');
    await search.fill('User');
    await previous(window).click();
    await expect(search).toHaveValue('User');
    await expect(note).toBeVisible();

    await execute.click();
    await expect(label(window)).toHaveText(`Rows 1 - ${firstEnd} of 300`, { timeout: WAIT });
    await expect(json(window)).toContainText('"User 1"');

    // a small result arrives while the focus is on a button of the row that goes away
    isHeld = true;
    await execute.click();
    await expect.poll(() => held.length, { message: 'the query was not sent' }).toBe(1);
    await next(window).focus();
    await answer(held[0], { value: [{ fullname: 'Small result' }] });
    await expect(json(window)).toContainText('Small result', { timeout: WAIT });
    await expect(panel(window).locator('.raw-parts')).toHaveCount(0);
    await expect(note).toHaveCount(0);
    await expect(json(window)).toBeFocused();
  });
});

test.describe('PER-416 Raw JSON that splits while more rows load', () => {
  test('opens line 1 after Load all, from wherever it was scrolled to', async ({ app, window }) => {
    test.setTimeout(240_000);
    // Whole at first, over the limit with the second page: its first part has fewer rows than the first page
    const firstPage = 40;
    await window.route(QUERY_REQUEST, route => {
      const isNextPage = /page="2"/.test(decodeURIComponent(route.request().url()));
      const value = isNextPage ? largeRows(firstPage + 1, ROWS - firstPage) : largeRows(1, firstPage);
      void answer(route, { value, '@Microsoft.Dynamics.CRM.morerecords': !isNextPage });
    });
    await loadQuery(app, window, query);
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });
    await window.getByRole('button', { name: 'Raw JSON' }).click();
    await expect(json(window)).toContainText('"User 1"', { timeout: WAIT });
    await expect(label(window)).toHaveCount(0);

    const scroller = panel(window).locator('.cm-scroller');
    await json(window).click();
    await window.keyboard.press('Control+End');
    await expect.poll(() => scroller.evaluate(box => box.scrollTop)).toBeGreaterThan(0);

    await window.getByRole('button', { name: 'Load all' }).click();

    await expect(label(window)).toHaveText(/^\s*Rows 1 - \d+ of 300\s*$/, { timeout: WAIT });
    await expect.poll(() => scroller.evaluate(box => box.scrollTop)).toBe(0);
    await expect(panel(window).locator('.cm-activeLineGutter').filter({ hasText: /\d/ })).toHaveText('1');
  });
});
