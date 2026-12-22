// PER-230 spike, throwaway. Item 5: a background tab kept alive, three ways to hide it. node check-hide.mjs <mode>
import { launch, waitForApp, sleep } from './lib.mjs';
import { loadQuery, executeNoFocus, XML } from './common-checks.mjs';
const hideMode = process.argv[2];
const { app, close } = await launch('iframe');
const out = { hideMode };
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__shell?.tabs.length === 2, null, { timeout: 15000 });
  const a = page.frames().find(f => f.url().includes('session=a')), b = page.frames().find(f => f.url().includes('session=b'));
  await waitForApp(a); await waitForApp(b);
  await page.evaluate(m => window.__shell.setHideMode(m), hideMode);
  await page.evaluate(() => window.__shell.select(0)); await sleep(300);

  const geometry = () => a.evaluate(() => {
    const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
    return { cmEditor: r('.cm-editor'), cmGutters: r('.cm-gutters'), areas: [...document.querySelectorAll('as-split-area')].map(e => Math.round(e.getBoundingClientRect().width)), vw: innerWidth, vh: innerHeight };
  });
  const cycle = async (ms = 1500) => { await page.evaluate(() => window.__shell.select(1)); await sleep(ms); await page.evaluate(() => window.__shell.select(0)); await sleep(700); };

  await loadQuery(page, a);
  // move the split gutter, then put a marker at the end of the text
  const gutter = await a.locator('.as-split-gutter').first().boundingBox().catch(() => null);
  if (gutter) { await page.mouse.move(gutter.x + gutter.width / 2, gutter.y + 200); await page.mouse.down(); await page.mouse.move(gutter.x + 160, gutter.y + 200, { steps: 8 }); await page.mouse.up(); await sleep(300); }
  await a.locator('.cm-content').click(); await page.keyboard.press('Control+End'); await page.keyboard.type('<!--m-->');
  out.geometryBefore = await geometry();
  const cmText = () => a.evaluate(() => document.querySelector('.cm-content').innerText.replace(/\s+/g, ' ').slice(-40));

  // what the hidden frame does
  await page.evaluate(() => window.__shell.select(1)); await sleep(500);
  out.hiddenFrame = await a.evaluate(() => new Promise(res => { let raf = 0, timer = 0; const i = setInterval(() => timer++, 50); const loop = () => { raf++; requestAnimationFrame(loop); }; loop(); setTimeout(() => { clearInterval(i); res({ rafPerSecond: raf, timer50msPerSecond: timer, visibilityState: document.visibilityState, hasFocus: document.hasFocus(), activeElement: document.activeElement?.className?.toString().slice(0, 30), innerSize: [innerWidth, innerHeight] }); }, 1000); }));
  out.hiddenGeometry = await geometry();
  await page.evaluate(() => window.__shell.select(0)); await sleep(700);
  out.geometryAfterCycle = await geometry();
  out.afterCycle = { hasFocus: await a.evaluate(() => document.hasFocus()), activeElement: await a.evaluate(() => document.activeElement?.className?.toString().slice(0, 30)) };
  // typing without a click: does the caret survive
  await page.keyboard.type('Q'); await sleep(200);
  out.afterCycle.textEnd = await cmText();

  // a dialog stays open across the switch
  await a.getByRole('button', { name: 'Application menu' }).click(); await sleep(300);
  await a.getByRole('menuitem', { name: /Settings/ }).click(); await sleep(800);
  const dialogRect = () => a.evaluate(() => { const d = document.querySelector('[role=dialog], hlm-dialog-content, [hlmDialogContent]'); if (!d) return null; const b = d.getBoundingClientRect(); const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), centerHitsDialog: d.contains(el), focusInside: d.contains(document.activeElement) }; });
  out.dialogBefore = await dialogRect();
  await cycle();
  out.dialogAfter = await dialogRect();
  await page.keyboard.press('Escape'); await sleep(500);
  out.dialogClosedByEscapeAfterCycle = (await dialogRect()) === null;

  // an overlay menu (CDK) stays open across the switch
  await a.getByRole('button', { name: 'Application menu' }).click(); await sleep(400);
  const menuRect = () => a.evaluate(() => { const m = document.querySelector('[role=menu]'); if (!m) return null; const b = m.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; });
  out.menuBefore = await menuRect();
  await cycle(800);
  out.menuAfter = await menuRect();
  await page.keyboard.press('Escape'); await sleep(300);

  // a toast: raised, tab switched away for 7 s (the toast lasts 5 s), switched back
  await a.locator('.cm-content').click(); await page.keyboard.press('Control+A'); await page.keyboard.type('not xml at all');
  await a.getByRole('button', { name: 'Parse' }).click(); await sleep(500);
  const toastCount = () => a.evaluate(() => document.querySelectorAll('ol.toaster li').length);
  out.toastRaised = await toastCount();
  await cycle(800);
  out.toastAfterShortCycle = await toastCount();
  await page.evaluate(() => window.__shell.select(1)); await sleep(7000);
  await page.evaluate(() => window.__shell.select(0)); await sleep(700);
  out.toastAfter7sHidden = await toastCount();

  // keyboard focus: A has the caret, the user switches to B without clicking in it
  await a.locator('.cm-content').click(); await page.keyboard.press('Control+End');
  const textOf = f => f.evaluate(() => document.querySelector('.cm-content').innerText.replace(/\\s+/g, ' ').slice(-12));
  const bBefore = await textOf(b);
  await page.evaluate(() => window.__shell.select(1)); await sleep(500);
  await page.keyboard.type('K1'); await sleep(200);
  out.keysAfterSwitchWithoutFocusCall = { aEnd: await textOf(a), bChanged: (await textOf(b)) !== bBefore };
  await page.evaluate(() => { window.__shell.tabs[1].frame.contentWindow.focus(); }); await sleep(200);
  await page.keyboard.type('K2'); await sleep(200);
  out.keysAfterFrameFocusCall = { aEnd: await textOf(a), bActive: await b.evaluate(() => document.activeElement?.className?.toString().slice(0, 20)), bHasFocus: await b.evaluate(() => document.hasFocus()) };
  await page.evaluate(() => window.__shell.select(0)); await sleep(500);

  // the work finishes while the tab is hidden
  await loadQuery(page, a);
  await a.getByRole('button', { name: 'Xml' }).click().catch(() => {});
  await page.evaluate(() => window.__shell.select(1)); await sleep(300);
  await executeNoFocus(a); await sleep(2500);
  await page.evaluate(() => window.__shell.select(0)); await sleep(1200);
  out.resultFinishedWhileHidden = await a.evaluate(() => ({ rowsRendered: document.querySelectorAll('tbody tr, [role=row]').length, footer: document.querySelector('.footer-rows-per-page')?.closest('div')?.parentElement?.innerText.replace(/\s+/g, ' ').slice(0, 120) }));
  await page.screenshot({ path: `spike-hide-${hideMode}.png` });
  console.log(JSON.stringify(out));
} catch (e) { out.failed = String(e).slice(0, 400); console.log(JSON.stringify(out)); } finally { await close(); }
