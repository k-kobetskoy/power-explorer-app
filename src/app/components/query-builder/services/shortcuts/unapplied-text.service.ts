import { Injectable, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { NodeTreeService } from '../node-tree.service';

function isTextField(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(target.type));
}

/**
 * Tells whether the focused text field holds text that the query does not have yet. Some fields apply their text on
 * Enter or when the focus leaves; until then Undo belongs to the browser, which erases what was typed.
 */
@Injectable({ providedIn: 'root' })
export class UnappliedTextService implements OnDestroy {
  private readonly nodeTree = inject(NodeTreeService);
  private readonly subscription = new Subscription();
  private field: HTMLInputElement | HTMLTextAreaElement | null = null;
  /** The text the query has: what the field held when it got the focus, or after the last change of the query. */
  private appliedText = '';

  private readonly onFocusIn = (event: Event) => this.watch(event.target);

  constructor() {
    document.addEventListener('focusin', this.onFocusIn, true);
    this.watch(document.activeElement);
    this.subscription.add(this.nodeTree.treeChanged$.subscribe(() => this.watch(document.activeElement)));
  }

  get pending(): boolean {
    return !!this.field && this.field === document.activeElement && this.field.value !== this.appliedText;
  }

  ngOnDestroy(): void {
    document.removeEventListener('focusin', this.onFocusIn, true);
    this.subscription.unsubscribe();
  }

  private watch(target: EventTarget | null): void {
    this.field = isTextField(target) ? target : null;
    this.appliedText = this.field?.value ?? '';
  }
}
