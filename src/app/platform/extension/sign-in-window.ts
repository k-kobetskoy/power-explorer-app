import { ChromeApi, ChromeTab } from './chrome-api';

const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Opens the sign-in page in its own window and resolves with the redirect address once that window's tab
 * navigates to it. Only this tab is watched: other `localhost` pages, such as the desktop app's own
 * sign-in redirect in the same browser, are never read. Nothing listens at the redirect address.
 */
export async function signInThroughWindow(chrome: ChromeApi, url: string, redirectUri: string, signal: AbortSignal): Promise<string> {
  const window = await chrome.windows.create({ url, type: 'normal', width: 520, height: 720, focused: true });
  const tabId = window?.tabs?.[0]?.id;
  if (tabId == null) {
    throw new Error('Could not open the sign-in window');
  }

  return new Promise<string>((resolve, reject) => {
    let finished = false;

    const finish = (closeTab: boolean, settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      if (closeTab) {
        chrome.tabs.remove(tabId).catch(() => { /* already closed */ });
      }
      settle();
    };
    const read = (address: string | undefined) => {
      if (address?.startsWith(redirectUri)) {
        finish(true, () => resolve(address));
      }
    };
    const onUpdated = (id: number, changeInfo: { url?: string }, tab: ChromeTab) => {
      if (id === tabId) {
        read(changeInfo.url || tab.pendingUrl || tab.url);
      }
    };
    const onRemoved = (id: number) => {
      if (id === tabId) {
        finish(false, () => reject(new Error('The sign-in window was closed')));
      }
    };
    const onAbort = () => finish(true, () => reject(new Error('Sign-in was cancelled')));
    const timer = setTimeout(() => finish(true, () => reject(new Error('Authentication timed out'))), SIGN_IN_TIMEOUT_MS);

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    signal.addEventListener('abort', onAbort);

    if (signal.aborted) {
      onAbort();
      return;
    }
    // With a Microsoft session already in the browser the redirect, or the user closing the window,
    // can happen before the listeners above are in place
    chrome.tabs.get(tabId).then(
      tab => read(tab.pendingUrl || tab.url),
      () => onRemoved(tabId));
  });
}
