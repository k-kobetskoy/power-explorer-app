import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { FIRST_SESSION_ID } from '../../shared/sessions';
import {
  CONNECT_WAIT, connectByUrl, connectFromRecent, connectTo, environmentLabel, openEnvironmentDialog, recentEntry
} from '../support/environments';
import { expect, launchApp, refusedExternalLinks, test } from '../support/fixtures';
import { environmentName, expectEnvironment, openSessionMenu } from '../support/tabs';

interface ConnectResult {
  success: boolean;
  reason?: string;
}

/** The model the app keeps for an environment, built from an address of the config. */
function environmentModel(origins: string[], friendlyName: string) {
  const api = origins.find(origin => new URL(origin).hostname.split('.')[1] === 'api');
  const web = origins.find(origin => origin !== api);
  return { url: web, apiUrl: api, friendlyName, urlName: environmentLabel(web) };
}

/** Starts the connects through the bridge of the window, one right after the other, without waiting for an answer. */
function connectInARow(window: Page, models: object[]): Promise<ConnectResult[]> {
  return window.evaluate(({ sessionId, models }) => {
    type Bridge = { environment: { setActive(sessionId: string, model: object): Promise<ConnectResult> } };
    const bridge = (window as unknown as { electron: Bridge }).electron;
    return Promise.all(models.map(model => bridge.environment.setActive(sessionId, model)));
  }, { sessionId: FIRST_SESSION_ID, models });
}

const savedEnvironmentUrl = (profileDir: string): string =>
  JSON.parse(fs.readFileSync(path.join(profileDir, 'power-explorer-settings.json'), 'utf-8'))
    .sessions.find((record: { id: string }) => record.id === FIRST_SESSION_ID).environment.url;

test.describe('PER-16, PER-17, PER-26 connecting to an environment', () => {
  test.use({ disposableProfile: true });

  test('connects from the list, from Recent and by URL; the active one is not connected again; the choice survives a restart', async ({ app, window, network, sandbox, profileDir }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    await expectEnvironment(window);
    const firstName = await environmentName(window).innerText();

    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');
    await expect(environmentName(window)).not.toHaveText(firstName);

    await connectFromRecent(window, sandbox.environmentUrl, 'first environment');
    await expect(environmentName(window)).toHaveText(firstName);

    await connectByUrl(window, sandbox.secondEnvironmentUrl, 'Second by URL', 'second environment');
    await expect(environmentName(window)).toHaveText('Second by URL');

    // The active environment is marked, and picking it again only closes the dialog: nothing is connected
    const dialog = await openEnvironmentDialog(window);
    const active = recentEntry(dialog, sandbox.secondEnvironmentUrl);
    await expect(active.getByText('Active')).toBeVisible();
    await active.getByRole('button', { name: environmentLabel(sandbox.secondEnvironmentUrl) }).click();
    await expect(dialog).toHaveCount(0);
    await expect(environmentName(window)).toHaveText('Second by URL');

    expect(await refusedExternalLinks(app), 'The app asked for an interactive sign-in').toBe(0);
    await network.closeApp();

    const restarted = await launchApp(profileDir);
    try {
      const restartedWindow = await restarted.firstWindow();
      await restartedWindow.waitForLoadState('domcontentloaded');
      await expect(environmentName(restartedWindow)).toHaveText('Second by URL', { timeout: 30_000 });
      await expect((await openSessionMenu(restartedWindow)).getByRole('menuitem', { name: 'Sign out of this tab' })).toBeVisible();
    } finally {
      await restarted.close();
    }

    expect(environmentLabel(savedEnvironmentUrl(profileDir))).toBe(environmentLabel(sandbox.secondEnvironmentUrl));
  });
});

test.describe('PER-114 two connects in a row', () => {
  test.use({ disposableProfile: true });

  test('the last connect stays and the one before it is replaced', async ({ window, sandbox, profileDir }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    await expectEnvironment(window);
    const firstName = await environmentName(window).innerText();
    const first = environmentModel(sandbox.environmentOrigins, firstName);
    const second = environmentModel(sandbox.secondEnvironmentOrigins, 'Second in a row');

    // The environment that was asked for first never becomes active, the one asked for last does
    const [replaced, kept] = await connectInARow(window, [second, first]);
    expect(replaced.reason, 'the first connect was not replaced').toBe('superseded');
    expect(kept.success).toBe(true);
    await expect(environmentName(window)).toHaveText(firstName);
    expect(environmentLabel(savedEnvironmentUrl(profileDir))).toBe(environmentLabel(sandbox.environmentUrl));

    const [replacedAgain, keptAgain] = await connectInARow(window, [first, second]);
    expect(replacedAgain.reason).toBe('superseded');
    expect(keptAgain.success).toBe(true);
    await expect(environmentName(window)).toHaveText('Second in a row');
    expect(environmentLabel(savedEnvironmentUrl(profileDir))).toBe(environmentLabel(sandbox.secondEnvironmentUrl));
  });
});

test.describe('PER-294 the bins of the recent environments while a connect runs', () => {
  test.use({ disposableProfile: true });

  test('no bin is shown at rest, and hover and keyboard focus show it as before', async ({ app, window, sandbox }) => {
    test.skip(!sandbox.secondEnvironmentUrl, 'The e2e config has no "secondEnvironmentUrl".');
    await expectEnvironment(window);
    await connectTo(window, sandbox.secondEnvironmentUrl, 'second environment');

    const dialog = await openEnvironmentDialog(window);
    // The first environment is now a recent one that is not active, so it has a bin
    const other = recentEntry(dialog, sandbox.environmentUrl);
    const bin = other.getByRole('button', { name: /^Remove / });
    const moveAway = () => window.mouse.move(5, 5);
    await moveAway();
    await expect(bin).toHaveCSS('opacity', '0');
    await other.hover();
    await expect(bin).toHaveCSS('opacity', '1');
    await moveAway();
    await bin.focus();
    await expect(bin).toHaveCSS('opacity', '1');

    // The requests of the main process wait until they are let go, so "Connecting…" stays
    await app.evaluate(({ net }) => {
      const send = net.fetch.bind(net);
      let release: () => void;
      const held = new Promise<void>(resolve => release = resolve);
      (globalThis as unknown as { releaseFetch: () => void }).releaseFetch = () => release();
      net.fetch = async (...request) => {
        await held;
        return send(...request);
      };
    });
    await other.getByRole('button', { name: environmentLabel(sandbox.environmentUrl) }).click();
    await expect(dialog.getByText('Connecting…')).toBeVisible();
    await moveAway();
    await expect(bin).toBeDisabled();
    await expect(bin).toHaveCSS('opacity', '0');

    await app.evaluate(() => (globalThis as unknown as { releaseFetch: () => void }).releaseFetch());
    await expect(dialog).toHaveCount(0, { timeout: CONNECT_WAIT });
  });
});
