import { Observable, concat, of, switchMap, take, catchError } from 'rxjs';
import { ValidationResult, couldNotCheck } from '../../../models/validation-result';

/**
 * A server check that could not be made says so (`couldNotCheck`) and makes the check again the next
 * time `retryOn$` emits (the `changes$` of a metadata service: environment, Reload, completed sign-in).
 * Another failure says so again and waits for the next change: no timers, no loop.
 */
export function retryAfterChange(check: () => Observable<ValidationResult>, retryOn$: Observable<unknown>): Observable<ValidationResult> {
  const attempt = (): Observable<ValidationResult> => check().pipe(
    catchError(error => concat(of(couldNotCheck(error)), retryOn$.pipe(take(1), switchMap(attempt))))
  );
  return attempt();
}
