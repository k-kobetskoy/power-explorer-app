import { Locator, Page } from '@playwright/test';
import { loadQuery, openSettings, treeRow } from '../support/builder';
import { editorText } from '../support/editor';
import { blockedRequests, expect, launchApp, test } from '../support/fixtures';
import { expectEnvironment } from '../support/tabs';

const WAIT = 60_000;

const QUERY =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="domainname"/>' +
  '<!--off: <link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu">' +
  '<attribute name="name"/></link-entity> -->' +
  '<filter><condition attribute="fullname" operator="eq"/></filter></entity></fetch>';

const rows = (window: Page): Locator => window.locator('.tree-row');

async function setNames(window: Page, names: 'Logical' | 'Display' | 'Display + Logical'): Promise<void> {
  const dialog = await openSettings(window, 'Query builder');
  await dialog.getByRole('group', { name: 'Names in the tree' }).getByRole('button', { name: names, exact: true }).click();
  await window.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

const DATED_QUERY =
  '<fetch top="3"><entity name="systemuser"><filter>' +
  '<condition attribute="createdon" operator="on-or-after" value="2026-01-01"/></filter></entity></fetch>';

test.describe('PER-355 display names in the tree', () => {
  // The setting stays in the copy of the profile
  test.use({ disposableProfile: true });

  test('a narrow tree keeps the name and the date of a condition that has its row buttons', async ({ app, window }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, DATED_QUERY);
    await setNames(window, 'Display + Logical');
    const row = treeRow(window, /on-or-after/);
    const name = row.locator('.label-name');
    await expect(name).toHaveText('Created On', { timeout: WAIT });
    expect((await window.locator('.left-panel').boundingBox())!.width).toBeCloseTo(392, 0);

    await row.hover();

    expect((await name.boundingBox())!.width).toBeGreaterThanOrEqual(55);
    const value = (await row.getByText('2026-01-01').boundingBox())!;
    const label = (await row.locator('p').boundingBox())!;
    expect(value.x + value.width).toBeLessThanOrEqual(label.x + label.width + 0.5);
  });

  test('the tree shows logical names, display names or both, and keeps the choice over a restart',
    async ({ app, window, network, profileDir }) => {
      await expectEnvironment(window);
      await loadQuery(app, window, QUERY);
      await expect(rows(window)).toHaveText(
        ['Top:3', 'systemuser', 'fullname', 'domainname', 'businessunit (bu)', 'name', 'and', 'fullname eq'], { timeout: WAIT });
      const before = await editorText(window);

      const dialog = await openSettings(window, 'Query builder');
      const preview = dialog.getByRole('img', { name: /^Preview:/ });
      await expect(preview).toHaveAccessibleName(/^Preview: account, name, statecode, new_status, contact outer \(c\)/);
      await dialog.getByRole('group', { name: 'Names in the tree' }).getByRole('button', { name: 'Display', exact: true }).click();
      await expect(preview).toHaveAccessibleName(/^Preview: Account, Account Name, Status \[statecode\]/);
      await window.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      // The names of the turned-off branch are asked for too: the checks do not load them
      await expect(rows(window)).toHaveText(
        ['Top:3', 'User', 'Full Name', 'User Name', 'Business Unit (bu)', 'Name', 'and', 'Full Name eq'], { timeout: WAIT });
      await expect(treeRow(window, 'Full Name').first().locator('p')).toHaveAttribute('title', 'Full Name\nfullname');
      expect(await editorText(window)).toBe(before);

      await treeRow(window, /^Name$/).click();
      await expect(window.getByTestId('off-banner')).toContainText('Off with its parent: Business Unit (bu).');

      await window.getByRole('button', { name: 'Execute' }).hover();
      await expect(window.getByTestId('execute-hint')).toContainText('Full Name eq');

      await setNames(window, 'Display + Logical');
      await expect(rows(window)).toHaveText(
        ['Top:3', /^User\s*systemuser$/, /^Full Name\s*fullname$/, /^User Name\s*domainname$/,
          /^Business Unit\s*businessunit \(bu\)$/, 'Name', 'and', /^Full Name\s*fullname eq$/]);
      await network.closeApp();

      const restarted = await launchApp(profileDir);
      try {
        const next = await restarted.firstWindow();
        await next.waitForLoadState('domcontentloaded');
        await expect(treeRow(next, 'User Name')).toHaveText(/^User Name\s*domainname$/, { timeout: WAIT });

        await setNames(next, 'Logical');
        await expect(treeRow(next, 'domainname')).toHaveText('domainname');
        await expect(treeRow(next, 'User Name')).toHaveCount(0);
        expect(await blockedRequests(restarted)).toEqual([]);
      } finally {
        await restarted.close();
      }
    });
});
