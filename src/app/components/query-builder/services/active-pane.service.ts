import { Injectable, OnDestroy, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, distinctUntilChanged } from 'rxjs';
import { TabActivity } from 'src/app/tabs/tab-activity';

export type ActivePane = 'builder' | 'editor' | null;

/**
 * Which pane has the keyboard focus. A pane marks its element with `data-pane`. The tree and the form under it are
 * one pane, because a key such as Undo means the same in both.
 */
@Injectable()
export class ActivePaneService implements OnDestroy {
  private readonly tab = inject(TabActivity);
  private readonly paneSubject = new BehaviorSubject<ActivePane>(null);
  // A hidden tab has no focused pane: the focus is in the tab on screen
  private readonly onFocusChange = () => this.paneSubject.next(this.tab.active ? this.paneOf(document.activeElement) : null);
  // eslint-disable-next-line no-restricted-globals -- waits for the focus to reach its next element
  private readonly onFocusOut = () => setTimeout(this.onFocusChange);

  readonly pane$: Observable<ActivePane> = this.paneSubject.pipe(distinctUntilChanged());

  constructor() {
    this.tab.active$.pipe(takeUntilDestroyed()).subscribe(this.onFocusChange);
    document.addEventListener('focusin', this.onFocusChange, true);
    // activeElement is read after the event: it is <body> only when the focus really left
    document.addEventListener('focusout', this.onFocusOut, true);
  }

  /** The tree itself has the focus, not a button in a row or a field of the form. The keys of the tree act only then. */
  get inTree(): boolean {
    return document.activeElement?.hasAttribute('data-tree') ?? false;
  }

  get pane(): ActivePane {
    return this.paneSubject.value;
  }

  ngOnDestroy(): void {
    document.removeEventListener('focusin', this.onFocusChange, true);
    document.removeEventListener('focusout', this.onFocusOut, true);
  }

  private paneOf(element: Element | null): ActivePane {
    const pane = element?.closest<HTMLElement>('[data-pane]')?.dataset['pane'];
    return pane === 'builder' || pane === 'editor' ? pane : null;
  }
}
