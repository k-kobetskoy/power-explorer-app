import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export const DUPLICATE_ATTRIBUTES_STORAGE_KEY = 'power-explorer.duplicate-attributes';

/** mark: a duplicate gets a warning icon in the tree; hide: the same, and taken names also leave the lists */
export type DuplicateAttributesMode = 'mark' | 'hide';

export const DEFAULT_DUPLICATE_ATTRIBUTES_MODE: DuplicateAttributesMode = 'mark';

function isMode(value: unknown): value is DuplicateAttributesMode {
  return value === 'mark' || value === 'hide';
}

/** Owns what the query builder does when the same attribute or sort column is picked twice in one entity. */
@Injectable({ providedIn: 'root' })
export class DuplicateAttributesService {
  private readonly modeSubject = new BehaviorSubject<DuplicateAttributesMode>(this.readStoredMode());

  readonly mode$: Observable<DuplicateAttributesMode> = this.modeSubject.asObservable();

  get mode(): DuplicateAttributesMode {
    return this.modeSubject.value;
  }

  setMode(mode: DuplicateAttributesMode): void {
    if (!isMode(mode)) return;
    try {
      localStorage.setItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.modeSubject.next(mode);
  }

  private readStoredMode(): DuplicateAttributesMode {
    try {
      const stored = localStorage.getItem(DUPLICATE_ATTRIBUTES_STORAGE_KEY);
      return isMode(stored) ? stored : DEFAULT_DUPLICATE_ATTRIBUTES_MODE;
    } catch {
      return DEFAULT_DUPLICATE_ATTRIBUTES_MODE;
    }
  }
}
