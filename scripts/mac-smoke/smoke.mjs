// Starts the packaged macOS app once and checks the basics. Run by .github/workflows/macos-build.yml.
// Usage: node scripts/mac-smoke/smoke.mjs "<path to the app binary inside the .app bundle>"
// It needs no sign-in and makes no Dataverse calls. Not part of the sandbox e2e (e2e/).
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const executablePath = process.argv[2];
assert.ok(executablePath, 'Pass the path of the app binary as the first argument');
// The app is started with a temporary profile, but a local run on a real Mac is still not worth the risk
assert.ok(process.env.CI, 'Run this on a CI runner only');

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'power-explorer-smoke-'));
let app;

function step(name) {
  console.log(`- ${name}`);
}

try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${userDataDir}`], timeout: 60_000 });

  step('the app uses the temporary profile');
  const profile = await app.evaluate(({ app }) => app.getPath('userData'));
  assert.equal(fs.realpathSync(profile), fs.realpathSync(userDataDir));

  step('the window opens and the app root renders');
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('app-root').waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector('app-root')?.children.length > 0, null, { timeout: 60_000 });

  step('the preload reports macOS');
  assert.equal(await page.evaluate(() => window.electron?.platform), 'darwin');

  step('the application menu has the app and edit menus with the clipboard roles');
  const menu = await app.evaluate(({ Menu }) => {
    const roles = items => items.flatMap(item => [item.role, ...(item.submenu ? roles(item.submenu.items) : [])]);
    return roles(Menu.getApplicationMenu()?.items ?? []).filter(Boolean).map(String);
  });
  for (const role of ['quit', 'undo', 'redo', 'cut', 'copy', 'paste', 'selectall']) {
    assert.ok(menu.map(r => r.toLowerCase()).includes(role), `menu role "${role}" is missing, found: ${menu.join(', ')}`);
  }

  step('copy and paste through the menu items work between two inputs');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend',
      '<input id="smoke-from" value="smoke text" style="position:fixed;top:0;left:0;z-index:99999">'
      + '<input id="smoke-to" style="position:fixed;top:40px;left:0;z-index:99999">');
  });
  const clickMenuItem = role => app.evaluate(({ Menu, BrowserWindow }, role) => {
    const find = items => {
      for (const item of items) {
        if (String(item.role).toLowerCase() === role) return item;
        const inner = item.submenu && find(item.submenu.items);
        if (inner) return inner;
      }
    };
    const window = BrowserWindow.getAllWindows()[0];
    find(Menu.getApplicationMenu().items).click(undefined, window, window.webContents);
  }, role);
  await page.locator('#smoke-from').focus();
  await clickMenuItem('selectall');
  await clickMenuItem('copy');
  await page.locator('#smoke-to').focus();
  await clickMenuItem('paste');
  assert.equal(await page.locator('#smoke-to').inputValue(), 'smoke text');

  step('Cmd+C and Cmd+V copy text between two inputs');
  await page.locator('#smoke-to').fill('');
  await page.locator('#smoke-from').focus();
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Meta+C');
  await page.locator('#smoke-to').focus();
  await page.keyboard.press('Meta+V');
  assert.equal(await page.locator('#smoke-to').inputValue(), 'smoke text');

  console.log('Smoke check passed');
} finally {
  await app?.close().catch(() => { });
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
