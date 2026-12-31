import { ElectronApplication, Locator, Page } from '@playwright/test';
import { loadQuery, openSettings, treeRow } from '../support/builder';
import { editorText, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;

const query = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

const rows = (window: Page): Locator => window.locator('tr.result-row');
const hint = (window: Page): Locator => window.getByTestId('shortcut-hint');
const showTab = (window: Page, tab: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: tab }).click();

async function start(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await expect(treeRow(window, 'fullname').first()).toBeVisible({ timeout: WAIT });
  // The names of the new tree are checked against the environment first, and Execute is closed until then
  await expect(window.getByRole('button', { name: 'Execute' })).not.toHaveAttribute('aria-disabled', 'true', { timeout: WAIT });
}

async function expectRows(window: Page): Promise<void> {
  await showTab(window, 'Result');
  await expect(rows(window).first()).toBeVisible({ timeout: WAIT });
}

/** The settings are in the shared test profile: whatever a test changed goes back to the defaults. */
async function resetKeys(window: Page): Promise<void> {
  const dialog = await openSettings(window, 'Keyboard');
  const resetAll = dialog.getByTestId('reset-all-shortcuts');
  if (await resetAll.isEnabled()) {
    await resetAll.click();
  }
  await window.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test.describe('PER-126 Execute and Parse shortcuts', () => {
  test.afterEach(async ({ window }) => {
    await window.keyboard.press('Escape');
    await showTab(window, 'Xml');
    await resetKeys(window);
  });

  test('Ctrl+Enter executes from the tree', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'fullname').first().click();
    await expect(window.locator('[data-tree]')).toBeFocused();

    await window.keyboard.press('Control+Enter');

    await expect(hint(window)).toContainText('Execute');
    await expectRows(window);
  });

  test('Ctrl+Enter executes from a field of the form with the text that is typed there', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'fullname').first().click();
    const alias = window.locator('#attribute-alias');
    await alias.fill('person_name');
    await expect(alias).toBeFocused();

    await window.keyboard.press('Control+Enter');

    await expectRows(window);
    await expect(window.locator('th.result-header-cell', { hasText: 'person_name' })).toBeVisible();
    await showTab(window, 'Xml');
    expect(withoutWhitespace(await editorText(window))).toContain('alias="person_name"');
  });

  test('Ctrl+Enter executes from a field with a list of names with the name that is typed there, not yet picked', async ({ app, window }) => {
    await start(app, window);
    await treeRow(window, 'fullname').first().click();
    const name = window.locator('#attribute-name');
    await name.fill('domainname');
    await expect(name).toBeFocused();

    await window.keyboard.press('Control+Enter');

    await expectRows(window);
    // The result has the column that was typed, and no longer the one it replaced
    await expect(window.locator('th.result-header-cell', { hasText: 'Full Name' })).toHaveCount(0);
    await showTab(window, 'Xml');
    const xml = withoutWhitespace(await editorText(window));
    expect(xml).toContain('<attributename="domainname"');
    expect(xml).not.toContain('fullname');
  });

  test('Ctrl+Enter executes from the editor and adds no line to it', async ({ app, window }) => {
    await start(app, window);
    await window.locator('.cm-content').click();
    const before = await editorText(window);

    await window.keyboard.press('Control+Enter');

    await expectRows(window);
    await showTab(window, 'Xml');
    expect(await editorText(window)).toBe(before);
  });

  test('Ctrl+Shift+Enter parses the editor text from the editor', async ({ app, window }) => {
    await start(app, window);
    await setEditorText(app, window,
      '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/></entity></fetch>');
    await expect(treeRow(window, 'domainname')).toHaveCount(0);

    await window.keyboard.press('Control+Shift+Enter');

    await expect(treeRow(window, 'domainname').first()).toBeVisible({ timeout: WAIT });
  });

  test('a shortcut changed in Settings works and the old one does not; Reset brings the default back', async ({ app, window }) => {
    await start(app, window);
    const dialog = await openSettings(window, 'Keyboard');
    const execute = dialog.locator('[data-row="execute"]');
    await execute.locator('[data-key="execute:0"]').click();
    await window.keyboard.press('Control+Shift+E');
    await expect(execute.locator('[data-key="execute:0"]')).toContainText('Ctrl+Shift+E');
    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await treeRow(window, 'fullname').first().click();
    await window.keyboard.press('Control+Enter');
    await window.waitForTimeout(500);
    await expect(hint(window)).toHaveCount(0);

    await window.keyboard.press('Control+Shift+E');
    await expectRows(window);

    await showTab(window, 'Xml');
    const again = await openSettings(window, 'Keyboard');
    await again.locator('[data-row="execute"]').getByTestId('reset-shortcut').click();
    await expect(again.locator('[data-row="execute"] [data-key="execute:0"]')).toContainText('Ctrl+Enter');
    await window.keyboard.press('Escape');
    await expect(again).toHaveCount(0);

    await treeRow(window, 'fullname').first().click();
    await window.keyboard.press('Control+Enter');
    await expect(hint(window)).toContainText('Execute');
  });
});
