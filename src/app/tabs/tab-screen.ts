import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, distinctUntilChanged, filter } from 'rxjs';
import { SessionStore } from '../services/session-store';

/** `loading` while the stored session is read, so the other two do not flash by */
export type ScreenName = 'loading' | 'start' | 'builder';

/** What the page of a tab shows: the start screen or the query builder */
@Injectable()
export class TabScreen {
  private readonly current = new BehaviorSubject<ScreenName>('loading');
  readonly name$: Observable<ScreenName> = this.current.pipe(distinctUntilChanged());
  /** Whether the builder has been on screen: until then the tab holds no query */
  builderShown = false;

  get name(): ScreenName {
    return this.current.value;
  }

  constructor() {
    // A connection leads from the start screen to the builder
    inject(SessionStore).environment$
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => {
        if (this.name === 'start') {
          this.show('builder');
        }
      });
  }

  /** The tab has a query of an earlier run: the builder is made to hold it, also behind the start screen */
  keepBuilder(): void {
    this.builderShown = true;
  }

  show(name: ScreenName): void {
    this.builderShown ||= name === 'builder';
    this.current.next(name);
  }
}
