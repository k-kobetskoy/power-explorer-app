// PER-230 spike, throwaway. Item 7: variant C' (WebContentsView per tab), plus the two menu approaches.
import { launch, waitForApp, sleep, metrics, spikeLog, screenshotScreen } from './lib.mjs';
import fs from 'fs';
fs.mkdirSync('spike/results', { recursive: true });
const out = {};
const { app, close } = await launch('views', { tabs: 2 });
try {
  await sleep(4000);
  const pages = () => app.windows();
  const strip = pages().find(p => p.url().includes('strip.html'));
  const pa = pages().find(p => p.url().includes('session=a')), pb = pages().find(p => p.url().includes('session=b'));
  await waitForApp(pa); await waitForApp(pb);
  out.tabs = await app.evaluate(() => globalThis.__spike.tabs());

  // IPC knows the tab: the same call from each view
  const act = p => p.evaluate(() => window.electron.environment.getActive());
  out.ipcPerTab = { a: (await act(pa)).environment.friendlyName, b: (await act(pb)).environment.friendlyName };
  const ipc = (await spikeLog(app)).filter(e => e.kind === 'ipc' && e.channel === 'getActiveEnvironment');
  out.ipcSenders = [...new Set(ipc.map(e => `${e.webContentsId}:${e.hasParent ? 'sub' : 'top'}`))];

  // zoom
  const zoom = (i, l) => app.evaluate((_, [i, l]) => globalThis.__spike.getView(i).setZoomLevel(l), [i, l]);
  const zl = i => app.evaluate((_, i) => globalThis.__spike.getView(i).getZoomLevel(), i);
  await app.evaluate(() => { for (const i of [0, 1]) globalThis.__spike.getView(i).setZoomMode('default'); });
  await zoom(0, 1); await sleep(300);
  out.zoomDefaultMode = { aSetTo1: await zl(0), bReads: await zl(1) };
  await zoom(0, 0);
  await app.evaluate(() => { for (const i of [0, 1]) globalThis.__spike.getView(i).setZoomMode('isolated'); });
  await zoom(0, 2); await sleep(300);
  out.zoomIsolatedMode = { aSetTo2: await zl(0), bReads: await zl(1) };
  await zoom(0, 0);

  // hotkeys: before-input-event runs per view; the keys go to the focused view only
  const mark = (await spikeLog(app)).length;
  await pa.locator('.cm-content').click(); await pa.keyboard.press('Control+Equal'); await pa.keyboard.press('Control+Comma');
  await app.evaluate(() => globalThis.__spike.select(1)); await sleep(300);
  await pb.locator('.cm-content').click(); await pb.keyboard.press('Control+Minus');
  await strip.locator('#open-menu').click(); await strip.keyboard.press('Control+Comma');
  await app.evaluate(() => globalThis.__spike.select(0)); await sleep(200);
  const inputs = (await spikeLog(app)).slice(mark).filter(e => e.kind === 'input-view' && e.ctrl).map(e => `${e.id}:${e.key}`);
  out.hotkeys = { idsOfTabs: out.tabs.map(t => t.webContentsId), stripId: await app.evaluate(() => globalThis.__spike.stripId()), ctrlKeysSeenPerView: inputs };

  // menus over the tab
  await app.evaluate(() => { const w = globalThis.__spike.win; w.setPosition(40, 40); w.show(); w.focus(); });
  await sleep(500);
  await pa.locator('.cm-content').click().catch(() => {});
  screenshotScreen('spike-views-0-before.png');
  // 1. native menu
  await app.evaluate(() => globalThis.__spike.popupNative()); await sleep(1200);
  screenshotScreen('spike-views-1-native.png');
  await app.evaluate(() => globalThis.__spike.closeNative()); await sleep(500);
  // 2. strip view over the whole window with a transparent background
  await app.evaluate(() => globalThis.__spike.expandStrip(true)); await sleep(400);
  await strip.evaluate(() => { document.getElementById('menu').style.display = 'block'; }); await sleep(600);
  screenshotScreen('spike-views-2-expanded.png');
  await pa.evaluate(() => { window.__clicks = 0; document.addEventListener('click', () => window.__clicks++); });
  await strip.mouse.click(900, 600); await sleep(300);
  out.expandedStrip = { clickOnTransparentAreaReachedTab: await pa.evaluate(() => window.__clicks) };
  await app.evaluate(() => globalThis.__spike.expandStrip(false)); await sleep(400);
  await pa.mouse.click(900, 400); await sleep(200);
  out.expandedStrip.clickAfterCollapseReachedTab = await pa.evaluate(() => window.__clicks);
  console.log(JSON.stringify(out, null, 1));
  fs.writeFileSync('spike/results/desktop-views.json', JSON.stringify(out, null, 1));
} finally { await close(); }
