import { Locator, Page } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));
const fetchRow = (window: Page): Locator => window.locator('.tree-row').first();
const advancedTrigger = (window: Page): Locator => window.getByRole('button', { name: 'Advanced Options' });

async function execute(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
}

test.describe('PER-150 total record count in the footer', () => {
  test('a query with returntotalrecordcount shows the total next to the loaded rows', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="2" returntotalrecordcount="true"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    await expect(window.locator('.footer-rows')).toContainText(/2 of \d+ rows( loaded)?/);
    await expect(window.locator('.footer-rows')).not.toContainText('-1');
  });

  test('the flag 1 works the same', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="2" returntotalrecordcount="1"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    await expect(window.locator('.footer-rows')).toContainText(/2 of \d+ rows( loaded)?/);
  });

  test('without the flag the footer shows the loaded rows only', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="2"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    await expect(window.locator('.footer-rows')).toContainText(/2 rows/);
    await expect(window.locator('.footer-rows')).not.toContainText(' of ');
  });
});

test.describe('PER-150 Advanced Options of the Fetch form', () => {
  test('are open when the query has a data source', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch datasource="retained"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await fetchRow(window).click();

    await expect(advancedTrigger(window)).toHaveAttribute('aria-expanded', 'true');
    await expect(window.locator('#root-data-source')).toBeVisible();
  });

  test('are closed when nothing is set there', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await fetchRow(window).click();

    await expect(advancedTrigger(window)).toHaveAttribute('aria-expanded', 'false');
  });

  test('"Sort choices by number" writes useraworderby and reads it back', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await fetchRow(window).click();
    await advancedTrigger(window).click();
    const checkbox = window.locator('#use-raw-order-by-checkbox');

    await checkbox.click();
    await expect.poll(() => renderedXml(window)).toContain('useraworderby="true"');

    await checkbox.click();
    await expect.poll(() => renderedXml(window)).not.toContain('useraworderby');

    await loadQuery(app, window, '<fetch useraworderby="true"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await fetchRow(window).click();
    await expect(advancedTrigger(window)).toHaveAttribute('aria-expanded', 'true');
    await expect(window.locator('#use-raw-order-by-checkbox')).toBeChecked();
  });
});
