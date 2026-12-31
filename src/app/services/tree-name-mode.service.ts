import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import type { NameMode } from '../components/query-builder/core/node-label';

export const TREE_NAME_MODE_STORAGE_KEY = 'power-explorer.tree-names';

/** Owns the setting "Names in the tree". */
@Injectable({ providedIn: 'root' })
export class TreeNameModeService {
  private readonly modeSubject = new BehaviorSubject<NameMode>(this.readStoredMode());

  readonly mode$: Observable<NameMode> = this.modeSubject.asObservable();

  get mode(): NameMode {
    return this.modeSubject.value;
  }

  setMode(mode: NameMode): void {
    try {
      localStorage.setItem(TREE_NAME_MODE_STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.modeSubject.next(mode);
  }

  private readStoredMode(): NameMode {
    try {
      const stored = localStorage.getItem(TREE_NAME_MODE_STORAGE_KEY);
      return stored === 'display' || stored === 'both' ? stored : 'logical';
    } catch {
      return 'logical';
    }
  }
}
