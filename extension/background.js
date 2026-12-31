'use strict';

// A click on the toolbar icon opens the app in a tab of the current window, or switches to the tab that has it.
// The page of a share link on the site asks for the same, and hands the link to the app

const APP_PAGE = 'index.html';

// The only site that may send a message, also listed under externally_connectable in the manifest
const SITE = 'https://www.powerexplorer.net';
// The number and the key of a link, as in shared/share-link.ts
const LINK_ID = /^[A-Za-z0-9]{8}$/;
const LINK_KEY = /^[A-Za-z0-9_-]{22}$/;
// The page of the site waits 15 s for the answer
const DELIVERY_LIMIT_MS = 14_000;
const RETRY_MS = 200;

let opening = null;

chrome.action.onClicked.addListener(() => void showApp());

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  if (sender.origin !== SITE) return false;

  if (message?.type === 'ping') {
    sendResponse({ type: 'pong', version: chrome.runtime.getManifest().version });
    return false;
  }

  const { type, id, key } = message ?? {};
  if (type !== 'open-shared-query' || typeof id !== 'string' || typeof key !== 'string'
    || !LINK_ID.test(id) || !LINK_KEY.test(key)) {
    return false;
  }

  void deliver(id, key).then(ok => sendResponse({ ok }));
  // The answer comes later
  return true;
});

// Clicks and links that arrive while the tab is being opened must not open a second one
function showApp() {
  opening ??= openApp().finally(() => { opening = null; });
  return opening;
}

async function openApp() {
  const tab = await findAppTab();

  if (!tab) {
    await chrome.tabs.create({ url: APP_PAGE });
    return;
  }

  await chrome.tabs.update(tab.id, { active: true });
  const { state } = await chrome.windows.get(tab.windowId);
  await chrome.windows.update(tab.windowId, state === 'minimized' ? { state: 'normal', focused: true } : { focused: true });
}

// True once the app has taken the link. A tab that was just opened or reloaded does not listen yet, so the
// message is sent again until the limit. Nothing is logged: the message holds the key
async function deliver(id, key) {
  const limit = new Promise(resolve => setTimeout(resolve, DELIVERY_LIMIT_MS, false));
  let expired = false;
  const sending = sendToApp(id, key, () => expired).catch(() => false);
  const taken = await Promise.race([sending, limit]);
  expired = true;
  return taken;
}

async function sendToApp(id, key, expired) {
  await showApp();
  while (!expired()) {
    // Asked each time: the tab may be gone, or have a new id after the browser reloaded it
    const tab = await findAppTab();
    if (tab) {
      // Rejects while no page of the extension listens
      const answer = await chrome.runtime.sendMessage({ type: 'shared-query', tabId: tab.id, id, key })
        .catch(() => undefined);
      if (answer?.ok === true) return true;
    }
    await new Promise(resolve => setTimeout(resolve, RETRY_MS));
  }
  return false;
}

// Without the "tabs" permission only the addresses of the extension's own pages are readable here, which is
// enough. Unlike runtime.getContexts, this also finds a tab that is still loading or that the browser has
// discarded to save memory. A tab the user has taken to another site does not match
async function findAppTab() {
  const appUrl = chrome.runtime.getURL(APP_PAGE);
  const tabs = await chrome.tabs.query({});
  return tabs.find(tab => (tab.pendingUrl || tab.url)?.startsWith(appUrl));
}
