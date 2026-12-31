import { EnvironmentInjector, Injectable } from '@angular/core';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';

/** What a session is connected to, for a tab that knows it before the session is read */
export interface TabConnection {
  account: AccountInfo | null;
  environment: EnvironmentModel;
}

/** The query of a tab, or why it cannot be taken: the editor holds unparsed text, or there is no query. */
export type CurrentQuery = { readonly xml: string } | { readonly reason: 'unparsed' | 'none' };

export interface TabActions {
  /** Of the tab on screen */
  currentQuery(): CurrentQuery;
  newTab(): void;
  /** False for the only tab while it is still empty */
  canClose(): boolean;
  closeActive(): void;
  canReopen(): boolean;
  /** Brings back the last closed tab */
  reopen(): void;
  /** The next tab, or the previous one with -1, going round */
  step(by: 1 | -1): void;
  /** The tab at this place, counted from 1 */
  activate(place: number | 'last'): void;
  /** Opens a tab of a session that is connected already. `fill` gets the services of the tab once its page is made */
  openConnected(sessionId: string, connection: TabConnection, fill: (injector: EnvironmentInjector) => void): void;
  /** The same for a tab without an environment, which starts in the builder */
  openUnconnected(fill: (injector: EnvironmentInjector) => void): void;
  /** Lets the user pick the environment of the tab on screen */
  changeEnvironment(): void;
}

/** How a tab, and the tab keys, reach the host of the tabs. The host fills it in; without a host the keys pass on */
@Injectable({ providedIn: 'root' })
export class TabCommands {
  actions: TabActions | null = null;
}
