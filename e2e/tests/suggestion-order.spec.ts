import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

/** The logical names of the open list, in the order shown. */
const options = (window: Page): Locator => window.locator('hlm-autocomplete-item .logical-name');

async function expectFirstOption(window: Page, name: string): Promise<void> {
  await expect(options(window).first()).toHaveText(name, { timeout: METADATA_WAIT });
}

async function expectMoreThanOneOption(window: Page): Promise<void> {
  await expect.poll(() => options(window).count(), { timeout: METADATA_WAIT }).toBeGreaterThan(1);
}

const account = (inner: string) => `<fetch top="5"><entity name="account">${inner}</entity></fetch>`;

test.describe('PER-152 the list of a filled field and the order of the suggestions', () => {
  test('a filled column opens the full list with the column first, and a typed name ranks the exact match first', async ({ app, window }) => {
    await loadQuery(app, window, account('<attribute name="accountid"/>'));
    await nodeRow(window, 'attribute').click();
    const column = window.locator('#attribute-name');

    await column.click();
    await expectFirstOption(window, 'accountid');
    await expectMoreThanOneOption(window);

    await column.fill('name');
    await expectFirstOption(window, 'name');

    await window.getByRole('option', { name: /^name\b/ }).first().click();
    await expect(options(window)).toHaveCount(0);

    await column.click();
    await expectFirstOption(window, 'name');
    await expectMoreThanOneOption(window);
  });

  test('a filled order opens the full list with its column first', async ({ app, window }) => {
    await loadQuery(app, window, account('<attribute name="name"/><order attribute="name"/>'));
    await nodeRow(window, 'order').click();

    await window.locator('#order-attribute').click();

    await expectFirstOption(window, 'name');
    await expectMoreThanOneOption(window);
  });

  test('a filled condition opens the full list with its column first', async ({ app, window }) => {
    await loadQuery(app, window, account('<attribute name="name"/><filter><condition attribute="name" operator="eq" value="x"/></filter>'));
    await nodeRow(window, 'condition').click();

    await window.locator('#condition-attribute').click();

    await expectFirstOption(window, 'name');
    await expectMoreThanOneOption(window);
  });

  test('a filled entity opens the full list with the entity first, and the exact name ranks first when typed', async ({ app, window }) => {
    await loadQuery(app, window, account('<attribute name="name"/>'));
    await treeRow(window, 'account').first().click();
    const entity = window.locator('#entity-name');

    await entity.click();
    await expectFirstOption(window, 'account');
    await expectMoreThanOneOption(window);

    await entity.fill('contact');
    await expectFirstOption(window, 'contact');
  });
});
