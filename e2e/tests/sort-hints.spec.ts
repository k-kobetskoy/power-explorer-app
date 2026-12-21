import { Locator, Page } from '@playwright/test';
import { expectWarning, loadQuery, nodeRow, treeRow, warningIcon } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const fetchRow = (window: Page): Locator => window.locator('.tree-row').first();
const sortHint = (window: Page): Locator => window.locator('#order-sort-hint');

const account = (fetchAttributes: string, inner: string) =>
  `<fetch ${fetchAttributes}><entity name="account"><attribute name="name"/>${inner}</entity></fetch>`;

async function openOrder(window: Page): Promise<void> {
  await nodeRow(window, 'order').click();
  await expect(window.locator('#order-attribute')).toBeVisible();
}

test.describe('PER-179 distinct without an order', () => {
  test('is a warning on the Fetch node that goes with an order, and Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, account('distinct="true"', ''));

    await expectWarning(window, fetchRow(window), 'Distinct without an order');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });

    await loadQuery(app, window, account('distinct="true"', '<order attribute="name"/>'));
    await expect(warningIcon(fetchRow(window))).toHaveCount(0);
  });

  test('is not shown with top, without distinct, or for an order in a link-entity', async ({ app, window }) => {
    await loadQuery(app, window, account('distinct="true" top="5"', ''));
    await expect(fetchRow(window)).toContainText('Top:5');
    await expect(warningIcon(fetchRow(window))).toHaveCount(0);

    await loadQuery(app, window, account('', ''));
    await expect(fetchRow(window)).not.toContainText('Top:5');
    await expect(warningIcon(fetchRow(window))).toHaveCount(0);

    const link = '<link-entity name="contact" from="parentcustomerid" to="accountid" alias="c"><order attribute="fullname"/></link-entity>';
    await loadQuery(app, window, account('distinct="true"', link));
    await expect(fetchRow(window)).toContainText('Dst');
    await expect(treeRow(window, 'contact').first()).toBeVisible();
    await expect(warningIcon(fetchRow(window))).toHaveCount(0);
  });
});

test.describe('PER-179 how an order column is sorted', () => {
  test('a choice column says label, and number once Sort choices by number is on', async ({ app, window }) => {
    await loadQuery(app, window, account('', '<order attribute="industrycode"/>'));
    await openOrder(window);
    await expect(sortHint(window)).toHaveText(
      'Sorted by label, in your language. To sort by number, turn on "Sort choices by number" in Fetch, Advanced Options', { timeout: METADATA_WAIT });
    await expect(window.locator('#order-attribute')).toHaveAttribute('aria-describedby', /order-sort-hint/);

    await loadQuery(app, window, account('useraworderby="true"', '<order attribute="industrycode"/>'));
    await openOrder(window);
    await expect(sortHint(window)).toHaveText('Sorted by number, as set in Fetch, Advanced Options', { timeout: METADATA_WAIT });
  });

  test('a lookup column says the name of the related record', async ({ app, window }) => {
    await loadQuery(app, window, account('', '<order attribute="primarycontactid"/>'));
    await openOrder(window);
    await expect(sortHint(window)).toHaveText('Sorted by the name of the related record', { timeout: METADATA_WAIT });
  });

  test('another column and a column that is not picked yet have no hint, and it follows the picked column', async ({ app, window }) => {
    await loadQuery(app, window, account('', '<order attribute="name"/>'));
    await openOrder(window);
    await expect(window.locator('#order-attribute')).toHaveValue('name', { timeout: METADATA_WAIT });
    await expect(sortHint(window)).toHaveCount(0);

    await window.locator('#order-attribute').fill('primarycontactid');
    await window.getByRole('option', { name: /^primarycontactid\b/ }).first().click();
    await expect(sortHint(window)).toHaveText('Sorted by the name of the related record');

    await window.locator('#order-attribute').fill('industrycode');
    await window.getByRole('option', { name: /^industrycode\b/ }).first().click();
    await expect(sortHint(window)).toContainText('Sorted by label');
  });
});
