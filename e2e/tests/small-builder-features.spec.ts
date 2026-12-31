import { Locator, Page } from '@playwright/test';
import { chooseOption, expectError, loadQuery, nodeRow, openSettings, pressHistory, treeRow } from '../support/builder';
import { editorText, withoutWhitespace } from '../support/editor';
import { newTabOn } from '../support/environments';
import { blockedRequests, expect, launchApp, test } from '../support/fixtures';
import { expectEnvironment, tabs } from '../support/tabs';

const METADATA_WAIT = 60_000;
const RESULT_WAIT = 60_000;

const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });
const xmlOf = async (window: Page) => withoutWhitespace(await editorText(window));
const squeezed = (xml: string) => withoutWhitespace(xml);

const users = (children: string, fetchAttributes = '') =>
  `<fetch top="3"${fetchAttributes}><entity name="systemuser"><attribute name="fullname"/>${children}</entity></fetch>`;
const named = 'attribute="fullname" operator="not-null"';

async function runsWithRows(window: Page): Promise<void> {
  await execute(window).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: RESULT_WAIT });
  await expect(window.locator('.error-message')).toHaveCount(0);
  await window.locator('button.view-tab', { hasText: 'Xml' }).click();
}

async function closeSettings(window: Page, dialog: Locator): Promise<void> {
  await window.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test.describe('PER-356 SQL options and the hint of a filter', () => {
  test('a value the app does not know stays when options are picked, and the query runs', async ({ app, window }) => {
    await expectEnvironment(window);
    const query = users('', ' options="FutureOption"');
    await loadQuery(app, window, query);
    await treeRow(window, 'Top:3').first().click();
    await expect(window.locator('#root-options')).toContainText('1 selected');
    await expect(window.locator('app-sql-options-field')).toContainText('not in the list');
    expect(await xmlOf(window)).toBe(squeezed(query));

    await window.locator('#root-options').click();
    await window.getByRole('option', { name: 'ForceOrder', exact: true }).click();
    await window.keyboard.press('Escape');

    await expect.poll(() => xmlOf(window)).toContain('options="FutureOption,ForceOrder"');
    await runsWithRows(window);
  });

  test('the hint Union is picked under Or, and And makes it an error that turns Execute off', async ({ app, window }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, users(`<filter><condition ${named}/></filter>`));
    await nodeRow(window, 'filter').click();
    await expect(window.locator('#filter-hint')).toBeEnabled();
    await expect(window.locator('#filter-hint-note')).toHaveText('Works only with the filter type Or.');

    await chooseOption(window, 'filter-type', 'Or');
    await expect(window.locator('#filter-hint-note')).toHaveCount(0);

    // Undo takes the type back to And while the field has the focus
    await window.locator('#filter-hint').focus();
    await window.keyboard.press('Control+z');
    await expect(window.locator('#filter-hint-note')).toBeVisible();
    await expect(window.locator('#filter-hint')).toBeFocused();

    await chooseOption(window, 'filter-type', 'Or');
    await chooseOption(window, 'filter-hint', 'Union');

    await expect.poll(() => xmlOf(window)).toContain('hint="union"');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
    await runsWithRows(window);

    await chooseOption(window, 'filter-type', 'And');
    await expectError(window, nodeRow(window, 'filter'), 'Union works only with the filter type Or.');
    await expect(execute(window)).toBeDisabled();
    await expect(window.locator('#filter-hint')).toBeEnabled();

    await chooseOption(window, 'filter-hint', '--');
    await expect(execute(window)).toBeEnabled();
    expect(await xmlOf(window)).not.toContain('hint');
    await expect(window.locator('#filter-hint')).toBeFocused();
    await expect(window.locator('#filter-hint-note')).toBeVisible();
  });

  test('a second union and an unknown hint are errors until they are removed', async ({ app, window }) => {
    await expectEnvironment(window);
    const union = `<filter type="or" hint="union"><condition ${named}/></filter>`;
    await loadQuery(app, window, users(union + union));
    const filters = window.locator('.tree-row', { has: window.locator('button[aria-label="Add another filter"]') });

    await expectError(window, filters.nth(0), 'Only one filter of the query can have the hint Union.');
    await expectError(window, filters.nth(1), 'Only one filter of the query can have the hint Union.');
    await expect(execute(window)).toBeDisabled();

    await loadQuery(app, window, users(`<filter type="or" hint="FutureHint"><condition ${named}/></filter>`));
    await expectError(window, filters.first(), '\'FutureHint\' is not a hint Dataverse accepts. Choose Union or remove the hint.');
    await expect(execute(window)).toBeDisabled();
    await filters.first().click();
    await expect(window.locator('#filter-hint')).toContainText('FutureHint');

    await chooseOption(window, 'filter-hint', '--');
    await expect(execute(window)).toBeEnabled({ timeout: METADATA_WAIT });
  });
});

