import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subscription, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'power-explorer.theme';

/**
 * Owns the light/dark theme: the user's choice (system, light or dark), the
 * theme that choice resolves to, and the `dark` class and `color-scheme` on <html>.
 * In "system" mode it follows the OS setting live.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService implements OnDestroy {
  private readonly mediaQuery: MediaQueryList | null =
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  private readonly preferenceSubject = new BehaviorSubject<ThemePreference>(this.readStoredPreference());
  private readonly systemDark$ = new BehaviorSubject<boolean>(this.mediaQuery?.matches ?? false);
  private readonly subscription = new Subscription();
  private readonly onSystemChange = (event: MediaQueryListEvent) => this.systemDark$.next(event.matches);

  readonly preference$: Observable<ThemePreference> = this.preferenceSubject.asObservable();
  readonly resolvedTheme$: Observable<ResolvedTheme> = combineLatest([this.preferenceSubject, this.systemDark$]).pipe(
    map(([preference, systemDark]): ResolvedTheme => preference === 'system' ? (systemDark ? 'dark' : 'light') : preference),
    distinctUntilChanged()
  );

  constructor() {
    this.subscription.add(this.resolvedTheme$.subscribe(theme => this.apply(theme)));
    this.mediaQuery?.addEventListener('change', this.onSystemChange);
  }

  get preference(): ThemePreference {
    return this.preferenceSubject.value;
  }

  setPreference(preference: ThemePreference): void {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Storage can be unavailable; the choice then only lasts for this session
    }
    this.preferenceSubject.next(preference);
  }

  ngOnDestroy(): void {
    this.mediaQuery?.removeEventListener('change', this.onSystemChange);
    this.subscription.unsubscribe();
  }

  private apply(theme: ResolvedTheme): void {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }

  private readStoredPreference(): ThemePreference {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
    } catch {
      return 'system';
    }
  }
}
