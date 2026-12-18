import { _electron as electron, test as base, expect, ElectronApplication, Page } from '@playwright/test';
import { E2E_ENV_FLAG, forbiddenOrigins } from '../../shared/e2e-guard';
import { REPO_ROOT, Sandbox, loadSandbox } from './e2e-home';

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
}

interface Fixtures {
  sandbox: Sandbox;
  app: ElectronApplication;
  window: Page;
  network: NetworkWatch;
}

export const test = base.extend<Fixtures>({
  sandbox: async ({}, use) => {
    await use(loadSandbox());
  },

  app: async ({}, use) => {
    const env = { ...process.env, [E2E_ENV_FLAG]: '1' } as Record<string, string>;
    // Either of these would make the app load a dev server or run as plain Node
    delete env.ELECTRON_START_URL;
    delete env.ELECTRON_RUN_AS_NODE;

    const app = await electron.launch({ args: ['.'], cwd: REPO_ROOT, env });
    await use(app);
    await app.close();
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
  network: [async ({ app, window, sandbox }, use) => {
    const rendererRequests: string[] = [];
    window.on('request', request => rendererRequests.push(request.url()));
    window.on('requestfailed', request => rendererRequests.push(request.url()));

    const blockedByApp = (): Promise<BlockedRequest[]> =>
      app.evaluate(() => (globalThis as { __powerExplorerE2e?: { blocked: BlockedRequest[] } }).__powerExplorerE2e?.blocked ?? []);
    const expected = new Set<string>();

    await use({ blockedByApp, expectBlocked: origin => { expected.add(origin); } });

    const violations = new Set([
      ...forbiddenOrigins(rendererRequests, sandbox.policy),
      ...(await blockedByApp()).map(blocked => blocked.origin)
    ]);
    expect([...violations].filter(origin => !expected.has(origin)),
      'The app sent requests to Dataverse hosts outside the allow-list').toEqual([]);
  }, { auto: true }],
});

export { expect };
