// One-off spike (PER-39): can an MV3 extension sign in to Dataverse with the
// desktop app's public client ID and an http://localhost redirect?
// The auth-code + PKCE + tabs.onUpdated pattern follows PDAC (MIT):
// https://github.com/wyattdave/pdac (chrome-ext/src/auth.js)
'use strict';

const CLIENT_ID = '51f81489-12ee-4a9e-aaae-a2591f45987d';
const REDIRECT_PORT = 47615; // Entra ignores the port for localhost redirects
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/`;
const DISCO_ORIGIN = 'https://globaldisco.crm.dynamics.com';
const DNR_RULE_ID = 1001;
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;

// In-memory only, never written to disk.
let discoRefreshToken = null;
let discoAccessToken = null;
let envRefreshToken = null;
let envAccessToken = null;

const steps = {}; // step number -> { title, lines[] }

const $ = id => document.getElementById(id);

// ---------- masking and reporting ----------

// Anything that can identify a user, tenant or organization is replaced.
function mask(text) {
  return String(text == null ? '' : text)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<guid>')
    .replace(/[^\s@'"<>]+@[^\s@'"<>]+\.[^\s@'"<>]+/g, '<email>')
    .replace(/'[^']*'/g, "'<x>'") // quoted tenant / organization names in Entra errors
    .replace(/[a-z0-9-]+\.onmicrosoft\.com/gi, '<tenant>.onmicrosoft.com')
    .replace(/https:\/\/(?!globaldisco\.)[a-z0-9-]+\.crm\d*\.dynamics\.com/gi, 'https://<org>.crm.dynamics.com')
    .replace(/(Trace ID|Correlation ID|Timestamp):.*$/gim, '$1: <omitted>');
}

function browserInfo() {
  const ua = navigator.userAgent;
  const edge = ua.match(/Edg\/([\d.]+)/);
  if (edge) return `Edge ${edge[1]}`;
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  return chrome ? `Chrome ${chrome[1]}` : mask(ua);
}

function record(step, title, lines) {
  steps[step] = { title, lines: lines.map(mask) };
  renderReport();
}

function reportText() {
  const out = [`PER-39 auth spike report`, `browser: ${browserInfo()}`, `redirect: ${REDIRECT_URI}`];
  Object.keys(steps).sort().forEach(k => {
    out.push('', `== ${steps[k].title} ==`, ...steps[k].lines);
  });
  return out.join('\n');
}

function renderReport() {
  $('report').textContent = Object.keys(steps).length ? reportText() : 'Пока пусто.';
}

// ---------- inputs ----------

function readEnv() {
  const raw = $('env').value.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.crm\d*\.dynamics\.com$/i.test(raw)) {
    throw new Error('Адрес окружения должен быть вида https://<org>.crm*.dynamics.com');
  }
  return raw;
}

const authority = () => $('authority').value;
const stripOrigin = () => $('stripOrigin').checked;

// ---------- PKCE ----------

function base64Url(bytes) {
  let s = '';
  bytes.forEach(b => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(byteCount) {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteCount)));
}

async function codeChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

// ---------- Origin removal (declarativeNetRequest session rule) ----------

async function addOriginRule() {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [DNR_RULE_ID],
    addRules: [{
      id: DNR_RULE_ID,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
      condition: {
        requestDomains: ['login.microsoftonline.com'],
        urlFilter: '/oauth2/v2.0/token',
        initiatorDomains: [chrome.runtime.id],
        requestMethods: ['post'],
        resourceTypes: ['xmlhttprequest', 'other']
      }
    }]
  });
}

async function removeOriginRule() {
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [DNR_RULE_ID] });
}

// POST to the token endpoint; the Origin rule is active only around this call.
async function tokenRequest(params, opts = { strip: stripOrigin(), authority: authority() }) {
  const strip = opts.strip;
  const url = `https://login.microsoftonline.com/${opts.authority}/oauth2/v2.0/token`;
  if (strip) await addOriginRule();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params)
    });
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON body */ }
    return { status: res.status, body: body || {} };
  } finally {
    if (strip) await removeOriginRule();
  }
}

