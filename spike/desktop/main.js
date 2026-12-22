'use strict';
// PER-230 spike, throwaway. Not product code. Run only through spike/desktop/run.mjs.
// Modes (SPIKE_MODE): iframe (shell page + one iframe per tab), subframes (same, with nodeIntegrationInSubFrames),
// views (a WebContentsView per tab + a strip view), real (iframe shell with the real AuthHandler).
// It never touches the default profile: SPIKE_USERDATA is required and becomes userData.

const path = require('path');
const fs = require('fs');
const os = require('os');

const userData = process.env.SPIKE_USERDATA;
if (!userData || !path.isAbsolute(userData) || !userData.toLowerCase().includes('spike')) {
  console.error('SPIKE_USERDATA must be an absolute path of a temporary folder with "spike" in its name');
  process.exit(2);
}

const { app, BrowserWindow, BaseWindow, WebContentsView, Menu, session, protocol, ipcMain } = require('electron');
app.setPath('userData', userData);
app.setPath('sessionData', userData);

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist-electron', 'electron');
const { APP_ENTRY_URL, registerAppScheme, serveAppScheme } = require(path.join(DIST, 'app-protocol.js'));
const { handleTrusted, trustAppPage, isAppPage } = require(path.join(DIST, 'trusted-ipc.js'));
const fake = require('./fake-dataverse.js');

const MODE = process.env.SPIKE_MODE || 'iframe';
const TABS = Number(process.env.SPIKE_TABS || 2);
// A made-up host with the suffix the CSP allows. Every https request is answered in this process, nothing leaves the machine
const FAKE_HOST = 'spike.crm' + ['.dyn', 'amics.com'].join('');
const FAKE_ORIGIN = `https://${FAKE_HOST}`;

const log = [];
globalThis.__spike = { log, guard: contents => guardNavigation(contents), metrics: () => app.getAppMetrics(), windows: () => BrowserWindow.getAllWindows().length };
const note = (kind, data) => { log.push({ t: Date.now(), kind, ...data }); };

trustAppPage(undefined);
registerAppScheme();

const env = { id: '1', friendlyName: 'Spike environment', urlName: 'spike', url: FAKE_ORIGIN, apiUrl: FAKE_ORIGIN };
const account = { name: 'Spike User', username: 'user@example.test', homeAccountId: 'spike-1' };

function prepareBuild() {
  const build = path.join(userData, 'build');
  fs.rmSync(build, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'dist', 'power-explorer'), build, { recursive: true });
  for (const f of ['shell.html', 'shell.js', 'strip.html', 'strip.js', 'bridge-shim.js']) {
    fs.copyFileSync(path.join(__dirname, f), path.join(build, f));
  }
  const index = path.join(build, 'index.html');
  // A classic script before the app: a frame has no preload, so it borrows the top frame's bridge
  fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace('<app-root>', '<script src="./bridge-shim.js"></script><app-root>'));
  return build;
}

function registerFakeBridge() {
  const sender = event => ({ webContentsId: event.sender.id, frameUrl: event.senderFrame?.url, hasParent: !!event.senderFrame?.parent });
  const ok = (name, value) => handleTrusted(name, event => { note('ipc', { channel: name, ...sender(event) }); return typeof value === 'function' ? value(event) : value; });
  ok('getActiveAccount', account);
  ok('getActiveEnvironment', event => ({ success: true, environment: { ...env, friendlyName: `${env.friendlyName} (view ${event.sender.id})` } }));
  ok('getEnvironmentModels', { success: true, environments: [env] });
  ok('setActiveEnvironment', { success: true, environment: env, account });
  ok('getToken', { success: true, accessToken: 'made-up-token' });
  ok('login', { success: true, account });
  ok('signInAccount', { success: true, account });
  ok('logout', { success: true });
  ok('deleteEnvironmentModel', { success: true });
  ok('discoverEnvironments', { success: true, environments: [] });
  ok('open-external', true);
  ok('check-for-updates', null);
}

