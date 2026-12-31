import { Injectable, inject } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { take } from 'rxjs';
import { TabCommands } from '../../../tabs/tab-commands';
import { ListFilterService } from '../services/list-filter.service';
import { ListFilterDialogComponent, ListFilterDialogResult } from './list-filter-dialog.component';

/** Opens the dialog of the filter, from a list, the menu of the tab or its keys. */
@Injectable()
export class ListFilterDialogService {
  private readonly dialog = inject(HlmDialogService);
  private readonly listFilter = inject(ListFilterService);
  private readonly tabs = inject(TabCommands);
  private opened = false;

  get isOpen(): boolean {
    return this.opened;
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;

    const release = holdField(document.activeElement);
    this.listFilter.dialogOpening$.next();

    this.dialog.open<ListFilterDialogResult>(ListFilterDialogComponent, {
      contentClass: 'flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[640px] motion-reduce:animate-none [&>button]:end-2 [&>button]:top-2',
      closeOnOutsidePointerEvents: false,
      autoFocus: 'dialog'
    }).closed$.pipe(take(1)).subscribe(result => {
      this.opened = false;
      release();
      if (result === 'choose-environment') this.tabs.actions?.changeEnvironment();
    });
  }
}

const LEAVING_EVENTS = ['focusout', 'blur', 'change'];

/**
 * A field with a list applies its text when the focus leaves it. The dialog takes the focus only for a moment,
 * so the field must not know: the typed text stays in it, unapplied. Returns what ends this.
 */
export function holdField(focused: Element | null): () => void {
  if (!(focused instanceof HTMLInputElement) || !focused.closest('hlm-autocomplete-search')) {
    return () => undefined;
  }

  let changeHeld = false;
  const hold = (event: Event) => {
    if (event.target === focused) {
      changeHeld ||= event.type === 'change';
      event.stopImmediatePropagation();
    }
  };
  LEAVING_EVENTS.forEach(type => document.addEventListener(type, hold, true));

  return () => {
    LEAVING_EVENTS.forEach(type => document.removeEventListener(type, hold, true));
    // The browser does not send `change` a second time for the same text: the field gets it when it is left
    if (changeHeld) {
      focused.addEventListener('blur', () => focused.dispatchEvent(new Event('change', { bubbles: true })), { once: true, capture: true });
    }
  };
}