function tokenLines(r) {
  const b = r.body;
  const lines = [`http: ${r.status}`];
  if (b.access_token) {
    lines.push(`scope: ${b.scope}`);
    lines.push(`expires_in: ${b.expires_in}`);
    if (b.ext_expires_in != null) lines.push(`ext_expires_in: ${b.ext_expires_in}`);
    lines.push(`refresh_token_issued: ${!!b.refresh_token}`);
    lines.push(`refresh_token_expires_in: ${b.refresh_token_expires_in != null ? b.refresh_token_expires_in : 'not returned'}`);
  } else {
    const desc = String(b.error_description || '');
    const aadsts = (desc.match(/AADSTS\d+/) || ['none'])[0];
    lines.push(`error: ${b.error || 'none'}`);
    lines.push(`aadsts: ${aadsts}`);
    lines.push(`description: ${desc.split(/\r?\n/)[0]}`);
  }
  return lines;
}

function commonLines(opts = { strip: stripOrigin(), authority: authority() }) {
  return [`authority: ${opts.authority}`, `origin_header_removed: ${opts.strip}`];
}

// ---------- step 1: sign in ----------

function openSignInWindow(url) {
  return new Promise((resolve, reject) => {
    chrome.windows.create({ url, type: 'normal', width: 520, height: 720, focused: true }, win => {
      if (chrome.runtime.lastError || !win) {
        reject(new Error(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'window not created'));
        return;
      }
      resolve(win);
    });
  });
}

// Resolves with the redirect URL seen on this one tab only (never a global listener).
function waitForRedirect(tabId, windowId) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.windows.onRemoved.removeListener(onRemoved);
    };
    const onUpdated = (id, changeInfo, tab) => {
      if (id !== tabId) return;
      const url = changeInfo.url || tab.pendingUrl || tab.url || '';
      if (url.startsWith(REDIRECT_URI.slice(0, -1))) {
        cleanup();
        chrome.windows.remove(windowId).catch(() => {});
        resolve(url);
      }
    };
    const onRemoved = id => {
      if (id === windowId) { cleanup(); reject(new Error('Окно входа закрыто до завершения')); }
    };
    timer = setTimeout(() => {
      cleanup();
      chrome.windows.remove(windowId).catch(() => {});
      reject(new Error('Таймаут ожидания входа'));
    }, SIGN_IN_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.windows.onRemoved.addListener(onRemoved);
  });
}

async function signIn() {
  const title = '1. Sign in (auth code + PKCE, desktop client ID)';
  // Read the inputs once so the report matches the requests actually sent.
  const opts = { strip: stripOrigin(), authority: authority() };
  const base = commonLines(opts);
  discoRefreshToken = discoAccessToken = envRefreshToken = envAccessToken = null;

  const verifier = randomString(48);
  const state = randomString(16);
  const scope = `${DISCO_ORIGIN}/user_impersonation offline_access`;
  const authUrl = `https://login.microsoftonline.com/${opts.authority}/oauth2/v2.0/authorize?` + new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    response_mode: 'query',
    scope,
    state,
    code_challenge: await codeChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account'
  });

  record(1, title, [...base, 'status: waiting for sign-in window...']);
  const win = await openSignInWindow(authUrl);
  const tabId = win.tabs && win.tabs[0] ? win.tabs[0].id : undefined;
  if (tabId == null) throw new Error('Не удалось получить вкладку окна входа');

  let redirectUrl;
  try {
    redirectUrl = await waitForRedirect(tabId, win.id);
  } catch (e) {
    record(1, title, [...base, 'redirect_caught: false', `error: ${e.message}`]);
    return;
  }

  const q = new URL(redirectUrl).searchParams;
  const lines = [...base, 'redirect_caught: true'];
  if (q.get('state') !== state) {
    record(1, title, [...lines, 'error: state mismatch']);
    return;
  }
  if (q.get('error')) {
    record(1, title, [...lines, `error: ${q.get('error')}`, `description: ${q.get('error_description') || ''}`.split(/\r?\n/)[0]]);
    return;
  }
  if (!q.get('code')) {
    record(1, title, [...lines, 'error: no code in redirect']);
    return;
  }

  let r;
  try {
    r = await tokenRequest({
      client_id: CLIENT_ID,
      grant_type: 'authorization_code',
      code: q.get('code'),
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      scope
    }, opts);
  } catch (e) {
    record(1, title, [...lines, `fetch_error: ${e.message}`]);
    return;
  }
  if (r.body.access_token) {
    discoAccessToken = r.body.access_token;
    discoRefreshToken = r.body.refresh_token || null;
  }
  record(1, title, [...lines, ...tokenLines(r)]);
}

