import { ElectronApplication, Page } from '@playwright/test';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { deflateRawSync, inflateRawSync } from 'zlib';
import { SHARE_SITE } from '../../shared/share-link';
import fixture from '../../src/app/components/query-builder/share-link/share-record.fixture.json';
import { loadQuery } from '../support/builder';
import { clipboardText, keepingClipboard } from '../support/clipboard';
import { availableEnvironments, CONNECT_WAIT, environmentLabel } from '../support/environments';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, launchApp, test } from '../support/fixtures';
import { executeButton } from '../support/form-state';
import { logRequests, QUERY_REQUEST } from '../support/requests';
import { environmentName, expectEnvironment, signOut, tabs } from '../support/tabs';

// The live site is never reached: the window answers for /api/share itself, and the guard of the app refuses the real
// address. Every test works on a copy of the profile, as one of them signs out.

const USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

const shareButton = (window: Page) => window.locator('[data-testid="share-link"]:visible');
const dialog = (window: Page) => window.getByRole('dialog', { name: /^(Share link|Link copied|Link created)$/ });
const strip = (window: Page) => window.locator('[data-testid="shared-query-strip"]:visible');
const editor = async (window: Page) => withoutWhitespace(await editorText(window));

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  credentials: string;
  body: string;
}

type Answer = { status: number, body?: object } | 'silent';

/**
 * Answers for the site in place of the `fetch` of the window: a request would be refused before Playwright could
 * answer it. `created` are the answers to the requests that create a link, the last one repeats.
 */
async function site(page: Page, created: Answer[], records: Record<string, string> = {}): Promise<void> {
  await page.evaluate(({ address, created, records, expiresAt }) => {
    const real = window.fetch.bind(window);
    const sent: object[] = (window as any).sentToSite = [];
    const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });

    window.fetch = async (input, init) => {
      const url = String(input);
      if (!url.startsWith(`${address}/api/share`)) return real(input, init);

      if (init?.method === 'POST') {
        sent.push({ url, method: init.method, headers: init.headers, credentials: init.credentials, body: init.body });
        const answer = created[Math.min(sent.length, created.length) - 1];
        if (answer === 'silent') throw new TypeError('Failed to fetch');
        return json(answer.status, answer.body ?? {});
      }
      const id = url.split('/').pop()!;
      return id in records ? json(200, { data: records[id], expiresAt }) : json(404, {});
    };
  }, { address: SHARE_SITE, created, records, expiresAt: tomorrow() });
}

const sentToSite = (window: Page) => window.evaluate(() => (window as any).sentToSite as Sent[]);

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

/** A record as the app and the site write it */
function seal(xml: string, environment?: string): { data: string, key: string } {
  const key = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-128-gcm', key, iv);
  const packed = deflateRawSync(Buffer.from(JSON.stringify({ v: 1, xml, environment })));
  const data = Buffer.concat([iv, cipher.update(packed), cipher.final(), cipher.getAuthTag()]);
  return { data: data.toString('base64url'), key: key.toString('base64url') };
}

function unseal(data: string, key: string): { v: number, xml: string, environment?: string } {
  const sealed = Buffer.from(data, 'base64url');
  const decipher = createDecipheriv('aes-128-gcm', Buffer.from(key, 'base64url'), sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(-16));
  return JSON.parse(inflateRawSync(Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()])).toString());
}

/** Runs the query of the shown tab and waits for the answer of Dataverse */
async function execute(window: Page): Promise<void> {
  const answered = window.waitForResponse(response => QUERY_REQUEST.test(response.url()), { timeout: 60_000 });
  await executeButton(window).click();
  expect((await answered).ok()).toBe(true);
}

/** The link as the system gives it to the running app */
async function openLink(app: ElectronApplication, link: string): Promise<void> {
  await app.evaluate(({ app }, address) => void app.emit('second-instance', {}, ['power-explorer', address], ''), link);
}

