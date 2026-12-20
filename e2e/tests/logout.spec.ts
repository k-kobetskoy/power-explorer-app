import * as fs from 'fs';
import * as path from 'path';
import { field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { connectTo, environmentLabel, toolbarName } from '../support/environments';
import { expect, refusedExternalLinks, test } from '../support/fixtures';
import { QUERY_REQUEST, environmentOriginsOf, logRequests } from '../support/requests';

const METADATA_WAIT = 60_000;

test.describe('PER-16, PER-114, PER-38, PER-85, PER-110 the app after a logout', () => {
  test.use({ disposableProfile: true });

  test('the lists are empty, Execute sends nothing and names the missing environment, and no sign-in starts', async ({ app, window }) => {
    const log = logRequests(window);
    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
    await loadQuery(app, window,
      '<fetch top="5"><entity name="account"><filter><condition attribute="statecode" operator="eq" value="0"/></filter></entity></fetch>');

    // The lists are loaded and cached before the logout, so an empty list after it shows that the cache is not used
    await treeRow(window, 'account').first().click();
    await window.locator('#entity-name').click();
    await expect(window.locator('hlm-autocomplete-item').first()).toBeVisible({ timeout: METADATA_WAIT });
    await window.keyboard.press('Escape');
    await nodeRow(window, 'condition').click();
    await field(window, 'status-value').click({ timeout: METADATA_WAIT });
    await expect(window.getByRole('option').first()).toBeVisible({ timeout: METADATA_WAIT });
    await window.keyboard.press('Escape');

    await window.getByRole('button', { name: 'Account menu' }).click();
    await window.getByRole('menuitem', { name: 'Logout' }).click();
    const afterLogout = log.mark();

    await expect(toolbarName(window)).toHaveText('Select Environment');
    await expect(window.getByRole('button', { name: 'Account menu' })).toHaveCount(0);

    // The form of the condition is still open: its Value list says why it is empty (PER-110)
    await field(window, 'status-value').click();
    await expect(window.getByTestId('option-value-empty')).toContainText('Connect to an environment to load the options.');
    await window.keyboard.press('Escape');

    const execute = window.getByRole('button', { name: 'Execute' });
    await expect(execute).toBeEnabled();
    await execute.click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('.error-message')).toContainText('Connect to an environment to run the query');

    await treeRow(window, 'account').first().click();
    await window.locator('#entity-name').click();
    await expect(window.locator('hlm-autocomplete-item')).toHaveCount(0);

    const sinceLogout = log.since(afterLogout);
    expect(environmentOriginsOf(sinceLogout), 'a request went to a Dataverse environment after the logout').toEqual([]);
    expect(sinceLogout.filter(address => QUERY_REQUEST.test(address)), 'Execute sent the query').toEqual([]);
    await expect(window.getByRole('dialog')).toHaveCount(0);
    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });
});

test.describe('PER-115 the main-process log after a switch and a logout', () => {
  test.use({ disposableProfile: true });

  test('main.log has no token, address, environment or account name', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    const logFile = path.join(await app.evaluate(({ app: electronApp }) => electronApp.getPath('logs')), 'main.log');
    const sizeBefore = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;

    await expect(toolbarName(window)).not.toHaveText('Select Environment', { timeout: 30_000 });
    await window.getByRole('button', { name: 'Account menu' }).click();
    const accountName = (await window.getByRole('menu').innerText()).split('\n')[0].trim();
    expect(accountName, 'the account menu shows no name').not.toBe('');

    await window.keyboard.press('Escape');
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await window.getByRole('button', { name: 'Account menu' }).click();
    await window.getByRole('menuitem', { name: 'Logout' }).click();
    await expect(toolbarName(window)).toHaveText('Select Environment');

    expect(fs.existsSync(logFile)).toBe(true);
    const log = fs.readFileSync(logFile, 'utf-8');
    expect(fs.readFileSync(logFile).length, 'the switch and the logout wrote nothing to the log').toBeGreaterThan(sizeBefore);
    expect(log).not.toMatch(/eyJ[\w-]{10,}/);
    expect(log).not.toMatch(/https?:\/\//i);
    expect(log).not.toMatch(/dynamics\.com/i);
    expect(log).not.toMatch(/\S+@\S+/);
    expect(log.toLowerCase()).not.toContain(accountName.toLowerCase());
    for (const origin of [sandbox.environmentUrl, sandbox.secondEnvironmentUrl]) {
      expect(log.toLowerCase(), 'the log names an environment').not.toContain(environmentLabel(origin).toLowerCase());
    }
  });
});