// ---------- step 2: Global Discovery ----------

async function discovery() {
  const title = '2. Global Discovery';
  if (!discoAccessToken) { record(2, title, ['skipped: no token from step 1']); return; }
  try {
    const res = await fetch(`${DISCO_ORIGIN}/api/discovery/v2.0/Instances`, {
      headers: { Authorization: `Bearer ${discoAccessToken}`, Accept: 'application/json' }
    });
    const lines = [`http: ${res.status}`];
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON */ }
    if (body && Array.isArray(body.value)) lines.push(`environments: ${body.value.length}`);
    else if (body && body.error) lines.push(`error_code: ${body.error.code || 'none'}`);
    record(2, title, lines);
  } catch (e) {
    record(2, title, [`fetch_error: ${e.message}`]);
  }
}

// ---------- step 3: WhoAmI with a token ----------

// Only a JSON body with UserId counts as success: without a session Dataverse
// redirects to the Microsoft sign-in page and fetch ends with 200 + HTML.
function whoAmILines(res, body) {
  const lines = [`http: ${res.status}`, `redirected: ${res.redirected}`];
  let host = '<unparsable>';
  try {
    const h = new URL(res.url).hostname;
    host = h === 'login.microsoftonline.com' ? h
      : /\.dynamics\.com$/i.test(h) ? mask(`https://${h}`).slice(8)
      : '<other>';
  } catch { /* keep placeholder */ }
  lines.push(`final_host: ${host}`);
  if (res.ok && body && typeof body.UserId === 'string') lines.push('whoami: ok (identifiers not shown)');
  else {
    lines.push('whoami: not ok (body is not WhoAmI JSON)');
    if (body && body.error) lines.push(`error_code: ${body.error.code || 'none'}`);
  }
  return lines;
}

async function whoAmIWithToken() {
  const title = '3. WhoAmI with token (refresh_token grant)';
  if (!discoRefreshToken) { record(3, title, ['skipped: no refresh token from step 1']); return; }
  const env = readEnv();
  const lines = commonLines();
  try {
    const r = await tokenRequest({
      client_id: CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: discoRefreshToken,
      scope: `${env}/user_impersonation offline_access`
    });
    lines.push(...tokenLines(r));
    if (!r.body.access_token) { record(3, title, lines); return; }
    envAccessToken = r.body.access_token;
    envRefreshToken = r.body.refresh_token || discoRefreshToken;

    const res = await fetch(`${env}/api/data/v9.2/WhoAmI`, {
      headers: { Authorization: `Bearer ${envAccessToken}`, Accept: 'application/json' }
    });
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON */ }
    lines.push('-- WhoAmI --', ...whoAmILines(res, body));
    record(3, title, lines);
  } catch (e) {
    record(3, title, [...lines, `fetch_error: ${e.message}`]);
  }
}

// ---------- step 4: WhoAmI with cookies (fallback) ----------

async function whoAmIWithCookie() {
  const title = '4. WhoAmI with cookie (credentials: include, no Authorization)';
  const env = readEnv();
  try {
    const res = await fetch(`${env}/api/data/v9.2/WhoAmI`, {
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    let body = null;
    try { body = await res.json(); } catch { /* HTML sign-in page or empty */ }
    record(4, title, whoAmILines(res, body));
  } catch (e) {
    record(4, title, [`fetch_error: ${e.message}`]);
  }
}

// ---------- UI wiring ----------

function bind(id, fn) {
  $(id).addEventListener('click', async () => {
    const btn = $(id);
    btn.disabled = true;
    try {
      await fn();
    } catch (e) {
      alert(mask(e.message));
    } finally {
      btn.disabled = false;
    }
  });
}

bind('btnSignIn', signIn);
bind('btnDisco', discovery);
bind('btnWhoToken', whoAmIWithToken);
bind('btnWhoCookie', whoAmIWithCookie);
bind('btnCopy', async () => {
  await navigator.clipboard.writeText(reportText());
});
bind('btnReset', async () => {
  discoRefreshToken = discoAccessToken = envRefreshToken = envAccessToken = null;
  Object.keys(steps).forEach(k => delete steps[k]);
  renderReport();
});
