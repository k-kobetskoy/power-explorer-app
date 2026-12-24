import * as fs from 'fs';
import * as path from 'path';
import { FIRST_SESSION_ID, SessionRecord } from '../../shared/sessions';
import { runSystemUserQuery } from '../support/builder';
import { blockedRequests, expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';
import { environmentName, expectEnvironment, openSessionMenu } from '../support/tabs';

test.describe('PER-286 settings of an earlier version', () => {
  test.use({ disposableProfile: true });

  test('a profile with one active account and environment starts connected to them', async ({ window, network, profileDir }) => {
    const settingsFile = path.join(profileDir, 'power-explorer-settings.json');
    const readSettings = () => JSON.parse(fs.readFileSync(settingsFile, 'utf-8'));
    const firstSession = (): SessionRecord =>
      readSettings().sessions.find((record: SessionRecord) => record.id === FIRST_SESSION_ID);

    await expectEnvironment(window);
    const name = await environmentName(window).innerText();
    await network.closeApp();

    // Rewrites the copy the way an earlier version saved it
    const before = firstSession();
    const { sessions, ...others } = readSettings();
    fs.writeFileSync(settingsFile, JSON.stringify(
      { ...others, activeAccountId: before.accountId, activeEnvironment: before.environment }));

    const restarted = await launchApp(profileDir);
    try {
      const restartedWindow = await restarted.firstWindow();
      await restartedWindow.waitForLoadState('domcontentloaded');
      await expect(environmentName(restartedWindow)).toHaveText(name, { timeout: 30_000 });
      await runSystemUserQuery(restarted, restartedWindow);

      await openSessionMenu(restartedWindow);
      await expect(restartedWindow.getByRole('menu')).toContainText('@');

      expect(await refusedExternalLinks(restarted), 'The app asked for an interactive sign-in').toBe(0);
      expect(await blockedRequests(restarted)).toEqual([]);
    } finally {
      await restarted.close();
    }

    expect(firstSession()).toEqual(before);
    // Kept for a version that does not know about sessions
    expect(readSettings().activeAccountId).toBe(before.accountId);
  });
});
