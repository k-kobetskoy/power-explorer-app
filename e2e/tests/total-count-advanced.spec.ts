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

    await expect(window.locator('.footer-rows')).toContainText(/2 of [\d,]+ rows( loaded)?/);
    await expect(window.locator('.footer-rows')).not.toContainText('-1');
  });

  test('the flag 1 works the same', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="2" returntotalrecordcount="1"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    await expect(window.locator('.footer-rows')).toContainText(/2 of [\d,]+ rows( loaded)?/);
  });

  test('without the flag the footer shows the loaded rows only', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="2"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    await expect(window.locator('.footer-rows')).toContainText(/2 rows/);
    await expect(window.locator('.footer-rows')).not.toContainText(' of ');
  });
});

test.describe('PER-212, PER-184 the footer of the result table in the smallest window', () => {
  test('the row count, Load more, Load all and the pager do not overlap', async ({ app, window }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 740));
    await loadQuery(app, window, '<fetch count="2" returntotalrecordcount="true"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await execute(window);

    const loadMore = window.getByRole('button', { name: 'Load more' });
    await expect(loadMore).toBeVisible();
    const parts = [
      window.locator('.footer-rows > span').first(),
      loadMore,
      window.getByRole('button', { name: 'Load all' }),
      window.locator('#rows-per-page'),
      window.getByRole('button', { name: 'Last page' })
    ];
    const footer = window.locator('.table-footer');

    // The window gives the footer about 540 px; 400 px is the width of the second rule of the footer
    for (const width of ['', '400px']) {
      await footer.evaluate((element, value) => { element.style.width = value; }, width);
      const boxes = [];
      for (const part of parts) {
        boxes.push(await part.boundingBox());
      }
      const view = await footer.boundingBox();

      for (const box of boxes) {
        expect(box, `a part of the footer is not shown at ${width || 'the window width'}`).not.toBeNull();
        expect(box.x).toBeGreaterThanOrEqual(view.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(view.x + view.width + 1);
      }
      for (let first = 0; first < boxes.length; first++) {
        for (let second = first + 1; second < boxes.length; second++) {
          const a = boxes[first];
          const b = boxes[second];
          const apart = a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
          expect(apart, `part ${first} overlaps part ${second} at ${width || 'the window width'}`).toBe(true);
        }
      }
    }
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
