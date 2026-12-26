import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, openSettings } from '../support/builder';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

const background = (locator: Locator): Promise<string> => locator.evaluate(element => getComputedStyle(element).backgroundColor);

/** The `--muted` outside the left side, as the browser computes it */
const sharedMuted = (window: Page): Promise<string> => window.evaluate(() => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.backgroundColor = 'var(--muted)';
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
});

async function setTheme(window: Page, theme: 'Light' | 'Dark'): Promise<void> {
  const dialog = await openSettings(window, 'Appearance');
  await dialog.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
  await window.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test.describe('PER-315 the left side and the tab strip are one frame around the content', () => {
  for (const theme of ['Dark', 'Light'] as const) {
    test(`${theme}: the left side has the colour of the tab strip, and its switches stand out on it`, async ({ app, window }) => {
      await setTheme(window, theme);
      await loadQuery(app, window,
        '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter><condition attribute="fullname" operator="eq" value="x"/></filter></entity></fetch>');
      await nodeRow(window, 'condition').click();
      const track = window.locator('app-compare-mode-toggle hlm-toggle-group');
      await expect(track).toBeVisible({ timeout: METADATA_WAIT });

      const leftSide = await background(window.locator('as-split-area.left-panel'));
      expect(leftSide).toBe(await background(window.locator('app-tab-strip')));
      expect(leftSide).not.toBe(await background(window.locator('as-split-area.right-panel')));

      const trackColor = await background(track);
      expect(trackColor).not.toBe(leftSide);
      expect(trackColor).not.toBe(await sharedMuted(window));
    });
  }
});