function registerFakeDataverse() {
  session.defaultSession.protocol.handle('https', request => {
    const url = new URL(request.url);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (url.host !== FAKE_HOST) {
      note('blocked-https', { host: url.host });
      return new Response('Blocked by the spike', { status: 403, headers: cors });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    return new Response(JSON.stringify(fake.answer(request.url)), { status: 200, headers: { ...cors, 'content-type': 'application/json' } });
  });
}

function guardNavigation(contents) {
  // Item 3: will-frame-navigate covers sub-frames, will-navigate does not
  contents.on('will-navigate', event => note('will-navigate', { url: event.url, isMainFrame: event.isMainFrame, allowed: isAppPage(event.url) }));
  contents.on('will-frame-navigate', event => {
    const allowed = isAppPage(event.url);
    note('will-frame-navigate', { url: event.url, isMainFrame: event.isMainFrame, allowed });
    if (!allowed) event.preventDefault();
  });
  contents.setWindowOpenHandler(details => { note('window-open', { url: details.url }); return { action: 'deny' }; });
  contents.on('did-fail-load', (_e, code, desc, url, isMain) => note('did-fail-load', { code, desc, url, isMain }));
  contents.on('render-process-gone', (_e, d) => note('render-process-gone', d));
}

function createIframeWindow(sub) {
  const win = new BrowserWindow({
    width: 1400, height: 900, show: true, title: 'spike',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, nodeIntegrationInSubFrames: sub, preload: path.join(DIST, 'preload.js') }
  });
  guardNavigation(win.webContents);
  win.webContents.on('before-input-event', (_e, input) => { if (input.type === 'keyDown') note('input-shell', { key: input.key }); });
  win.loadURL(`${APP_ENTRY_URL}shell.html?tabs=${TABS}`);
  globalThis.__spike.win = win;
  return win;
}

// Variant C': one WebContentsView per tab, one more for the strip
function createViewsWindow() {
  const win = new BaseWindow({ width: 1400, height: 900, show: true, title: 'spike' });
  const STRIP = 40;
  const tabs = [];
  const make = url => {
    const view = new WebContentsView({ webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, preload: path.join(DIST, 'preload.js') } });
    guardNavigation(view.webContents);
    view.webContents.setZoomMode('isolated');
    view.webContents.on('before-input-event', (_e, input) => { if (input.type === 'keyDown') note('input-view', { id: view.webContents.id, key: input.key, ctrl: input.control }); });
    view.webContents.loadURL(url);
    return view;
  };
  const layout = () => {
    const [w, h] = win.getContentSize();
    tabs.forEach((t, i) => { t.view.setBounds(i === globalThis.__spike.active ? { x: 0, y: STRIP, width: w, height: h - STRIP } : { x: 0, y: STRIP, width: 0, height: 0 }); t.view.setVisible(i === globalThis.__spike.active); });
    if (globalThis.__spike.stripExpanded) strip.setBounds({ x: 0, y: 0, width: w, height: h }); else strip.setBounds({ x: 0, y: 0, width: w, height: STRIP });
  };
  const strip = make(`${APP_ENTRY_URL}strip.html`);
  strip.setBackgroundColor('#00000000');
  globalThis.__spike.active = 0;
  globalThis.__spike.stripExpanded = false;
  globalThis.__spike.addTab = id => {
    const view = make(`${APP_ENTRY_URL}?session=${id}`);
    tabs.push({ id, view });
    win.contentView.addChildView(view);
    win.contentView.addChildView(strip);
    layout();
    return view.webContents.id;
  };
  globalThis.__spike.select = i => { globalThis.__spike.active = i; layout(); };
  globalThis.__spike.expandStrip = on => { globalThis.__spike.stripExpanded = on; layout(); };
  globalThis.__spike.tabs = () => tabs.map(t => ({ id: t.id, webContentsId: t.view.webContents.id, pid: t.view.webContents.getOSProcessId() }));
  globalThis.__spike.stripId = () => strip.webContents.id;
  globalThis.__spike.getView = i => tabs[i].view.webContents;
  globalThis.__spike.popupNative = () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Spike User, Spike environment', enabled: false }, { type: 'separator' },
      { label: 'Switch user' }, { label: 'Switch environment' }, { label: 'Sign out of this tab' }
    ]);
    globalThis.__spike.nativeMenu = menu;
    menu.popup({ window: win, x: 60, y: 44 });
  };
  globalThis.__spike.closeNative = () => globalThis.__spike.nativeMenu?.closePopup(win);
  win.contentView.addChildView(strip);
  win.on('resize', layout);
  layout();
  for (let i = 0; i < TABS; i++) globalThis.__spike.addTab(String.fromCharCode(97 + i));
  globalThis.__spike.win = win;
  return win;
}

app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  const build = prepareBuild();
  registerFakeDataverse();
  serveAppScheme(build);

  if (MODE === 'real') {
    const AuthHandler = require(path.join(DIST, 'auth-handler.js')).default;
    const win = createIframeWindow(false);
    globalThis.__spike.auth = new AuthHandler(win);
  } else {
    registerFakeBridge();
    if (MODE === 'views') createViewsWindow();
    else createIframeWindow(MODE === 'subframes');
  }
  app.on('web-contents-created', (_e, contents) => note('web-contents-created', { id: contents.id, type: contents.getType() }));
  note('ready', { mode: MODE, os: os.platform(), electron: process.versions.electron, chrome: process.versions.chrome });
});
