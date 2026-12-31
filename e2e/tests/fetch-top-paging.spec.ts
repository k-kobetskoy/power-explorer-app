import { Locator, Page } from '@playwright/test';
import { errorIcon, expectError, loadQuery, selectRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const ENTITY = '<entity name="systemuser"><attribute name="fullname"/></entity>';
const MESSAGE = "Top can't be used together with Page size, Page or Total record count.";

const fetchRow = (window: Page): Locator => window.locator('.tree-row').first();
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });

async function openFetchForm(window: Page): Promise<void> {
  await selectRow(window, 'systemuser');
  await fetchRow(window).click();
  await expect(window.locator('#root-top')).toBeVisible();
}

test.describe('PER-65 top together with paging or the total record count', () => {
  test('a page size next to Top marks Top and the Fetch node, clearing Top removes the error', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10">${ENTITY}</fetch>`);
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await openFetchForm(window);
    await expect(window.locator('#error-top')).toHaveCount(0);

    await window.locator('#root-page-size').fill('50');

    await expect(window.locator('#error-top')).toContainText(MESSAGE);
    await expect(window.locator('#root-top')).toHaveAttribute('aria-invalid', 'true');
    await expect(errorIcon(fetchRow(window))).toBeVisible();
    await expect(execute(window)).toBeDisabled();
    await expect(window.locator('#root-top')).toHaveValue('10');

    await window.locator('#root-top').fill('');

    await expect(window.locator('#error-top')).toHaveCount(0);
    await expect(errorIcon(fetchRow(window))).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('clearing the page size removes the error and keeps Top', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10" count="50">${ENTITY}</fetch>`);
    await openFetchForm(window);
    await expect(window.locator('#error-top')).toContainText(MESSAGE);

    await window.locator('#root-page-size').fill('');

    await expect(window.locator('#error-top')).toHaveCount(0);
    await expect(window.locator('#root-top')).toHaveValue('10');
  });

  test('a Page next to Top marks Top', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10">${ENTITY}</fetch>`);
    await openFetchForm(window);

    await window.locator('#root-page').fill('2');

    await expect(window.locator('#error-top')).toContainText(MESSAGE);
  });

  test('Total record count next to Top marks Top, switching it off removes the error', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10">${ENTITY}</fetch>`);
    await openFetchForm(window);

    await window.locator('label[for="total-records-count-checkbox"]').click();
    await expect(window.locator('#error-top')).toContainText(MESSAGE);

    await window.locator('label[for="total-records-count-checkbox"]').click();
    await expect(window.locator('#error-top')).toHaveCount(0);
  });

  test('FetchXML from the editor with top and returntotalrecordcount marks the Fetch node', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10" returntotalrecordcount="true">${ENTITY}</fetch>`);

    await expect(window.locator('.tree-row', { hasText: 'systemuser' }).first()).toBeVisible();
    await expectError(window, fetchRow(window), MESSAGE);
    await expect(execute(window)).toBeDisabled();
    await openFetchForm(window);
    await expect(window.locator('#error-top')).toContainText(MESSAGE);
  });

  test('FetchXML from the editor with top and count marks the Fetch node', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10" count="50">${ENTITY}</fetch>`);

    await expectError(window, fetchRow(window), MESSAGE);
  });

  test('returntotalrecordcount="false" next to top is valid', async ({ app, window }) => {
    await loadQuery(app, window, `<fetch top="10" returntotalrecordcount="false">${ENTITY}</fetch>`);

    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(errorIcon(fetchRow(window))).toHaveCount(0);
  });
});
