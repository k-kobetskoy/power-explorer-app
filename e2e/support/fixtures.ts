import { _electron as electron, test as base, expect, ElectronApplication, Page } from '@playwright/test';
import { isDataverseHost } from '../../shared/dataverse-hosts';
import { E2E_ENV_FLAG, E2E_PROFILE_ENV, forbiddenOrigins } from '../../shared/e2e-guard';
import { PROFILE_DIR, REPO_ROOT, Sandbox, loadSandbox } from './e2e-home';
import { createProfileCopy, forgetSavedTabs, removeProfileCopy, signInFingerprint } from './profile-copy';

interface BlockedRequest {
  method: string;
  origin: string;
  pathname: string;
  source: 'session' | 'fetch';
}

/** The requests of the app to Dataverse hosts outside the allow-list. A test that provokes one must say so. */
export interface NetworkWatch {
  /** Requests the main process cancelled, as it reports them */
  blockedByApp(): Promise<BlockedRequest[]>;
  /** The origins that the test expects to be blocked. They do not fail the test. */
  expectBlocked(origin: string): void;
  /** The Dataverse origins the window requested since the start of the test or since the last forgetRequests() */
  requestedOrigins(): string[];
  /** Starts the list of requestedOrigins() anew, for example after switching the environment */
  forgetRequests(): void;
  /** Closes the app as a restart does. Its blocked requests are read first and still checked when the test ends. */
  closeApp(): Promise<void>;
}

/** Lists and tooltips open where there is room, so every run uses one window size. See e2e/README.md. */
const WINDOW_SIZE = [1536, 816];

async function setWindowSize(app: ElectronApplication): Promise<void> {
  await app.firstWindow();
  const actual = await app.evaluate(({ BrowserWindow }, [width, height]) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setSize(width, height);
    return window.getSize();
  }, WINDOW_SIZE);

  if (actual.join('x') !== WINDOW_SIZE.join('x')) {
    console.warn(`[e2e] The window is ${actual.join('x')}, not ${WINDOW_SIZE.join('x')}. Lists and tooltips may cover other elements.`);
  }
}

/**
 * Starts the built app with the test profile, or with the throwaway copy of it that is named.
 * Both the fixture and a test that restarts the app use it. `args` come after the app's own, as a link does.
 */
export async function launchApp(profileCopy?: string, args: string[] = []): Promise<ElectronApplication> {
  const env = { ...process.env, [E2E_ENV_FLAG]: '1' } as Record<string, string>;
  // Either of these would make the app load a dev server or run as plain Node
  delete env.ELECTRON_START_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  // A value from the shell must not move a test off the test profile
  delete env[E2E_PROFILE_ENV];
  if (profileCopy) {
    env[E2E_PROFILE_ENV] = profileCopy;
  }

  const app = await electron.launch({ args: ['.', ...args], cwd: REPO_ROOT, env });
  await setWindowSize(app);
  return app;
}

/** The requests that the main process of the app cancelled, as it reports them. */
export function blockedRequests(app: ElectronApplication): Promise<BlockedRequest[]> {
  return app.evaluate(() => (globalThis as { __powerExplorerE2e?: { blocked: BlockedRequest[] } }).__powerExplorerE2e?.blocked ?? []);
}

/** The number of links the app wanted to open in the browser of the user. Only a profile copy refuses them. */
export function refusedExternalLinks(app: ElectronApplication): Promise<number> {
  return app.evaluate(() => (globalThis as { __powerExplorerE2e?: { refusedExternalLinks: number } }).__powerExplorerE2e?.refusedExternalLinks ?? 0);
}

interface Options {
  /**
   * Runs the test on a throwaway copy of the test profile, which is removed afterwards, and lets it use
   * the second environment. A test that signs out or switches the environment must set it:
   * `test.use({ disposableProfile: true })`.
   */
  disposableProfile: boolean;
}

interface Fixtures {
  sandbox: Sandbox;
  /** The folder the app runs on: the throwaway copy, or the test profile itself */
  profileDir: string;
  app: ElectronApplication;
  window: Page;
  network: NetworkWatch;
}

export const test = base.extend<Fixtures & Options>({
  disposableProfile: [false, { option: true }],

  sandbox: async ({}, use) => {
    await use(loadSandbox());
  },

  profileDir: async ({ disposableProfile }, use) => {
    if (!disposableProfile) {
      await forgetSavedTabs(PROFILE_DIR);
      await use(PROFILE_DIR);
      return;
    }

    const signInBefore = signInFingerprint();
    const copy = await createProfileCopy();
    try {
      await forgetSavedTabs(copy);
      await use(copy);
    } finally {
      await removeProfileCopy(copy);
    }
    expect(signInFingerprint(), 'The sign-in or the active environment of the main test profile changed').toBe(signInBefore);
  },

  app: async ({ profileDir, disposableProfile }, use) => {
    const app = await launchApp(disposableProfile ? profileDir : undefined);
    try {
      await use(app);
    } finally {
      await app.close();
    }
  },

  window: async ({ app }, use, testInfo) => {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await use(window);

    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('window', { body: await window.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' });
    }
  },

  // Layer 2: every request of the window and every block of the main process is checked after the test
  network: [async ({ app, window, sandbox, disposableProfile }, use) => {
    // Only a test on a profile copy may use the second environment; for the others a request to it is a violation
    const policy = disposableProfile ? sandbox.policy : sandbox.firstEnvironmentPolicy;
    const rendererRequests: string[] = [];
    let requestsSince = 0;
    window.on('request', request => rendererRequests.push(request.url()));
    window.on('requestfailed', request => rendererRequests.push(request.url()));

    let blockedBeforeClose: BlockedRequest[] | null = null;
    const blockedByApp = async (): Promise<BlockedRequest[]> => blockedBeforeClose ?? blockedRequests(app);
    const expected = new Set<string>();

    await use({
      blockedByApp,
      expectBlocked: origin => { expected.add(origin); },
      requestedOrigins: () => [...new Set(rendererRequests.slice(requestsSince).flatMap(dataverseOriginOf))],
      forgetRequests: () => { requestsSince = rendererRequests.length; },
      closeApp: async () => {
        blockedBeforeClose = await blockedRequests(app);
        await app.close();
      }
    });

    const violations = new Set([
      ...forbiddenOrigins(rendererRequests, policy),
      ...(await blockedByApp()).map(blocked => blocked.origin)
    ]);
    expect([...violations].filter(origin => !expected.has(origin)),
      'The app sent requests to Dataverse hosts outside the allow-list').toEqual([]);
  }, { auto: true }],
});

function dataverseOriginOf(address: string): string[] {
  try {
    const url = new URL(address);
    return isDataverseHost(url.hostname.toLowerCase()) ? [url.origin] : [];
  } catch {
    return [];
  }
}

export { expect };
