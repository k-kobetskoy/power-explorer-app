import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged } from 'rxjs';

/**
 * Whether the tab of this injector is the one on screen. A hidden tab stays alive with its view detached from the
 * document, so what listens to `document` or looks an element up in it must ask here first. Field ids are the same
 * in every tab.
 */
@Injectable()
export class TabActivity {
  private readonly activeSubject = new BehaviorSubject(true);

  readonly active$: Observable<boolean> = this.activeSubject.pipe(distinctUntilChanged());
  get active(): boolean {
    return this.activeSubject.value;
  }

  setActive(active: boolean): void {
    this.activeSubject.next(active);
  }
}
