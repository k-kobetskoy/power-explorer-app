import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  BehaviorSubject, EMPTY, Observable, Subject, catchError, combineLatest, defer, distinctUntilChanged, expand, filter, finalize,
  map, merge, reduce, shareReplay, skip, startWith, switchMap, tap, throwError, of
} from 'rxjs';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { SessionStore } from 'src/app/services/session-store';

/** One kind of metadata, and how to ask Dataverse for it and read the answer. */
export interface MetadataRequest<R, T> {
  /** The kind of data (`CacheKeys`); with `parts` it makes the cache key */
  kind: string;
  /** What the data is about, for example the entity name. Case does not matter. */
  parts?: string[];
  url: (environmentUrl: string) => string;
  map: (response: R) => T;
  /** The answer is a list that can be longer than one page: every `@odata.nextLink` is followed and the rows are joined. */
  allPages?: boolean;
  /** What there is to give while no environment is active */
  empty: T;
  /**
   * The spinner of this call: true while the request is on its way, false once there is an answer,
   * a failure, or nothing to wait for. Owned by whoever shows it, so one form does not turn off another's.
   */
  loading?: Subject<boolean>;
  /** Called once per failed request, however many callers share it */
  onError?: (error: unknown, environmentUrl: string) => void;
}

interface ListPage {
  value: unknown[];
  '@odata.nextLink'?: string;
}

/**
 * Loads metadata for the metadata services: the cache key, one request for equal concurrent calls,
 * the environment and reload triggers, and the error rule.
 *
 * The stream of a call follows the environment, Reload and a completed sign-in, so it sends its
 * request again when one of them happens. When a sign-in is required the stream waits silently and
 * asks again after the sign-in. Any other error reaches the caller, which decides what it means
 * (a form shows an empty list, a validator says it could not check).
 */
@Injectable()
export class MetadataLoader {
  private readonly httpClient = inject(HttpClient);
  private readonly cache = inject(CacheStorageService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly inFlightByEntry = new WeakMap<BehaviorSubject<unknown>, Observable<unknown>>();

  /**
   * Emits when something that a metadata stream follows changes (not on subscribing). A stream that
   * ended with an error is started again by it.
   */
  readonly changes$: Observable<unknown> = merge(
    this.session.environment$.pipe(map(environment => environment?.url ?? null), distinctUntilChanged(), skip(1)),
    this.cache.version$.pipe(skip(1)),
    this.session.signInCompleted$
  );

  /** Without an environment the metadata streams are empty, which says nothing about a name being wrong. */
  get hasActiveEnvironment(): boolean {
    return !!this.session.environment;
  }

  load<R, T>(request: MetadataRequest<R, T>): Observable<T> {
    // null when there is no active environment: the streams must let go of the data of the previous one
    return combineLatest([
      this.session.environment$.pipe(map(environment => environment?.url ?? null), distinctUntilChanged()),
      this.cache.version$,
      this.session.signInCompleted$.pipe(startWith(undefined))
    ]).pipe(
      switchMap(([environmentUrl]) => this.fetch(request, environmentUrl))
    );
  }

  private fetch<R, T>(request: MetadataRequest<R, T>, environmentUrl: string | null): Observable<T> {
    const { loading } = request;

    if (!environmentUrl) {
      loading?.next(false);
      return of(request.empty);
    }

    const entry = this.cache.getItem<T>(cacheKey(environmentUrl, request));
    if (entry.value) {
      loading?.next(false);
      return entry.pipe(filter((data): data is T => data !== null));
    }

    loading?.next(true);
    return this.coalesce(entry, defer(() => this.get<R>(request.url(environmentUrl), request.allPages)).pipe(
      this.track(),
      map(request.map),
      tap({
        next: data => entry.next(data),
        error: error => request.onError?.(error, environmentUrl)
      }),
      // Shared requests run on without subscribers: a closed tab ends them here
      takeUntilDestroyed(this.destroyRef)
    )).pipe(
      tap(() => loading?.next(false)),
      catchError(error => {
        loading?.next(false);
        // The stream goes on and sends the request again after the sign-in
        return error instanceof RequestNotSentError && error.signInRequired ? EMPTY : throwError(() => error);
      })
    );
  }

  private get<R>(url: string, allPages?: boolean): Observable<R> {
    if (!allPages) return this.httpClient.get<R>(url);

    return this.httpClient.get<ListPage>(url).pipe(
      expand(page => page['@odata.nextLink'] ? this.httpClient.get<ListPage>(page['@odata.nextLink']) : EMPTY),
      reduce((rows: unknown[], page) => rows.concat(page.value), []),
      map(value => ({ value }) as R));
  }

  /** Counts the request among the metadata requests in flight, which the Reload button waits for. */
  private track<T>() {
    return (source: Observable<T>) => defer(() => {
      const end = this.cache.trackRequest();
      return source.pipe(finalize(end));
    });
  }

  /**
   * Equal requests made at the same time are sent once. Keyed by the cache entry, not its name: after
   * the cache is cleared a new request is sent, and a late response to the old one does not get into the cache.
   * A failed request is not kept, so the next call sends a new one.
   */
  private coalesce<T>(entry: BehaviorSubject<T | null>, request$: Observable<T>): Observable<T> {
    let shared$ = this.inFlightByEntry.get(entry) as Observable<T>;
    if (!shared$) {
      shared$ = request$.pipe(
        finalize(() => this.inFlightByEntry.delete(entry)),
        shareReplay({ bufferSize: 1, refCount: false })
      );
      this.inFlightByEntry.set(entry, shared$);
    }
    return shared$;
  }
}

/** Environment, kind and the parts in lower case, joined by a character that logical names do not have. */
function cacheKey(environmentUrl: string, { kind, parts = [] }: Pick<MetadataRequest<unknown, unknown>, 'kind' | 'parts'>): string {
  const environment = environmentUrl.replace(/[^a-zA-Z0-9]/g, '_');
  return [environment, kind, ...parts.map(part => part.trim().toLowerCase())].join('|');
}
