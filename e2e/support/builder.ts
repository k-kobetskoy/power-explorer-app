import { ElectronApplication, Locator, Page, expect } from '@playwright/test';
import { parse, setEditorText } from './editor';

/** Puts FetchXML into the editor and loads it into the query tree. */
export async function loadQuery(app: ElectronApplication, window: Page, xml: string): Promise<void> {
  await setEditorText(app, window, xml);
  await parse(window);
}

/** A row of the node tree; the text is matched as a substring of the row. */
export function treeRow(window: Page, text: string | RegExp): Locator {
  return window.locator('.tree-row', { hasText: text });
}

/** The row of the first node of a kind: the label of a node is its content, so the kind is found by its "Add another" action. */
export function nodeRow(window: Page, kind: 'order' | 'filter' | 'attribute' | 'link entity' | 'condition' | 'value'): Locator {
  return window.locator('.tree-row', { has: window.locator(`button[aria-label="Add another ${kind}"]`) }).first();
}

export async function selectRow(window: Page, text: string | RegExp): Promise<void> {
  await treeRow(window, text).first().click();
}

/** The toast that tells why Parse was cancelled. */
export function toast(window: Page): Locator {
  return window.locator('[data-sonner-toast]');
}

export async function setSkipValidation(window: Page, on: boolean): Promise<void> {
  const checkbox = window.locator('#skip-validation-checkbox');
  if ((await checkbox.getAttribute('aria-checked') === 'true') !== on) {
    await window.locator('label[for="skip-validation-checkbox"]').click();
  }
}

/** Picks an option of a Spartan select by the id of its trigger button. */
export async function chooseOption(window: Page, triggerId: string, label: string | RegExp): Promise<void> {
  await window.locator(`#${triggerId}`).click();
  await window.getByRole('option', { name: label, exact: typeof label === 'string' }).first().click();
}

/** The field with the id, once the form that owns it is shown. */
export function field(window: Page, id: string): Locator {
  return window.locator(`#${id}`);
}

/** The error icon of a tree row. */
export const errorIcon = (row: Locator): Locator => row.locator('.error-icon');

/** The text of the tooltip of an error icon. The tooltip of the Parse button can still be on screen from an earlier click. */
export async function errorText(window: Page, row: Locator): Promise<string> {
  const tooltip = window.getByRole('tooltip').filter({ hasNotText: 'Load the XML into the query tree' }).first();
  // The icon is redrawn while the checks settle, so the hover is repeated until the tooltip opens
  await expect(async () => {
    await window.mouse.move(5, 5);
    await errorIcon(row).hover();
    await expect(tooltip).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return tooltip.innerText();
}

/** Closes the "Request Failed" style dialog when one is open; the load that failed on purpose opens it. */
export async function dismissErrorDialog(window: Page): Promise<void> {
  await window.getByRole('dialog').getByRole('button', { name: 'Close' }).click({ timeout: 3_000 }).catch(() => undefined);
}

/** Opens the Settings dialog from the application menu and shows one of its sections. */
export async function openSettings(window: Page, section: 'Appearance' | 'Query builder' | 'Result table' | 'Metadata'): Promise<Locator> {
  await window.getByRole('button', { name: 'Application menu' }).click();
  await window.getByRole('menuitem', { name: /^Settings/ }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByRole('tab', { name: section }).click();
  return dialog;
}

/** Sets what Execute runs while Skip validation is on, through the Settings dialog. */
export async function setExecuteSource(window: Page, source: 'Query tree' | 'Editor text'): Promise<void> {
  const dialog = await openSettings(window, 'Query builder');
  await dialog.getByRole('group', { name: 'Execute with Skip validation' }).getByRole('button', { name: source }).click();
  await window.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

const SYSTEM_USER_QUERY = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

/** Runs a base query on `systemuser`, which every environment has, and waits for rows in the result table. */
export async function runSystemUserQuery(app: ElectronApplication, window: Page): Promise<void> {
  // A query run before leaves the Result tab open, and the editor is not visible there
  await window.locator('button.view-tab', { hasText: 'Xml' }).click();
  await loadQuery(app, window, SYSTEM_USER_QUERY);
  await window.getByRole('button', { name: 'Execute' }).click();
  await window.locator('button.view-tab', { hasText: 'Result' }).click();
  await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
  await expect(window.locator('.error-message')).toHaveCount(0);
}
