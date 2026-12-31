import { ElectronApplication, Locator, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { loadQuery } from '../support/builder';
import { expect, launchApp, test } from '../support/fixtures';
import { environmentName, expectEnvironment, tabs } from '../support/tabs';

const USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const MORE_USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="createdon"/></entity></fetch>';
const UNITS = '<fetch top="3"><entity name="businessunit"><attribute name="name"/></entity></fetch>';
// An environment that does not exist: nothing may connect to the address of an imported query
const OTHER_ENVIRONMENT = { url: 'https://made-up-other.crm.dynamics.com', name: 'Made Up Other' };
/** The download of a small file takes half a minute on some machines */
const DOWNLOAD_WAIT = 90_000;

const strip = (window: Page) => window.locator('[data-testid="saved-query-strip"]:visible');
const editor = (window: Page) => window.locator('.cm-content:visible');
const list = (window: Page) => window.getByRole('dialog', { name: 'Saved queries' });
const rows = (window: Page) => list(window).locator('.view-row');
const row = (window: Page, name: string) => rows(window).filter({ has: window.getByText(name, { exact: true }) });
const button = (within: Locator, name: string) => within.getByRole('button', { name, exact: true });

async function fromMenu(window: Page, menu: 'open-menu' | 'save-menu', item: string): Promise<void> {
  await window.locator(`[data-testid="${menu}"]:visible`).click();
  await window.getByTestId(item).click();
}

async function saveAs(window: Page, name: string, folder: string): Promise<void> {
  await fromMenu(window, 'save-menu', 'save-query');
  const dialog = window.getByRole('dialog', { name: 'Save query' });
  await dialog.locator('#save-query-name').fill(name);
  await dialog.locator('#save-query-folder').fill(folder);
  await dialog.locator('#save-query-folder').press('Tab');
  await button(dialog, 'Save').click();
  await expect(dialog).toHaveCount(0);
}

/** The window of the system that asks where to save is replaced: every download goes into the folder */
async function saveDownloadsTo(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ session }, [target, separator]) => {
    session.defaultSession.on('will-download', (_event, item) => item.setSavePath(target + separator + item.getFilename()));
  }, [folder, path.sep]);
}

