// PER-230 spike, throwaway. Does an explicit blur stop the hidden tab from taking keys? (visibility hiding)
import { launch, waitForApp, sleep } from './lib.mjs';
const { app, close } = await launch('iframe');
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__shell?.tabs.length === 2, null, { timeout: 15000 });
  const a = page.frames().find(f => f.url().includes('session=a')), b = page.frames().find(f => f.url().includes('session=b'));
  await waitForApp(a); await waitForApp(b);
  await a.locator('.cm-content').click(); await page.keyboard.press('Control+End');
  await page.evaluate(() => window.__shell.select(1)); await sleep(300);
  await b.evaluate(() => { window.__keys = []; document.addEventListener('keydown', e => window.__keys.push(e.key)); });
  await a.evaluate(() => { window.__keys = []; document.addEventListener('keydown', e => window.__keys.push(e.key)); });
  // the shell moves the focus: blur the hidden tab's element, focus the shown frame's window
  await page.evaluate(() => { const [fa, fb] = window.__shell.tabs.map(t => t.frame); fa.contentDocument.activeElement?.blur(); fb.focus(); fb.contentWindow.focus(); });
  await sleep(200);
  await page.keyboard.type('K3'); await sleep(200);
  console.log(JSON.stringify({ keysSeenByHiddenA: await a.evaluate(() => window.__keys), keysSeenByShownB: await b.evaluate(() => window.__keys) }));
} finally { await close(); }
