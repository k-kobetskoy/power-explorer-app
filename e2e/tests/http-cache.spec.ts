import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as path from 'path';
import { loadQuery } from '../support/builder';
import { expect, launchApp, test } from '../support/fixtures';
import { QUERY_REQUEST } from '../support/requests';
import { expectEnvironment } from '../support/tabs';

const MARKER = 'per303-cache-marker';
const QUERY =
  `<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter><condition attribute="fullname" operator="ne" value="${MARKER}"/></filter></entity></fetch>`;

/** The files of the HTTP cache on disk that hold the text. Read it after the app is closed. */
function cacheFilesHolding(profileDir: string, text: string): string[] {
  const cache = path.join(profileDir, 'Cache', 'Cache_Data');
  return (fs.readdirSync(cache, { recursive: true }) as string[]).filter(name => {
    const file = path.join(cache, name);
    return fs.statSync(file).isFile() && fs.readFileSync(file).includes(text);
  });
}

test.describe('PER-303 Dataverse answers stay out of the HTTP cache on disk', () => {
  test.use({ disposableProfile: true });

  test('no address of a data or metadata request is in the cache after the app closes', async ({ app, window, network, profileDir }) => {
    const answers: (string | undefined)[] = [];
    window.on('response', response => {
      if (QUERY_REQUEST.test(response.url()) && response.request().method() === 'GET') {
        answers.push(response.headers()['cache-control']);
      }
    });

    await loadQuery(app, window, QUERY);
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    test.info().annotations.push({ type: 'cache-control of the query answer', description: String(answers[0]) });
    await network.closeApp();

    expect(cacheFilesHolding(profileDir, MARKER), 'files with the text of the query').toEqual([]);
    expect(cacheFilesHolding(profileDir, '/api/data/'), 'files with an address of the Web API').toEqual([]);
  });

  test('a copy that an earlier version left in the cache is removed at the start', async ({ app, window, network, profileDir }) => {
    const oldCopy = 'per303-old-copy';
    const server = http.createServer((_, response) => {
      response.writeHead(200, { 'Cache-Control': 'max-age=3600', 'Content-Type': 'text/plain' });
      response.end('kept');
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      await expectEnvironment(window);
      await app.evaluate(({ net }, address) => net.fetch(address).then(response => response.text()),
        `http://127.0.0.1:${port}/${oldCopy}`);
    } finally {
      server.close();
    }
    await network.closeApp();
    expect(cacheFilesHolding(profileDir, oldCopy), 'the copy was not stored').not.toEqual([]);

    const restarted = await launchApp(profileDir);
    try {
      await expectEnvironment(await restarted.firstWindow());
    } finally {
      await restarted.close();
    }

    expect(cacheFilesHolding(profileDir, oldCopy)).toEqual([]);
  });

  test('a query that gets no answer is reported with the same text as before', async ({ app, window }) => {
    await window.route(QUERY_REQUEST, route => route.abort('failed'));
    await loadQuery(app, window, QUERY);
    await window.getByRole('button', { name: 'Execute' }).click();

    await expect(window.getByRole('dialog')).toContainText(/Http failure response for https:\/\/\S+fetchXml=\S+: 0 Unknown Error/,
      { timeout: 60_000 });
  });
});
