import { Directive, HostListener, inject } from '@angular/core';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';

/**
 * Opens the list of an autocomplete when its input gets the focus or is clicked, without waiting for a typed
 * character, as a Material autocomplete did. Typing, arrow keys, Enter and Escape stay with the autocomplete.
 */
@Directive({
  selector: 'hlm-autocomplete-search[appOpenOnFocus]'
})
export class OpenOnFocusDirective {
  private readonly autocomplete = inject(BrnAutocompleteSearch, { self: true });

  @HostListener('focusin')
  @HostListener('click')
  open(): void {
    this.autocomplete.open();
  }
}
