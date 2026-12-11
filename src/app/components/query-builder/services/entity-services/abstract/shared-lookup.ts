import { Observable, shareReplay, takeUntil } from 'rxjs';

/**
 * Makes a metadata lookup safe to call on every change of a value that is being typed: one stream
 * per key, shared by every caller, that ends with `until$`. The stream follows the environment and
 * reloads by itself, so without a cache it still asks Dataverse once per name, not once per keystroke.
 */
export function sharedLookup<K, T>(lookup: (key: K) => Observable<T>, until$: Observable<unknown>): (key: K) => Observable<T> {
  const streams = new Map<K, Observable<T>>();
  return key => {
    let stream$ = streams.get(key);
    if (!stream$) {
      stream$ = lookup(key).pipe(takeUntil(until$), shareReplay({ bufferSize: 1, refCount: false }));
      streams.set(key, stream$);
    }
    return stream$;
  };
}
