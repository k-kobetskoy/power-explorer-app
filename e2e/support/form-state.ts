import { ElementHandle, Locator, Page, expect } from '@playwright/test';
import { editorText, withoutWhitespace } from './editor';
import { QUERY_REQUEST } from './requests';

/** Longer than the delay of a suggestion list (50 ms) and of the render (30 ms): every character goes the whole way. */
const KEY_PAUSE = 150;
/** A mouse press of ordinary length: a field is left on the press, the button acts on the release. */
const PRESS = 150;
/** How long to watch for a late redraw that would replace the field. */
const SETTLE = 500;
/** More than any one action can take, so that the number of its steps is not fixed by a test. */
const MAX_HISTORY_STEPS = 8;

export const METADATA_WAIT = 60_000;
/** For a check inside `stepUntil`: short, because a failed check only means that one more step is needed. */
export const STEP_WAIT = { timeout: 2_000 };

export async function expectXml(window: Page, part: string, options: { timeout?: number } = {}): Promise<void> {
  await expect.poll(async () => withoutWhitespace(await editorText(window)), options).toContain(withoutWhitespace(part));
}

export async function replaceByKeys(field: Locator, text: string): Promise<void> {
  await field.press('ControlOrMeta+A');
  await field.pressSequentially(text, { delay: KEY_PAUSE });
}

/** The element is still the one on the screen and has the focus. A new element with the same id does not pass. */
export async function expectSameFocusedElement(element: ElementHandle): Promise<void> {
  expect(await element.evaluate(node => node.isConnected && node === document.activeElement),
    'The field was replaced or lost the focus').toBe(true);
}

interface Typing {
  /** Typed first, over the old text */
  start: string;
  /** Then typed in front of the last `tail` characters */
  middle: string;
  tail: number;
  /** What the editor shows afterwards. Leave out for a field that applies its text on Enter. */
  written?: (text: string) => string;
}

/**
 * Types into the field key by key, at the end and in the middle of the text. The field must keep its text, cursor,
 * focus and element. Returns the element, for a check after a commit.
 */
export async function typeAndExpectKept(window: Page, field: Locator, { start, middle, tail, written }: Typing): Promise<ElementHandle> {
  await field.click();
  const element = await field.elementHandle();
  const head = start.slice(0, start.length - tail);
  const text = head + middle + start.slice(head.length);

  await replaceByKeys(field, start);
  await expect(field).toHaveValue(start);
  for (let step = 0; step < tail; step++) {
    await field.press('ArrowLeft');
  }
  await field.pressSequentially(middle, { delay: KEY_PAUSE });

  if (written) {
    await expectXml(window, written(text));
  }
  await window.waitForTimeout(SETTLE);
  await expect(field).toHaveValue(text);
  // A number input does not tell where its cursor is; the place of the typed middle shows it
  const cursor = await field.evaluate((input: HTMLInputElement) => input.selectionStart);
  if (cursor !== null) {
    expect(cursor).toBe(head.length + middle.length);
  }
  await expectSameFocusedElement(element);
  return element;
}

/** Presses Undo or Redo until the check passes. */
export async function stepUntil(window: Page, button: 'undo' | 'redo', check: () => Promise<void>): Promise<void> {
  const control = window.getByTestId(button);
  for (let step = 0; step < MAX_HISTORY_STEPS && await control.isEnabled(); step++) {
    await control.click();
    // The tooltip of the button lies over its neighbour
    await window.mouse.move(5, 5);
    try {
      await check();
      return;
    } catch {
      // The action took more than one step
    }
  }
  await check();
}

export const executeButton = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });

/** Clicks Execute and returns the FetchXML it sends, without whitespace. */
export async function executedQuery(window: Page): Promise<string> {
  const sent = window.waitForRequest(request => QUERY_REQUEST.test(request.url()), { timeout: METADATA_WAIT });
  await executeButton(window).click({ delay: PRESS });
  return withoutWhitespace(new URL((await sent).url()).searchParams.get('fetchXml') ?? '');
}

export const parseByMouse = (window: Page): Promise<void> => window.getByRole('button', { name: 'Parse' }).click({ delay: PRESS });

const selectedRowIndex = (window: Page): Promise<number> =>
  window.locator('.tree-row').evaluateAll(rows => rows.findIndex(row => row.classList.contains('selected')));

/**
 * Takes the row that was collapsed and a row that was under it, while the node under edit is selected. Returns a check
 * that the node stayed collapsed, the same row is selected and `markedLine` is in the first marked line of the editor.
 */
export async function watchView(window: Page, collapsed: Locator, hidden: Locator): Promise<(markedLine: string, options?: { timeout?: number }) => Promise<void>> {
  await expect(collapsed).toHaveAttribute('aria-expanded', 'false');
  await expect(hidden).toHaveCount(0);
  const selected = await selectedRowIndex(window);
  expect(selected).toBeGreaterThanOrEqual(0);

  return async (markedLine, options = {}) => {
    await expect(window.locator('.cm-line.pe-node-tag-line').first()).toContainText(markedLine, options);
    await expect(collapsed).toHaveAttribute('aria-expanded', 'false');
    await expect(hidden).toHaveCount(0);
    await expect.poll(() => selectedRowIndex(window), options).toBe(selected);
  };
}

/** No field of the open form is red. */
export async function expectNoRedField(window: Page): Promise<void> {
  const form = window.locator('app-control-panel');
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(form.locator('.fl-invalid')).toHaveCount(0);
  await expect(form.locator('[id^="error-"]')).toHaveCount(0);
}
