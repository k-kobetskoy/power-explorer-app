import { ElectronApplication, Page } from '@playwright/test';

/** Replaces the FetchXML in the editor by pasting it: typing would make the editor close quotes and brackets. */
export async function setEditorText(app: ElectronApplication, window: Page, text: string): Promise<void> {
  await app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);
  await window.locator('.cm-content').click();
  await window.keyboard.press('ControlOrMeta+A');
  await window.keyboard.press('ControlOrMeta+V');
}

export async function editorText(window: Page): Promise<string> {
  return window.locator('.cm-content').innerText();
}

export const withoutWhitespace = (text: string): string => text.replace(/\s+/g, '');

export async function parse(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Parse' }).click();
}
