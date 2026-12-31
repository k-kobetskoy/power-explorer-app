import { InjectionToken } from '@angular/core';

/** The parts of the `chrome.*` API the extension providers use */
export interface ChromeApi {
  storage: {
    /** Kept in memory until the browser closes */
    session: ChromeStorageArea;
    /** Persisted in the browser profile */
    local: ChromeStorageArea;
  };
  runtime: {
    /** The id of the extension */
    id: string;
    onMessage: ChromeEvent<ChromeMessageListener>;
  };
  windows: {
    create(options: { url: string; type: 'normal' | 'popup'; width: number; height: number; focused: boolean }): Promise<ChromeWindow>;
  };
  tabs: {
    create(options: { url: string }): Promise<ChromeTab>;
    get(tabId: number): Promise<ChromeTab>;
    /** The tab of the page that asks, undefined for a page without one */
    getCurrent(): Promise<ChromeTab | undefined>;
    remove(tabId: number): Promise<void>;
    onUpdated: ChromeEvent<(tabId: number, changeInfo: { url?: string }, tab: ChromeTab) => void>;
    onRemoved: ChromeEvent<(tabId: number) => void>;
  };
}

export interface ChromeMessageSender {
  id?: string;
  /** Set for a page or a script that has a tab, so not for the service worker */
  tab?: ChromeTab;
}

export type ChromeMessageListener = (message: unknown, sender: ChromeMessageSender, respond: (answer: unknown) => void) => void;

export interface ChromeStorageArea {
  /** With null: everything in the area */
  get(key: string | null): Promise<{ [key: string]: any }>;
  set(items: { [key: string]: unknown }): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface ChromeWindow {
  id?: number;
  tabs?: ChromeTab[];
}

export interface ChromeTab {
  id?: number;
  windowId?: number;
  url?: string;
  pendingUrl?: string;
}

export interface ChromeEvent<T extends (...args: any[]) => void> {
  addListener(listener: T): void;
  removeListener(listener: T): void;
}

export const CHROME_API = new InjectionToken<ChromeApi>('CHROME_API', {
  providedIn: 'root',
  factory: () => (globalThis as any).chrome
});
