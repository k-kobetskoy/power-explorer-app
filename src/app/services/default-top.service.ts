import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export const DEFAULT_TOP_STORAGE_KEY = 'power-explorer.default-top';
export const DEFAULT_TOP_VALUE = 10;
export const MIN_TOP = 1;
export const MAX_TOP = 5000;

/** A whole number from MIN_TOP to MAX_TOP; null: a new query has no top */
export type DefaultTop = number | null;

const NO_TOP_MARKER = 'none';

export function isValidTop(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_TOP && value <= MAX_TOP;
}

/** Owns the number of records the top attribute of a new query starts with. Only new queries use it. */
@Injectable({ providedIn: 'root' })
export class DefaultTopService {
  private readonly topSubject = new BehaviorSubject<DefaultTop>(this.readStoredTop());

  readonly top$: Observable<DefaultTop> = this.topSubject.asObservable();

  get top(): DefaultTop {
    return this.topSubject.value;
  }

  /** Values outside the range are ignored */
  setTop(top: DefaultTop): void {
    if (top !== null && !isValidTop(top)) return;
    try {
      localStorage.setItem(DEFAULT_TOP_STORAGE_KEY, top === null ? NO_TOP_MARKER : String(top));
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.topSubject.next(top);
  }

  private readStoredTop(): DefaultTop {
    try {
      const stored = localStorage.getItem(DEFAULT_TOP_STORAGE_KEY);
      if (stored === NO_TOP_MARKER) return null;
      const parsed = stored === null || stored.trim() === '' ? NaN : Number(stored);
      return isValidTop(parsed) ? parsed : DEFAULT_TOP_VALUE;
    } catch {
      return DEFAULT_TOP_VALUE;
    }
  }
}
