// PER-230 spike, throwaway. node freeze.mjs <iframe|views> [rows]
import { launch, waitForApp, sleep, metrics } from './lib.mjs';
import { loadQuery, executeNoFocus, installProbe, resetProbe, readProbe } from './common-checks.mjs';
const mode = process.argv[2] || 'iframe', rows = process.argv[3];
const { app, close } = await launch(mode, { rows });
const out = { mode, rows: rows || 5000 };
try {
  let page, a, b, select, keyboardB;
  if (mode === 'iframe') {
    page = await app.firstWindow();
    await page.waitForFunction(() => window.__shell?.tabs.length === 2, null, { timeout: 15000 });
    a = page.frames().find(f => f.url().includes('session=a')); b = page.frames().find(f => f.url().includes('session=b'));
    select = i => page.evaluate(i => window.__shell.select(i), i); keyboardB = page.keyboard;
    var pageA = page, pageB = page;
  } else {
    await sleep(3000);
    const w = app.windows(); a = w.find(p => p.url().includes('session=a')); b = w.find(p => p.url().includes('session=b'));
    select = i => app.evaluate((_, i) => globalThis.__spike.select(i), i); keyboardB = b.keyboard;
    var pageA = a, pageB = b;
  }
  await waitForApp(a); await waitForApp(b);
  await select(0); await sleep(300);
  await loadQuery(pageA, a);
  await executeNoFocus(a); await sleep(2500);
  await a.locator('#rows-per-page').click().catch(() => {}); await sleep(200);
  await a.getByRole('option', { name: '100' }).click().catch(() => {}); await sleep(300);
  await select(1); await sleep(500);
  await installProbe(b);
  const typeInB = async (n = 80) => { await b.locator('.cm-content').click(); await resetProbe(b); const t = keyboardB.type('x'.repeat(n), { delay: 15 }); return t; };

  let t = await typeInB(); await t; await sleep(200);
  out.baseline = await readProbe(b);

  t = await typeInB();
  for (let i = 0; i < 3; i++) { await sleep(150); await executeNoFocus(a); }
  await t; await sleep(1500);
  out.aExecutes3Times = await readProbe(b);

  t = await typeInB();
  await sleep(150);
  await a.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.includes('Raw JSON'))?.click());
  await t; await sleep(2500);
  out.aOpensRawJson = await readProbe(b);
  out.aRawJsonLines = await a.evaluate(() => document.querySelectorAll('.cm-line').length).catch(() => null);

  // The same total work in A, but A visible and B the one in the background: how long A itself is blocked is not the point; skip
  out.metrics = await metrics(app);
  console.log(JSON.stringify(out));
} finally { await close(); }
