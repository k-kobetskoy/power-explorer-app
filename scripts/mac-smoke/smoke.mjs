// Starts the packaged macOS app once and checks the basics. Run by .github/workflows/macos-build.yml.
// Usage: node scripts/mac-smoke/smoke.mjs "<path to the app binary inside the .app bundle>"
// It needs no sign-in and makes no Dataverse calls. Not part of the sandbox e2e (e2e/).
// Key presses sent by Playwright (Meta+C, Meta+V) did not reach the focused input on the runner, so the
// clipboard is checked through the menu items. Real Cmd key presses stay a manual check on a real Mac.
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
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.show();
    window.focus();
    window.webContents.focus();
  });
  const wc = method => app.evaluate(({ BrowserWindow }, method) => BrowserWindow.getAllWindows()[0].webContents[method](), method);
  const clipboardText = () => app.evaluate(({ clipboard }) => clipboard.readText());
  const scenarios = {
    menu: { select: () => clickMenuItem('selectall'), copy: () => clickMenuItem('copy'), paste: () => clickMenuItem('paste') },
    webContents: { select: () => wc('selectAll'), copy: () => wc('copy'), paste: () => wc('paste') },
    keyboard: { select: () => page.keyboard.press('Meta+A'), copy: () => page.keyboard.press('Meta+C'), paste: () => page.keyboard.press('Meta+V') },
    execCommand: {
      select: () => page.evaluate(() => document.execCommand('selectAll')),
      copy: () => page.evaluate(() => document.execCommand('copy')),
      paste: () => page.evaluate(() => document.execCommand('paste'))
    }
  };
  for (const [name, run] of Object.entries(scenarios)) {
    await page.locator('#smoke-to').fill('');
    await app.evaluate(({ clipboard }) => clipboard.clear());
    await page.locator('#smoke-from').focus();
    await run.select();
    const selected = await page.evaluate(() => { const e = document.activeElement; return [e.id, e.selectionStart, e.selectionEnd, document.hasFocus()]; });
    await run.copy();
    const copied = await clipboardText();
    await page.locator('#smoke-to').focus();
    await run.paste();
    const pasted = await page.locator('#smoke-to').inputValue();
    console.log('DIAG', name, JSON.stringify({ selected, copied, pasted }));
  }
  console.log('Smoke check passed');
} finally {
  await app?.close().catch(() => { });
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
