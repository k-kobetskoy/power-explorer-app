import { Page } from '@playwright/test';
import { treeRow } from '../support/builder';
import { editorText } from '../support/editor';
import { CONNECT_WAIT } from '../support/environments';
import { expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';
import { environmentName, expectEnvironment, signOut, tabs } from '../support/tabs';

// Every environment has system views for this table, and its default view has at least the signed-in user
const TABLE = 'systemuser';

const dialog = (window: Page) => window.getByRole('dialog', { name: 'Open view' });
// The Open button keeps the focus after the dialog of one of its items
const openButton = (window: Page) => window.getByTestId('open-menu');

async function openViews(window: Page): Promise<void> {
  await openButton(window).click();
  await window.getByTestId('open-view').click();
}
const rows = (window: Page) => dialog(window).locator('.view-row');
const defaultView = (window: Page) => rows(window).filter({ has: window.locator('.badge') }).first();
const tableField = (window: Page) => window.locator('#open-view-table');
const search = (window: Page) => window.locator('#open-view-search');

async function viewName(window: Page): Promise<string> {
  return (await defaultView(window).locator('.name').innerText()).trim();
}

async function executeAndSeeRows(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row:visible').first()).toBeVisible({ timeout: CONNECT_WAIT });
  await window.locator('button.view-tab', { hasText: 'Xml' }).click();
}

test.describe('PER-348 open a view from Dataverse', () => {
  test.use({ disposableProfile: true });

  test('a view opens in an empty tab, and in a new tab when the tab has a query', async ({ app, window }) => {
    await expectEnvironment(window);
    const environment = await environmentName(window).innerText();

    // The tab holds nothing: the view opens in it, and the table is still to be chosen
    await openViews(window);
    await expect(tableField(window)).toBeFocused();
    await expect(dialog(window)).toContainText('Choose a table to see its views.');
    await expect(dialog(window)).toContainText('Opens in this tab');

    // The list opens when asked for, under the field
    await expect(tableField(window)).toHaveAttribute('aria-expanded', 'false');
    await tableField(window).press('ArrowDown');
    const option = window.locator('[data-entity-option]').first();
    await expect(option).toBeVisible({ timeout: CONNECT_WAIT });
    const fieldBox = (await tableField(window).boundingBox())!;
    const listBox = (await window.locator('hlm-autocomplete-content').boundingBox())!;
    expect(Math.abs(listBox.x - fieldBox.x)).toBeLessThan(3);

    await tableField(window).fill(TABLE);
    await tableField(window).press('Enter');
    await expect(search(window)).toBeFocused({ timeout: CONNECT_WAIT });
    await expect(defaultView(window)).toBeVisible({ timeout: CONNECT_WAIT });
    const name = await viewName(window);
    await defaultView(window).click();

    await expect(dialog(window)).toHaveCount(0, { timeout: CONNECT_WAIT });
    await expect(tabs(window)).toHaveCount(1);
    await expect(treeRow(window, TABLE).first()).toBeVisible();
    await expect(window.locator('[data-tree]')).toBeFocused();
    const opened = await editorText(window);
    expect(opened).toContain(`<entity name="${TABLE}"`);
    expect(opened).not.toContain('savedqueryid');

    // There is nothing to undo: the view is where the tab starts from
    await window.keyboard.press('ControlOrMeta+Z');
    expect(await editorText(window)).toBe(opened);
    await executeAndSeeRows(window);

    // The tab has a query now: the next view goes to a new tab
    await window.locator('[data-tree]').focus();
    await window.keyboard.press('ControlOrMeta+O');
    await expect(tableField(window)).toHaveValue(TABLE);
    await expect(search(window)).toBeFocused();
    await expect(dialog(window)).toContainText('Opens in a new tab');

    await expect(defaultView(window)).toBeVisible({ timeout: CONNECT_WAIT });
    await search(window).fill(name.toUpperCase());
    await expect(rows(window).first().locator('.name')).toHaveText(name);
    await search(window).press('Enter');

    await expect(tabs(window)).toHaveCount(2, { timeout: CONNECT_WAIT });
    await expect(dialog(window)).toHaveCount(0);
    await expect(environmentName(window)).toHaveText(environment);
    await expect(treeRow(window, TABLE).first()).toBeVisible();
    await expect(window.locator('[data-tree]:visible')).toBeFocused();
    await expect(window.locator('[data-sonner-toast]')).toHaveCount(0);
    await executeAndSeeRows(window);

    // The first tab keeps what it had
    await tabs(window).first().click();
    await expect(treeRow(window, TABLE).first()).toBeVisible();
    expect(await editorText(window)).toBe(opened);
    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
  });

  test('the new tab comes back after it is closed and after a restart, and its sign out leaves the other tab', async ({ app, window, profileDir, network }) => {
    await expectEnvironment(window);
    await openViews(window);
    await tableField(window).fill(TABLE);
    await tableField(window).press('Enter');
    await defaultView(window).click({ timeout: CONNECT_WAIT });
    await expect(treeRow(window, TABLE).first()).toBeVisible({ timeout: CONNECT_WAIT });
    const opened = await editorText(window);

    // A query is there now, so the same view opens in a second tab
    await openViews(window);
    await defaultView(window).click({ timeout: CONNECT_WAIT });
    await expect(tabs(window)).toHaveCount(2, { timeout: CONNECT_WAIT });

    await window.keyboard.press('Control+w');
    await expect(tabs(window)).toHaveCount(1);
    await window.keyboard.press('Control+Shift+t');
    await expect(tabs(window)).toHaveCount(2);
    await expect.poll(() => editorText(window)).toBe(opened);

    await network.closeApp();
    const restarted = await launchApp(profileDir);
    try {
      const page = await restarted.firstWindow();
      await expect(tabs(page)).toHaveCount(2, { timeout: CONNECT_WAIT });
      // By its key: a click on the tab that is shown already would open its menu
      await page.keyboard.press('Control+2');
      await expect(tabs(page).nth(1)).toHaveAttribute('aria-selected', 'true');
      await expectEnvironment(page);
      await expect.poll(() => editorText(page)).toBe(opened);
      await executeAndSeeRows(page);

      await signOut(page);
      await tabs(page).first().click();
      await expectEnvironment(page);
      await executeAndSeeRows(page);
      expect(await refusedExternalLinks(restarted), 'The app asked for an interactive sign-in').toBe(0);
    } finally {
      await restarted.close();
    }
  });

  test('the dialog filters the views and says why it has none', async ({ window }) => {
    await expectEnvironment(window);
    await openViews(window);

    await tableField(window).fill('no_such_table');
    await tableField(window).press('Enter');
    await expect(dialog(window)).toContainText('No table named “no_such_table” in this environment.', { timeout: CONNECT_WAIT });

    await tableField(window).fill(TABLE);
    await tableField(window).press('Enter');
    await expect(defaultView(window)).toBeVisible({ timeout: CONNECT_WAIT });
    const all = await rows(window).count();

    // The field is emptied and keeps the focus, without its list
    await dialog(window).getByRole('button', { name: 'Clear table' }).click();
    await expect(tableField(window)).toHaveValue('');
    await expect(tableField(window)).toBeFocused();
    await expect(tableField(window)).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog(window)).toContainText('Choose a table to see its views.');
    await tableField(window).fill(TABLE);
    await tableField(window).press('Enter');
    await expect(rows(window)).toHaveCount(all, { timeout: CONNECT_WAIT });

    await dialog(window).getByRole('button', { name: 'Personal', exact: true }).click();
    await expect(defaultView(window)).toHaveCount(0);
    const personal = await rows(window).count();
    if (!personal) {
      await expect(dialog(window)).toContainText('This table has no personal views.');
    }

    await dialog(window).getByRole('button', { name: 'System', exact: true }).click();
    await expect(rows(window)).toHaveCount(all - personal);

    await search(window).fill('zzzzzz');
    await expect(dialog(window)).toContainText('No views match “zzzzzz”.');

    await window.keyboard.press('Escape');
    await expect(dialog(window)).toHaveCount(0);
    await expect(openButton(window)).toBeFocused();

    // Esc closes the dialog from the clear button too, which is a part of the table field
    await openViews(window);
    await tableField(window).fill(TABLE);
    await tableField(window).press('Enter');
    await expect(search(window)).toBeFocused({ timeout: CONNECT_WAIT });
    await window.keyboard.press('Shift+Tab');
    await expect(dialog(window).getByRole('button', { name: 'Clear table' })).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(dialog(window)).toHaveCount(0);
    await expect(openButton(window)).toBeFocused();
  });

  test('without an environment the dialog starts on "Choose environment…", and Tab stays in it', async ({ window }) => {
    await expectEnvironment(window);
    await signOut(window);
    await openViews(window);
    const choose = dialog(window).getByRole('button', { name: 'Choose environment…' });
    await expect(choose).toBeFocused();

    await window.keyboard.press('Tab');
    await expect(dialog(window).locator(':focus')).toHaveCount(1);
    await window.keyboard.press('Tab');
    await expect(dialog(window).locator(':focus')).toHaveCount(1);

    await choose.press('Enter');
    await expect(window.getByRole('region', { name: 'Available environments' })).toBeVisible({ timeout: CONNECT_WAIT });
  });
});
