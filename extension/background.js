'use strict';

// A click on the toolbar icon opens the app in its own window, or brings the open one forward

const APP_PAGE = 'index.html';
// Survives restarts of this service worker; cleared, like the window itself, when the browser closes
const WINDOW_ID_KEY = 'appWindowId';

let opening = null;

chrome.action.onClicked.addListener(() => {
  // Clicks that arrive while the window is being created must not create a second one
  opening ??= openAppWindow().finally(() => { opening = null; });
});

async function openAppWindow() {
  const { [WINDOW_ID_KEY]: windowId } = await chrome.storage.session.get(WINDOW_ID_KEY);

  if (windowId !== undefined) {
    try {
      const { state } = await chrome.windows.get(windowId);
      await chrome.windows.update(windowId, state === 'minimized' ? { state: 'normal', focused: true } : { focused: true });
      return;
    } catch {
      // the window has been closed
    }
  }

  // The size of the desktop app's window
  const created = await chrome.windows.create({ url: APP_PAGE, type: 'popup', width: 1600, height: 1000, focused: true });
  await chrome.storage.session.set({ [WINDOW_ID_KEY]: created.id });
}
