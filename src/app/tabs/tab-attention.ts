import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, combineLatest, distinctUntilChanged, map, take } from 'rxjs';
import { TabActivity } from './tab-activity';

/** Why a hidden tab has a dot */
export interface TabMark {
  kind: 'failed' | 'waits';
  reason: string;
}

interface Held {
  mark: TabMark;
  /** Shows it. An observable completes when the user is done with it */
  show: () => Observable<unknown> | void;
}

/**
 * What a hidden tab has to tell or ask. It never covers the tab on screen: it waits here, the tab gets a mark,
 * and everything is shown one by one once the tab is opened.
 */
@Injectable()
export class TabAttention {
  private readonly tab = inject(TabActivity);
  private readonly held = new BehaviorSubject<Held[]>([]);
  private opening = false;

  /** A failure wins over a question */
  readonly mark$: Observable<TabMark | null> = combineLatest([this.tab.active$, this.held]).pipe(
    map(([active, held]) => active ? null : (held.find(item => item.mark.kind === 'failed') ?? held[0])?.mark ?? null),
    distinctUntilChanged());

  /** Shows now in the tab on screen, otherwise once the tab is opened. Returns what drops it before that */
  hold(mark: TabMark, show: Held['show'] = () => {}): () => void {
    if (this.tab.active) {
      show();
      return () => {};
    }
    const item = { mark, show };
    this.held.next([...this.held.value, item]);
    return () => this.held.next(this.held.value.filter(other => other !== item));
  }

  /** The tab is on screen again */
  open(): void {
    if (!this.opening) {
      this.showNext();
    }
  }

  private showNext(): void {
    const [next, ...rest] = this.held.value;
    this.opening = !!next && this.tab.active;
    if (!this.opening) {
      return;
    }
    this.held.next(rest);
    const done = next.show();
    if (done) {
      done.pipe(take(1)).subscribe({ complete: () => this.showNext() });
    } else {
      this.showNext();
    }
  }
}
