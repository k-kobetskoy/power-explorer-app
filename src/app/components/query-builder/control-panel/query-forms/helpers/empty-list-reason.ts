import { Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, map, startWith } from 'rxjs/operators';

/** What a list of entities says when it has nothing to show. */
export type EmptyListReason = 'no-environment' | 'sign-in' | 'loading' | 'load-failed' | 'no-match';

export const SIGN_IN_FOR_COLUMNS = 'Sign in to load the columns.';

/** The sign-in expired before the list arrived. A list that arrived before that is used as usual. */
export function waitsForSignIn$(
  signInNeeded$: Observable<boolean>, list$: Observable<readonly unknown[] | null>
): Observable<boolean> {
  return combineLatest([signInNeeded$, list$.pipe(startWith(null))]).pipe(
    map(([signInNeeded, list]) => signInNeeded && !list?.length),
    distinctUntilChanged()
  );
}

/** What a list of columns says while it waits for the sign-in, and nothing otherwise. */
export function columnsSignInText$(
  signInNeeded$: Observable<boolean>, columns$: Observable<readonly unknown[]>
): Observable<string> {
  return waitsForSignIn$(signInNeeded$, columns$).pipe(map(waits => waits ? SIGN_IN_FOR_COLUMNS : ''));
}

/** The first reason that holds wins: no environment, an expired sign-in, a load in progress, a failed load. */
export function emptyListReason$(
  hasEnvironment$: Observable<boolean>, waitsForSignIn$: Observable<boolean>,
  loading$: Observable<boolean>, failed$: Observable<boolean>
): Observable<EmptyListReason> {
  return combineLatest([hasEnvironment$, waitsForSignIn$, loading$, failed$]).pipe(
    map(([hasEnvironment, waitsForSignIn, loading, failed]): EmptyListReason =>
      !hasEnvironment ? 'no-environment' : waitsForSignIn ? 'sign-in' : loading ? 'loading' : failed ? 'load-failed' : 'no-match'),
    distinctUntilChanged()
  );
}
