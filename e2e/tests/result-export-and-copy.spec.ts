import * as fs from 'fs';
import * as path from 'path';
import { ElectronApplication, Locator, Page } from '@playwright/test';
import { loadQuery, openSettings } from '../support/builder';
import { clipboardText, keepingClipboard } from '../support/clipboard';
import { expect, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';

const WAIT = 60_000;
/** The download of a small file takes half a minute on some machines */
const DOWNLOAD_WAIT = 90_000;

// The answers are made up, so that the test knows every value; only the metadata comes from the sandbox
const QUERY = '<fetch><entity name="systemuser"><attribute name="fullname"/><attribute name="title"/>' +
  '<attribute name="address1_city"/></entity></fetch>';
const TITLES = ['Role, "A"', '=1+1', '-5', 'Role B', 'Role C', 'Role D'];
const CITIES = ['Київ', 'Lviv; UA', 'Zurich', 'Kyiv', 'Lviv', 'Zurich'];
const USERS = TITLES.map((title, index) => ({
  systemuserid: `00000000-0000-0000-0000-00000000000${index + 1}`,
  fullname: `User 0${index + 1}`,
  title,
  address1_city: CITIES[index]
}));

const rows = (window: Page): Locator => window.locator('tr.result-row');
const selectedRows = (window: Page): Locator => window.locator('tr.result-row[aria-selected="true"]');
const cellWith = (window: Page, row: number, text: string): Locator =>
  rows(window).nth(row).locator('td.result-cell').filter({ hasText: text });
const footer = (window: Page): Locator => window.locator('.footer-rows');
const menuItem = (window: Page, name: string | RegExp): Locator => window.getByRole('menuitem', { name });
const openTab = (window: Page, name: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: name }).click();

async function showUsers(app: ElectronApplication, window: Page, value: object[] = USERS, more = false): Promise<void> {
  await window.route(QUERY_REQUEST, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ value, '@Microsoft.Dynamics.CRM.morerecords': more })
  }));
  await openTab(window, 'Xml');
  await loadQuery(app, window, QUERY);
  await window.getByRole('button', { name: 'Execute' }).click();
  await openTab(window, 'Result');
  await expect(rows(window).nth(1)).toBeVisible({ timeout: WAIT });
}

/** Runs the export and returns the text of the file; the folder is empty again afterwards */
async function exportCsv(window: Page, folder: string, item: string): Promise<{ name: string; text: string }> {
  await window.locator('button.export-button').click();
  await menuItem(window, item).click();

  const files = () => fs.existsSync(folder) ? fs.readdirSync(folder).filter(name => name.endsWith('.csv')) : [];
  const read = () => files().length ? fs.readFileSync(path.join(folder, files()[0]), 'utf8') : '';
  await expect.poll(read, { timeout: DOWNLOAD_WAIT }).toMatch(/\r\n$/);
  const file = { name: files()[0], text: read() };
  fs.rmSync(path.join(folder, file.name));
  return file;
}