test.describe('PER-359 share a query by a short link', () => {
  test.use({ disposableProfile: true });

  test('a link is made for the query of the editor, and the key is not sent', async ({ app, window, network }) => {
    await expectEnvironment(window);
    await site(window, [{ status: 201, body: { id: 'Ab12Cd34', expiresAt: tomorrow() } }]);
    await expect(shareButton(window)).toHaveAttribute('aria-disabled', 'true');
    await loadQuery(app, window, USERS);
    await expect(shareButton(window)).not.toHaveAttribute('aria-disabled', 'true');

    await shareButton(window).click();
    await expect(dialog(window)).toContainText('The link works for one day. You cannot revoke it earlier.');
    await expect(dialog(window).getByRole('checkbox', { name: 'Include the environment address' })).not.toBeChecked();
    const create = dialog(window).getByRole('button', { name: 'Create and copy link' });
    await expect(create).toBeFocused();
    let link = '';
    await keepingClipboard(app, async () => {
      await create.click();

      await expect(dialog(window)).toHaveAccessibleName('Link copied');
      await expect(dialog(window)).toContainText('Works until tomorrow,');
      link = await dialog(window).getByRole('textbox', { name: 'Link' }).inputValue();
      expect(link).toMatch(/^https:\/\/www\.powerexplorer\.net\/q\/Ab12Cd34#[A-Za-z0-9_-]{22}$/);
      expect(await clipboardText(app)).toBe(link);
    });
    await expect(dialog(window).getByRole('button', { name: 'Done' })).toBeFocused();

    const sent = await sentToSite(window);
    expect(sent).toHaveLength(1);
    const key = link.split('#')[1];
    const body = JSON.parse(sent[0].body);
    expect(JSON.stringify(sent)).not.toContain(key);
    expect(sent[0]).toMatchObject({
      url: `${SHARE_SITE}/api/share`, headers: { 'Content-Type': 'application/json' }, credentials: 'omit'
    });
    expect(Object.keys(body).sort()).toEqual(['account', 'data']);
    expect(body.account).toMatch(/^[0-9a-f]{64}$/);
    const record = unseal(body.data, key);
    expect(record.environment).toBeUndefined();

    await dialog(window).getByRole('button', { name: 'Done' }).click();
    await expect(dialog(window)).toHaveCount(0);
    await expect(shareButton(window)).toBeFocused();
    expect(withoutWhitespace(record.xml)).toBe(await editor(window));
    expect(await network.blockedByApp()).toEqual([]);
  });

  test('a full limit, a silent site and a query that is too large are told, with a file instead',
    async ({ app, window, network }) => {
      const retryAt = new Date(Date.now() + 60 * 60 * 1000);
      await expectEnvironment(window);
      await site(window, [{ status: 429, body: { retryAt: retryAt.toISOString() } }, 'silent']);
      await loadQuery(app, window, USERS);
      await shareButton(window).click();
      const create = dialog(window).getByRole('button', { name: 'Create and copy link' });

      await create.click();
      await expect(dialog(window).getByRole('alert')).toContainText('No more links can be created today. Try again after ');
      await create.click();
      await expect(dialog(window).getByRole('alert')).toContainText('powerexplorer.net did not answer');
      await expect(dialog(window).getByRole('button', { name: 'Save to XML file…' })).toBeVisible();
      await window.keyboard.press('Escape');
      await expect(shareButton(window)).toBeFocused();

      // Text that does not compress: the record would be far over the limit
      const value = randomBytes(150_000).toString('base64');
      await loadQuery(app, window, `<fetch><entity name="systemuser"><attribute name="fullname"/>
        <filter><condition attribute="fullname" operator="eq" value="${value}"/></filter></entity></fetch>`);
      await shareButton(window).click();
      await expect(dialog(window).getByRole('alert')).toContainText('This query is too large for a link.');
      await expect(create).toHaveCount(0);
      await expect(dialog(window).getByRole('button', { name: 'Save to XML file…' })).toBeFocused();
      await window.keyboard.press('Escape');
      expect(await network.blockedByApp()).toEqual([]);
    });

  test('a link opens its query into the empty tab, and the next one into a new tab, without a run',
    async ({ app, window, network }) => {
      const second = seal('<fetch><entity name="businessunit"><attribute name="name"/></entity></fetch>');
      await expectEnvironment(window);
      await site(window, [], { [fixture.id]: fixture.data, Ab12Cd34: second.data });
      const environment = await environmentName(window).innerText();
      const requests = logRequests(window);
      const tablesQueried = () => requests.since().filter(url => QUERY_REQUEST.test(url))
        .map(url => new URL(url).pathname.split('/').pop());

      await openLink(app, `powerexplorer://q/${fixture.id}#${fixture.key}`);
      await expect(window.locator('.cm-content:visible')).toContainText('Contoso &amp; Sons%');
      await expect(tabs(window)).toHaveCount(1);
      await expect(strip(window)).toContainText(`Shared for ${fixture.environmentHost}`);
      // The only query sent is the one of Execute: opening the link ran nothing
      await execute(window);
      expect(tablesQueried()).toEqual(['accounts']);

      await openLink(app, `powerexplorer://q/Ab12Cd34/${second.key}`);
      await expect(tabs(window)).toHaveCount(2);
      await expect(window.locator('.cm-content:visible')).toContainText('businessunit');
      await expect(environmentName(window)).toHaveText(environment);
      await expect(strip(window)).toHaveCount(0);
      await execute(window);
      expect(tablesQueried()).toEqual(['accounts', 'businessunits']);
      expect(await network.blockedByApp()).toEqual([]);
    });

  test('the environment of another author is named, and the app does not connect to it by itself',
    async ({ app, window, network }) => {
      await expectEnvironment(window);
      await site(window, [], { [fixture.id]: fixture.data });
      const environment = await environmentName(window).innerText();
      await openLink(app, `powerexplorer://q/${fixture.id}#${fixture.key}`);

      await strip(window).getByRole('button', { name: 'Switch environment' }).click();
      const connections = window.getByRole('dialog').filter({ hasText: 'Select or add an environment' });
      await expect(connections.getByRole('searchbox', { name: 'Search environments' })).toHaveValue(fixture.environmentHost);
      await window.keyboard.press('Escape');
      await expect(connections).toHaveCount(0);
      await expect(environmentName(window)).toHaveText(environment);

      await strip(window).getByRole('button', { name: 'Hide' }).press('Enter');
      await expect(strip(window)).toHaveCount(0);
      await expect(shareButton(window)).toBeFocused();
      expect(await network.blockedByApp()).toEqual([]);
    });

  test('connecting from the row takes the row away and leaves the focus on Share',
    async ({ app, window, network, sandbox }) => {
      const shared = seal(USERS, sandbox.environmentUrl);
      const label = environmentLabel(sandbox.environmentUrl);
      await expectEnvironment(window);
      await site(window, [], { Ab12Cd34: shared.data });

      // A tab with its account and without an environment
      await window.getByRole('button', { name: 'New tab', exact: true }).click();
      const startScreen = window.locator('app-start-screen');
      await startScreen.getByRole('list', { name: 'Signed in' }).getByRole('button').first().click();
      await availableEnvironments(startScreen);

      await openLink(app, `powerexplorer://q/Ab12Cd34/${shared.key}`);
      await strip(window).getByRole('button', { name: 'Connect to an environment' }).click();
      const connections = window.getByRole('dialog').filter({ hasText: 'Select or add an environment' });
      const available = await availableEnvironments(connections);
      await available.getByRole('listitem').filter({ hasText: label }).first()
        .getByRole('button', { name: label }).click();

      await expect(connections).toHaveCount(0, { timeout: CONNECT_WAIT });
      await expect(strip(window)).toHaveCount(0);
      await expect(shareButton(window)).toBeFocused();
      expect(await network.blockedByApp()).toEqual([]);
    });

  test('a link that is gone or cut is told, and the tab stays as it was', async ({ app, window, network }) => {
    await expectEnvironment(window);
    await site(window, [], { [fixture.id]: fixture.data });

    await openLink(app, `powerexplorer://q/Gone0000#${fixture.key}`);
    await expect(window.getByText('This link no longer works. A shared query is deleted after one day.')).toBeVisible();
    await openLink(app, `powerexplorer://q/${fixture.id}#${'A'.repeat(22)}`);
    await expect(window.getByText('This link is not complete. Copy the whole link and open it again.')).toBeVisible();

    await expect(shareButton(window)).toHaveAttribute('aria-disabled', 'true');
    await expect(tabs(window)).toHaveCount(1);
    expect(await network.blockedByApp()).toEqual([]);
  });

  test('a link opens the query builder from the start screen', async ({ app, window }) => {
    await expectEnvironment(window);
    await site(window, [], { [fixture.id]: fixture.data });
    await signOut(window);
    await window.getByRole('button', { name: 'New tab' }).click();

    await openLink(app, `powerexplorer://q/${fixture.id}#${fixture.key}`);

    await expect(window.locator('.cm-content:visible')).toContainText('Contoso &amp; Sons%');
    await expect(strip(window).getByRole('button', { name: 'Connect to an environment' })).toBeVisible();
  });
});

test.describe('PER-359 a link that starts the app', () => {
  test.use({ disposableProfile: true });

  // The window asks the site at its start, before a test can answer for it: the guard stops the request,
  // which shows that the link of the command line reached the window
  test('the link of the command line reaches the window', async ({ window, network, profileDir }) => {
    network.expectBlocked(SHARE_SITE);
    await expectEnvironment(window);
    await network.closeApp();

    const started = await launchApp(profileDir, [`powerexplorer://q/${fixture.id}#${fixture.key}`]);
    try {
      const page = await started.firstWindow();
      await expect(page.getByText('The shared query did not load. Check your connection and open the link again.'))
        .toBeVisible({ timeout: 30_000 });
      const blocked = await started.evaluate(() =>
        (globalThis as { __powerExplorerE2e?: { blocked: { origin: string, pathname: string }[] } }).__powerExplorerE2e!.blocked);
      expect(blocked.map(request => `${request.origin}${request.pathname}`)).toEqual([`${SHARE_SITE}/api/share/${fixture.id}`]);
    } finally {
      await started.close();
    }
  });
});
