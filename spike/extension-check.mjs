// PER-230 spike, throwaway. Items 8 to 11 in Chromium with the built extension (temp profile, no sign-in, no network). Run from the repo root.
import { chromium } from '@playwright/test';
import fs from 'fs'; import os from 'os'; import path from 'path';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = {};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-spike-ext-'));

function makeExtension(name, alwaysNew) {
  const dir = path.join(tmp, name);
  fs.cpSync('dist-extension', dir, { recursive: true });
  const bg = path.join(dir, 'background.js');
  let src = fs.readFileSync(bg, 'utf8');
  // Spike only: a toolbar click cannot be sent from the test, so a message runs the same openApp()
  if (alwaysNew) src = src.replace('const tab = await findAppTab();', 'const tab = undefined;');
  src += '\nchrome.runtime.onMessage.addListener((m, s, reply) => { if (m === "spike-click") { openApp().then(() => reply(true)); return true; } });\n';
  fs.writeFileSync(bg, src);
  return dir;
}

async function run(name, alwaysNew) {
  const dir = makeExtension(name, alwaysNew);
  const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile-' + name), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const appPages = () => ctx.pages().filter(p => p.url().startsWith(`chrome-extension://${id}/index.html`));
  const res = {};

  // item 8: the toolbar click path, run through a message
  const first = await ctx.newPage(); await first.goto(`chrome-extension://${id}/index.html`);
  await first.locator('.cm-content, app-root').first().waitFor({ timeout: 20000 }).catch(() => {});
  const click = () => first.evaluate(() => new Promise(r => chrome.runtime.sendMessage('spike-click', r)));
  await click(); await sleep(1200);
  res.item8 = { alwaysNew, appTabsAfterFirstClick: appPages().length };
  await click(); await sleep(1200);
  res.item8.appTabsAfterSecondClick = appPages().length;
  res.item8.secondTabBooted = appPages().length > 1 ? await appPages()[1].locator('app-root').first().waitFor({ timeout: 15000 }).then(() => true, () => false) : null;

  if (alwaysNew) {
    const [t1, t2] = [appPages()[0], appPages()[1]];
    // item 9: session id in sessionStorage of its own tab
    const sid = p => p.evaluate(() => { let v = sessionStorage.getItem('spike-session'); if (!v) { v = crypto.randomUUID(); sessionStorage.setItem('spike-session', v); } return v; });
    const id1 = await sid(t1), id2 = await sid(t2);
    await t1.reload(); await t1.waitForLoadState('domcontentloaded');
    const id1After = await t1.evaluate(() => sessionStorage.getItem('spike-session'));
    // a duplicated tab copies sessionStorage
    const tabId = await t1.evaluate(() => new Promise(r => chrome.tabs.getCurrent(t => r(t.id))));
    const known = [...appPages()];
    const dup = await sw.evaluate(async tabId => (await chrome.tabs.duplicate(tabId)).id, tabId);
    await sleep(1500);
    const dupPage = appPages().find(p => !known.includes(p));
    const idDup = dupPage ? await dupPage.evaluate(() => sessionStorage.getItem('spike-session')) : null;
    // window.open from an extension page copies it too
    const opened = ctx.waitForEvent('page');
    await t2.evaluate(() => window.open(location.href, '_blank'));
    const popup = await opened; await popup.waitForLoadState('domcontentloaded');
    const idOpen = await popup.evaluate(() => sessionStorage.getItem('spike-session'));
    // a link opened by the background (chrome.tabs.create) starts empty
    await sw.evaluate(() => chrome.tabs.create({ url: 'index.html' })); await sleep(1200);
    const created = appPages().find(p => ![...known, dupPage, popup].includes(p));
    const idCreated = created ? await created.evaluate(() => sessionStorage.getItem('spike-session')) : 'no page';
    res.item9 = { raw: { id1: id1.slice(0, 8), idDup: idDup?.slice?.(0, 8) ?? idDup, idOpen: idOpen?.slice?.(0, 8) ?? idOpen, idCreated: idCreated?.slice?.(0, 8) ?? idCreated }, differentPerTab: id1 !== id2, survivesReload: id1 === id1After, duplicatedTabHasSameId: idDup === id1, windowOpenHasSameId: idOpen === id2, tabsCreateByBackgroundIsEmpty: idCreated === null };

    // item 10: a key per session in chrome.storage.session
    await t1.evaluate(id => chrome.storage.session.set({ ['auth:' + id]: { refreshToken: 'made-up-1', account: { name: 'User One' } } }), id1);
    await t2.evaluate(id => chrome.storage.session.set({ ['auth:' + id]: { refreshToken: 'made-up-2', account: { name: 'User Two' } } }), id2);
    const read = (p, id) => p.evaluate(async id => (await chrome.storage.session.get('auth:' + id))['auth:' + id]?.account.name, id);
    const changed = t1.evaluate(() => new Promise(r => chrome.storage.onChanged.addListener((c, area) => r(Object.keys(c).join(',') + '@' + area))));
    await t2.evaluate(id => chrome.storage.session.set({ ['auth:' + id]: { refreshToken: 'made-up-2b', account: { name: 'User Two' } } }), id2);
    res.item10 = { tab1Reads: await read(t1, id1), tab2Reads: await read(t2, id2), tab1CannotSeeOtherByItsOwnKey: await read(t1, id2) === 'User Two' ? 'it can read the key if it knows it' : 'n/a', otherTabsGetOnChanged: await Promise.race([changed, sleep(3000).then(() => 'no event')]), storageSessionAccessLevelFromExtensionPage: 'works' };
    // current code: one shared key
    await t1.evaluate(() => chrome.storage.session.set({ auth: { refreshToken: 'from-tab-1' } }));
    await t2.evaluate(() => chrome.storage.session.set({ auth: { refreshToken: 'from-tab-2' } }));
    res.item10.currentSharedKeyAfterBothWrite = await t1.evaluate(async () => (await chrome.storage.session.get('auth')).auth.refreshToken);

    // item 11: the sign-in window mechanism from the second tab (no Microsoft page, a local redirect address)
    const mechanism = tab => tab.evaluate(async () => {
      const redirect = 'http://localhost:47615/';
      const w = await chrome.windows.create({ url: redirect + '?code=made-up&state=s', type: 'normal', width: 520, height: 720, focused: true });
      const tabId = w.tabs[0].id;
      const seen = await new Promise(resolve => {
        const t = setTimeout(() => resolve('timeout'), 8000);
        const on = (id, info, tab) => { const u = info.url || tab.pendingUrl || tab.url; if (id === tabId && u?.startsWith(redirect)) { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(u); } };
        chrome.tabs.onUpdated.addListener(on);
        chrome.tabs.get(tabId).then(tb => { const u = tb.pendingUrl || tb.url; if (u?.startsWith(redirect)) { clearTimeout(t); resolve(u); } });
      });
      await chrome.tabs.remove(tabId).catch(() => { });
      return { windowType: w.type, redirectSeen: seen };
    });
    res.item11 = { fromSecondTab: await mechanism(t2), fromFirstTab: await mechanism(t1) };
    // both tabs on the page at once: two concurrent windows
    const both = await Promise.all([mechanism(t1), mechanism(t2)]);
    res.item11.concurrentFromBothTabs = both.map(b => b.redirectSeen.slice(0, 40));
  }
  await ctx.close();
  return res;
}

try {
  out.original = await run('orig', false);
  out.changedToAlwaysNew = await run('new', true);
  console.log(JSON.stringify(out, null, 1));
  fs.mkdirSync('spike/results', { recursive: true });
  fs.writeFileSync('spike/results/extension.json', JSON.stringify(out, null, 1));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