test.describe('PER-347 export and copy of result rows', () => {
  test('rows are selected as in a file manager and copied by Ctrl+C and by the menu of a cell', async ({ app, window }) => {
    await keepingClipboard(app, async () => {
      await showUsers(app, window);
      await window.getByRole('button', { name: 'Raw JSON' }).click();
      const raw = window.locator('.raw-result-panel .cm-content');

      const title = cellWith(window, 1, '=1+1');
      await title.click();
      await expect(selectedRows(window)).toHaveCount(1);
      await expect(title).toHaveClass(/\bselected\b/);
      await expect(title).toBeFocused();
      await expect(footer(window)).not.toContainText('selected');
      await expect(raw).toContainText('User 02');
      await expect(raw).not.toContainText('User 03');

      await cellWith(window, 3, 'User 04').click({ modifiers: ['ControlOrMeta'] });
      await expect(footer(window)).toContainText('2 selected');
      await expect(window.locator('td.result-cell.selected')).toHaveCount(0);
      await expect(raw).toContainText('User 04');

      await cellWith(window, 2, 'User 03').click({ modifiers: ['Shift'] });
      await expect(footer(window)).toContainText('2 selected');
      await expect(rows(window).nth(2)).toHaveAttribute('aria-selected', 'true');
      await expect(rows(window).nth(1)).toHaveAttribute('aria-selected', 'false');
      expect(await window.evaluate(() => globalThis.getSelection()?.toString())).toBe('');

      await window.keyboard.press('Escape');
      await expect(selectedRows(window)).toHaveCount(0);
      await expect(raw).toContainText('User 06');

      // the keys: Space selects the row of the cell, Shift with an arrow takes the next one too
      await cellWith(window, 0, 'User 01').click();
      await cellWith(window, 0, 'User 01').click();
      await expect(selectedRows(window)).toHaveCount(0);
      await window.keyboard.press('ArrowDown');
      await expect(cellWith(window, 1, 'User 02')).toBeFocused();
      await window.keyboard.press('Space');
      await window.keyboard.press('Shift+ArrowDown');
      await expect(selectedRows(window)).toHaveCount(2);

      await window.keyboard.press('ControlOrMeta+C');
      await expect(footer(window)).toContainText('Copied 2 rows');
      const lines = (await clipboardText(app)).split('\r\n');
      expect(lines).toHaveLength(3);
      // the names of the headers are in the language of the sandbox
      expect(lines[0].split('\t').length).toBe(lines[1].split('\t').length);
      expect(lines[1]).toContain('User 02');
      expect(lines[1]).toContain('\'=1+1');
      expect(lines[1]).toContain('Lviv; UA');
      expect(lines[2]).toContain('User 03');
      expect(lines[2]).toContain('\'-5');

      // a right click on a row that is not selected takes it alone; "Copy value" gives the value as it is
      await cellWith(window, 4, 'Role C').click({ button: 'right' });
      await expect(selectedRows(window)).toHaveCount(1);
      await expect(menuItem(window, /^Copy value/).locator('hlm-dropdown-menu-shortcut')).toBeVisible();
      await expect(menuItem(window, 'Copy row')).toBeVisible();
      await expect(menuItem(window, 'Copy link to record 5')).toBeEnabled();
      await menuItem(window, /^Copy value/).click();
      await expect(footer(window)).toContainText('Copied value');
      expect(await clipboardText(app)).toBe('Role C');
      await expect(cellWith(window, 4, 'Role C')).toBeFocused();
    });
  });

  test('a selection does not make the footer grow, and Clear selection keeps the focus over Ctrl+C', async ({ app, window }) => {
    // at this size the count with the selection does not fit beside the pager unless it is shortened
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 720));
    const users = Array.from({ length: 5000 }, (_, index) => ({ ...USERS[3], fullname: `User ${index + 1}` }));

    await keepingClipboard(app, async () => {
      await showUsers(app, window, users, true);
      const tableFooter = window.locator('.table-footer');
      const loadMore = window.getByRole('button', { name: 'Load more' });
      const height = async () => (await tableFooter.boundingBox()).height;
      const heightBefore = await height();
      const loadMoreBefore = await loadMore.boundingBox();

      await cellWith(window, 0, 'User 1').click();
      await cellWith(window, 1, 'User 2').click({ modifiers: ['ControlOrMeta'] });
      await expect(footer(window)).toContainText('2 selected');
      expect(await height()).toBe(heightBefore);
      // the kept room can differ from the usual text by a fraction of a pixel
      expect((await loadMore.boundingBox()).x).toBeCloseTo(loadMoreBefore.x, 0);

      const clear = window.getByRole('button', { name: 'Clear selection' });
      const copied = window.locator('.footer-copied');
      await clear.focus();
      await window.keyboard.press('ControlOrMeta+C');
      await expect(copied).toHaveText('Copied 2 rows');
      expect(await height()).toBe(heightBefore);
      // the message has left: a button that lost the focus under it would not have it back
      await expect(copied).toHaveCount(0);
      await expect(clear).toBeFocused();
      await window.keyboard.press('ControlOrMeta+C');
      await expect(copied).toHaveText('Copied 2 rows');
    });
  });

  test('the CSV file holds the filtered rows without hidden columns, with a comma or a semicolon', async ({ app, window }, testInfo) => {
    test.setTimeout(300_000);
    const folder = testInfo.outputPath('downloads');
    fs.mkdirSync(folder, { recursive: true });
    await app.evaluate(({ session }, [target, separator]) => {
      session.defaultSession.on('will-download', (_event, item) => item.setSavePath(target + separator + item.getFilename()));
    }, [folder, path.sep]);
    await showUsers(app, window);

    const cityIndex = await cellWith(window, 0, 'Київ').evaluate(cell => (cell as HTMLTableCellElement).cellIndex);
    const hidden = window.locator('th.result-header-cell').nth(cityIndex);
    const hiddenName = (await hidden.locator('.header-name').innerText()).trim();
    await hidden.click({ button: 'right' });
    await menuItem(window, 'Hide column').click();
    await window.locator('input.result-filter-input').fill('role');
    await expect(rows(window)).toHaveCount(4);

    await window.locator('button.export-button').click();
    await expect(window.getByTestId('export-menu')).toContainText('1 hidden column is left out.');
    await expect(menuItem(window, 'Copy 4 matching rows')).toBeEnabled();
    await expect(menuItem(window, /^Copy selected rows/)).toBeDisabled();
    await window.keyboard.press('Escape');

    const withComma = await exportCsv(window, folder, 'Export 4 matching rows to CSV');
    expect(withComma.name).toMatch(/^systemuser \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.csv$/);
    expect(withComma.text.charCodeAt(0)).toBe(0xFEFF);
    const [header, first] = withComma.text.slice(1).split('\r\n');
    expect(header).not.toContain(hiddenName);
    expect(header).not.toContain('#');
    expect(first).toContain('"Role, ""A"""');
    expect(withComma.text).not.toContain('Київ');
    expect(withComma.text.split('\r\n')).toHaveLength(6);

    const dialog = await openSettings(window, 'Result table');
    await dialog.getByRole('group', { name: 'CSV separator' }).getByRole('button', { name: 'Semicolon' }).click();
    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    const withSemicolon = await exportCsv(window, folder, 'Export 4 matching rows to CSV');
    expect(withSemicolon.text.slice(1).split('\r\n')[0]).toContain(';');
    // a comma needs no quotes now, a quote still does
    expect(withSemicolon.text).toContain('"Role, ""A"""');
    expect(withSemicolon.text).toContain('User 04;Role B');
  });
});
