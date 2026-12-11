import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export const METADATA_CACHE_STORAGE_KEY = 'power-explorer.cache-metadata';

/**
 * Whether metadata (tables, columns, relationships, option sets) is kept in memory after it is
 * loaded. On by default; the choice is kept in localStorage like the theme, so it works the same
 * in the desktop app and in the extension.
 */
@Injectable({ providedIn: 'root' })
export class MetadataCacheSettingsService {
  private readonly enabledSubject = new BehaviorSubject<boolean>(this.readStored());

  readonly enabled$: Observable<boolean> = this.enabledSubject.asObservable();

  get enabled(): boolean {
    return this.enabledSubject.value;
  }

  setEnabled(enabled: boolean): void {
    try {
      localStorage.setItem(METADATA_CACHE_STORAGE_KEY, String(enabled));
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.enabledSubject.next(enabled);
  }

  private readStored(): boolean {
    try {
      return localStorage.getItem(METADATA_CACHE_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }
}
