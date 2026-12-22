// PER-230 spike, throwaway. The real AuthHandler through the parent bridge, and nodeIntegrationInSubFrames with the unchanged trust rule.
import { launch, spikeLog, sleep } from './lib.mjs';
const out = {};
for (const mode of ['real', 'subframes']) {
  const { app, close } = await launch(mode);
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.__shell?.tabs.length === 2, null, { timeout: 15000 });
    await sleep(3500);
    const a = page.frames().find(f => f.url().includes('session=a'));
    const call = fn => a.evaluate(fn).then(v => ({ ok: v }), e => ({ error: String(e.message).slice(0, 160) }));
    out[mode] = {
      childHasOwnWindowElectronBeforeShim: await a.evaluate(() => window.__shimError ?? (window.electron === window.parent.electron ? 'same object as parent (shim)' : 'own object')),
      getActiveAccount: await call(() => window.electron.auth.getActiveAccount()),
      getModels: await call(() => window.electron.environment.getModels()),
      getActive: await call(() => window.electron.environment.getActive()),
      ownBridgeInChildFromParentProxy: await call(() => window.parent.electron.auth.getActiveAccount()),
      mainLogRejections: (await spikeLog(app)).filter(e => e.kind === 'ipc').length
    };
  } finally { await close(); }
}
console.log(JSON.stringify(out, null, 1));
