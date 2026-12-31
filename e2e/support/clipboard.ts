import { ElectronApplication } from '@playwright/test';
import { expect } from './fixtures';

export const clipboardText = (app: ElectronApplication): Promise<string> => app.evaluate(({ clipboard }) => clipboard.readText());

export const setClipboardText = (app: ElectronApplication, text: string): Promise<void> =>
  app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text);

/**
 * The clipboard belongs to the person at the machine: what was in it comes back after `run`. While `run` goes on
 * it starts empty, so a failed check cannot show what the person had copied.
 */
export async function keepingClipboard(app: ElectronApplication, run: () => Promise<void>): Promise<void> {
  await app.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read();
    const data = await Promise.all(items.map(async item =>
      Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)] as const)))));
    Object.assign(globalThis, { clipboardBefore: { data, text: await clipboard.readText() } });
    clipboard.clear();
  });
  try {
    await run();
  } finally {
    const restored = await app.evaluate(async ({ clipboard, ClipboardItem }) => {
      const before = (globalThis as unknown as { clipboardBefore: { data: Record<string, Blob>[]; text: string } }).clipboardBefore;
      try {
        if (before.data.length) {
          await clipboard.write(before.data.map(data => new ClipboardItem(data)));
        } else {
          clipboard.clear();
        }
      } catch {
        // a format that cannot be written back: the text at least must return
        await clipboard.writeText(before.text);
      }
      return await clipboard.readText() === before.text;
    });
    // a boolean: the report must not show what the clipboard held
    expect(restored, 'The clipboard did not get its text back').toBe(true);
  }
}
