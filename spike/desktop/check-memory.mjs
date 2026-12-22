// PER-230 spike, throwaway. Item 6: memory per extra tab. node check-memory.mjs <iframe|views>
import { launch, waitForApp, sleep, metrics } from './lib.mjs';
import { loadQuery, executeNoFocus } from './common-checks.mjs';
const mode = process.argv[2];
const { app, close } = await launch(mode, { tabs: 1 });
const out = { mode, unit: 'MB', steps: [] };
const mb = kb => Math.round(kb / 1024);
try {
  let page;
  const frames = () => mode === 'iframe' ? page.frames().filter(f => f.url().includes('session=')) : app.windows().filter(p => p.url().includes('session='));
  if (mode === 'iframe') { page = await app.firstWindow(); await page.waitForFunction(() => window.__shell?.tabs.length === 1, null, { timeout: 15000 }); } else await sleep(3000);
  const snap = async label => {
    await sleep(2500);
    const m = await metrics(app);
    const tabs = m.filter(x => x.type === 'Tab');
    const heaps = [];
    for (const f of frames()) heaps.push(await f.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576)).catch(() => null));
    out.steps.push({ label, rendererProcesses: tabs.length, rendererWorkingSet: mb(tabs.reduce((s, x) => s + x.ws, 0)), rendererPrivate: mb(tabs.reduce((s, x) => s + x.priv, 0)), allProcessesPrivate: mb(m.reduce((s, x) => s + x.priv, 0)), jsHeapPerTab: heaps });
  };
  const addTab = async id => {
    if (mode === 'iframe') await page.evaluate(id => window.__shell.add(id), id); else await app.evaluate((_, id) => globalThis.__spike.addTab(id), id);
    await sleep(2500);
    const f = frames().find(x => (x.url ? x.url() : '').includes(`session=${id}`)); await waitForApp(f);
  };
  const runQuery = async id => { const f = frames().find(x => x.url().includes(`session=${id}`)); const p = mode === 'iframe' ? page : f; if (mode === 'iframe') await page.evaluate(i => window.__shell.select(i), ['a', 'b', 'c'].indexOf(id)); else await app.evaluate((_, i) => globalThis.__spike.select(i), ['a', 'b', 'c'].indexOf(id)); await sleep(400); await loadQuery(p, f); await executeNoFocus(f); await sleep(2500); };
  await waitForApp(frames()[0]);
  await snap('1 tab, app loaded');
  await runQuery('a'); await snap('1 tab, 5000 rows in it');
  await addTab('b'); await snap('2 tabs, b idle');
  await runQuery('b'); await snap('2 tabs, 5000 rows in both');
  await addTab('c'); await snap('3 tabs, c idle');
  await runQuery('c'); await snap('3 tabs, 5000 rows in all');
  console.log(JSON.stringify(out));
} finally { await close(); }
