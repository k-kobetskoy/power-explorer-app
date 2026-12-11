'use strict';

// A click on the toolbar icon opens the app in a tab of the current window, or switches to the tab that has it

const APP_PAGE = 'index.html';

let opening = null;

chrome.action.onClicked.addListener(() => {
  // Clicks that arrive while the tab is being opened must not open a second one
  opening ??= openApp().finally(() => { opening = null; });
});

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

// Without the "tabs" permission only the addresses of the extension's own pages are readable here, which is
// enough. Unlike runtime.getContexts, this also finds a tab that is still loading or that the browser has
// discarded to save memory. A tab the user has taken to another site does not match
async function findAppTab() {
  const appUrl = chrome.runtime.getURL(APP_PAGE);
  const tabs = await chrome.tabs.query({});
  return tabs.find(tab => (tab.pendingUrl || tab.url)?.startsWith(appUrl));
}
