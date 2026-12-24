import { Injectable, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { TabActivity } from 'src/app/tabs/tab-activity';
import { QueryStore } from '../../store/query-store';

function isTextField(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(target.type));
}

/**
 * Tells whether the focused text field holds text that the query does not have yet. Some fields apply their text on
 * Enter or when the focus leaves; until then Undo belongs to the browser, which erases what was typed.
 */
@Injectable()
export class UnappliedTextService implements OnDestroy {
  private readonly tab = inject(TabActivity);
  private readonly store = inject(QueryStore);
  private readonly subscription = new Subscription();
  private field: HTMLInputElement | HTMLTextAreaElement | null = null;
  /** The text the query has: what the field held when it got the focus, or after the last change of the query. */
  private appliedText = '';

  private readonly onFocusIn = (event: Event) => this.watch(event.target);

  constructor() {
    document.addEventListener('focusin', this.onFocusIn, true);
    this.watch(document.activeElement);
    this.subscription.add(this.store.tree$.subscribe(() => this.watch(document.activeElement)));
  }

  get pending(): boolean {
    return !!this.field && this.field === document.activeElement && this.field.value !== this.appliedText;
  }

  ngOnDestroy(): void {
    document.removeEventListener('focusin', this.onFocusIn, true);
    this.subscription.unsubscribe();
  }

  private watch(target: EventTarget | null): void {
    // The focus of a hidden tab is in another tab
    this.field = this.tab.active && isTextField(target) ? target : null;
    this.appliedText = this.field?.value ?? '';
  }
}
