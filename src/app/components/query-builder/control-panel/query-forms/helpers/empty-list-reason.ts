import { Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';

/** What a list of entities says when it has nothing to show. */
export type EmptyListReason = 'no-environment' | 'loading' | 'load-failed' | 'no-match';

/** The first reason that holds wins: no environment, a load in progress, a failed load. */
export function emptyListReason$(
  hasEnvironment$: Observable<boolean>, loading$: Observable<boolean>, failed$: Observable<boolean>
): Observable<EmptyListReason> {
  return combineLatest([hasEnvironment$, loading$, failed$]).pipe(
    map(([hasEnvironment, loading, failed]): EmptyListReason =>
      !hasEnvironment ? 'no-environment' : loading ? 'loading' : failed ? 'load-failed' : 'no-match'),
    distinctUntilChanged()
  );
}
