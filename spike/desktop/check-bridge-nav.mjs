// PER-230 spike, throwaway. Items 1, 2 and 3 (iframe variant), plus the negative controls.
import { launch, spikeLog, waitForApp, sleep } from './lib.mjs';
import { collectErrors } from './common-checks.mjs';
import { fileURLToPath } from 'url';

const out = { item1: {}, item2: {}, item3: {} };
const { app, close } = await launch('iframe');
try {
  const page = await app.firstWindow();
  const errors = collectErrors(page);
  await page.waitForFunction(() => window.__shell?.tabs.length === 2, null, { timeout: 15000 });
  const frame = s => page.frames().find(f => f.url().includes(`session=${s}`));
  let a = frame('a'), b = frame('b');
  await waitForApp(a); await waitForApp(b);

  // Item 1: boot, CSP, base href, router
  out.item1.frameUrls = page.frames().map(f => f.url());
  out.item1.baseHref = await a.evaluate(() => document.baseURI);
  out.item1.sessionIds = [await a.evaluate(() => window.__sessionId), await b.evaluate(() => window.__sessionId)];
  out.item1.cspViolationsAndErrors = errors.filter(e => /Content Security Policy|CSP|Refused/i.test(e));
  out.item1.otherErrors = errors.filter(e => !/Content Security Policy|CSP|Refused/i.test(e));
  out.item1.cspHeaderSeenByFrame = await a.evaluate(async () => (await fetch(location.origin + '/', { cache: 'no-store' })).headers.get('content-security-policy'));
  await a.evaluate(() => { history.pushState({}, '', '/querybuilder?session=a&x=1'); });
  out.item1.afterPushState = a.url();

  // Item 2: bridge from the child
  const callBoth = async fn => ({ a: await a.evaluate(fn).catch(e => 'ERR ' + e.message), b: await b.evaluate(fn).catch(e => 'ERR ' + e.message) });
  out.item2.parentBridgeIsSameAsChildWindowElectron = await a.evaluate(() => window.electron === window.parent.electron);
  out.item2.childCallsParentBridge = {
    getActiveAccount: await callBoth(() => window.parent.electron.auth.getActiveAccount()),
    getActive: await callBoth(() => window.parent.electron.environment.getActive()),
    getToken: await callBoth(() => window.parent.electron.auth.getToken({ url: 'x', apiUrl: 'x', friendlyName: 'x', urlName: 'x' })),
    isElectron: await callBoth(() => window.parent.electron.isElectron),
  };
  const ipc = (await spikeLog(app)).filter(e => e.kind === 'ipc');
  out.item2.ipcSenderSeenByMain = { calls: ipc.length, allFromTopFrame: ipc.every(e => !e.hasParent), webContentsIds: [...new Set(ipc.map(e => e.webContentsId))], frameUrls: [...new Set(ipc.map(e => e.frameUrl))] };

  // events: a callback created in a child, registered through the parent bridge
  await callBoth(() => { window.__got = []; window.parent.electron.receive('sign-in-started', (...x) => window.__got.push(['sign-in-started', ...x])); window.parent.electron.receive('environment-changed', (...x) => window.__got.push(['environment-changed', ...x])); window.__unsub = window.parent.electron.updater.onUpdateAvailable(i => window.__got.push(['update-available', i])); });
  await app.evaluate(() => { const c = globalThis.__spike.win.webContents; c.send('sign-in-started', { resource: 'r' }); c.send('environment-changed', { friendlyName: 'E' }); c.send('update-available', { version: '9.9.9' }); });
  await sleep(500);
  out.item2.eventsReceivedByChildCallbacks = await callBoth(() => window.__got);
  out.item2.unsubscribeIsAFunction = await callBoth(() => typeof window.__unsub);
  // the app's own listener: account-changed reaches every tab, whatever the tab's own session
  await app.evaluate(() => globalThis.__spike.win.webContents.send('account-changed', { name: 'Event User', username: 'e@example.test', homeAccountId: 'ev' }));
  await sleep(600);
  out.item2.accountChangedUpdatedBothTabs = await callBoth(() => document.body.innerText.includes('Event User') || /\bEU\b/.test(document.body.innerText));

  // a callback from a frame that was reloaded
  await a.evaluate(() => location.reload()); await sleep(3000);
  a = frame('a'); await waitForApp(a);
  const before = errors.length;
  await app.evaluate(() => { const c = globalThis.__spike.win.webContents; c.send('sign-in-started', { resource: 'again' }); c.send('update-available', { version: '9.9.10' }); });
  await sleep(700);
  out.item2.afterChildReload = { newErrorsInShell: errors.slice(before), bStillGetsEvents: await b.evaluate(() => window.__got.length) };

  // negative control: a frame without the shim has no bridge (preload does not run in sub-frames)
  await page.evaluate(() => { const f = document.createElement('iframe'); f.id = 'plain'; f.src = './strip.html'; document.body.append(f); });
  await sleep(1000);
  const plain = page.frames().find(f => f.url().includes('strip.html'));
  out.item2.plainSubframeHasWindowElectron = await plain.evaluate(() => typeof window.electron);
  await page.evaluate(() => document.getElementById('plain').remove());

  // Item 3
  const logBefore = (await spikeLog(app)).length;
  await a.evaluate(() => { location.href = 'https://external.example.test/from-child'; });
  await sleep(700);
  await page.evaluate(() => { window.__shell.tabs[1].frame.src = 'https://external.example.test/from-shell'; });
  await sleep(700);
  await b.evaluate(() => { const l = document.createElement('a'); l.href = 'https://external.example.test/blank'; l.target = '_blank'; l.id = 'blank-link'; l.textContent = 'x'; document.body.append(l); l.click(); }).catch(() => {});
  await sleep(500);
  await b.evaluate(() => { window.open('https://external.example.test/open'); }).catch(() => {});
  await sleep(500);
  const nav = (await spikeLog(app)).slice(logBefore).filter(e => ['will-navigate', 'will-frame-navigate', 'window-open', 'did-fail-load', 'blocked-https'].includes(e.kind));
  out.item3.events = nav.map(({ t, ...rest }) => rest);
  out.item3.childStillOnApp = [frame('a')?.url(), frame('b')?.url()];
  out.item3.windows = await app.evaluate(() => globalThis.__spike.windows());
  // will-frame-navigate on its own: a page without CSP (the built app's CSP stops the frame first)
  const navFile = fileURLToPath(new URL('./navtest.html', import.meta.url));
  await app.evaluate(({ BrowserWindow }, file) => { const w = new BrowserWindow({ width: 400, height: 300, show: true, webPreferences: { sandbox: true } }); globalThis.__spike.navWin = w; globalThis.__spike.guard(w.webContents); w.loadFile(file); }, navFile);
  await sleep(2500);
  const nw = app.windows().find(p => p.url().includes('navtest'));
  const mark = (await spikeLog(app)).length;
  const sub = nw.frames().filter(f => f !== nw.mainFrame());
  await sub[0].evaluate(() => { location.href = 'https://external.example.test/x'; }).catch(() => {});
  await sleep(600);
  await nw.evaluate(() => { document.getElementById('g').src = 'https://external.example.test/y'; });
  await sleep(600);
  await nw.evaluate(() => { document.getElementById('f').src = 'pe-app://bundle/strip.html?again=1'; });
  await sleep(600);
  await nw.evaluate(() => { location.href = 'https://external.example.test/top'; }).catch(() => {});
  await sleep(600);
  out.item3.withoutCsp = (await spikeLog(app)).slice(mark).filter(e => ['will-navigate', 'will-frame-navigate', 'did-fail-load'].includes(e.kind)).map(({ t, ...r }) => r);
  out.item3.withoutCspFramesAfter = nw.frames().map(f => f.url());

  // closing a tab leaves the listeners its app registered through the parent bridge
  const errBefore = errors.length;
  await page.evaluate(() => window.__shell.close(1)); await sleep(500);
  await app.evaluate(() => { const c = globalThis.__spike.win.webContents; c.send('account-changed', { name: 'After Close', username: 'x', homeAccountId: 'x' }); c.send('update-available', { version: '1' }); });
  await sleep(600);
  out.item2.afterTabClose = { newErrorsInShell: errors.slice(errBefore) };
  console.log(JSON.stringify(out, null, 1));
} finally { await close(); }
