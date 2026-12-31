import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import type { LinkAliasMode } from '../components/query-builder/core/link-alias';

export const LINK_ALIAS_MODE_STORAGE_KEY = 'power-explorer.link-alias';

/** Owns the setting "Alias of a new link". */
@Injectable({ providedIn: 'root' })
export class LinkAliasModeService {
  private readonly modeSubject = new BehaviorSubject<LinkAliasMode>(this.readStoredMode());

  readonly mode$: Observable<LinkAliasMode> = this.modeSubject.asObservable();

  get mode(): LinkAliasMode {
    return this.modeSubject.value;
  }

  setMode(mode: LinkAliasMode): void {
    try {
      localStorage.setItem(LINK_ALIAS_MODE_STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.modeSubject.next(mode);
  }

  private readStoredMode(): LinkAliasMode {
    try {
      const stored = localStorage.getItem(LINK_ALIAS_MODE_STORAGE_KEY);
      return stored === 'short' || stored === 'table' ? stored : 'none';
    } catch {
      return 'none';
    }
  }
}
