import { ElectronApplication, Locator, Page } from '@playwright/test';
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

/** Closes the "Request Failed" style dialog when one is open; the load that failed on purpose opens it. */
export async function dismissErrorDialog(window: Page): Promise<void> {
  await window.getByRole('dialog').getByRole('button', { name: 'Close' }).click({ timeout: 3_000 }).catch(() => undefined);
}
