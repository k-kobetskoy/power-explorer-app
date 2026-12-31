import { Route } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { parse, setEditorText } from '../support/editor';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

test('a query on a simple entity runs against the sandbox and shows rows', async ({ app, window }) => {
  await setEditorText(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
  await parse(window);

  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();

  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
  await expect(window.locator('.footer-rows')).toContainText(/\d+ rows/);
  await expect(window.locator('.error-message')).toHaveCount(0);
});

test.describe('PER-246 the result columns belong to the query that was sent', () => {
  const query = (alias: string): string =>
    `<fetch top="3"><entity name="systemuser"><attribute name="fullname" alias="${alias}"/></entity></fetch>`;

  test('another query loaded while the answer is on the way does not change the columns', async ({ app, window }) => {
    const held: Route[] = [];
    await window.route(QUERY_REQUEST, route => { held.push(route); });
    await loadQuery(app, window, query('sent_column'));
    await window.getByRole('button', { name: 'Execute' }).click();
    await expect.poll(() => held.length, { message: 'the query was not sent' }).toBe(1);

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    await loadQuery(app, window, query('later_column'));
    await held[0].continue();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });

    const headers = await window.locator('th.result-header-cell .header-name').allTextContents();
    expect(headers).toContain('sent_column');
    expect(headers).not.toContain('later_column');
  });
});