test.describe('PER-356 alias of a new link and default query', () => {
  // Both settings stay in the copy of the profile
  test.use({ disposableProfile: true });

  async function setLinkAlias(window: Page, mode: 'Short' | 'Table name'): Promise<void> {
    const dialog = await openSettings(window, 'Query builder');
    await dialog.getByRole('group', { name: 'Alias of a new link' }).getByRole('button', { name: mode, exact: true }).click();
    await closeSettings(window, dialog);
  }

  async function addLinkTo(window: Page, table: string): Promise<void> {
    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add link' }).click();
    const entity = window.locator('#link-entity-name');
    await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'All entities' }).click();
    await entity.fill(table);
    // The first Tab goes to the clear button of the field, the second one leaves it
    await entity.press('Tab');
    await window.keyboard.press('Tab');
  }

  test('a new link gets an alias in one step with its table, numbered when the name is taken', async ({ app, window }) => {
    await expectEnvironment(window);
    await setLinkAlias(window, 'Table name');
    await loadQuery(app, window, users(''));
    const before = await xmlOf(window);
    await treeRow(window, 'systemuser').first().click();
    await window.getByRole('button', { name: 'Add link' }).click();
    const empty = await xmlOf(window);

    await window.getByRole('group', { name: 'Entity list' }).getByRole('button', { name: 'Relationships' }).click();
    await window.locator('#link-entity-name').click();
    await window.locator('[data-link-option="N:1:business_unit_system_users"]').click({ timeout: METADATA_WAIT });
    await expect.poll(() => xmlOf(window)).toContain('alias="businessunit"');

    await pressHistory(window, 'undo');
    await expect.poll(() => xmlOf(window)).toBe(empty);
    expect(empty).not.toBe(before);
    await pressHistory(window, 'redo');

    await addLinkTo(window, 'systemuser');
    await expect.poll(() => xmlOf(window)).toContain('name="systemuser"alias="systemuser2"');
  });

  test('a long line of the default query scrolls in its block and leaves Settings in the window', async ({ app, window }) => {
    await expectEnvironment(window);
    const value = 'x'.repeat(200);
    await loadQuery(app, window, users(`<filter><condition attribute="fullname" operator="ne" value="${value}"/></filter>`));

    const dialog = await openSettings(window, 'Query builder');
    await dialog.getByRole('button', { name: 'Use current query' }).click();

    await expect(dialog.getByRole('region', { name: 'Default query' })).toContainText(value);
    await expect(dialog.getByRole('button', { name: 'Replace with current' })).toBeInViewport({ ratio: 1 });
  });

  test('new tabs start with the default query, also after a restart', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    const query = users(`<filter><condition ${named}/></filter>`);
    await loadQuery(app, window, query);

    let dialog = await openSettings(window, 'Query builder');
    await dialog.getByRole('button', { name: 'Use current query' }).click();
    await expect(dialog.getByRole('region', { name: 'Default query' })).toContainText('systemuser');
    await expect(dialog.locator('#set-top')).toBeDisabled();
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await expect(dialog.getByRole('button', { name: 'Use current query' })).toBeFocused();
    await expect(dialog.locator('#set-top')).toBeEnabled();
    await dialog.getByRole('button', { name: 'Undo' }).click();
    await expect(dialog.getByRole('button', { name: 'Replace with current' })).toBeFocused();
    await closeSettings(window, dialog);

    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await expect.poll(() => xmlOf(window)).toBe(squeezed(query));
    await runsWithRows(window);
    await network.closeApp();

    const restarted = await launchApp(profileDir);
    try {
      const next = await restarted.firstWindow();
      await next.waitForLoadState('domcontentloaded');
      await expect(tabs(next)).toHaveCount(2);
      await expectEnvironment(next);
      await expect.poll(() => xmlOf(next)).toBe(squeezed(query));

      await newTabOn(next, sandbox.environmentUrl, 'first environment');
      await expect.poll(() => xmlOf(next)).toBe(squeezed(query));

      dialog = await openSettings(next, 'Query builder');
      await expect(dialog.getByRole('button', { name: 'Replace with current' })).toBeVisible();
      await closeSettings(next, dialog);
      expect(await blockedRequests(restarted)).toEqual([]);
    } finally {
      await restarted.close();
    }
  });
});
