import { ElectronApplication, Page, expect } from '@playwright/test';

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

const COMPLETION_LIST = '.cm-tooltip-autocomplete';

/**
 * Puts the cursor `offset` characters into the text, which must be one line, and opens the completion list.
 * The list of names waits for the metadata, so the shortcut is pressed again until the list is there.
 */
export async function openCompletionAt(window: Page, offset: number): Promise<void> {
  await window.locator('.cm-content').click();
  await window.keyboard.press('Control+Home');
  for (let step = 0; step < offset; step++) {
    await window.keyboard.press('ArrowRight');
  }
  await expect(async () => {
    await window.keyboard.press('Control+Space');
    await expect(window.locator(COMPLETION_LIST)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

/** The logical names in the open completion list, then closes the list. */
export async function completionLabels(window: Page): Promise<string[]> {
  const labels = await window.locator(`${COMPLETION_LIST} .cm-completionLabel`).allInnerTexts();
  await window.keyboard.press('Escape');
  return labels;
}
