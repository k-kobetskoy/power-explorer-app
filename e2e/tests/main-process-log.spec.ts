import * as fs from 'fs';
import * as path from 'path';
import { loadQuery } from '../support/builder';
import { expect, test } from '../support/fixtures';

test.describe('PER-115 the main-process log', () => {
  test('a token request is logged to main.log without tokens, addresses or account names', async ({ app, window }) => {
    const logFile = path.join(await app.evaluate(({ app: electronApp }) => electronApp.getPath('logs')), 'main.log');
    const sizeBefore = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;

    await loadQuery(app, window, '<fetch top="1"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });

    expect(fs.existsSync(logFile)).toBe(true);

    // The file grows over the runs: the line of this run is the one written after the size noted above
    const log = fs.readFileSync(logFile, 'utf-8');
    expect(fs.readFileSync(logFile).subarray(sizeBefore).toString('utf-8')).toMatch(/INFO \[AUTH-HANDLER: GET-TOKEN\] Acquired token silently/);
    expect(log).not.toMatch(/eyJ[\w-]{10,}/);
    expect(log).not.toMatch(/https?:\/\//i);
    expect(log).not.toMatch(/dynamics\.com/i);
    expect(log).not.toMatch(/\S+@\S+/);
  });
});
