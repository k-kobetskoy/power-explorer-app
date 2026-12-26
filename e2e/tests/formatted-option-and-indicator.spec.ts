import { Page } from '@playwright/test';
import { loadQuery, pressHistory, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const WAIT = 60_000;

const showTab = (window: Page, tab: 'Xml' | 'Result'): Promise<void> => window.locator('button.view-tab', { hasText: tab }).click();

test.describe('PER-297 Formatted values beside Result', () => {
  test('the checkbox is there on Result only, and changes the values of the table', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="createdon"/></entity></fetch>');
    const checkbox = window.getByRole('checkbox', { name: 'Formatted values' });
    await expect(checkbox).toHaveCount(0);

    await window.getByRole('button', { name: 'Execute' }).click();
    await showTab(window, 'Result');
    const cell = window.locator('tr.result-row').first().locator('td.has-formatted-value').first();
    await expect(cell).toBeVisible({ timeout: WAIT });
    await expect(checkbox).toBeChecked();
    const formatted = await cell.innerText();

    await checkbox.click();
    await expect(checkbox).not.toBeChecked();
    await expect(cell).not.toHaveText(formatted);

    await window.locator('label[for="formatted-values"]').click();
    await expect(checkbox).toBeChecked();
    await expect(cell).toHaveText(formatted);

    await showTab(window, 'Xml');
    await expect(checkbox).toHaveCount(0);
  });
});

test.describe('PER-297 the pane indicator over the tree', () => {
  const columns = [
    'fullname', 'domainname', 'internalemailaddress', 'firstname', 'lastname', 'title', 'address1_city', 'address1_country',
    'address1_telephone1', 'jobtitle', 'businessunitid', 'systemuserid', 'createdon', 'modifiedon', 'mobilephone', 'isdisabled',
    'accessmode', 'address1_line1', 'address1_postalcode', 'parentsystemuserid'
  ];
  const longQuery = `<fetch top="3"><entity name="systemuser">${columns.map(name => `<attribute name="${name}"/>`).join('')}</entity></fetch>`;

  test('the buttons are gone, the dot and the hint stay, and the last row scrolls above them', async ({ app, window }) => {
    await loadQuery(app, window, longQuery);
    for (const testId of ['undo', 'redo', 'reset', 'expand-all', 'collapse-all']) {
      await expect(window.getByTestId(testId)).toHaveCount(0);
    }

    const panel = window.locator('app-tree-panel');
    const tree = window.locator('[data-tree]');
    const dot = panel.getByTestId('pane-dot');
    await treeRow(window, 'systemuser').first().click();
    await expect(tree).toBeFocused();
    await expect(dot).toHaveClass(/active/);
    const atRest = await dot.boundingBox();

    await window.keyboard.press('Control+/');
    await treeRow(window, 'fullname').click();
    await window.keyboard.press('Control+/');
    await pressHistory(window, 'undo');
    await expect(panel.getByTestId('shortcut-hint')).toContainText('Undo');
    expect(await dot.boundingBox()).toEqual(atRest);

    await window.keyboard.press('End');
    const lastRow = window.locator('.tree-row').last();
    await expect(lastRow).toHaveClass(/selected/);
    expect(await tree.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
    await expect.poll(async () => {
      const row = await lastRow.boundingBox();
      return row!.y + row!.height <= atRest!.y;
    }).toBe(true);

    // A click on the dot reaches the tree under it
    expect(await window.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-tree]'),
      { x: atRest!.x + atRest!.width / 2, y: atRest!.y + atRest!.height / 2 })).toBe(true);
  });
});

test.describe('PER-307 the pane indicator over the XML editor', () => {
  test('the dot does not move when the hint of a key comes', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    const editor = window.locator('app-code-editor');
    const dot = editor.getByTestId('pane-dot');
    await editor.locator('.cm-content').click();
    await expect(dot).toHaveClass(/active/);
    const atRest = await dot.boundingBox();

    await window.keyboard.press('ControlOrMeta+Shift+Z');
    await expect(editor.getByTestId('shortcut-hint')).toBeVisible();

    expect(await dot.boundingBox()).toEqual(atRest);
  });
});
