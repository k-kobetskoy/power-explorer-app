import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, combineLatest, filter, map, merge, skip } from 'rxjs';
import { EnvironmentUrls, isSameEnvironment } from '../../../services/environment-url';
import { SessionStore } from '../../../services/session-store';
import { SavedQueryLinkState } from '../saved-queries/saved-query-link';
import { QueryStore } from '../store/query-store';

/** What the row above the query text says about a shared query */
export interface SharedForOffer {
  host: string;
  /** The tab is connected, to another environment */
  connected: boolean;
}

/** The environment the author of the shared query of a tab worked in. Not kept for the next start */
@Injectable()
export class SharedForState {
  private readonly session = inject(SessionStore);
  private readonly shared$ = new BehaviorSubject<EnvironmentUrls | null>(null);

  readonly offer$: Observable<SharedForOffer | null> = combineLatest([this.shared$, this.session.environment$]).pipe(
    map(([shared, current]) => shared && { host: new URL(shared.url).host, connected: !!current }));

  constructor() {
    const store = inject(QueryStore);
    merge(
      // Saved by the user
      inject(SavedQueryLinkState).link$.pipe(filter(link => !!link)),
      // The query is gone
      store.tree$.pipe(skip(1), filter(() => store.isUntouched)),
      // The tab is where the query is for
      combineLatest([this.shared$, this.session.environment$]).pipe(
        filter(([shared, current]) => !!shared && !!current && isSameEnvironment(shared, current)))
    ).pipe(takeUntilDestroyed()).subscribe(() => this.clear());
  }

  set(environment: EnvironmentUrls | null): void {
    this.shared$.next(environment);
  }

  clear(): void {
    if (this.shared$.value) this.shared$.next(null);
  }
}
