import { Locator, Page } from '@playwright/test';
import { dismissErrorDialog, loadQuery, openSettings, setExecuteSource, setSkipValidation, treeRow } from '../support/builder';
import { editorText, setEditorText, withoutWhitespace } from '../support/editor';
import { blockedRequests, expect, launchApp, test } from '../support/fixtures';

const RESULT_WAIT = 60_000;
const STORAGE_KEY = 'power-explorer.skip-validation-execute-source';
const valid = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const resultError = (window: Page): Locator => window.locator('.error-message');
const columnNames = (window: Page): Promise<string[]> => window.locator('.header-name').allInnerTexts();

const showTab = (window: Page, tab: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: tab }).click();

/** The setting lives in the shared test profile: put the default back, so no other test or run is affected. */
async function restoreQueryTree(window: Page): Promise<void> {
  await window.evaluate(key => localStorage.removeItem(key), STORAGE_KEY).catch(() => undefined);
}

test.describe('PER-92 Execute runs the editor text while Skip validation is on', () => {
  test.afterEach(async ({ app, window }) => {
    if (!app.windows().length) return;
    await restoreQueryTree(window);
  });

  test('a query with an unknown tag is sent without Parse: Dataverse answers, the text and the tree stay', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();
    await setExecuteSource(window, 'Editor text');
    await setSkipValidation(window, true);

    const typed = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><unknown-tag/></entity></fetch>';
    await setEditorText(app, window, typed);
    await expect(execute(window)).toBeEnabled();
    await execute(window).click();

    // The tag is in the answer only when the text reached Dataverse: the app has no node for it
    await expect(resultError(window)).toContainText('unknown-tag', { timeout: RESULT_WAIT });
    await dismissErrorDialog(window);

    expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(typed));
    await expect(treeRow(window, 'Top:5')).toBeVisible();
  });

  test('a link-entity with an alias and an aggregate give columns without Parse', async ({ app, window }) => {
    await setExecuteSource(window, 'Editor text');
    await setSkipValidation(window, true);

    await setEditorText(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
      '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity>' +
      '</entity></fetch>');
    await execute(window).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    expect(await columnNames(window)).toEqual(expect.arrayContaining(['Full Name', 'bu.name']));
    await expect(resultError(window)).toHaveCount(0);

    await showTab(window, 'Xml');
    await setEditorText(app, window,
      '<fetch aggregate="true"><entity name="systemuser"><attribute name="systemuserid" alias="total" aggregate="count"/>' +
      '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu">' +
      '<attribute name="name" alias="unit" groupby="true"/></link-entity></entity></fetch>');
    await execute(window).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
    expect(await columnNames(window)).toEqual(expect.arrayContaining(['total', 'unit']));
    await expect(resultError(window)).toHaveCount(0);
  });

  test('an empty editor turns Execute off, and without Skip validation Execute follows the validation of the tree', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(execute(window)).toBeEnabled({ timeout: RESULT_WAIT });
    await setExecuteSource(window, 'Editor text');
    await setSkipValidation(window, true);
    await expect(execute(window)).toBeEnabled();

    await setEditorText(app, window, '');
    await expect(execute(window)).toBeDisabled();

    await setSkipValidation(window, false);
    await expect(execute(window)).toBeEnabled();
  });

  test('an entity that the environment does not have is not sent', async ({ app, window }) => {
    const sent: string[] = [];
    window.on('request', request => sent.push(request.url()));
    await setExecuteSource(window, 'Editor text');
    await setSkipValidation(window, true);

    await setEditorText(app, window, '<fetch top="3"><entity name="pe_no_such_entity"><attribute name="x"/></entity></fetch>');
    await execute(window).click();

    await expect(resultError(window)).toContainText('pe_no_such_entity', { timeout: RESULT_WAIT });
    await expect(resultError(window)).toContainText('was not found');
    await dismissErrorDialog(window);
    expect(sent.filter(url => url.includes('fetchXml'))).toEqual([]);
  });

  test('the setting survives a restart and the Skip validation checkbox does not', async ({ app, window, network }) => {
    await setExecuteSource(window, 'Editor text');
    await setSkipValidation(window, true);
    await network.closeApp();

    const restarted = await launchApp();
    const restartedWindow = await restarted.firstWindow();
    try {
      await restartedWindow.waitForLoadState('domcontentloaded');

      await expect(restartedWindow.locator('#skip-validation-checkbox')).toHaveAttribute('aria-checked', 'false', { timeout: RESULT_WAIT });
      const dialog = await openSettings(restartedWindow, 'Query builder');
      const group = dialog.getByRole('group', { name: 'Execute with Skip validation' });
      await expect(group.getByRole('button', { name: 'Editor text' })).toHaveAttribute('aria-pressed', 'true');
      await expect(group.getByRole('button', { name: 'Query tree' })).toHaveAttribute('aria-pressed', 'false');

      await group.getByRole('button', { name: 'Query tree' }).click();
      await expect(group.getByRole('button', { name: 'Query tree' })).toHaveAttribute('aria-pressed', 'true');
      expect(await blockedRequests(restarted)).toEqual([]);
    } finally {
      await restoreQueryTree(restartedWindow);
      await restarted.close();
    }
  });
});
