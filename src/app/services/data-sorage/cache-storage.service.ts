import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, distinctUntilChanged, pairwise, skip } from 'rxjs';
import { MetadataCacheSettingsService } from '../metadata-cache-settings.service';
import { SessionStore } from '../session-store';
import { isSameEnvironment } from '../environment-url';
import { AccountInfo } from '../../models/account-info';

/** An entry has no value until the data arrives: its `value` is null. */
const EMPTY_ENTRY = null;

/**
 * An entry that is not kept: it lives while a request for it is in flight, so that equal concurrent
 * requests find the same entry, and leaves the store as soon as a value is put into it.
 */
class TransientEntry<T> extends BehaviorSubject<T | null> {
  constructor(private readonly onValue: () => void) {
    super(EMPTY_ENTRY);
  }

  override next(value: T | null): void {
    super.next(value);
    this.onValue();
  }
}

/** No account yet counts as the same: there is nothing loaded for it to drop. */
export function isSameAccount(previous: AccountInfo | null, next: AccountInfo | null): boolean {
  if (!previous || !next) {
    return !previous;
  }
  // The extension knows the display name only
  const identity = (account: AccountInfo) => account.homeAccountId ?? account.username ?? account.name;
  return identity(previous) === identity(next);
}

@Injectable()
export class CacheStorageService {

  private settings = inject(MetadataCacheSettingsService);

  private items = new Map<string, BehaviorSubject<any>>();
  private transientItems = new Map<string, BehaviorSubject<any>>();

  private readonly versionSubject = new BehaviorSubject<number>(0);
  private readonly pendingSubject = new BehaviorSubject<number>(0);

  /**
   * Changes on every reload. The metadata streams listen to it next to the active environment, so
   * the streams that are open ask for their data again and update in place.
   */
  readonly version$: Observable<number> = this.versionSubject.asObservable();

  /** Number of metadata requests in flight */
  readonly pending$: Observable<number> = this.pendingSubject.asObservable();

  get pending(): number {
    return this.pendingSubject.value;
  }

  constructor() {
    const session = inject(SessionStore);

    // The setting is shared by the tabs, so each tab loads again under the new one
    this.settings.enabled$.pipe(distinctUntilChanged(), skip(1), takeUntilDestroyed())
      .subscribe(() => this.reload());

    // Metadata is kept for one environment: another one drops it, while the same environment
    // published again keeps it. Logging out drops it as well (the environment becomes null)
    session.environment$.pipe(pairwise(), takeUntilDestroyed()).subscribe(([previous, next]) => {
      if (previous && (!next || !isSameEnvironment(previous, next))) {
        this.clear();
      }
    });

    // Another account may have other permissions: what was loaded for the previous one is not kept
    session.account$.pipe(pairwise(), takeUntilDestroyed()).subscribe(([previous, next]) => {
      if (!isSameAccount(previous, next)) {
        this.clear();
      }
    });
  }

  getItem<T>(key: string): BehaviorSubject<T | null> {
    if (!this.settings.enabled) {
      return this.getTransientItem<T>(key);
    }

    let item$: BehaviorSubject<T | null> | undefined = this.items.get(key);
    if (!item$) {
      item$ = new BehaviorSubject<T | null>(EMPTY_ENTRY);
      this.items.set(key, item$);
    }
    return item$;
  }

  setItem<T>(item: T, key: string): void {
    this.getItem<T>(key).next(item);
  }

  /**
   * Forgets everything cached. Subjects handed out earlier keep their value and get nothing new
   * (subscribers do not expect null), so a stream has to ask again to see fresh data: the metadata
   * streams do that when the environment is published or after reload().
   */
  clear(): void {
    this.items.clear();
    this.transientItems.clear();
  }

  /** Forgets everything cached and makes the open metadata streams load their data again. */
  reload(): void {
    this.clear();
    this.versionSubject.next(this.versionSubject.value + 1);
  }

  /** Called when a metadata request starts; the returned function is called when it ends. */
  trackRequest(): () => void {
    this.pendingSubject.next(this.pendingSubject.value + 1);
    let ended = false;
    return () => {
      if (!ended) {
        ended = true;
        this.pendingSubject.next(this.pendingSubject.value - 1);
      }
    };
  }

  private getTransientItem<T>(key: string): BehaviorSubject<T | null> {
    let item$: BehaviorSubject<T | null> | undefined = this.transientItems.get(key);
    if (!item$) {
      const entry = new TransientEntry<T>(() => {
        if (this.transientItems.get(key) === entry) {
          this.transientItems.delete(key);
        }
      });
      item$ = entry;
      this.transientItems.set(key, item$);
    }
    return item$;
  }
}
