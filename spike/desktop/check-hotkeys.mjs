// PER-230 spike, throwaway. before-input-event on each view: which events reach it. Playwright keys go through CDP, so test sendInputEvent and OS keys.
import { launch, waitForApp, sleep, spikeLog } from './lib.mjs';
import { execFileSync } from 'child_process';
const { app, close } = await launch('views', { tabs: 2 });
try {
  await sleep(4000);
  const pa = app.windows().find(p => p.url().includes('session=a'));
  await waitForApp(pa);
  const mark = async () => (await spikeLog(app)).length;
  const seen = async m => (await spikeLog(app)).slice(m).filter(e => e.kind === 'input-view').map(e => `${e.id}:${e.ctrl ? 'Ctrl+' : ''}${e.key}`);
  let m = await mark();
  await pa.keyboard.press('Control+Equal'); await sleep(300);
  console.log('CDP key via Playwright ->', await seen(m));
  m = await mark();
  await app.evaluate(() => { const c = globalThis.__spike.getView(0); c.focus(); c.sendInputEvent({ type: 'keyDown', keyCode: '=', modifiers: ['control'] }); c.sendInputEvent({ type: 'keyUp', keyCode: '=', modifiers: ['control'] }); });
  await sleep(300);
  console.log('sendInputEvent on tab a ->', await seen(m));
  m = await mark();
  await app.evaluate(() => { const w = globalThis.__spike.win; w.setPosition(40, 40); w.show(); w.focus(); globalThis.__spike.getView(0).focus(); });
  await sleep(600);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^{ADD}')"]);
  await sleep(500);
  console.log('OS key (SendKeys Ctrl+) with tab a focused ->', await seen(m), 'zoom a:', await app.evaluate(() => globalThis.__spike.getView(0).getZoomLevel()));
  m = await mark();
  await app.evaluate(() => { globalThis.__spike.getView(1).focus(); });
  await sleep(300);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^{SUBTRACT}')"]);
  await sleep(500);
  console.log('OS key with tab b focused (b is hidden, bounds 0) ->', await seen(m));
  m = await mark();
  await app.evaluate(() => { globalThis.__spike.select(1); globalThis.__spike.getView(1).focus(); }); await sleep(400);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^{SUBTRACT}')"]);
  await sleep(500);
  console.log('OS key with tab b selected and focused ->', await seen(m), 'zoom a/b:', await app.evaluate(() => [globalThis.__spike.getView(0).getZoomLevel(), globalThis.__spike.getView(1).getZoomLevel()]));
} finally { await close(); }
