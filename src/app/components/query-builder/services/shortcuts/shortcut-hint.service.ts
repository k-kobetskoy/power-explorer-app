import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
import { ActivePane } from '../active-pane.service';

export const HINT_VISIBLE_MS = 1500;

export interface ShortcutHint {
  id: string;
  keys: string;
  text: string;
  /** How many times in a row the same shortcut was pressed while its hint was still shown. */
  count: number;
  /** A refusal such as "Nothing to undo": shown quieter than a result. */
  muted: boolean;
  pane: ActivePane;
}

/** The hint of the key that was just pressed. It shows for a short time, and a repeat adds a count. */
@Injectable()
export class ShortcutHintService implements OnDestroy {
  private readonly settings = inject(ShortcutHintsService);
  private readonly hintSubject = new BehaviorSubject<ShortcutHint | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly hint$: Observable<ShortcutHint | null> = this.hintSubject.asObservable();

  show(hint: Omit<ShortcutHint, 'count'>): void {
    if (!this.settings.enabled) return;
    const previous = this.hintSubject.value;
    const repeated = previous && previous.id === hint.id && previous.text === hint.text && previous.pane === hint.pane;
    this.hintSubject.next({ ...hint, count: repeated ? previous.count + 1 : 1 });
    clearTimeout(this.timer);
    // eslint-disable-next-line no-restricted-globals -- hides the hint
    this.timer = setTimeout(() => this.hintSubject.next(null), HINT_VISIBLE_MS);
  }

  clear(): void {
    clearTimeout(this.timer);
    this.hintSubject.next(null);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
