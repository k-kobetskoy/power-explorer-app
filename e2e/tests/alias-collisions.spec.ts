import { Locator, Page } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const attributeRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another attribute"]') });
const linkRows = (window: Page): Locator =>
  window.locator('.tree-row', { has: window.locator('button[aria-label="Add another link entity"]') });

const link = (alias: string, attributes = '') =>
  `<link-entity name="contact" from="parentcustomerid" to="accountid" alias="${alias}">${attributes}</link-entity>`;
const accountQuery = (children: string) => `<fetch top="5"><entity name="account">${children}</entity></fetch>`;

async function expectWarning(row: Locator, text: string): Promise<void> {
  await expect(row.locator('.warning-icon')).toBeVisible({ timeout: METADATA_WAIT });
  await row.locator('.warning-icon').hover();
  await expect(row.page().getByText(text)).toBeVisible();
}

test.describe('PER-69 colliding aliases and column names are warnings', () => {
  test('the same alias on two link-entities marks both and Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery(
      `<attribute name="name"/>${link('c', '<attribute name="fullname"/>')}${link('c', '<attribute name="lastname"/>')}`));

    await expect(linkRows(window)).toHaveCount(2);
    await expectWarning(linkRows(window).nth(0), "The alias 'c' is already used by another entity or link-entity");
    await expect(linkRows(window).nth(1).locator('.warning-icon')).toBeVisible();
    await expect(execute(window)).toBeEnabled();
  });

  test('the same alias on two attributes marks both and Execute stays on', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="x"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expectWarning(attributeRows(window).nth(0), "The column name 'x' is used by another attribute; only one of them will be shown");
    await expect(attributeRows(window).nth(1).locator('.warning-icon')).toBeVisible();
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
    await expect(execute(window)).toBeEnabled();
  });

  test('an alias that equals the name of another column marks both', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name"/><attribute name="accountnumber" alias="name"/>'));

    await expect(attributeRows(window)).toHaveCount(2);
    await expect(attributeRows(window).nth(0).locator('.warning-icon')).toBeVisible({ timeout: METADATA_WAIT });
    await expect(attributeRows(window).nth(1).locator('.warning-icon')).toBeVisible();
    await expect(execute(window)).toBeEnabled();
  });

  test('different aliases give no warning', async ({ app, window }) => {
    await loadQuery(app, window, accountQuery('<attribute name="name" alias="x"/><attribute name="accountnumber" alias="y"/>'));

    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await expect(window.locator('.tree-row .warning-icon')).toHaveCount(0);
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });
});
