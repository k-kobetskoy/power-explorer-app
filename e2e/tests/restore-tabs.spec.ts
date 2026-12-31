import { ElectronApplication, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { loadQuery, runSystemUserQuery, treeRow } from '../support/builder';
import { editorText, setEditorText } from '../support/editor';
import { CONNECT_WAIT, newTabOn } from '../support/environments';
import { blockedRequests, expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';
import { activeTab, expectEnvironment, tabs } from '../support/tabs';

const USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
const UNITS = '<fetch top="3"><entity name="businessunit"><attribute name="name"/></entity></fetch>';
const UNPARSED = `${USERS}\n<!-- not parsed`;

const signInBar = (window: Page) => window.locator('app-sign-in-bar');

test.describe('PER-288 tabs after a restart', () => {
  test.use({ disposableProfile: true });

  /** Starts the app on the profile again, checks it, and closes it as the user does */
  async function restarted(profileDir: string, check: (window: Page, app: ElectronApplication) => Promise<void>): Promise<void> {
    const app = await launchApp(profileDir);
    try {
      const window = await app.firstWindow();
      await window.waitForLoadState('domcontentloaded');
      await check(window, app);
      expect(await blockedRequests(app)).toEqual([]);
    } finally {
      await app.close();
    }
  }

  test('two tabs come back with their queries and the one that was active', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await loadQuery(app, window, UNITS);
    await tabs(window).first().click();
    await network.closeApp();

    await restarted(profileDir, async (next, nextApp) => {
      await expect(tabs(next)).toHaveCount(2);
      await expect(tabs(next).first()).toHaveAttribute('aria-selected', 'true');
      await expectEnvironment(next);
      await expect(treeRow(next, 'systemuser').first()).toBeVisible();

      // Nothing of the earlier run is left to undo
      await treeRow(next, 'systemuser').first().click();
      await next.keyboard.press('ControlOrMeta+Z');
      await expect(treeRow(next, 'systemuser').first()).toBeVisible();

      await tabs(next).nth(1).click();
      await expect(treeRow(next, 'businessunit').first()).toBeVisible();
      await expectEnvironment(next);
      await expect(signInBar(next)).toHaveCount(0);

      await runSystemUserQuery(nextApp, next);
      expect(await refusedExternalLinks(nextApp), 'The app asked for an interactive sign-in').toBe(0);
    });
  });

  test('text that was not parsed comes back, also from a tab that was not opened again', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    await setEditorText(app, window, UNPARSED);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await network.closeApp();

    // The first tab stays hidden in this run
    await restarted(profileDir, async next => {
      await expect(tabs(next)).toHaveCount(2);
      await expect(tabs(next).nth(1)).toHaveAttribute('aria-selected', 'true');
      await expectEnvironment(next);
    });

    await restarted(profileDir, async next => {
      await expect(tabs(next)).toHaveCount(2);
      await tabs(next).first().click();
      await expect(next.locator('.cm-content')).toContainText('<!-- not parsed');
      expect(await editorText(next)).toContain('systemuser');
    });
  });

  test('a closed tab does not come back', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await loadQuery(app, window, UNITS);
    await window.keyboard.press('ControlOrMeta+W');
    await expect(tabs(window)).toHaveCount(1);
    await network.closeApp();

    await restarted(profileDir, async next => {
      await expectEnvironment(next);
      await expect(tabs(next)).toHaveCount(1);
      await expect(treeRow(next, 'systemuser').first()).toBeVisible();
      await expect(treeRow(next, 'businessunit')).toHaveCount(0);
    });
  });

  test('a tab closed before the restart cannot be reopened after it (PER-293)', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await loadQuery(app, window, UNITS);
    await window.keyboard.press('ControlOrMeta+W');
    await expect(tabs(window)).toHaveCount(1);
    await network.closeApp();

    await restarted(profileDir, async next => {
      await expectEnvironment(next);
      await next.getByRole('button', { name: 'Application menu' }).click();
      await expect(next.getByRole('menuitem', { name: /^Reopen closed tab/ })).toHaveAttribute('aria-disabled', 'true');
      await next.keyboard.press('Escape');

      // The key does nothing either: one new tab is all that comes after it
      await next.keyboard.press('ControlOrMeta+Shift+T');
      await next.keyboard.press('ControlOrMeta+T');
      await expect(tabs(next)).toHaveCount(2);
    });
  });

  test('a tab reopened right before the app is closed is the one shown after the restart (PER-365)', async ({ app, window, network, sandbox, profileDir }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    await newTabOn(window, sandbox.environmentUrl, 'first environment');
    await loadQuery(app, window, UNITS);
    await window.keyboard.press('ControlOrMeta+W');
    await expect(tabs(window)).toHaveCount(1);
    await window.keyboard.press('ControlOrMeta+Shift+T');
    await expect(tabs(window)).toHaveCount(2);
    await network.closeApp();

    await restarted(profileDir, async next => {
      await expect(tabs(next)).toHaveCount(2);
      await expect(tabs(next).nth(1)).toHaveAttribute('aria-selected', 'true');
      await expect(treeRow(next, 'businessunit').first()).toBeVisible();
    });
  });

  test('closing the app right after a change keeps it, also a number still being typed', async ({ app, window, network, profileDir }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    // The first row is the fetch node
    await window.locator('.tree-row').first().click();
    await window.locator('#root-top').fill('7');
    await network.closeApp();

    await restarted(profileDir, async next => {
      await expectEnvironment(next);
      await expect(next.locator('.cm-content')).toContainText('top="7"');
      await expect(treeRow(next, 'systemuser').first()).toBeVisible();
    });
  });

  test('an expired sign-in: the query is there, a bar offers to sign in and nothing opens by itself', async ({ app, window, network, profileDir }) => {
    await expectEnvironment(window);
    await loadQuery(app, window, USERS);
    await network.closeApp();
    // Without its token cache the app has the account of the tab, but no token for it
    fs.rmSync(path.join(profileDir, 'msal-cache.bin'));

    await restarted(profileDir, async (next, nextApp) => {
      await expect(signInBar(next)).toContainText('Sign in to continue with', { timeout: CONNECT_WAIT });
      await expect(signInBar(next)).toContainText('@');
      await expect(treeRow(next, 'systemuser').first()).toBeVisible();
      await expectEnvironment(next);
      await expect(activeTab(next).locator('.tab-dot')).toHaveCount(0);
      await expect(next.getByRole('dialog')).toHaveCount(0);

      await next.getByRole('button', { name: 'Execute' }).click();
      const dialog = next.getByRole('dialog');
      await expect(dialog).toContainText('Sign in required');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(signInBar(next)).toBeVisible();

      expect(await refusedExternalLinks(nextApp), 'The app opened a sign-in by itself').toBe(0);
    });
  });
});
