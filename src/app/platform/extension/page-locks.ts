import { InjectionToken } from '@angular/core';

/** The Web Locks of the extension: all its pages share them, and a closed page frees its own */
export type PageLocks = Pick<LockManager, 'request' | 'query'>;

export const PAGE_LOCKS = new InjectionToken<PageLocks>('PAGE_LOCKS', {
  providedIn: 'root',
  factory: () => navigator.locks
});
