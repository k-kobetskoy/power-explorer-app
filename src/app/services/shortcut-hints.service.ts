import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export const SHORTCUT_HINTS_STORAGE_KEY = 'power-explorer.shortcut-hints';

/** Owns the Shortcut hints switch in Settings: whether the key a shortcut pressed is shown in the pane. */
@Injectable({ providedIn: 'root' })
export class ShortcutHintsService {
  private readonly enabledSubject = new BehaviorSubject<boolean>(this.readStored());

  readonly enabled$: Observable<boolean> = this.enabledSubject.asObservable();

  get enabled(): boolean {
    return this.enabledSubject.value;
  }

  setEnabled(enabled: boolean): void {
    try {
      localStorage.setItem(SHORTCUT_HINTS_STORAGE_KEY, String(enabled));
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.enabledSubject.next(enabled);
  }

  private readStored(): boolean {
    try {
      return localStorage.getItem(SHORTCUT_HINTS_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }
}
