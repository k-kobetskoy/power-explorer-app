import { Injectable } from '@angular/core';
import { isSessionId } from '../../../shared/sessions';
import type { SavedQueryLink } from '../components/query-builder/saved-queries/saved-query-link';

/** What is kept of a tab for the next start. Who it is connected to is in the record of its session */
export interface SavedTab {
  position: number;
  /** When the tab was last on screen: the latest one is shown at start */
  shownAt: number;
  screen: 'start' | 'builder';
  /** The query as FetchXML, empty while it is the one a new tab starts with */
  xml: string;
  /** The text of the XML editor that was not parsed */
  unparsed?: string;
  savedQuery?: SavedQueryLink;
}

// One key per tab: two pages of the extension would overwrite a shared list of each other
export const SAVED_TAB_PREFIX = 'pe-tab:';

function toSavedTab(stored: string | null): SavedTab | null {
  let value: Partial<SavedTab> | null;
  try {
    value = JSON.parse(stored ?? 'null');
  } catch {
    // Never logged: the message of the error quotes the text, which holds the query
    return null;
  }

  const { position, shownAt, screen, xml, unparsed, savedQuery } = value ?? {};
  const valid = Number.isFinite(position) && Number.isFinite(shownAt) && (screen === 'start' || screen === 'builder')
    && typeof xml === 'string' && (unparsed === undefined || typeof unparsed === 'string');
  // A link that cannot be read is dropped, the tab and its query stay
  const linked = typeof savedQuery?.id === 'string' && Number.isFinite(savedQuery.revision);
  return valid
    ? {
      position, shownAt, screen, xml, ...(unparsed !== undefined && { unparsed }),
      ...(linked && { savedQuery: { id: savedQuery!.id, revision: savedQuery!.revision } })
    } as SavedTab
    : null;
}

/** The saved tabs in `localStorage`, by session id. It is synchronous, so the last change is written as the page closes */
@Injectable({ providedIn: 'root' })
export class TabStorage {
  private failureReported = false;

  /** In the order of the tabs. An entry that cannot be read is removed */
  read(): Map<string, SavedTab> {
    const tabs: [string, SavedTab][] = [];
    try {
      const keys = Object.keys(localStorage).filter(key => key.startsWith(SAVED_TAB_PREFIX));
      for (const key of keys) {
        const id = key.slice(SAVED_TAB_PREFIX.length);
        const tab = isSessionId(id) ? toSavedTab(localStorage.getItem(key)) : null;
        if (tab) {
          tabs.push([id, tab]);
        } else {
          localStorage.removeItem(key);
        }
      }
    } catch (error) {
      console.warn('Could not read the saved tabs:', (error as Error)?.name);
    }
    return new Map(tabs.sort(([, first], [, second]) => first.position - second.position));
  }

  write(id: string, tab: SavedTab): void {
    const text = JSON.stringify(tab);
    try {
      if (localStorage.getItem(SAVED_TAB_PREFIX + id) !== text) {
        localStorage.setItem(SAVED_TAB_PREFIX + id, text);
      }
    } catch (error) {
      // A full or unavailable storage: the app works on, the tab is not kept
      if (!this.failureReported) {
        this.failureReported = true;
        console.warn('Could not save a tab:', (error as Error)?.name);
      }
    }
  }

  remove(id: string): void {
    try {
      localStorage.removeItem(SAVED_TAB_PREFIX + id);
    } catch (error) {
      console.warn('Could not remove a saved tab:', (error as Error)?.name);
    }
  }
}
