import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/** The saved query a tab has, and the revision of it the tab opened or saved last */
export interface SavedQueryLink {
  id: string;
  revision: number;
}

/** Where the query of a tab came from */
@Injectable()
export class SavedQueryLinkState {
  private readonly subject = new BehaviorSubject<SavedQueryLink | null>(null);
  /** Stays while the query is deleted, so Undo brings the tab back to it */
  readonly link$: Observable<SavedQueryLink | null> = this.subject;

  /** The name of the view or file the query was read from, offered when it is saved. Kept until the app closes */
  suggestedName = '';

  get link(): SavedQueryLink | null {
    return this.subject.value;
  }

  set(link: SavedQueryLink | null): void {
    this.subject.next(link && { id: link.id, revision: link.revision });
  }
}
