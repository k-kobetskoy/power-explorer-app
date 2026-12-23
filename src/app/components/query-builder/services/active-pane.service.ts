import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged } from 'rxjs';

export type ActivePane = 'builder' | 'editor' | null;

/**
 * Which pane has the keyboard focus. A pane marks its element with `data-pane`. The tree and the form under it are
 * one pane, because a key such as Undo means the same in both.
 */
@Injectable({ providedIn: 'root' })
export class ActivePaneService implements OnDestroy {
  private readonly paneSubject = new BehaviorSubject<ActivePane>(null);
  private readonly onFocusChange = () => this.paneSubject.next(this.paneOf(document.activeElement));
  // eslint-disable-next-line no-restricted-globals -- waits for the focus to reach its next element
  private readonly onFocusOut = () => setTimeout(this.onFocusChange);

  readonly pane$: Observable<ActivePane> = this.paneSubject.pipe(distinctUntilChanged());

  constructor() {
    this.paneSubject.next(this.paneOf(document.activeElement));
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
