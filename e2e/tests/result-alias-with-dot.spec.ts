import { ElectronApplication, Page } from '@playwright/test';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;

async function runAndReadHeaders(app: ElectronApplication, window: Page, xml: string): Promise<string[]> {
  await loadQuery(app, window, xml);
  const execute = window.getByRole('button', { name: 'Execute' });
  await expect(execute).toBeEnabled({ timeout: WAIT });
  await execute.click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
  return window.locator('th.result-header-cell .header-name').allTextContents();
}

async function firstRowValue(window: Page, columnIndex: number): Promise<string> {
  return (await window.locator('tr.result-row').first().locator('td.result-cell').nth(columnIndex).innerText()).trim();
}

test.describe('PER-221 a dot in the alias of a link-entity does not mix up the result columns', () => {
  test('a link with the alias "a.b" and an earlier link with the alias "a", both with all columns, keep their own columns', async ({ app, window }) => {
    const headers = await runAndReadHeaders(app, window,
      '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/>' +
      '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="a"><all-attributes/></link-entity>' +
      '<link-entity name="systemuser" from="systemuserid" to="createdby" alias="a.b"><all-attributes/></link-entity>' +
      '</entity></fetch>');

    const first = headers.findIndex(name => name.startsWith('a.b.'));
    const last = headers.findLastIndex(name => name.startsWith('a.') && !name.startsWith('a.b.'));
    expect(first, `headers: ${headers.join(', ')}`).toBeGreaterThan(-1);
    expect(headers).toContain('a.b.fullname');
    expect(headers).toContain('a.name');
    expect(last, 'the columns of the link "a" come before those of the link "a.b"').toBeLessThan(first);
  });

  test('a named attribute of a link with the alias "a.b" has its value', async ({ app, window }) => {
    const headers = await runAndReadHeaders(app, window,
      '<fetch top="1"><entity name="systemuser"><attribute name="systemuserid"/>' +
      '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="a.b"><attribute name="name"/></link-entity>' +
      '</entity></fetch>');

    expect(headers).toContain('a.b.name');
    expect(await firstRowValue(window, headers.indexOf('a.b.name') + await rowNumberOffset(window, headers))).not.toBe('');
  });
});

/** The row number cell comes before the first column: the headers list does not hold it when it has no name. */
async function rowNumberOffset(window: Page, headers: string[]): Promise<number> {
  return (await window.locator('th.result-header-cell').count()) - headers.length;
}