async function downloaded(file: string, part: string): Promise<string> {
  await expect.poll(() => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', { timeout: DOWNLOAD_WAIT }).toContain(part);
  return fs.readFileSync(file, 'utf8');
}

async function pickFile(window: Page, open: () => Promise<void>, file: string): Promise<void> {
  const chooser = window.waitForEvent('filechooser');
  await open();
  await (await chooser).setFiles(file);
}

test.describe('PER-349 saved queries and files', () => {
  test.use({ disposableProfile: true });

  test('a query is saved under a name, saved again with Ctrl+S, opened in a new tab and kept over a restart',
    async ({ app, window, network, profileDir }) => {
      await expectEnvironment(window);
      const environment = await environmentName(window).innerText();
      await loadQuery(app, window, USERS);
      await expect(strip(window)).toHaveCount(0);

      await saveAs(window, 'e2e users', 'e2e');
      await expect(strip(window)).toContainText('e2e/e2e users');
      await expect(strip(window)).not.toContainText('Unsaved changes');

      await loadQuery(app, window, MORE_USERS);
      await expect(strip(window)).toContainText('Unsaved changes');
      await window.keyboard.press('ControlOrMeta+S');
      await expect(window.getByText('Saved “e2e users”.')).toBeVisible();
      await expect(strip(window)).not.toContainText('Unsaved changes');

      // The tab has a query: the saved one opens in a new tab of the same environment
      await window.keyboard.press('ControlOrMeta+Shift+O');
      await expect(row(window, 'e2e users')).toContainText('Open in this tab');
      await expect(list(window)).toContainText('Opens in a new tab');
      await expect(list(window).locator('input[brnCommandInput]')).toBeFocused();
      await window.keyboard.press('Enter');
      await expect(tabs(window)).toHaveCount(2);
      await expect(environmentName(window)).toHaveText(environment);
      await expect(strip(window)).toContainText('e2e users');
      await expect(editor(window)).toContainText('createdon');
      await expect(strip(window)).not.toContainText('Unsaved changes');
      await network.closeApp();

      const restarted = await launchApp(profileDir);
      try {
        const next = await restarted.firstWindow();
        await next.waitForLoadState('domcontentloaded');
        await expectEnvironment(next);
        await expect(tabs(next)).toHaveCount(2);
        await expect(strip(next)).toContainText('e2e users');
        await expect(editor(next)).toContainText('createdon');
        await expect(strip(next)).not.toContainText('Unsaved changes');
      } finally {
        await restarted.close();
      }
    });

  test('the list is filtered by environment, deletes with Undo, and goes to a file and back, as a query does to XML',
    async ({ app, window }, testInfo) => {
      test.setTimeout(5 * 60_000);
      const incoming = testInfo.outputPath('incoming.json');
      const query = (name: string, folder: string, xml: string, environment: typeof OTHER_ENVIRONMENT | null) =>
        ({ name, folder, xml, environment, modifiedAt: Date.now() });
      fs.writeFileSync(incoming, JSON.stringify({
        format: 'power-explorer-saved-queries',
        version: 1,
        queries: [query('e2e anywhere', 'e2e', USERS, null), query('e2e elsewhere', '', UNITS, OTHER_ENVIRONMENT)]
      }));
      await expectEnvironment(window);
      await saveDownloadsTo(app, testInfo.outputDir);

      await fromMenu(window, 'open-menu', 'open-saved');
      await expect(list(window)).toContainText('No saved queries yet.');
      await expect(button(list(window), 'Export all…')).toBeDisabled();
      await pickFile(window, () => button(list(window), 'Import…').click(), incoming);
      await expect(list(window)).toContainText('Imported 2 queries, 1 for other environments.');
      // The list shows all environments, so that nothing of the import is hidden
      await expect(rows(window)).toHaveCount(2);
      await expect(list(window)).toContainText(OTHER_ENVIRONMENT.name);

      await button(list(window), 'This environment').click();
      await expect(rows(window)).toHaveCount(1);
      await expect(row(window, 'e2e anywhere')).toContainText('Any environment');
      await button(list(window), 'All').click();
      await expect(rows(window)).toHaveCount(2);
      await button(list(window), 'This environment').click();

      // The tab holds nothing: the query opens in it
      await row(window, 'e2e anywhere').click();
      await expect(list(window)).toHaveCount(0);
      await expect(tabs(window)).toHaveCount(1);
      await expect(strip(window)).toContainText('e2e/e2e anywhere');
      await expect(strip(window)).not.toContainText('Unsaved changes');

      await window.keyboard.press('ControlOrMeta+Shift+O');
      await expect(rows(window)).toHaveCount(1);
      await expect(row(window, 'e2e anywhere')).toHaveAttribute('data-selected', 'true');
      await window.keyboard.press('Shift+F10');
      await window.getByTestId('saved-query-menu').getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await expect(list(window)).toContainText('Deleted “e2e anywhere”.');
      await expect(rows(window)).toHaveCount(0);
      await button(list(window), 'Undo').click();
      await expect(row(window, 'e2e anywhere')).toBeVisible();

      const today = new Date();
      const two = (value: number) => String(value).padStart(2, '0');
      const exported = testInfo.outputPath(
        `power-explorer-queries-${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}.json`);
      await button(list(window), 'Export all…').click();
      const file = JSON.parse(await downloaded(exported, 'e2e elsewhere'));
      expect(file.queries.map((entry: { name: string }) => entry.name).sort()).toEqual(['e2e anywhere', 'e2e elsewhere']);

      await pickFile(window, () => button(list(window), 'Import…').click(), exported);
      await expect(list(window)).toContainText('Imported 0 queries. 2 were already here.');
      await window.keyboard.press('Escape');
      await expect(list(window)).toHaveCount(0);

      await fromMenu(window, 'save-menu', 'save-xml-file');
      const xmlFile = testInfo.outputPath('e2e anywhere.xml');
      await downloaded(xmlFile, '</fetch>');

      await pickFile(window, () => fromMenu(window, 'open-menu', 'open-xml-file'), xmlFile);
      await expect(tabs(window)).toHaveCount(2);
      await expect(editor(window)).toContainText('systemuser');
      // A file is no saved query
      await expect(strip(window)).toHaveCount(0);
    });
});
