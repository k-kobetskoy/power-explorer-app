import { Injectable } from '@angular/core';

export interface TabActions {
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
}

/** What the tab keys do. The host of the tabs fills it in; without a host the keys pass on */
@Injectable({ providedIn: 'root' })
export class TabCommands {
  actions: TabActions | null = null;
}
